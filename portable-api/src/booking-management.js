const { randomUUID } = require("node:crypto");
const { ApiError, assertBookingId } = require("./core");
const { bookingIsNotDeleted } = require("./booking-deletion");

const encodeBookingVersion = value => Buffer.isBuffer(value) ? value.toString("hex") : undefined;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function requireCreator(owner, uid) {
  if (!uid || owner !== uid)
    throw new ApiError(403, "booking-owner-required", "Only the booking creator can change it.");
}

function createSqlBookingManagementService({ sql, pool, lockBooking }) {
  return async function manageBooking(input, requesterUid, { authorizeBooking, rejectReplay = false } = {}) {
    const bookingId = assertBookingId(input?.bookingId);
    const { action, bookingVersion, requestId: suppliedRequestId } = input;
    if (action !== "cancel" && action !== "end-early")
      throw new ApiError(400, "invalid-booking-action", "Choose Cancel Booking or End Early.");
    if (typeof suppliedRequestId !== "string" || !uuidPattern.test(suppliedRequestId))
      throw new ApiError(400, "invalid-booking-request-id", "A valid booking request ID is required.");
    if (typeof bookingVersion !== "string" || !/^[a-f0-9]{16}$/.test(bookingVersion))
      throw new ApiError(400, "invalid-booking-version", "A valid booking version is required.");

    const requestId = suppliedRequestId.toLowerCase();
    const transaction = new sql.Transaction(await pool.connect());
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const request = () => transaction.request().input("bookingId", sql.NVarChar(128), bookingId);

    try {
      await lockBooking(transaction, bookingId);
      const existing = await request().input("requestId", sql.UniqueIdentifier, requestId)
        .query(`SELECT ActorUid, Action, ExpectedVersion, ResultJson FROM dbo.BookingManagementActions
          WHERE BookingId = @bookingId AND RequestId = @requestId;`);
      const prior = existing.recordset[0];
      if (prior) {
        requireCreator(prior.ActorUid, requesterUid);
        if (prior.Action !== action || prior.ExpectedVersion !== bookingVersion)
          throw new ApiError(409, "booking-request-reused", "This request ID has already been used for another action.");
        if (rejectReplay)
          throw new ApiError(409, "booking-action-already-submitted", "This action has already been submitted.");
        await transaction.commit();
        return JSON.parse(prior.ResultJson);
      }

      const lookup = await request().query(`SELECT b.*, r.Name AS RoomName, SYSUTCDATETIME() AS CurrentTime
        FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
        LEFT JOIN dbo.Rooms AS r ON r.Id = b.RoomId
        WHERE b.Id = @bookingId AND ${bookingIsNotDeleted("b.Id")};`);
      const booking = lookup.recordset[0];
      if (!booking) throw new ApiError(404, "booking-not-found", "Booking was not found.");
      if (authorizeBooking) await authorizeBooking(transaction, booking);
      else requireCreator(booking.CreatedByUid, requesterUid);
      if (encodeBookingVersion(booking.BookingVersion) !== bookingVersion)
        throw new ApiError(409, "stale-booking-version", "This booking changed. Refresh and confirm the action again.");

      const now = booking.CurrentTime;
      const isCancellation = action === "cancel";
      const canCancel = ["PENDING", "CONFIRMED", "VERIFIED"].includes(booking.Status) && now < booking.StartTime;
      const canEndEarly = ["CONFIRMED", "VERIFIED"].includes(booking.Status) && now > booking.StartTime && now < booking.EndTime;
      if (booking.ActualEndTime || !(isCancellation ? canCancel : canEndEarly))
        throw new ApiError(409, "booking-action-not-available", "This action is no longer available for the booking.");

      const changed = await request()
        .input("status", sql.NVarChar(20), isCancellation ? "REJECTED" : booking.Status)
        .input("endTime", sql.DateTime2, isCancellation ? null : now)
        .query(`UPDATE dbo.Bookings SET Status = @status,
          EndTime = COALESCE(@endTime, EndTime), ActualEndTime = @endTime,
          VerificationTokenHash = NULL, VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL,
          VerificationEmailStatus = CASE WHEN VerificationEmailStatus IN (N'queued', N'pending_retry', N'sending')
            THEN N'skipped' ELSE VerificationEmailStatus END,
          UpdatedAt = SYSUTCDATETIME()
          OUTPUT inserted.Status, inserted.EndTime, inserted.ActualEndTime, inserted.BookingVersion
          WHERE Id = @bookingId;`);
      await request().query(`UPDATE dbo.EmailQueue SET Status = N'cancelled', ProcessingStartedAt = NULL,
        UpdatedAt = SYSUTCDATETIME() WHERE BookingId = @bookingId AND Status IN (N'queued', N'processing');`);

      const updated = changed.recordset[0];
      const eventId = randomUUID();
      const result = {
        bookingId,
        action: isCancellation ? "cancelled" : "ended-early",
        status: updated.Status,
        endTime: updated.EndTime.toISOString(),
        actualEndTime: updated.ActualEndTime?.toISOString() ?? null,
        bookingVersion: encodeBookingVersion(updated.BookingVersion),
        notificationStatus: "queued",
      };
      const snapshot = {
        email: booking.Email, title: booking.Title, roomId: booking.RoomId, roomName: booking.RoomName,
        organizer: booking.Organizer, department: booking.Department, startTime: booking.StartTime,
      };
      await request().input("requestId", sql.UniqueIdentifier, requestId)
        .input("actorUid", sql.NVarChar(128), requesterUid)
        .input("action", sql.NVarChar(20), action)
        .input("version", sql.Char(16), bookingVersion)
        .input("originalStart", sql.DateTime2, booking.StartTime)
        .input("originalEnd", sql.DateTime2, booking.EndTime)
        .input("eventId", sql.UniqueIdentifier, eventId)
        .input("result", sql.NVarChar(sql.MAX), JSON.stringify(result))
        .input("snapshot", sql.NVarChar(sql.MAX), JSON.stringify(snapshot))
        .query(`INSERT INTO dbo.BookingManagementActions (BookingId, RequestId, ActorUid, Action, ExpectedVersion,
          OriginalStartTime, OriginalEndTime, EventId, ResultJson, NotificationPayload)
          VALUES (@bookingId, @requestId, @actorUid, @action, @version, @originalStart, @originalEnd, @eventId, @result, @snapshot);`);
      await transaction.commit();
      return result;
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  };
}

const ownerCancellationColumn = `CONVERT(bit, CASE WHEN b.Status = N'REJECTED' AND EXISTS (
  SELECT 1 FROM dbo.BookingManagementActions AS action
  WHERE action.BookingId = b.Id AND action.Action = N'cancel'
) THEN 1 ELSE 0 END) AS CancelledByOwner`;

module.exports = { createSqlBookingManagementService, encodeBookingVersion, ownerCancellationColumn };

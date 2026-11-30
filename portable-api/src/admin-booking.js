const { lockBookingRoom, assertBookingSlotAvailable } = require("./booking-creation");
const { bookingMinimums, parseReservationTime, readBookingClock, roomSchedule,
  assertBookingRoomSchedule, assertBookingInterval } = require("./booking-availability");
const { encodeBookingVersion, ownerCancellationColumn } = require("./booking-management");
const { bookingIsNotDeleted } = require("./booking-deletion");
const {
  ApiError, assertBookingId, assertYageoEmail, currentBangkokDayStart,
  getCheckInWindowState, optionalText, requiredText,
} = require("./core");

function readSlot(record, fields) {
  return {
    roomId: fields.roomId === undefined ? record.RoomId : assertBookingId(fields.roomId),
    startTime: fields.startTime === undefined ? record.StartTime : parseReservationTime(fields.startTime, "startTime"),
    endTime: fields.endTime === undefined ? record.EndTime : parseReservationTime(fields.endTime, "endTime"),
  };
}

async function updateReminder(sql, transaction, bookingId, scheduledAt) {
  const request = transaction.request().input("bookingId", sql.NVarChar(128), bookingId);
  if (!scheduledAt) {
    await request.query(`UPDATE dbo.EmailQueue
      SET Status = N'cancelled', ProcessingStartedAt = NULL, LastError = NULL, UpdatedAt = SYSUTCDATETIME()
      WHERE BookingId = @bookingId AND Status IN (N'queued', N'processing');`);
    return;
  }
  await request.input("scheduledAt", sql.DateTime2, scheduledAt).query(`
    MERGE dbo.EmailQueue WITH (HOLDLOCK) AS target
    USING (SELECT @bookingId AS BookingId) AS source ON source.BookingId = target.BookingId
    WHEN MATCHED THEN UPDATE SET ScheduledAt = @scheduledAt, Status = N'queued',
      AttemptCount = 0, ProcessingStartedAt = NULL, LastError = NULL, UpdatedAt = SYSUTCDATETIME()
    WHEN NOT MATCHED THEN INSERT (BookingId, ScheduledAt, Status)
      VALUES (@bookingId, @scheduledAt, N'queued');`);
}

function createSqlAdminBookingService({ sql, pool, yageoDomain, lockBooking, minimums = bookingMinimums() }) {
  return async (operation, input, actor) => {
    const bookingId = assertBookingId(input.bookingId);
    const fields = operation === "edit" ? input.fields : {};
    if (!fields || typeof fields !== "object" || Array.isArray(fields))
      throw new ApiError(400, "invalid-booking", "Booking details are invalid.");
    const { expectedBookingVersion } = input;
    if (expectedBookingVersion !== undefined &&
        (typeof expectedBookingVersion !== "string" || !/^[a-f0-9]{16}$/.test(expectedBookingVersion)))
      throw new ApiError(400, "invalid-booking-version", "A valid booking version is required.");

    const connection = await pool.connect();
    const lookup = await connection.request().input("bookingId", sql.NVarChar(128), bookingId)
      .query(`SELECT b.RoomId FROM dbo.Bookings AS b WHERE b.Id = @bookingId AND ${bookingIsNotDeleted("b.Id")};`);
    const originalRoomId = lookup.recordset[0]?.RoomId;
    if (!originalRoomId) throw new ApiError(404, "booking-not-found", "Booking was not found.");
    const targetRoomId = fields.roomId === undefined ? originalRoomId : assertBookingId(fields.roomId);

    const transaction = new sql.Transaction(connection);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const rooms = new Map();
      for (const roomId of [...new Set([originalRoomId, targetRoomId])].sort()) {
        rooms.set(roomId, await lockBookingRoom(sql, transaction, roomId));
      }
      await lockBooking(transaction, bookingId);
      const locked = await transaction.request().input("bookingId", sql.NVarChar(128), bookingId)
        .query(`SELECT b.* FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
          WHERE b.Id = @bookingId AND ${bookingIsNotDeleted("b.Id")};`);
      const record = locked.recordset[0];
      if (!record) throw new ApiError(404, "booking-not-found", "Booking was not found.");
      if (record.RoomId !== originalRoomId)
        throw new ApiError(409, "booking-operation-in-progress", "The booking moved to another room. Reload and try again.");
      if (operation !== "edit" && record.Status !== "PENDING")
        throw new ApiError(409, "invalid-booking-transition", "Only pending bookings can be approved or rejected.");
      if (expectedBookingVersion !== undefined && encodeBookingVersion(record.BookingVersion) !== expectedBookingVersion)
        throw new ApiError(409, "stale-booking-version", "The booking changed. Reopen it before saving again.");

      const slot = readSlot(record, fields);
      const scheduleChanged = slot.roomId !== record.RoomId ||
        +slot.startTime !== +record.StartTime || +slot.endTime !== +record.EndTime;
      const now = await readBookingClock(transaction);
      if (scheduleChanged && (!["PENDING", "CONFIRMED"].includes(record.Status) ||
          record.ActualStartTime || record.ActualEndTime || record.StartTime <= now || slot.startTime <= now)) {
        throw new ApiError(409, "invalid-booking-transition", "Only upcoming pending or confirmed bookings can be rescheduled.");
      }
      if (operation === "approve" && (record.ActualEndTime || slot.endTime <= now))
        throw new ApiError(409, "invalid-booking-transition", "An ended booking cannot be approved.");

      if (scheduleChanged || operation === "approve") {
        const schedule = roomSchedule(rooms.get(slot.roomId), currentBangkokDayStart(slot.startTime));
        if (scheduleChanged) assertBookingInterval(slot, schedule, minimums.advanceMinutes);
        else assertBookingRoomSchedule(slot, schedule);
        await assertBookingSlotAvailable(sql, transaction, slot, bookingId);
      }

      const status = operation === "approve" ? "CONFIRMED" : operation === "reject" ? "REJECTED" : record.Status;
      const email = fields.email === undefined ? record.Email :
        fields.email === "" ? "" : assertYageoEmail(fields.email, yageoDomain);
      const emailChanged = email !== record.Email;
      const refreshReminder = operation !== "edit" || scheduleChanged || emailChanged;
      const checkIn = getCheckInWindowState(slot, +now);
      const reminderWindow = refreshReminder && status === "CONFIRMED" && email &&
        !record.ActualStartTime && checkIn.state !== "expired" && slot.endTime > now
        ? checkIn.window : null;
      const scheduledAt = reminderWindow && (!scheduleChanged || reminderWindow.opensAt > now)
        ? reminderWindow.opensAt : null;
      const updated = await transaction.request()
        .input("bookingId", sql.NVarChar(128), bookingId)
        .input("roomId", sql.NVarChar(128), slot.roomId)
        .input("startTime", sql.DateTime2, slot.startTime)
        .input("endTime", sql.DateTime2, slot.endTime)
        .input("title", sql.NVarChar(200), fields.title === undefined ? record.Title : requiredText(fields.title, "title", 200))
        .input("organizer", sql.NVarChar(100), fields.organizer === undefined ? record.Organizer : requiredText(fields.organizer, "organizer", 100))
        .input("department", sql.NVarChar(120), optionalText(fields.department ?? record.Department, "department", 120))
        .input("employeeId", sql.NVarChar(60), optionalText(fields.employeeId ?? record.EmployeeId, "employee-id", 60))
        .input("deskNumber", sql.NVarChar(60), optionalText(fields.deskNumber ?? record.DeskNumber, "desk-number", 60))
        .input("email", sql.NVarChar(254), email)
        .input("emailChanged", sql.Bit, emailChanged)
        .input("status", sql.NVarChar(20), status)
        .input("refreshReminder", sql.Bit, refreshReminder)
        .input("scheduledAt", sql.DateTime2, scheduledAt)
        .input("opensAt", sql.DateTime2, reminderWindow?.opensAt ?? null)
        .input("closesAt", sql.DateTime2, reminderWindow?.closesAt ?? null)
        .query(`UPDATE dbo.Bookings SET
          RoomId = @roomId, StartTime = @startTime, EndTime = @endTime, Title = @title,
          Organizer = @organizer, Department = @department, EmployeeId = @employeeId,
          DeskNumber = @deskNumber, Email = @email, Status = @status, UpdatedAt = SYSUTCDATETIME(),
          EmailDisplayName = CASE WHEN @emailChanged = 1 THEN N'' ELSE EmailDisplayName END,
          EmailJobTitle = CASE WHEN @emailChanged = 1 THEN N'' ELSE EmailJobTitle END,
          EmailDepartment = CASE WHEN @emailChanged = 1 THEN N'' ELSE EmailDepartment END,
          VerificationEmailStatus = CASE WHEN @refreshReminder = 0 THEN VerificationEmailStatus
            WHEN @scheduledAt IS NULL THEN N'skipped' ELSE N'queued' END,
          VerificationEmailScheduledAt = CASE WHEN @refreshReminder = 1 THEN @scheduledAt ELSE VerificationEmailScheduledAt END,
          VerificationWindowOpenedAt = CASE WHEN @refreshReminder = 1 THEN @opensAt ELSE VerificationWindowOpenedAt END,
          VerificationWindowClosedAt = CASE WHEN @refreshReminder = 1 THEN @closesAt ELSE VerificationWindowClosedAt END,
          VerificationEmailSentAt = CASE WHEN @refreshReminder = 1 THEN NULL ELSE VerificationEmailSentAt END,
          VerificationEmailFailedAt = CASE WHEN @refreshReminder = 1 THEN NULL ELSE VerificationEmailFailedAt END,
          VerificationTokenHash = CASE WHEN @refreshReminder = 1 THEN NULL ELSE VerificationTokenHash END,
          VerificationTokenUsedHash = CASE WHEN @refreshReminder = 1 THEN NULL ELSE VerificationTokenUsedHash END,
          VerificationTokenCreatedAt = CASE WHEN @refreshReminder = 1 THEN NULL ELSE VerificationTokenCreatedAt END,
          VerificationTokenExpiresAt = CASE WHEN @refreshReminder = 1 THEN NULL ELSE VerificationTokenExpiresAt END
          WHERE Id = @bookingId;
          SELECT b.*, ${ownerCancellationColumn} FROM dbo.Bookings AS b WHERE b.Id = @bookingId;`);
      const saved = updated.recordset[0];
      if (refreshReminder) await updateReminder(sql, transaction, bookingId, scheduledAt);
      if (scheduleChanged) {
        await transaction.request()
          .input("actor", sql.NVarChar(128), actor)
          .input("bookingId", sql.NVarChar(128), bookingId)
          .input("previousVersion", sql.Binary(8), record.BookingVersion)
          .input("bookingVersion", sql.Binary(8), saved.BookingVersion)
          .input("previousRoomId", sql.NVarChar(128), record.RoomId)
          .input("previousStart", sql.DateTime2, record.StartTime)
          .input("previousEnd", sql.DateTime2, record.EndTime)
          .input("roomId", sql.NVarChar(128), saved.RoomId)
          .input("startTime", sql.DateTime2, saved.StartTime)
          .input("endTime", sql.DateTime2, saved.EndTime)
          .query(`INSERT INTO dbo.BookingRescheduleHistory
            (BookingId, BookingVersion, PreviousVersion, ChangedBy, PreviousRoomId, PreviousStartTime, PreviousEndTime, RoomId, StartTime, EndTime)
            VALUES (@bookingId, @bookingVersion, @previousVersion, @actor, @previousRoomId, @previousStart, @previousEnd, @roomId, @startTime, @endTime);`);
      }
      await transaction.commit();
      return saved;
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  };
}

module.exports = { createSqlAdminBookingService };

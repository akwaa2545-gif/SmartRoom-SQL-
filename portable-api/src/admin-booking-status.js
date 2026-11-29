const { ApiError, assertBookingId, currentBangkokDayStart } = require("./core");
const { lockBookingRoom, assertBookingSlotAvailable } = require("./booking-creation");
const { readBookingClock, roomSchedule, assertBookingRoomSchedule } = require("./booking-availability");
const { bookingIsNotDeleted } = require("./booking-deletion");

const statusChanges = {
  CONFIRMED: {
    from: ["PENDING", "VERIFIED", "NO_SHOW"],
    update: "Status = N'CONFIRMED', VerifiedAt = NULL, ActualStartTime = NULL",
  },
  VERIFIED: {
    from: ["CONFIRMED", "NO_SHOW"],
    update: `Status = N'VERIFIED', VerifiedAt = SYSUTCDATETIME(), ActualStartTime = SYSUTCDATETIME(),
      VerificationTokenHash = NULL, VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL`,
  },
  NO_SHOW: {
    from: ["PENDING", "CONFIRMED", "VERIFIED"],
    update: `Status = N'NO_SHOW', VerifiedAt = NULL, ActualStartTime = NULL,
      VerificationTokenHash = NULL, VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL`,
  },
};

const invalidTransition = () => new ApiError(409, "invalid-booking-transition",
  "The booking cannot be changed to the requested status.");

function createSqlAdminBookingStatusService({ sql, pool, lockBooking }) {
  return async function updateBookingStatus(input) {
    const status = input.targetStatus;
    if (typeof status !== "string" || !Object.hasOwn(statusChanges, status))
      throw new ApiError(400, "invalid-status", "Target status is invalid.");
    const all = input.allBookings === true;
    const ids = Array.isArray(input.bookingIds) ? [...new Set(input.bookingIds.map(assertBookingId))] : [];
    if (!all && !ids.length) throw new ApiError(400, "booking-required", "Select at least one booking.");

    const change = statusChanges[status];
    const occupiesRoom = status !== "NO_SHOW";
    const connection = await pool.connect();
    const selection = connection.request();
    const selectedIds = ids.map((id, index) => {
      selection.input(`id${index}`, sql.NVarChar(128), id);
      return `@id${index}`;
    });
    const eligibleSources = change.from.map(source => `N'${source}'`).join(", ");
    const filter = all
      ? `b.Status IN (${eligibleSources}) AND b.ActualEndTime IS NULL${occupiesRoom ? " AND b.EndTime > SYSUTCDATETIME()" : ""}`
      : `b.Id IN (${selectedIds.join(", ")})`;
    // Discover the rooms before taking transaction locks. Re-read each booking
    // under its lock to detect a reschedule, deletion, or status change.
    const { recordset: candidates } = await selection.query(`SELECT b.Id, b.RoomId FROM dbo.Bookings AS b
      WHERE ${bookingIsNotDeleted("b.Id")} AND ${filter} ORDER BY b.Id;`);
    const found = new Set(candidates.map(row => row.Id.toLowerCase()));
    const missingIds = all ? [] : ids.filter(id => !found.has(id.toLowerCase()));
    if (!candidates.length) return { updatedCount: 0, missingIds };

    const transaction = new sql.Transaction(connection);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const rooms = new Map();
      for (const roomId of [...new Set(candidates.map(row => row.RoomId))].sort()) {
        rooms.set(roomId, await lockBookingRoom(sql, transaction, roomId));
      }
      let updatedCount = 0;
      for (const candidate of candidates) {
        await lockBooking(transaction, candidate.Id);
        const request = () => transaction.request().input("bookingId", sql.NVarChar(128), candidate.Id);
        const { recordset: [booking] } = await request().query(`SELECT b.Id, b.RoomId, b.Status, b.StartTime, b.EndTime, b.ActualEndTime,
          CASE WHEN EXISTS (SELECT 1 FROM dbo.BookingManagementActions AS a
            WHERE a.BookingId = b.Id AND a.Action = N'end-early') THEN 1 ELSE 0 END AS EndedEarly
          FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
          WHERE b.Id = @bookingId AND ${bookingIsNotDeleted("b.Id")};`);
        if (!booking || booking.RoomId !== candidate.RoomId)
          throw new ApiError(409, "booking-operation-in-progress", "The booking changed. Reload and try again.");
        if (booking.Status === status) continue;
        const now = occupiesRoom ? await readBookingClock(transaction) : null;
        if (!change.from.includes(booking.Status) || booking.ActualEndTime || booking.EndedEarly ||
            (occupiesRoom && booking.EndTime <= now)) {
          if (all) continue;
          throw invalidTransition();
        }
        if (occupiesRoom) {
          const slot = { roomId: booking.RoomId, startTime: booking.StartTime, endTime: booking.EndTime };
          if (booking.Status === "NO_SHOW" || booking.Status === "PENDING") {
            const schedule = roomSchedule(rooms.get(slot.roomId), currentBangkokDayStart(slot.startTime));
            assertBookingRoomSchedule(slot, schedule);
          }
          await assertBookingSlotAvailable(sql, transaction, slot, booking.Id);
        }
        // Validate and write one booking at a time so later checks include
        // newly occupied intervals from this batch.
        await request().query(`UPDATE dbo.Bookings SET ${change.update}, UpdatedAt = SYSUTCDATETIME() WHERE Id = @bookingId;`);
        updatedCount += 1;
      }
      await transaction.commit();
      return { updatedCount, missingIds };
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  };
}

module.exports = { createSqlAdminBookingStatusService };

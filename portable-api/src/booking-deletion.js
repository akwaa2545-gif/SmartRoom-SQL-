const { randomUUID } = require("node:crypto");
const { ApiError, assertBookingId } = require("./core");

// The history table records other booking archive reasons too. Use a distinct
// reason and record ID so deleting a booking leaves any missed-check-in entry intact.
const ADMIN_DELETION_REASON = "Admin booking deletion";
const bookingIsNotDeleted = (idColumn) => `NOT EXISTS (
  SELECT 1 FROM dbo.MissedCheckInHistory AS deletion
  WHERE deletion.OriginalBookingId = ${idColumn} AND deletion.ArchiveReason = N'${ADMIN_DELETION_REASON}'
)`;

async function deleteSqlBooking({ sql, pool, lockBooking }, id, username) {
  const bookingId = assertBookingId(id);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await lockBooking(transaction, bookingId);
    const { recordset } = await transaction.request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(`SELECT TOP 1 b.Status FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
        WHERE b.Id = @bookingId AND ${bookingIsNotDeleted("b.Id")};`);
    if (!recordset.length)
      throw new ApiError(404, "booking-not-found", "Booking was not found.");

    const payload = JSON.stringify({
      bookingId, previousStatus: recordset[0].Status, deletedBy: username, deletedAt: new Date().toISOString(),
    });
    const reminders = await transaction.request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .input("archiveId", sql.NVarChar(128), randomUUID())
      .input("payload", sql.NVarChar(sql.MAX), payload)
      .query(`INSERT INTO dbo.MissedCheckInHistory (Id, OriginalBookingId, Payload, ArchivedAt, ArchiveReason)
        VALUES (@archiveId, @bookingId, @payload, SYSUTCDATETIME(), N'${ADMIN_DELETION_REASON}');
        UPDATE dbo.Bookings SET Status = N'NO_SHOW', VerificationTokenHash = NULL,
          VerificationTokenUsedHash = NULL, VerificationTokenCreatedAt = NULL,
          VerificationTokenExpiresAt = NULL, UpdatedAt = SYSUTCDATETIME() WHERE Id = @bookingId;
        UPDATE dbo.EmailQueue SET Status = N'cancelled', ProcessingStartedAt = NULL,
          UpdatedAt = SYSUTCDATETIME() WHERE BookingId = @bookingId AND Status IN (N'queued', N'processing');
        SELECT @@ROWCOUNT AS CancelledCount;`);
    await transaction.commit();
    return {
      bookingId,
      deleted: true,
      deletedQueuedVerificationEmail: reminders.recordset[0].CancelledCount > 0,
    };
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  }
}

module.exports = { ADMIN_DELETION_REASON, bookingIsNotDeleted, deleteSqlBooking };

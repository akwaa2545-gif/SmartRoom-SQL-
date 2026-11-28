const { assertBookingId, getCheckInWindowState } = require("./core");

async function archiveExpiredSqlBooking({ sql, pool, lockBooking, mapBooking }, bookingId) {
  const id = assertBookingId(bookingId);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await lockBooking(transaction, id);
    const result = await transaction.request()
      .input("bookingId", sql.NVarChar(128), id)
      .query("SELECT TOP 1 * FROM dbo.Bookings WITH (UPDLOCK, HOLDLOCK) WHERE Id = @bookingId;");
    const booking = mapBooking(result.recordset[0]);

    if (!booking || booking.status === "NO_SHOW") {
      const history = await transaction.request()
        .input("bookingId", sql.NVarChar(128), id)
        .query("SELECT TOP 1 Id FROM dbo.MissedCheckInHistory WHERE Id = @bookingId;");
      await transaction.commit();
      return history.recordset.length > 0;
    }
    if (["REJECTED", "VERIFIED"].includes(booking.status) ||
        booking.actualStartTime || booking.actualEndTime || getCheckInWindowState(booking).state !== "expired") {
      await transaction.commit();
      return false;
    }

    const now = new Date().toISOString();
    const history = {
      ...booking,
      id,
      originalBookingId: id,
      originalStatus: booking.status || "",
      status: "MISSED_CHECK_IN",
      missedCheckInAt: now,
      archivedAt: now,
      archivedReason: "Missed check-in window",
      archivedFromPath: `bookings/${id}`,
      createdAt: booking.createdAt || now,
    };
    await transaction.request()
      .input("id", sql.NVarChar(128), id)
      .input("payload", sql.NVarChar(sql.MAX), JSON.stringify(history))
      .query(`MERGE dbo.MissedCheckInHistory WITH (HOLDLOCK) AS target
        USING (SELECT @id AS Id) AS source ON target.Id = source.Id
        WHEN NOT MATCHED THEN INSERT (Id, OriginalBookingId, Payload, ArchivedAt, ArchiveReason)
          VALUES (@id, @id, @payload, SYSUTCDATETIME(), N'Missed check-in window');
        UPDATE dbo.Bookings SET Status = N'NO_SHOW', VerificationTokenHash = NULL,
          VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL,
          UpdatedAt = SYSUTCDATETIME() WHERE Id = @id;
        UPDATE dbo.EmailQueue SET Status = N'cancelled', ProcessingStartedAt = NULL,
          UpdatedAt = SYSUTCDATETIME() WHERE BookingId = @id AND Status IN (N'queued', N'processing');`);
    await transaction.commit();
    return true;
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
}

module.exports = { archiveExpiredSqlBooking };

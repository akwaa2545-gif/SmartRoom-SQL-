const { CONFIRMATION, REMINDER, bookingNotificationEventId } = require("./teams-booking-notifications");

function createLocalBookingNotificationQueue({ sql, pool, send }) {
  async function finish(eventId, state, transaction, recipientEmail = null) {
    const connection = transaction ?? await pool.connect();
    const { recordset } = await connection.request()
      .input("eventId", sql.NVarChar(90), eventId)
      .input("state", sql.NVarChar(16), state)
      .input("recipientEmail", sql.NVarChar(254), recipientEmail)
      .query(`UPDATE dbo.BookingNotificationEvents SET Status = @state, CompletedAt = SYSUTCDATETIME(),
        RecipientEmail = @recipientEmail
        OUTPUT inserted.CompletedAt
        WHERE EventId = @eventId AND Status = N'processing';`);
    return recordset[0]?.CompletedAt;
  }

  async function completeReminder(eventId, recordOutcome, recipientEmail, error) {
    const transaction = new sql.Transaction(await pool.connect());
    await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    try {
      const completedAt = await finish(eventId, error ? "uncertain" : "accepted", transaction, recipientEmail);
      if (!completedAt) throw new Error("The local reminder claim expired before recording delivery.");
      await recordOutcome(transaction, error, completedAt);
      await transaction.commit();
      return completedAt;
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  }

  async function deliver(type, booking, eventId, language) {
    if (!booking) return finish(eventId, "cancelled");
    try {
      await send(type, booking, language);
    } catch (cause) {
      // A timed-out or interrupted request may already have reached the stub.
      await finish(eventId, "uncertain");
      throw cause;
    }
    await finish(eventId, "accepted", null, booking.email);
  }

  return {
    async processConfirmation(withEligibleBooking) {
      const transaction = new sql.Transaction(await pool.connect());
      await transaction.begin(sql.ISOLATION_LEVEL.REPEATABLE_READ);
      let event;
      try {
        const { recordset } = await transaction.request().query(`
          UPDATE dbo.BookingNotificationEvents SET Status = N'uncertain', CompletedAt = SYSUTCDATETIME()
          WHERE Status = N'processing' AND ClaimedAt < DATEADD(minute, -10, SYSUTCDATETIME());
          ;WITH nextEvent AS (
            SELECT TOP 1 * FROM dbo.BookingNotificationEvents WITH (UPDLOCK, READPAST, ROWLOCK)
            WHERE Status = N'queued' AND EventType = N'booking_confirmation' ORDER BY CreatedAt, EventId
          )
          UPDATE nextEvent SET Status = N'processing', ClaimedAt = SYSUTCDATETIME()
            OUTPUT inserted.EventId, inserted.BookingId, inserted.Language;`);
        event = recordset[0];
        await transaction.commit();
      } catch (cause) {
        await transaction.rollback().catch(() => undefined);
        throw cause;
      }
      if (event) {
        await withEligibleBooking(event.BookingId, booking =>
          deliver(CONFIRMATION, booking, event.EventId, event.Language));
      }
    },

    async deliverReminder(booking, recordOutcome) {
      const eventId = bookingNotificationEventId(REMINDER, booking.id, booking.reminderScheduleVersion);
      const connection = await pool.connect();
      // The caller holds the booking action lock. Claim the stable event in a
      // separate, committed statement before calling the stub.
      const { recordset: [event] } = await connection.request()
        .input("eventId", sql.NVarChar(90), eventId)
        .input("bookingId", sql.NVarChar(128), booking.id)
        .input("scheduleVersion", sql.NVarChar(16), booking.reminderScheduleVersion ?? null)
        .query(`IF NOT EXISTS (SELECT 1 FROM dbo.BookingNotificationEvents WHERE EventId = @eventId)
          BEGIN
            INSERT INTO dbo.BookingNotificationEvents (EventId, BookingId, EventType, Language, Status, ClaimedAt, ScheduleVersion)
              OUTPUT inserted.Status, inserted.Language, CONVERT(bit, 1) AS Claimed
              SELECT @eventId, @bookingId, N'booking_reminder', COALESCE((
                SELECT Language FROM dbo.BookingNotificationEvents
                WHERE BookingId = @bookingId AND EventType = N'booking_confirmation'
              ), N'en'), N'processing', SYSUTCDATETIME(), @scheduleVersion;
          END
          ELSE SELECT Status, CompletedAt, CONVERT(bit, 0) AS Claimed FROM dbo.BookingNotificationEvents WHERE EventId = @eventId;`);
      if (!event.Claimed) {
        if (event.Status === "accepted") return { replayed: true, completedAt: event.CompletedAt };
        throw new Error("The local reminder already has an unresolved delivery.");
      }
      try {
        await send(REMINDER, booking, event.Language);
      } catch (cause) {
        await completeReminder(eventId, recordOutcome, booking.email, cause);
        throw cause;
      }
      return { replayed: false, completedAt: await completeReminder(eventId, recordOutcome, booking.email) };
    },
  };
}

module.exports = { createLocalBookingNotificationQueue };

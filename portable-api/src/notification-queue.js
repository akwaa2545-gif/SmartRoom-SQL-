function createNotificationQueueClaims({ sql, pool }) {
  async function claim(work) {
    const transaction = new sql.Transaction(await pool.connect());
    // READPAST needs lock-based reads even after a pooled SERIALIZABLE operation
    // or when READ_COMMITTED_SNAPSHOT is enabled.
    await transaction.begin(sql.ISOLATION_LEVEL.REPEATABLE_READ);
    try {
      const result = await work(transaction);
      await transaction.commit();
      return result;
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  }

  return {
    claimDueVerificationEmails(limitValue = 20) {
      return claim(async transaction => {
        await transaction.request().query(`UPDATE dbo.EmailQueue
          SET Status = N'queued', ProcessingStartedAt = NULL, LastError = N'Email worker lease expired; delivery will be retried.', UpdatedAt = SYSUTCDATETIME()
          WHERE Status = N'processing' AND ProcessingStartedAt < DATEADD(minute, -10, SYSUTCDATETIME());`);
        const result = await transaction.request().input("limit", sql.Int, limitValue)
          .query(`;WITH due AS (
            SELECT TOP (@limit) * FROM dbo.EmailQueue WITH (UPDLOCK, READPAST, ROWLOCK)
            WHERE Status = N'queued' AND ScheduledAt <= SYSUTCDATETIME()
            ORDER BY ScheduledAt ASC
          )
          UPDATE due SET Status = N'processing', ProcessingStartedAt = SYSUTCDATETIME(), AttemptCount = AttemptCount + 1, UpdatedAt = SYSUTCDATETIME()
          OUTPUT inserted.BookingId, CONVERT(varchar(33), inserted.ProcessingStartedAt, 126) AS Lease;`);
        return result.recordset;
      });
    },

    claimBookingManagementNotification() {
      return claim(async transaction => {
        await transaction.request().query(`UPDATE dbo.BookingManagementActions SET NotificationState = N'uncertain', CompletedAt = SYSUTCDATETIME()
          WHERE NotificationState = N'processing' AND ClaimedAt < DATEADD(minute, -10, SYSUTCDATETIME());`);
        const { recordset } = await transaction.request().query(`;WITH nextEvent AS (
            SELECT TOP 1 * FROM dbo.BookingManagementActions WITH (UPDLOCK, READPAST, ROWLOCK)
            WHERE NotificationState = N'queued' ORDER BY CreatedAt, EventId
          )
          UPDATE nextEvent SET NotificationState = N'processing', ClaimedAt = SYSUTCDATETIME()
            OUTPUT inserted.BookingId, inserted.EventId, inserted.OriginalEndTime, inserted.ResultJson, inserted.NotificationPayload;`);
        return recordset[0];
      });
    },
  };
}

module.exports = { createNotificationQueueClaims };

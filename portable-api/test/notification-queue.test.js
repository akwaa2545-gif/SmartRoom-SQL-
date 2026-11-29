const test = require("node:test");
const assert = require("node:assert/strict");
const { createNotificationQueueClaims } = require("../src/notification-queue");

function fixture(recordset, { failClaim = false } = {}) {
  const calls = [];
  const connection = { isolation: "SERIALIZABLE" };
  const pool = { async connect() { return connection; } };
  const sql = {
    Int: "int",
    ISOLATION_LEVEL: { REPEATABLE_READ: "REPEATABLE READ" },
    Transaction: class {
      constructor(boundConnection) { assert.equal(boundConnection, connection); }
      async begin(isolation) { connection.isolation = isolation; calls.push("begin"); }
      request() {
        const parameters = {};
        return {
          input(name, _type, value) { parameters[name] = value; return this; },
          async query(statement) {
            assert.equal(connection.isolation, "REPEATABLE READ");
            calls.push({ statement, parameters });
            if (!statement.includes("READPAST")) return {};
            if (failClaim) throw new Error("claim failed");
            return { recordset };
          },
        };
      }
      async commit() { calls.push("commit"); }
      async rollback() { calls.push("rollback"); }
    },
  };
  return { ...createNotificationQueueClaims({ sql, pool }), calls };
}

test("reminder claims recover expired leases and increment attempts at an explicit compatible isolation level", async () => {
  const claim = { BookingId: "reminder-1", Lease: "2026-11-29T03:00:00.1234567" };
  const { claimDueVerificationEmails, calls } = fixture([claim]);
  assert.deepEqual(await claimDueVerificationEmails(3), [claim]);
  assert.equal(calls[0], "begin");
  assert.match(calls[1].statement, /UPDATE dbo\.EmailQueue[\s\S]*Status = N'queued'[\s\S]*DATEADD\(minute, -10/);
  assert.match(calls[2].statement, /UPDLOCK, READPAST, ROWLOCK[\s\S]*AttemptCount = AttemptCount \+ 1[\s\S]*OUTPUT inserted\.BookingId/);
  assert.deepEqual(calls[2].parameters, { limit: 3 });
  assert.equal(calls[3], "commit");
});

test("management notification claims keep expired deliveries uncertain and return the claimed event unchanged", async () => {
  const event = { BookingId: "booking-1", EventId: "event-1", NotificationPayload: "{}" };
  const { claimBookingManagementNotification, calls } = fixture([event]);
  assert.deepEqual(await claimBookingManagementNotification(), event);
  assert.equal(calls[0], "begin");
  assert.match(calls[1].statement, /NotificationState = N'uncertain'[\s\S]*DATEADD\(minute, -10/);
  assert.match(calls[2].statement, /UPDLOCK, READPAST, ROWLOCK[\s\S]*NotificationState = N'queued'[\s\S]*OUTPUT inserted\.BookingId, inserted\.EventId/);
  assert.equal(calls[3], "commit");
});

test("a failed claim rolls back expired-lease recovery on either queue", async () => {
  for (const name of ["claimDueVerificationEmails", "claimBookingManagementNotification"]) {
    const instance = fixture([], { failClaim: true });
    await assert.rejects(instance[name](), /claim failed/);
    assert.equal(instance.calls.at(-1), "rollback");
    assert.ok(!instance.calls.includes("commit"));
  }
});

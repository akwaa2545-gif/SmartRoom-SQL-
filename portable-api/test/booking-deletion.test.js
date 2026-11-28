const test = require("node:test");
const assert = require("node:assert/strict");
const { deleteSqlBooking } = require("../src/booking-deletion");

function fixture({ missing = false, fail = false } = {}) {
  const events = [];
  const sql = {
    NVarChar: length => length,
    MAX: -1,
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    Transaction: class {
      async begin() { events.push("begin"); }
      request() {
        const values = {};
        return {
          input(key, _, value) { values[key] = value; return this; },
          async query(statement) {
            if (statement.includes("SELECT TOP 1")) {
              assert.match(statement, /NOT EXISTS/);
              return { recordset: missing ? [] : [{ Status: "CONFIRMED" }] };
            }
            assert.match(statement, /INSERT INTO dbo\.MissedCheckInHistory/);
            assert.match(statement, /UPDATE dbo\.Bookings SET Status = N'NO_SHOW'/);
            assert.match(statement, /UPDATE dbo\.EmailQueue SET Status = N'cancelled'/);
            assert.doesNotMatch(statement, /DELETE FROM|dbo\.EmailAudit/);
            assert.equal(JSON.parse(values.payload).deletedBy, "local-test-admin");
            events.push("write");
            if (fail) throw new Error("SQL update failed");
            return { recordset: [{ CancelledCount: 1 }] };
          },
        };
      }
      async commit() { events.push("commit"); }
      async rollback() { events.push("rollback"); }
    },
  };
  return {
    run: () => deleteSqlBooking({ sql, pool: {}, lockBooking: async () => { events.push("lock"); } }, "fixture", "local-test-admin"),
    events,
  };
}

test("confirms deletion only after archiving and cancelling reminders in one transaction", async () => {
  const { run, events } = fixture();
  assert.deepEqual(await run(), { bookingId: "fixture", deleted: true, deletedQueuedVerificationEmail: true });
  assert.deepEqual(events, ["begin", "lock", "write", "commit"]);
});

test("returns a failure for a missing or already-deleted booking", async () => {
  const { run, events } = fixture({ missing: true });
  await assert.rejects(run(), { code: "booking-not-found" });
  assert.deepEqual(events, ["begin", "lock", "rollback"]);
});

test("does not acknowledge a deletion when a SQL write fails", async () => {
  const { run, events } = fixture({ fail: true });
  await assert.rejects(run(), /SQL update failed/);
  assert.deepEqual(events, ["begin", "lock", "write", "rollback"]);
});

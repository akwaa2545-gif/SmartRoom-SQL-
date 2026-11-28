const test = require("node:test");
const assert = require("node:assert/strict");
const { archiveExpiredSqlBooking } = require("../src/booking-archive");

function fixture({ booking, history = false, failWrite = false } = {}) {
  const events = [];
  const pool = {};
  const sql = {
    NVarChar: length => length,
    MAX: -1,
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    Transaction: class {
      async begin() { events.push("begin"); }
      request() {
        return {
          input() { return this; },
          async query(statement) {
            if (statement.includes("SELECT TOP 1 * FROM dbo.Bookings")) return { recordset: booking ? [booking] : [] };
            if (statement.includes("SELECT TOP 1 Id FROM dbo.MissedCheckInHistory")) return { recordset: history ? [{ Id: "booking-1" }] : [] };
            assert.match(statement, /MERGE dbo\.MissedCheckInHistory/);
            assert.match(statement, /UPDATE dbo\.Bookings[\s\S]*Status = N'NO_SHOW'/);
            assert.match(statement, /UPDATE dbo\.EmailQueue[\s\S]*Status = N'cancelled'/);
            assert.doesNotMatch(statement, /DELETE FROM dbo\.Bookings/);
            events.push("archive");
            if (failWrite) throw new Error("SQL write failed");
            return {};
          },
        };
      }
      async commit() { events.push("commit"); }
      async rollback() { events.push("rollback"); }
    },
  };
  const archive = () => archiveExpiredSqlBooking({
    sql,
    pool,
    lockBooking: async () => { events.push("lock"); },
    mapBooking: record => record,
  }, "booking-1");
  return { archive, events };
}

const expired = { status: "CONFIRMED", startTime: new Date(Date.now() - 30 * 60000) };

test("archives an expired booking and cancels the reminder atomically without DELETE", async () => {
  const { archive, events } = fixture({ booking: expired });
  assert.equal(await archive(), true);
  assert.deepEqual(events, ["begin", "lock", "archive", "commit"]);
});

test("declines a checked-in, early-released, verified or not-yet-expired booking", async () => {
  for (const booking of [
    { ...expired, actualStartTime: new Date() },
    { ...expired, actualEndTime: new Date() },
    { ...expired, status: "VERIFIED" },
    { ...expired, startTime: new Date() },
  ]) {
    const { archive, events } = fixture({ booking });
    assert.equal(await archive(), false);
    assert.deepEqual(events, ["begin", "lock", "commit"]);
  }
});

test("only acknowledges an absent or already closed booking when archive history exists", async () => {
  for (const booking of [undefined, { ...expired, status: "NO_SHOW" }]) {
    assert.equal(await fixture({ booking, history: true }).archive(), true);
    assert.equal(await fixture({ booking }).archive(), false);
  }
});

test("a failed archive write rolls back and does not acknowledge the booking", async () => {
  const { archive, events } = fixture({ booking: expired, failWrite: true });
  await assert.rejects(archive(), /SQL write failed/);
  assert.deepEqual(events, ["begin", "lock", "archive", "rollback"]);
});

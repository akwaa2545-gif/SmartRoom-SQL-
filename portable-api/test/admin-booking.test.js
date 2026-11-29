const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlAdminBookingService } = require("../src/admin-booking");

const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const start = new Date(`${date}T09:00:00+07:00`);
const end = new Date(`${date}T10:00:00+07:00`);

function fixture({ status = "PENDING", conflict = false, queueFails = false, startTime = start } = {}) {
  const events = [];
  const record = {
    Id: "booking-1", RoomId: "room-1", Title: "Original", Organizer: "Owner",
    Email: "owner@example.test", StartTime: startTime, EndTime: end, Status: status,
  };
  function request() {
    const fields = {};
    return {
      input(name, _type, value) {
        fields[name] = value;
        return this;
      },
      async query(command) {
        if (command.includes("sp_getapplock")) {
          events.push(fields.resource || fields.lockResource);
          return { recordset: [{ LockResult: 0 }] };
        }
        if (command.includes("FROM dbo.Rooms")) return { recordset: [{ Id: fields.roomId }] };
        if (command.includes("SELECT TOP 1 Id FROM dbo.Bookings")) {
          assert.equal(fields.excludeId, record.Id);
          return { recordset: conflict ? [{ Id: "other" }] : [] };
        }
        if (command.includes("UPDATE dbo.Bookings")) {
          events.push("write");
          return { recordset: [{ ...record, Status: fields.status, Title: fields.title }] };
        }
        if (command.includes("dbo.EmailQueue")) {
          events.push("queue");
          if (queueFails) throw new Error("Queue failed");
          return {};
        }
        return { recordset: [record] };
      },
    };
  }
  const pool = { async connect() { return this; }, request };
  const sql = {
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    NVarChar: length => length,
    DateTime2: "datetime2",
    Bit: "bit",
    Transaction: class {
      async begin() {}
      request = request;
      async commit() { events.push("commit"); }
      async rollback() { events.push("rollback"); }
    },
  };
  const mutate = createSqlAdminBookingService({
    sql, pool, yageoDomain: "yageo.com", lockBooking: async () => {},
  });
  return { mutate: (operation, fields = {}) => mutate(operation, { bookingId: record.Id, ...fields }), events };
}

test("approval checks conflicts and commits status and reminder together", async () => {
  const { mutate, events } = fixture();
  assert.equal((await mutate("approve")).Status, "CONFIRMED");
  assert.deepEqual(events.slice(-3), ["write", "queue", "commit"]);
});

test("approval accepts exact partial intervals and reports an overlap as a conflict", async () => {
  const startTime = new Date(+start + 30 * 60_000);
  assert.equal((await fixture({ startTime }).mutate("approve")).Status, "CONFIRMED");
  const { mutate, events } = fixture({ startTime, conflict: true });
  await assert.rejects(mutate("approve"), { status: 409, code: "booking-conflict" });
  assert.equal(events.at(-1), "rollback");
  assert.ok(!events.includes("queue"));
});

test("rejection releases a pending reservation and cancels its reminder", async () => {
  const { mutate, events } = fixture({ conflict: true });
  assert.equal((await mutate("reject")).Status, "REJECTED");
  assert.deepEqual(events.slice(-3), ["write", "queue", "commit"]);
});

test("approval and rejection refuse to change a booking that is no longer pending", async () => {
  for (const operation of ["approve", "reject"]) {
    const { mutate, events } = fixture({ status: "CONFIRMED" });
    await assert.rejects(mutate(operation), { code: "invalid-booking-transition" });
    assert.equal(events.at(-1), "rollback");
    assert.ok(!events.includes("write"));
  }
});

test("a conflicting room move rolls back without editing the booking", async () => {
  const { mutate, events } = fixture({ conflict: true });
  await assert.rejects(mutate("edit", { fields: { roomId: "room-2" } }), { code: "booking-conflict" });
  assert.deepEqual(events.slice(0, 2), ["SmartRoom.Booking.Room.room-1", "SmartRoom.Booking.Room.room-2"]);
  assert.equal(events.at(-1), "rollback");
  assert.ok(!events.includes("write"));
});

test("an edit keeps the current status and does not requeue an unchanged reminder", async () => {
  const { mutate, events } = fixture({ status: "VERIFIED" });
  const result = await mutate("edit", { fields: { title: "Updated", status: "CONFIRMED" } });
  assert.equal(result.Title, "Updated");
  assert.equal(result.Status, "VERIFIED");
  assert.deepEqual(events.slice(-2), ["write", "commit"]);
});

test("a failed reminder update rolls back approval", async () => {
  const { mutate, events } = fixture({ queueFails: true });
  await assert.rejects(mutate("approve"), /Queue failed/);
  assert.deepEqual(events.slice(-3), ["write", "queue", "rollback"]);
});

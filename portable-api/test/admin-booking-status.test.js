const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlAdminBookingStatusService } = require("../src/admin-booking-status");

const now = new Date("2026-11-30T02:00:00Z");
function row(Id, Status, RoomId = "room-a", StartTime = new Date("2026-11-30T03:10:00Z")) {
  return { Id, Status, RoomId, StartTime, EndTime: new Date(+StartTime + 25 * 60_000) };
}

function fixture(records, { movedId, failId } = {}) {
  let state = new Map(records.map(record => [record.Id, { ...record }]));
  const events = [];
  function request(transaction) {
    const inputs = {};
    return {
      input(name, _type, value) { inputs[name] = value; return this; },
      async query(statement) {
        if (!transaction) return { recordset: [...state.values()] };
        if (statement.includes("sp_getapplock")) {
          events.push(inputs.resource);
          return { recordset: [{ LockResult: 0 }] };
        }
        if (statement.includes("FROM dbo.Rooms"))
          return { recordset: [{ Id: inputs.roomId }] };
        if (statement.includes("AS ServerTime")) return { recordset: [{ ServerTime: now }] };
        if (statement.includes("SELECT TOP 1 Id FROM dbo.Bookings")) {
          events.push("check:" + inputs.excludeId);
          const occupied = [...transaction.rows.values()].filter(record =>
            record.Id !== inputs.excludeId && record.RoomId === inputs.roomId &&
            ["PENDING", "CONFIRMED", "VERIFIED"].includes(record.Status) &&
            record.StartTime < inputs.endTime && record.EndTime > inputs.startTime);
          return { recordset: occupied.slice(0, 1) };
        }
        if (statement.includes("UPDATE dbo.Bookings")) {
          const record = transaction.rows.get(inputs.bookingId);
          if (record.Id === failId) throw new Error("Write failed");
          record.Status = statement.match(/Status = N'([A-Z_]+)'/)[1];
          events.push("write:" + record.Id);
          return {};
        }
        assert.match(statement, /UPDLOCK, HOLDLOCK/);
        const record = transaction.rows.get(inputs.bookingId);
        return { recordset: [record.Id === movedId ? { ...record, RoomId: "room-moved" } : record] };
      },
    };
  }
  const pool = { async connect() { return this; }, request: () => request() };
  const sql = {
    NVarChar: Number, DateTime2: "date", Bit: "bit", MAX: -1, ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    Transaction: class {
      async begin(level) {
        assert.equal(level, "serializable");
        this.rows = new Map([...state].map(([id, record]) => [id, { ...record }]));
      }
      request() { return request(this); }
      async commit() { state = this.rows; events.push("commit"); }
      async rollback() { events.push("rollback"); }
    },
  };
  const update = createSqlAdminBookingStatusService({
    sql, pool, async lockBooking(_transaction, id) { events.push("booking:" + id); },
  });
  return { update, events, read: id => state.get(id) };
}

test("rejects both occupancy targets when a no-show slot has been rebooked", async () => {
  for (const targetStatus of ["CONFIRMED", "VERIFIED"]) {
    const { update, read, events } = fixture([row("original", "NO_SHOW"), row("new", "CONFIRMED")]);
    await assert.rejects(update({ targetStatus, bookingIds: ["original"] }), { status: 409, code: "booking-conflict" });
    assert.equal(read("original").Status, "NO_SHOW");
    assert.deepEqual(events, ["SmartRoom.Booking.Room.room-a", "booking:original", "check:original", "rollback"]);
  }
});

test("rejects rejected or ended bookings and requires pending bookings to be approved before verification", async () => {
  const records = [row("rejected", "REJECTED"), row("pending", "PENDING"), {
    ...row("released", "CONFIRMED"), ActualEndTime: now,
  }];
  for (const id of ["rejected", "pending", "released"]) {
    const { update, events } = fixture(records);
    await assert.rejects(update({ targetStatus: "VERIFIED", bookingIds: [id] }), { status: 409, code: "invalid-booking-transition" });
    assert.ok(!events.includes("write:" + id));
  }
});

test("bulk reactivation checks its own writes and rolls every change back on conflict", async () => {
  const { update, events, read } = fixture([row("first", "NO_SHOW"), row("second", "NO_SHOW")]);
  await assert.rejects(update({ targetStatus: "CONFIRMED", allBookings: true }), { status: 409, code: "booking-conflict" });
  assert.deepEqual(events.slice(-3), ["booking:second", "check:second", "rollback"]);
  assert.ok(events.includes("write:first"));
  assert.equal(read("first").Status, "NO_SHOW");
  assert.equal(read("second").Status, "NO_SHOW");
});

test("locks rooms in a stable order and allows an exact partial interval with an adjacent booking", async () => {
  const adjacent = row("adjacent", "CONFIRMED", "room-z", new Date("2026-11-30T03:35:00Z"));
  const { update, events, read } = fixture([row("later", "NO_SHOW", "room-z"), row("earlier", "NO_SHOW"), adjacent]);
  const result = await update({ targetStatus: "CONFIRMED", allBookings: true });
  assert.deepEqual(result, { updatedCount: 2, missingIds: [] });
  assert.deepEqual(events.slice(0, 2), ["SmartRoom.Booking.Room.room-a", "SmartRoom.Booking.Room.room-z"]);
  assert.equal(read("later").Status, "CONFIRMED");
  assert.equal(read("later").StartTime.toISOString(), "2026-11-30T03:10:00.000Z");
  assert.ok(!events.includes("write:adjacent"));
});

test("aborts on a concurrent room move or later write failure", async () => {
  const records = [row("first", "NO_SHOW"), row("second", "NO_SHOW", "room-z")];
  for (const options of [{ movedId: "second" }, { failId: "second" }]) {
    const { update, events, read } = fixture(records, options);
    await assert.rejects(update({ targetStatus: "CONFIRMED", bookingIds: ["first", "second"] }));
    assert.equal(events.at(-1), "rollback");
    assert.equal(read("first").Status, "NO_SHOW");
    assert.equal(read("second").Status, "NO_SHOW");
  }
});

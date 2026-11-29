const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlAdminBookingService } = require("../src/admin-booking");

const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const start = new Date(`${date}T09:00:00+07:00`);
const end = new Date(`${date}T10:00:00+07:00`);

function fixture({ status = "PENDING", conflict = false, queueFails = false, startTime = start,
  now = new Date(`${date}T08:00:00+07:00`), minimums, room = {} } = {}) {
  const events = [];
  const record = {
    Id: "booking-1", RoomId: "room-1", Title: "Original", Organizer: "Owner",
    Email: "owner@example.test", StartTime: startTime, EndTime: end, Status: status,
    BookingVersion: Buffer.from("0000000000000001", "hex"),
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
        if (command.includes("FROM dbo.Rooms")) return { recordset: [{ Id: fields.roomId, ...room }] };
        if (command.includes("AS ServerTime")) return { recordset: [{ ServerTime: now }] };
        if (command.includes("SELECT TOP 1 Id FROM dbo.Bookings")) {
          assert.equal(fields.excludeId, record.Id);
          return { recordset: conflict ? [{ Id: "other" }] : [] };
        }
        if (command.includes("UPDATE dbo.Bookings")) {
          events.push("write");
          return { recordset: [{ ...record, RoomId: fields.roomId, StartTime: fields.startTime, EndTime: fields.endTime,
            Status: fields.status, Title: fields.title, VerificationEmailScheduledAt: fields.scheduledAt,
            BookingVersion: Buffer.from("0000000000000002", "hex") }] };
        }
        if (command.includes("dbo.EmailQueue")) {
          events.push("queue");
          if (queueFails) throw new Error("Queue failed");
          return {};
        }
        if (command.includes("INSERT INTO dbo.BookingRescheduleHistory")) {
          assert.equal(fields.actor, "fixture-admin");
          assert.equal(fields.previousStart, record.StartTime);
          assert.equal(fields.previousEnd, record.EndTime);
          assert.equal(fields.previousVersion.toString("hex"), "0000000000000001");
          assert.equal(fields.bookingVersion.toString("hex"), "0000000000000002");
          events.push("reschedule-audit");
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
    Binary: length => length,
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
    sql, pool, yageoDomain: "yageo.com", minimums, lockBooking: async () => {},
  });
  return { mutate: (operation, fields = {}) => mutate(operation, { bookingId: record.Id, ...fields }, "fixture-admin"), events };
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

test("reschedules a future booking to exact minutes and atomically records its schedule and audit", async () => {
  const { mutate, events } = fixture({ status: "CONFIRMED" });
  const startTime = `${date}T09:10:00+07:00`;
  const endTime = `${date}T09:40:00+07:00`;
  const result = await mutate("edit", { fields: { startTime, endTime } });
  assert.equal(+result.StartTime, Date.parse(startTime));
  assert.equal(+result.EndTime, Date.parse(endTime));
  assert.equal(result.VerificationEmailScheduledAt.toISOString(), new Date(Date.parse(startTime) - 15 * 60_000).toISOString());
  assert.deepEqual(events.slice(-4), ["write", "queue", "reschedule-audit", "commit"]);
});

test("a reschedule inside the reminder window cancels the previous queue entry", async () => {
  const { mutate } = fixture({ status: "CONFIRMED", now: new Date(`${date}T08:59:00+07:00`) });
  const result = await mutate("edit", { fields: {
    startTime: `${date}T09:13:00+07:00`, endTime: `${date}T09:35:00+07:00`,
  } });
  assert.equal(result.VerificationEmailScheduledAt, null);
});

test("shared room and configurable duration rules apply to an Admin edit", async () => {
  const fields = { startTime: `${date}T09:10:00+07:00`, endTime: `${date}T09:40:00+07:00` };
  const longer = fixture({ minimums: { advanceMinutes: 35, bookNowMinutes: 5 } });
  await assert.rejects(longer.mutate("edit", { fields }), { status: 422, code: "insufficient-booking-duration" });
  const closed = fixture({ room: { IsClosed: true, ClosureStartTime: 9, ClosureEndTime: 11 } });
  await assert.rejects(closed.mutate("edit", { fields }), { status: 409, code: "booking-room-closed" });
  const { mutate } = fixture();
  await assert.rejects(mutate("edit", { fields, expectedBookingVersion: "0000000000000000" }), { status: 409, code: "stale-booking-version" });
  await assert.rejects(mutate("edit", { fields: { ...fields, endTime: `${date}T19:05:00+07:00` } }), { code: "outside-booking-hours" });
});

test("a reschedule that is too short fails the Advance Booking minimum and leaves reminders intact", async () => {
  const { mutate, events } = fixture({ status: "CONFIRMED" });
  await assert.rejects(mutate("edit", {
    fields: { startTime: `${date}T09:10:00+07:00`, endTime: `${date}T09:29:00+07:00` },
  }), { status: 422, code: "insufficient-booking-duration" });
  assert.equal(events.at(-1), "rollback");
  assert.ok(!events.includes("write"));
  assert.ok(!events.includes("queue"));
});

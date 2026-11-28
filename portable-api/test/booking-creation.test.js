const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlBookingService } = require("../src/booking-creation");

const DAY_MS = 24 * 60 * 60 * 1000;
const day = new Date(Date.now() + 7 * DAY_MS).toISOString().slice(0, 10);
const nextDay = new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);

function booking(id, start, end, fields = {}) {
  return {
    id,
    roomId: "room-1",
    title: "Meeting",
    organizer: "Organizer",
    email: "organizer@yageo.com",
    startTime: `${day}T${start}+07:00`,
    endTime: `${day}T${end}+07:00`,
    ...fields,
  };
}

function fixture({ conflictAt, queueFailureAt } = {}) {
  const events = [];
  const savedBookings = [];
  const savedEmails = [];
  const pool = { async connect() { return this; } };
  const sql = {
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    NVarChar: (length) => length,
    DateTime2: "datetime2",
    Transaction: class {
      constructor(connection) {
        assert.equal(connection, pool);
        this.bookings = [];
        this.emails = [];
      }
      async begin(isolation) {
        events.push(isolation);
      }
      request() {
        const transaction = this;
        const fields = {};
        return {
          input(name, _type, value) {
            fields[name] = value;
            return this;
          },
          async query(command) {
            if (command.includes("sp_getapplock")) {
              assert.match(command, /@LockOwner = N'Transaction'/);
              events.push(fields.resource);
              return { recordset: [{ LockResult: 0 }] };
            }
            if (command.includes("FROM dbo.Rooms")) {
              events.push("room");
              return { recordset: [{ Id: fields.roomId }] };
            }
            if (command.includes("FROM dbo.Bookings")) {
              events.push("check");
              const conflict = transaction.bookings.length === conflictAt;
              return { recordset: conflict ? [{ Id: "existing" }] : [] };
            }
            if (command.includes("INSERT INTO dbo.Bookings")) {
              events.push(`booking:${fields.id}`);
              transaction.bookings.push(fields);
              if (!command.includes("OUTPUT inserted.")) return {};
              return { recordset: [{
                id: fields.id,
                roomId: fields.roomId,
                title: fields.title,
                organizer: fields.organizer,
                department: fields.department,
                employeeId: fields.employeeId,
                deskNumber: fields.deskNumber,
                email: fields.email,
                emailDisplayName: fields.displayName,
                emailJobTitle: fields.jobTitle,
                emailDepartment: fields.emailDepartment,
                startTime: fields.startTime,
                endTime: fields.endTime,
                createdAt: new Date("2026-01-01T00:00:00Z"),
                bookingVersion: "0000000000000001",
                status: "CONFIRMED",
                verificationEmailStatus: "queued",
              }] };
            }
            assert.match(command, /INSERT INTO dbo\.EmailQueue/);
            events.push(`email:${fields.bookingId}`);
            if (fields.bookingId === queueFailureAt) throw new Error("Queue insert failed");
            transaction.emails.push(fields.bookingId);
            return {};
          },
        };
      }
      async commit() {
        events.push("commit");
        savedBookings.push(...this.bookings);
        savedEmails.push(...this.emails);
      }
      async rollback() {
        events.push("rollback");
        this.bookings.length = 0;
        this.emails.length = 0;
      }
    },
  };
  return {
    ...createSqlBookingService({ sql, pool, yageoDomain: "yageo.com" }),
    events,
    savedBookings,
    savedEmails,
  };
}

const first = booking("first", "08:00:00", "09:00:00");
const second = booking("second", "10:00:00", "11:00:00");

test("commits the booking and reminder rows for all ranges in one transaction", async () => {
  const { createBatch, events, savedBookings, savedEmails } = fixture();
  const { bookings } = await createBatch({ bookings: [second, first] }, "user-1");
  assert.deepEqual(bookings.map(({ id }) => id), ["second", "first"]);
  assert.deepEqual(savedBookings.map(({ createdByUid }) => createdByUid), ["user-1", "user-1"]);
  assert.deepEqual(savedEmails, ["second", "first"]);
  assert.deepEqual(events, [
    "serializable", "SmartRoom.Booking.Room.room-1", "room",
    "check", "booking:second", "email:second",
    "check", "booking:first", "email:first", "commit",
  ]);
});

test("rolls back the earlier range when a later range conflicts", async () => {
  const { createBatch, events, savedBookings, savedEmails } = fixture({ conflictAt: 1 });
  await assert.rejects(createBatch({ bookings: [first, second] }, "user-1"), {
    status: 409, code: "booking-conflict",
  });
  assert.ok(events.includes("email:first"));
  assert.equal(events.at(-1), "rollback");
  assert.deepEqual(savedBookings, []);
  assert.deepEqual(savedEmails, []);
});

test("rolls back both bookings if the second reminder fails to queue", async () => {
  const { createBatch, events, savedBookings, savedEmails } = fixture({ queueFailureAt: "second" });
  await assert.rejects(createBatch({ bookings: [first, second] }, "user-1"), /Queue insert failed/);
  assert.ok(events.includes("booking:second"));
  assert.equal(events.at(-1), "rollback");
  assert.deepEqual(savedBookings, []);
  assert.deepEqual(savedEmails, []);
});

test("validates every range before starting a transaction", async () => {
  const { createBatch, events } = fixture();
  for (const bookings of [
    [],
    Array(25).fill(first),
    [first, { ...second, roomId: "room-2" }],
    [first, { ...second, id: first.id }],
    [first, booking("overlap", "08:30:00", "09:30:00")],
    [first, booking("overnight", "22:00:00", "23:00:00", { endTime: `${nextDay}T00:01:00+07:00` })],
    [first, { ...second, email: "invalid" }],
  ]) {
    await assert.rejects(createBatch({ bookings }, "user-1"), { status: 400 });
  }
  assert.deepEqual(events, []);
});

test("accepts adjacent ranges and an exclusive end at Bangkok midnight", async () => {
  const { createBatch } = fixture();
  const evening = booking("evening", "22:00:00", "23:00:00");
  const last = booking("last", "23:00:00", "00:00:00", { endTime: `${nextDay}T00:00:00+07:00` });
  const { bookings } = await createBatch({ bookings: [evening, last] }, "user-1");
  assert.equal(bookings[0].endTime, bookings[1].startTime);
  assert.equal(bookings[1].endTime, `${day}T17:00:00.000Z`);
});

test("preserves the single booking response and reminder schedule", async () => {
  const { createSingle, savedBookings } = fixture();
  const result = await createSingle(first, "user-1");
  assert.equal(result.booking.id, first.id);
  assert.equal(result.booking.status, "CONFIRMED");
  assert.equal(result.booking.bookingVersion, "0000000000000001");
  assert.equal(result.booking.canCancel, true);
  assert.equal(result.booking.verificationEmailStatus, "queued");
  assert.equal(result.status, "queued");
  assert.equal(result.scheduledAt, savedBookings[0].scheduledAt.toISOString());
});

const employeeDetails = {
  organizer: "Sample Employee",
  department: "IT",
  employeeId: "TEST-01",
  deskNumber: "TEST-02",
  emailDisplayName: "Sample Directory Name",
  emailJobTitle: "Systems Analyst",
  emailDepartment: "Information Technology",
};

function assertEmployeeDetails(response, expected) {
  const details = Object.fromEntries(Object.keys(expected).map(key => [key, response[key]]));
  assert.deepEqual(details, expected);
  assert.equal(response.createdAt, "2026-01-01T00:00:00.000Z");
}

test("returns saved employee details immediately for a single booking", async () => {
  const { createSingle } = fixture();
  const { booking } = await createSingle({ ...first, ...employeeDetails, emailJobTitle: "  Systems Analyst  " }, "user-1");
  assertEmployeeDetails(booking, employeeDetails);
});

test("returns each range's saved employee details immediately for a batch", async () => {
  const { createBatch } = fixture();
  const otherDetails = { ...employeeDetails, emailJobTitle: "Test Coordinator", emailDepartment: "" };
  const { bookings } = await createBatch({
    bookings: [{ ...first, ...employeeDetails }, { ...second, ...otherDetails }],
  }, "user-1");
  assertEmployeeDetails(bookings[0], employeeDetails);
  assertEmployeeDetails(bookings[1], otherDetails);
});

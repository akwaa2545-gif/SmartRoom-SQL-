const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlBookingService } = require("../src/booking-creation");
const { bookingMinimums } = require("../src/booking-availability");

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

function fixture({ conflictAt, queueFailureAt, now = new Date(`${day}T07:00:00+07:00`), room = {}, occupied = [], minimums, prepareLocalNotifications } = {}) {
  const events = [];
  const savedBookings = [];
  const savedEmails = [];
  const savedConfirmations = [];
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
        this.confirmations = [];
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
              return { recordset: [{ Id: fields.roomId, ...room }] };
            }
            if (command.includes("FROM dbo.Bookings") && command.includes("SELECT StartTime, EndTime"))
              return { recordset: occupied };
            if (command.includes("AS ServerTime")) return { recordset: [{ ServerTime: now }] };
            if (command.includes("FROM dbo.Bookings") && !command.includes("INSERT INTO dbo.Bookings")) {
              assert.doesNotMatch(command, /DATEADD\(minute, 15/);
              events.push("check");
              const conflict = transaction.bookings.length === conflictAt || occupied.some(row =>
                +row.StartTime < +fields.endTime && +row.EndTime > +fields.startTime) ||
                transaction.bookings.some(row => +row.startTime < +fields.endTime && +row.endTime > +fields.startTime);
              return { recordset: conflict ? [{ Id: "existing" }] : [] };
            }
            if (command.includes("INSERT INTO dbo.Bookings")) {
              events.push(`booking:${fields.id}`);
              transaction.bookings.push(fields);
              assert.match(command, /BookingVersion AS bookingVersion/);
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
                bookingVersion: Buffer.from("0000000000000001", "hex"),
                status: "CONFIRMED",
                verificationEmailStatus: fields.emailStatus ?? "queued",
                verificationEmailScheduledAt: fields.scheduledAt,
              }] };
            }
            if (command.includes("INSERT INTO dbo.BookingNotificationEvents")) {
              events.push(`confirmation:${fields.bookingId}`);
              transaction.confirmations.push(fields);
              return {};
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
        savedConfirmations.push(...this.confirmations);
      }
      async rollback() {
        events.push("rollback");
        this.bookings.length = 0;
        this.emails.length = 0;
      }
    },
  };
  return {
    ...createSqlBookingService({ sql, pool, yageoDomain: "yageo.com", minimums, prepareLocalNotifications }),
    events,
    savedBookings,
    savedEmails,
    savedConfirmations,
  };
}

const first = booking("first", "08:00:00", "09:00:00");
const second = booking("second", "10:00:00", "11:00:00");

test("local confirmation events commit with each booking, including confirmation-only reservations", async () => {
  const { createBatch, savedConfirmations, savedEmails } = fixture({ prepareLocalNotifications: true });
  const near = booking("near", "07:10:00", "07:35:00", { notificationLanguage: "ja-JP" });
  await createBatch({ bookings: [near, second] }, "user-1");
  assert.deepEqual(savedConfirmations.map(({ bookingId, language }) => [bookingId, language]), [
    ["near", "ja-JP"], ["second", "en"],
  ]);
  assert.ok(savedConfirmations.every(({ eventId }) => /^booking_confirmation:[a-f0-9]{64}$/.test(eventId)));
  assert.equal(new Set(savedConfirmations.map(({ eventId }) => eventId)).size, 2);
  assert.deepEqual(savedEmails, ["second"]);
});

test("local confirmation events remain invisible when a later range rolls back", async () => {
  const { createBatch, savedConfirmations, events } = fixture({ prepareLocalNotifications: true, conflictAt: 1 });
  await assert.rejects(createBatch({ bookings: [first, second] }, "user-1"), { code: "booking-conflict" });
  assert.ok(events.includes("confirmation:first"));
  assert.deepEqual(savedConfirmations, []);
});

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

test("accepts adjacent ranges and an exclusive end at closing time", async () => {
  const { createBatch } = fixture();
  const evening = booking("evening", "17:00:00", "18:00:00");
  const last = booking("last", "18:00:00", "19:00:00");
  const { bookings } = await createBatch({ bookings: [evening, last] }, "user-1");
  assert.equal(bookings[0].endTime, bookings[1].startTime);
  assert.equal(bookings[1].endTime, `${day}T12:00:00.000Z`);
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
  assertEmployeeDetails(bookings[1], { ...otherDetails, emailDepartment: undefined });
});

test("Book Now uses the SQL clock and can span adjacent hours through minute 45", async () => {
  const now = new Date(`${day}T08:45:59+07:00`);
  const { createSingle, savedBookings, savedEmails } = fixture({ now });
  const result = await createSingle(booking("now", "08:00:00", "09:02:00", { mode: "book-now" }), "user-1");
  assert.equal(result.booking.startTime, now.toISOString());
  assert.equal(result.booking.notificationEligibility, "confirmation-only");
  assert.equal(result.status, "skipped");
  assert.equal(savedBookings.length, 1);
  assert.deepEqual(savedEmails, []);
});

test("rejects stale and insufficient ranges and preserves batch atomicity", async () => {
  const now = new Date(`${day}T08:42:01+07:00`);
  const { createSingle, createBatch, savedBookings } = fixture({ now });
  await assert.rejects(createSingle(booking("past", "08:00:00", "09:00:00"), "user-1"), { code: "stale-booking-time" });
  await assert.rejects(createSingle(booking("short", "08:00:00", "08:47:00", { mode: "book-now" }), "user-1"), { code: "insufficient-booking-duration" });
  await assert.rejects(createSingle(booking("stale", "08:00:00", "10:00:00", {
    mode: "book-now", latestStartTime: `${day}T08:42:01+07:00`,
  }), "user-1"), { code: "stale-booking-time" });
  await assert.rejects(createBatch({ bookings: [booking("short", "09:30:00", "09:49:59"), second] }, "user-1"), { code: "insufficient-booking-duration" });
  assert.deepEqual(savedBookings, []);
});

test("rejects starting in the current hour after minute 45 and offers the next hour", async () => {
  const { createSingle, listAvailability, savedBookings } = fixture({ now: new Date(`${day}T08:46:00+07:00`) });
  await assert.rejects(createSingle(booking("late", "08:00:00", "10:00:00", { mode: "book-now" }), "user-1"), { code: "stale-booking-time" });
  assert.deepEqual(savedBookings, []);
  const result = await listAvailability("room-1", day);
  assert.equal(result.freeIntervals[0].startTime, new Date(`${day}T09:00:00+07:00`).toISOString());
  assert.equal(result.bookNowCutoffMinute, 45);
});

test("rejects a second booking in the same hour even when exact times do not overlap", async () => {
  const { createSingle, savedBookings } = fixture({
    occupied: [{ StartTime: new Date(`${day}T08:00:00+07:00`), EndTime: new Date(`${day}T08:20:00+07:00`) }],
  });
  await assert.rejects(createSingle(booking("same-hour", "08:20:00", "09:00:00"), "user-1"), { code: "booking-conflict" });
  await createSingle(booking("next-hour", "09:00:00", "10:00:00"), "user-1");
  assert.equal(savedBookings.length, 1);
});

test("rolls back a batch with two ranges in the same hour", async () => {
  const { createBatch, savedBookings, savedEmails } = fixture();
  await assert.rejects(createBatch({ bookings: [
    booking("first-fragment", "08:00:00", "08:20:00"),
    booking("second-fragment", "08:30:00", "09:00:00"),
  ] }, "user-1"), { code: "booking-conflict" });
  assert.deepEqual(savedBookings, []);
  assert.deepEqual(savedEmails, []);
});

test("availability reserves full hours for committed bookings and subtracts room closures", async () => {
  const time = h => new Date(`${day}T${h}+07:00`);
  const { listAvailability } = fixture({
    now: time("08:30:00"),
    room: { IsClosed: true, ClosureStartTime: 11, ClosureEndTime: 12 },
    occupied: [{ StartTime: time("08:00:00"), EndTime: time("08:42:00") }, { StartTime: time("10:00:00"), EndTime: time("10:30:00") }],
    minimums: { advanceMinutes: 25, bookNowMinutes: 7 },
  });
  const result = await listAvailability("room-1", day);
  assert.deepEqual(result.minimums, { advanceMinutes: 25, bookNowMinutes: 7 });
  assert.equal(result.serverTime, time("08:30:00").toISOString());
  assert.deepEqual(result.freeIntervals, [["09:00:00","10:00:00"],["12:00:00","19:00:00"]].map(([start,end]) => ({
    startTime: time(start).toISOString(), endTime: time(end).toISOString(),
  })));
});

test("uses configured minimums and skips reminders at the exact 15-minute boundary", async () => {
  assert.deepEqual(bookingMinimums(), { advanceMinutes: 20, bookNowMinutes: 5 });
  const minimums = bookingMinimums({ BOOKING_MIN_ADVANCE_MINUTES: "25", BOOKING_MIN_BOOK_NOW_MINUTES: "7" });
  assert.deepEqual(minimums, { advanceMinutes: 25, bookNowMinutes: 7 });
  assert.throws(() => bookingMinimums({ BOOKING_MIN_BOOK_NOW_MINUTES: "0" }), /BOOKING_MIN_BOOK_NOW_MINUTES/);
  const now = new Date(`${day}T07:45:00+07:00`);
  const { createSingle, savedEmails } = fixture({ now, minimums });
  const result = await createSingle(booking("boundary", "08:00:00", "08:25:00"), "user-1");
  assert.equal(result.booking.notificationEligibility, "confirmation-only");
  assert.equal(result.scheduledAt, null);
  assert.deepEqual(savedEmails, []);
  await assert.rejects(createSingle(booking("short", "08:00:00", "08:24:00"), "user-1"), { code: "insufficient-booking-duration" });
});

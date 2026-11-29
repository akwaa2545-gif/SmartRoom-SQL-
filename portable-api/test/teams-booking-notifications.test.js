const test = require("node:test");
const assert = require("node:assert/strict");
const { CONFIRMATION, REMINDER, bookingNotificationEventId, buildTeamsBookingNotification,
  sendLocalTeamsPreview } = require("../src/teams-booking-notifications");
const { createLocalBookingNotificationQueue } = require("../src/local-booking-notification-queue");

const booking = {
  id: "synthetic-123", title: "Engineering <review>", roomName: "Meeting 1", roomType: "Meeting",
  email: "fixture@example.test",
  capacity: 8, startTime: "2026-11-29T03:12:30.500Z", endTime: "2026-11-29T03:35:00Z",
};

test("builds two distinct cards with exact Bangkok times for all five languages", () => {
  for (const language of ["en", "th", "ja-JP", "zh-TW", "zh-CN"]) {
    const confirmation = buildTeamsBookingNotification(CONFIRMATION, booking, language);
    const reminder = buildTeamsBookingNotification(REMINDER, booking, language);
    const card = JSON.parse(confirmation.teamsCard);
    assert.equal(card.lang, language);
    assert.notEqual(card.body[1].text, JSON.parse(reminder.teamsCard).body[1].text);
    assert.equal(confirmation.teams.durationMilliseconds, 1_349_500);
    assert.equal(confirmation.teams.durationMinutes, 1_349_500 / 60_000);
    assert.match(confirmation.teams.timeRange, /10:12:30[.,]500.*10:35/);
    assert.equal(confirmation.teams.startTime, booking.startTime);
    assert.equal(confirmation.teams.capacity, 8);
    assert.match(confirmation.message, /Engineering &lt;review&gt;/);
    assert.notEqual(confirmation.eventId, reminder.eventId);
    assert.equal(confirmation.eventId, buildTeamsBookingNotification(CONFIRMATION, booking, "en").eventId);
    for (const event of [confirmation, reminder]) {
      assert.equal(JSON.parse(event.teamsCard).actions, undefined);
      assert.deepEqual(event.cancellation, {
        enabled: false, title: event.cancellation.title, action: "cancel-booking",
        bookingId: booking.id, eventId: event.eventId,
      });
    }
  }
});

test("rescheduled reminders get a stable new event without changing the original confirmation ID", () => {
  const changed = { ...booking, reminderScheduleVersion: "000000000000002a" };
  const event = buildTeamsBookingNotification(REMINDER, changed, "en");
  assert.equal(event.eventId, bookingNotificationEventId(REMINDER, booking.id, changed.reminderScheduleVersion));
  assert.notEqual(event.eventId, buildTeamsBookingNotification(REMINDER, booking, "en").eventId);
  assert.equal(event.eventId, buildTeamsBookingNotification(REMINDER, changed, "th").eventId);
  assert.equal(buildTeamsBookingNotification(CONFIRMATION, changed, "en").eventId,
    buildTeamsBookingNotification(CONFIRMATION, booking, "en").eventId);
});

test("local preview transport sends only to the discard endpoint and disallows redirects", async t => {
  const payload = { eventId: "local-test" };
  const stub = t.mock.method(globalThis, "fetch", async () => new Response('{"simulated":true}'));
  await sendLocalTeamsPreview(payload);
  const [url, options] = stub.mock.calls[0].arguments;
  assert.equal(url, "http://127.0.0.1:8790/email");
  assert.equal(options.redirect, "error");
  assert.deepEqual(JSON.parse(options.body), payload);
});

function reminderFixture(send, initialEvent = {}) {
  let { status, completedAt } = initialEvent;
  let claimCount = 0;
  let transactionCount = 0;
  const audit = [];
  let recipientEmail;
  const pool = { async connect() { return this; }, request() {
    const inputs = {};
    return {
      input(name, _type, value) { inputs[name] = value; return this; },
      async query(command) {
        if (command.startsWith("IF NOT EXISTS")) {
          if (status) return { recordset: [{ Claimed: false, Status: status, CompletedAt: completedAt }] };
          status = "processing";
          claimCount += 1;
          return { recordset: [{ Claimed: true, Status: status, Language: "ja-JP" }] };
        }
        if (status !== "processing") return { recordset: [] };
        status = inputs.state;
        completedAt = new Date();
        recipientEmail = inputs.recipientEmail;
        return { recordset: [{ CompletedAt: completedAt }] };
      },
    };
  } };
  const service = createLocalBookingNotificationQueue({
    sql: { NVarChar: Number, ISOLATION_LEVEL: { READ_COMMITTED: "read-committed" }, Transaction: class {
      request() { return pool.request(); }
      async begin() { this.previous = { status, completedAt, recipientEmail }; }
      async commit() { audit.push(...(this.audit ?? [])); transactionCount += 1; }
      async rollback() { ({ status, completedAt, recipientEmail } = this.previous); }
    } },
    send, pool,
  });
  return { ...service, claimCount: () => claimCount, status: () => status, audit, transactionCount: () => transactionCount,
    recipientEmail: () => recipientEmail,
    recordOutcome(transaction, error, time) {
      transaction.audit = [{ status: error ? "failed" : "successful", message: error?.message, time }];
    },
  };
}

test("an accepted reminder is never sent a second time", async () => {
  const calls = [];
  const fixture = reminderFixture(async (...args) => { calls.push(args); });
  const sent = await fixture.deliverReminder(booking, fixture.recordOutcome);
  const replay = await fixture.deliverReminder(booking, fixture.recordOutcome);
  assert.equal(fixture.claimCount(), 1);
  assert.deepEqual(calls, [[REMINDER, booking, "ja-JP"]]);
  assert.equal(fixture.status(), "accepted");
  assert.equal(fixture.recipientEmail(), booking.email);
  assert.deepEqual(sent, { replayed: false, completedAt: fixture.audit[0]?.time });
  assert.deepEqual(replay, { replayed: true, completedAt: sent.completedAt });
  assert.deepEqual(fixture.audit.map(entry => entry.status), ["successful"]);
  assert.equal(fixture.transactionCount(), 1);
});

test("a reminder with uncertain delivery is held for review", async () => {
  const fixture = reminderFixture(async () => { throw new Error("Stub timed out"); });
  await assert.rejects(fixture.deliverReminder(booking, fixture.recordOutcome), /Stub timed out/);
  assert.equal(fixture.status(), "uncertain");
  await assert.rejects(fixture.deliverReminder(booking, fixture.recordOutcome), /unresolved delivery/);
  assert.equal(fixture.claimCount(), 1);
  assert.deepEqual(fixture.audit.map(({ status, message }) => [status, message]), [["failed", "Stub timed out"]]);
});

test("a reminder accepted before this change keeps its existing audit and is not sent", async () => {
  const completedAt = new Date("2026-11-29T02:57:30.500Z");
  const fixture = reminderFixture(async () => assert.fail("replay must not call transport"), {
    status: "accepted", completedAt,
  });
  assert.deepEqual(await fixture.deliverReminder(booking, fixture.recordOutcome), { replayed: true, completedAt });
  assert.deepEqual(fixture.audit, []);
  assert.equal(fixture.transactionCount(), 0);
});

test("a failed audit insert rolls back the delivery state without sending again", async () => {
  let sends = 0;
  const fixture = reminderFixture(async () => { sends += 1; });
  await assert.rejects(fixture.deliverReminder(booking, async () => { throw new Error("Audit unavailable"); }), /Audit unavailable/);
  assert.equal(fixture.status(), "processing");
  await assert.rejects(fixture.deliverReminder(booking, fixture.recordOutcome), /unresolved delivery/);
  assert.equal(sends, 1);
  assert.deepEqual(fixture.audit, []);
});

test("confirmation claim commits before delivery and the event cannot be claimed twice", async () => {
  const steps = [];
  let status = "queued";
  const service = createLocalBookingNotificationQueue({
    sql: {
      NVarChar: Number, ISOLATION_LEVEL: { REPEATABLE_READ: "repeatable-read" },
      Transaction: class {
        async begin(level) { assert.equal(level, "repeatable-read"); }
        request() { return { async query(command) {
          assert.match(command, /UPDLOCK, READPAST, ROWLOCK/);
          if (status !== "queued") return { recordset: [] };
          status = "processing";
          return { recordset: [{ BookingId: booking.id, EventId: "confirmation-fixture", Language: "th" }] };
        } }; }
        async commit() { steps.push("commit"); }
      },
    },
    pool: { async connect() { return this; }, request() {
      return {
        input(name, _type, value) {
          if (name === "state") status = value;
          return this;
        },
        async query() { return { recordset: [] }; },
      };
    } },
    async send(type, details, language) {
      assert.deepEqual([type, details, language], [CONFIRMATION, booking, "th"]);
      steps.push("send");
    },
  });
  const withBooking = async (id, deliver) => {
    assert.equal(id, booking.id);
    await deliver(booking);
  };
  await service.processConfirmation(withBooking);
  await service.processConfirmation(withBooking);
  assert.deepEqual(steps, ["commit", "send", "commit"]);
  assert.equal(status, "accepted");
});

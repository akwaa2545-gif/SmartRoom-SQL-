const test = require("node:test");
const assert = require("node:assert/strict");
const { CONFIRMATION, REMINDER, buildTeamsBookingNotification,
  sendLocalTeamsPreview } = require("../src/teams-booking-notifications");
const { createLocalBookingNotificationQueue } = require("../src/local-booking-notification-queue");

const booking = {
  id: "synthetic-123", title: "Engineering <review>", roomName: "Meeting 1", roomType: "Meeting",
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

test("local preview transport sends only to the discard endpoint and disallows redirects", async t => {
  const payload = { eventId: "local-test" };
  const stub = t.mock.method(globalThis, "fetch", async () => new Response('{"simulated":true}'));
  await sendLocalTeamsPreview(payload);
  const [url, options] = stub.mock.calls[0].arguments;
  assert.equal(url, "http://127.0.0.1:8790/email");
  assert.equal(options.redirect, "error");
  assert.deepEqual(JSON.parse(options.body), payload);
});

function reminderFixture(send) {
  let status;
  let claimCount = 0;
  const service = createLocalBookingNotificationQueue({
    sql: { NVarChar: Number }, send,
    pool: { async connect() { return this; }, request() {
      const inputs = {};
      return {
        input(name, _type, value) { inputs[name] = value; return this; },
        async query(command) {
          if (command.startsWith("IF NOT EXISTS")) {
            if (status) return { recordset: [{ Claimed: false, Status: status }] };
            status = "processing";
            claimCount += 1;
            return { recordset: [{ Claimed: true, Status: status, Language: "ja-JP" }] };
          }
          status = inputs.state;
          return {};
        },
      };
    } },
  });
  return { ...service, claimCount: () => claimCount, status: () => status };
}

test("an accepted reminder is never sent a second time", async () => {
  const calls = [];
  const fixture = reminderFixture(async (...args) => { calls.push(args); });
  await fixture.deliverReminder(booking);
  await fixture.deliverReminder(booking);
  assert.equal(fixture.claimCount(), 1);
  assert.deepEqual(calls, [[REMINDER, booking, "ja-JP"]]);
  assert.equal(fixture.status(), "accepted");
});

test("a reminder with uncertain delivery is held for review", async () => {
  const fixture = reminderFixture(async () => { throw new Error("Stub timed out"); });
  await assert.rejects(fixture.deliverReminder(booking), /Stub timed out/);
  assert.equal(fixture.status(), "uncertain");
  await assert.rejects(fixture.deliverReminder(booking), /unresolved delivery/);
  assert.equal(fixture.claimCount(), 1);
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
        async query() {},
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

const assert = require("node:assert/strict");
const test = require("node:test");
const { createHmac } = require("node:crypto");
const { createServer, request } = require("node:http");
const { createLocalTeamsCallback, createLocalTeamsCallbackFromEnvironment } = require("../src/local-teams-callback");

const secret = Buffer.alloc(32, 42);
const tenantId = "10000000-0000-4000-8000-000000000001";
const objectId = "20000000-0000-4000-8000-000000000001";
const otherId = "20000000-0000-4000-8000-000000000002";
const eventId = "booking_confirmation:" + "a".repeat(64);
const bookingId = "sample-booking";
const audience = "smartroom-local-teams-callback";

function fixture() {
  const clock = { now: Date.parse("2026-11-29T07:00:00Z") };
  const booking = { Id: bookingId, BookingVersion: Buffer.from("0000000000000001", "hex"),
    Email: "fixture@example.test", StartTime: new Date(clock.now + 600_000), Status: "CONFIRMED" };
  const sent = [];
  const lookup = async ({ eventId: requestedEvent, bookingId: requestedBooking, transaction }) => {
    if (transaction) sent.push("revalidated");
    return requestedEvent === eventId && requestedBooking === bookingId ? booking : null;
  };
  const processed = new Set();
  const callback = createLocalTeamsCallback({
    secret, now: () => clock.now, domain: "example.test", lookup,
    async manage(input, actor, options) {
      if (processed.has(input.requestId)) {
        assert.equal(options.rejectReplay, true);
        throw Object.assign(new Error("Repeated submission"), { code: "booking-action-already-submitted" });
      }
      await options.authorizeBooking({ label: "sql" }, booking);
      if (input.bookingVersion !== booking.BookingVersion.toString("hex"))
        throw Object.assign(new Error("Stale booking version"), { code: "stale-booking-version" });
      assert.equal(input.action, "cancel");
      processed.add(input.requestId);
      sent.push(actor);
      return { status: "REJECTED" };
    },
  });
  function assertion(overrides) {
    const claims = { iss: "smartroom-local-simulator", aud: audience, iat: clock.now, exp: clock.now + 30_000,
      responder: { tenantId, objectId }, step: "prepare", bookingId, eventId, ...overrides };
    const encoded = Buffer.from(JSON.stringify(claims)).toString("base64url");
    return encoded + "." + createHmac("sha256", secret).update("callback:" + encoded).digest("base64url");
  }
  const call = overrides => callback({ assertion: assertion(overrides) });
  return { clock, booking, callback, call, assertion, sent };
}

test("requires authentication and binds the notification to the saved organizer", async () => {
  const { callback, call, assertion, sent } = fixture();
  await assert.rejects(callback({ responder: { tenantId, objectId }, bookingId, eventId }), { code: "teams-callback-unauthenticated" });
  await assert.rejects(callback({ assertion: assertion() + "a" }), { code: "teams-callback-unauthenticated" });
  await assert.rejects(call({ responder: { tenantId, objectId: otherId }, email: "fixture@example.test" }), { code: "teams-callback-forbidden" });
  await assert.rejects(call({ responder: { tenantId: otherId, objectId } }), { code: "teams-callback-forbidden" });
  await assert.rejects(call({ bookingId: "forwarded-target" }), { code: "teams-callback-forbidden" });
  assert.deepEqual(sent, []);
});

test("requires explicit confirmation and rejects accepted request replays", async () => {
  const { callback, call, assertion, sent } = fixture();
  const { confirmation } = await call();
  assert.deepEqual(sent, []);
  await assert.rejects(call({ step: "confirm", confirmation }), { code: "teams-confirmation-required" });
  await assert.rejects(callback({ confirmed: true, assertion: assertion({ step: "confirm", confirmation }) }), { code: "teams-confirmation-required" });
  const [encoded] = confirmation.split(".");
  const forged = encoded + "." + createHmac("sha256", secret).update("confirmation:" + encoded).digest("base64url");
  await assert.rejects(call({ step: "confirm", confirmed: true, confirmation: forged }), { code: "teams-confirmation-required" });
  await assert.rejects(call({ step: "confirm", confirmed: true, confirmation, responder: { tenantId, objectId: otherId } }), { code: "teams-callback-forbidden" });
  const submit = () => call({ step: "confirm", confirmed: true, confirmation });
  assert.deepEqual(await submit(), { status: "REJECTED" });
  await assert.rejects(submit(), { code: "booking-action-already-submitted" });
  assert.deepEqual(sent, ["revalidated", "teams-local:" + tenantId + ":" + objectId]);
});

test("the route has no callback by default and rejects malformed local opt-in secrets", () => {
  assert.equal(createLocalTeamsCallbackFromEnvironment({}), null);
  assert.throws(() => createLocalTeamsCallbackFromEnvironment({ secret: "bad-key" }), /64 hex characters/);
});

test("simulates signed prepare and confirm over loopback HTTP", async t => {
  const { callback, assertion } = fixture();
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.url, "/api/local/teams/cancellation");
      assert.equal(req.socket.remoteAddress, "127.0.0.1");
      let body = "";
      for await (const chunk of req) body += chunk.toString();
      res.end(JSON.stringify(await callback(JSON.parse(body))));
    } catch (cause) {
      res.writeHead(cause.status || 500).end(JSON.stringify({ code: cause.code }));
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = payload => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, method: "POST",
      path: "/api/local/teams/cancellation", agent: false }, res => {
      let body = "";
      res.on("data", chunk => { body += chunk.toString(); });
      res.on("end", () => resolve([res.statusCode, JSON.parse(body)]));
    });
    req.on("error", reject);
    req.end(JSON.stringify(payload));
  });
  assert.equal((await post({ bookingId, eventId, responder: { tenantId, objectId } }))[0], 401);
  const [status, { confirmation }] = await post({ assertion: assertion() });
  assert.equal(status, 200);
  assert.deepEqual(await post({ assertion: assertion({ step: "confirm", confirmed: true, confirmation }) }), [200, { status: "REJECTED" }]);
});

test("blocks expired assertions, expired confirmations, stale versions and changed organizers", async () => {
  const stale = fixture();
  const { confirmation } = await stale.call();
  const confirm = () => stale.call({ step: "confirm", confirmed: true, confirmation });
  stale.booking.BookingVersion[7] += 1;
  await assert.rejects(confirm(), { code: "stale-booking-version" });
  stale.booking.Email = "replacement@example.test";
  await assert.rejects(confirm(), { code: "teams-callback-forbidden" });
  const expired = fixture();
  const prepared = await expired.call();
  const assertion = expired.assertion();
  expired.clock.now += 120_001;
  await assert.rejects(expired.callback({ assertion }), { code: "teams-callback-unauthenticated" });
  await assert.rejects(expired.call({ step: "confirm", confirmed: true, confirmation: prepared.confirmation }), { code: "teams-confirmation-expired" });
});

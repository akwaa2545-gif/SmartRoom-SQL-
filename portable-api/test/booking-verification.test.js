const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { hashToken } = require("../src/core");
const { verifySqlBookingToken } = require("../src/booking-verification");

const token = randomBytes(32).toString("base64url");
const hash = hashToken(token);

function fixture(overrides) {
  const events = [];
  const booking = overrides === null ? undefined : {
    title: "Synthetic booking", status: "CONFIRMED", startTime: new Date(),
    verificationTokenExpiresAt: new Date(Date.now() + 30 * 60000),
    verificationTokenHash: hash, ...overrides,
  };
  const sql = {
    NVarChar: length => length, Char: length => length,
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    Transaction: class {
      async begin() { events.push("begin"); }
      request() {
        const inputs = {};
        return {
          input(name, _type, value) { inputs[name] = value; return this; },
          async query(statement) {
            if (statement.includes("SELECT TOP 1")) {
              assert.match(statement, /NOT EXISTS/);
              assert.match(statement, /UPDLOCK, HOLDLOCK/);
              return { recordset: booking ? [booking] : [] };
            }
            assert.match(statement, /VerificationTokenUsedHash = @hash, VerificationTokenHash = NULL/);
            assert.equal(inputs.hash, hash);
            events.push("write");
            return {};
          },
        };
      }
      async commit() { events.push("commit"); }
      async rollback() { events.push("rollback"); }
    },
  };
  const verify = (value = token) =>
    verifySqlBookingToken({ sql, pool: {}, mapBooking: row => row }, { bookingId: "fixture", token: value });
  return { events, verify };
}

test("a missing or deleted SQL booking returns a not-found error", async () => {
  const { events, verify } = fixture(null);
  await assert.rejects(verify(), { status: 404, code: "booking-not-found" });
  assert.deepEqual(events, ["begin", "rollback"]);
});

test("mismatched, malformed and corrupt token hashes cannot write a booking", async () => {
  const normal = fixture();
  await assert.rejects(normal.verify("bad"), { status: 400, code: "invalid-verification-link" });
  assert.deepEqual(normal.events, []);
  await assert.rejects(normal.verify(randomBytes(32).toString("base64url")), { status: 403, code: "invalid-verification-token" });
  assert.deepEqual(normal.events, ["begin", "rollback"]);
  const corrupt = fixture({ verificationTokenHash: "x".repeat(64) });
  await assert.rejects(corrupt.verify(), { status: 403, code: "invalid-verification-token" });
});

test("SQL verification respects the saved token deadline, check-in window and closed statuses", async () => {
  for (const [overrides, code] of [
    [{ verificationTokenExpiresAt: new Date(Date.now() - 1000) }, "verification-token-expired"],
    [{ startTime: new Date(Date.now() + 30 * 60000) }, "check-in-not-available"],
    [{ startTime: new Date(Date.now() - 30 * 60000) }, "check-in-expired"],
    [{ status: "REJECTED" }, "booking-not-active"],
  ]) {
    const { events, verify } = fixture(overrides);
    await assert.rejects(verify(), { code });
    assert.deepEqual(events, ["begin", "rollback"]);
  }
});

test("verifies once and acknowledges the same used token without writing again", async () => {
  const fresh = fixture();
  assert.equal((await fresh.verify()).alreadyVerified, false);
  assert.deepEqual(fresh.events, ["begin", "write", "commit"]);
  const used = fixture({ status: "VERIFIED", verificationTokenHash: null, verificationTokenUsedHash: hash });
  assert.equal((await used.verify()).alreadyVerified, true);
  assert.deepEqual(used.events, ["begin", "commit"]);
  await assert.rejects(used.verify(randomBytes(32).toString("base64url")), { status: 403 });
});

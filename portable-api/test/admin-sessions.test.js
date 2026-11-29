const test = require("node:test");
const assert = require("node:assert/strict");
const { createSession } = require("../src/admin-auth");
const { createSqlAdminSessionService } = require("../src/admin-sessions");

const secret = "synthetic-session-signing-key";
const sid = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const version = "00000000-0000-4000-8000-000000000003";
const account = { Id: id, Username: "fixture-admin", Role: "SUPER_ADMIN", SessionVersion: version, IsActive: true };
const metadata = { ipAddress: "127.0.0.1", userAgent: "Fixture", deviceLabel: "Fixture" };
const claims = { username: account.Username, role: account.Role, sessionVersion: version, sid };
const expires = () => new Date(Date.now() + 60_000);
const sign = (override = {}, key = secret) => createSession({ ...claims, ...override }, key, +expires());

function fixture() {
  let live = { ...account };
  let row;
  let error;
  const events = [];
  const pool = {
    async connect() { return this; },
    request() {
      const input = {};
      return {
        input(name, _type, value) { input[name] = value; return this; },
        async query(statement) {
          events.push(statement);
          if (error) throw error;
          assert.match(statement, /a\.IsActive = 1/);
          assert.match(statement, /a\.SessionVersion = @sessionVersion/);
          assert.match(statement, /a\.Role = @role/);
          const eligible = live.IsActive && live.SessionVersion === input.sessionVersion && live.Role === input.role;
          if (statement.includes("INSERT INTO")) {
            if (!eligible || live.Id !== input.adminId) return { recordset: [] };
            row = { sid: input.sessionId, adminId: input.adminId, username: input.username,
              role: input.role, expiresAt: input.expiresAt, revoked: false };
            return { recordset: [{ SessionId: row.sid }] };
          }
          assert.match(statement, /a\.Id = s\.AdminId/);
          assert.match(statement, /s\.RevokedAt IS NULL/);
          assert.match(statement, /s\.ExpiresAt > SYSUTCDATETIME\(\)/);
          if (!eligible || row?.sid !== input.sessionId || row.adminId !== live.Id ||
              row.username !== input.username || row.role !== input.role || row.revoked || +row.expiresAt <= Date.now()) {
            return { recordset: [] };
          }
          if (statement.includes("SET RevokedAt")) row.revoked = true;
          return { recordset: [{ SessionId: row.sid }] };
        },
      };
    },
  };
  const make = (signingKey = secret) => createSqlAdminSessionService({
    sql: { UniqueIdentifier: "guid", NVarChar: Number, DateTime2: "date" },
    pool, secret: signingKey,
  });
  return {
    service: make(), make, events, row: () => row,
    changeSession: patch => Object.assign(row, patch),
    changeAccount: patch => Object.assign(live, patch),
    fail: () => { error = new Error("SQL unavailable"); },
  };
}

test("a valid signature requires an active SQL row until logout revokes it", async () => {
  const { service, row } = fixture();
  const token = sign();
  await assert.rejects(service.validate(token, metadata), { status: 401, code: "admin-session-required" });
  await service.persist(sid, account, metadata, expires());
  assert.equal((await service.validate(token, metadata)).role, "SUPER_ADMIN");
  await service.revoke(token);
  assert.equal(row().revoked, true);
  for (const attempt of [() => service.validate(token, metadata), () => service.revoke(token)]) {
    await assert.rejects(attempt(), { status: 401, code: "admin-session-required" });
  }
});

test("rejects expired rows, re-created accounts, old roles, deactivation and rotated versions", async () => {
  for (const changes of [
    { row: { expiresAt: new Date(0) } }, { account: { Id: sid } },
    { account: { Role: "APPROVER" } }, { account: { IsActive: false } },
    { account: { SessionVersion: id } }, { row: { role: "APPROVER" } },
  ]) {
    const { service, changeSession, changeAccount } = fixture();
    await service.persist(sid, account, metadata, expires());
    if (changes.row) changeSession(changes.row);
    if (changes.account) changeAccount(changes.account);
    await assert.rejects(service.validate(sign(), metadata), { status: 401, code: "admin-session-required" });
  }
});

test("rejects signed tokens without a valid session ID and fails closed without a signing secret", async () => {
  const { service, make, events } = fixture();
  await assert.rejects(service.validate(sign({ sid: undefined }), metadata), { status: 401 });
  await assert.rejects(service.validate(sign({ sid: "not-a-guid" }), metadata), { status: 401 });
  await assert.rejects(make("").validate(sign({}, ""), metadata), { status: 503 });
  assert.deepEqual(events, []);
});

test("validation, login persistence and revocation fail closed when SQL is unavailable", async () => {
  const { service, fail } = fixture();
  fail();
  const unavailable = { status: 503, code: "admin-session-unavailable" };
  await assert.rejects(service.persist(sid, account, metadata, expires()), unavailable);
  await assert.rejects(service.validate(sign(), metadata), unavailable);
  await assert.rejects(service.revoke(sign()), unavailable);
});

test("login cannot persist a session for an account changed after its password check", async () => {
  const { service, changeAccount, row } = fixture();
  changeAccount({ IsActive: false });
  await assert.rejects(service.persist(sid, account, metadata, expires()), { status: 401 });
  assert.equal(row(), undefined);
});

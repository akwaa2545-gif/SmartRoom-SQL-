const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlAdminUserService } = require("../src/admin-users");
const { verifyPassword } = require("../src/admin-auth");

const ownerId = "00000000-0000-0000-0000-000000000001";
const peerId = "00000000-0000-0000-0000-000000000002";
const owner = { username: "owner", role: "SUPER_ADMIN", sessionVersion: "owner-version" };
const password = "Synthetic12Fixture";
const newUser = { username: "fixture", role: "APPROVER", password };

function fixture(peerRole = "SUPER_ADMIN") {
  const users = [
    { Id: ownerId, Username: "owner", Role: "SUPER_ADMIN", SessionVersion: "owner-version", IsActive: true },
    { Id: peerId, Username: "peer", Role: peerRole, SessionVersion: "peer-version", IsActive: true },
  ];
  const events = [];
  function request() {
    const fields = {};
    return {
      input(name, _type, value) { fields[name] = value; return this; },
      async query(statement) {
        if (statement.includes("sp_getapplock")) {
          events.push("lock");
          return { recordset: [{ Result: 0 }] };
        }
        if (statement.includes("INSERT INTO")) {
          if (users.some(user => user.Username === fields.username)) {
            throw Object.assign(new Error(), { number: 2627 });
          }
          assert.ok(verifyPassword(password, fields.passwordHash));
          assert.notEqual(fields.passwordHash, password);
          const created = { Id: "created", Username: fields.username, Role: fields.role, PasswordHash: fields.passwordHash, IsActive: true };
          users.push(created);
          return { recordset: [created] };
        }
        if (statement.includes("UPDATE dbo.SmartRoomAdmins")) {
          assert.match(statement, /SessionVersion = NEWID\(\)/);
          const user = users.find(row => row.Id === fields.id);
          user.IsActive = false;
          user.SessionVersion = "rotated";
          return { rowsAffected: [1] };
        }
        return { recordset: users.filter(user => user.IsActive).map(user => ({ ...user, PasswordHash: "sensitive" })) };
      },
    };
  }
  const pool = { async connect() { return this; }, request };
  const sql = {
    NVarChar: length => length, UniqueIdentifier: "guid",
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    Transaction: class {
      async begin() { events.push("begin"); }
      request = request;
      async commit() { events.push("commit"); }
      async rollback() { events.push("rollback"); }
    },
  };
  return { service: createSqlAdminUserService({ sql, pool }), users, events };
}

test("all directory operations reject an Approver", async () => {
  const { service, events } = fixture();
  const approver = { ...owner, role: "APPROVER" };
  await assert.rejects(service.list(approver), { code: "admin-role-required" });
  await assert.rejects(service.create(approver, newUser), { code: "admin-role-required" });
  await assert.rejects(service.remove(approver, peerId), { code: "admin-role-required" });
  assert.deepEqual(events, []);
});

test("the account list and creation response omit password hashes and session versions", async () => {
  const { service } = fixture();
  assert.deepEqual((await service.list(owner))[0], { id: ownerId, username: "owner", role: "SUPER_ADMIN" });
  assert.deepEqual(await service.create(owner, newUser), { id: "created", username: "fixture", role: "APPROVER" });
  await assert.rejects(service.create(owner, newUser), { code: "admin-username-exists" });
  await assert.rejects(service.create(owner, { ...newUser, password: "short" }), { code: "invalid-admin-password" });
});

test("deactivating an account revokes its session version and removes it from the list", async () => {
  const { service, users, events } = fixture();
  await service.remove(owner, peerId);
  assert.equal(users[1].IsActive, false);
  assert.deepEqual(events, ["begin", "lock", "commit"]);
  assert.equal((await service.list(owner)).length, 1);
  const stalePeerSession = { username: "peer", role: "SUPER_ADMIN", sessionVersion: "peer-version" };
  await assert.rejects(service.remove(stalePeerSession, ownerId), { code: "admin-session-required" });
  assert.equal(users[0].IsActive, true);
});

test("the last Super Admin and the signed-in account are protected", async () => {
  const last = fixture("APPROVER");
  await assert.rejects(last.service.remove(owner, ownerId), { code: "last-super-admin" });
  assert.equal(last.events.at(-1), "rollback");
  const multiple = fixture();
  await assert.rejects(multiple.service.remove(owner, ownerId), { code: "cannot-delete-self" });
});

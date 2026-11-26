const assert = require("node:assert/strict");
const test = require("node:test");
const { createLocalConfig } = require("../src/local-config");

const password = "fixture-unique-password";

test("uses a dedicated local SQL login and fixed emulator and mail endpoints", () => {
  const environment = { SQL_SERVER: "external.invalid", SQL_PASSWORD: "another-password" };
  const config = createLocalConfig({ SQL_PASSWORD: password }, environment);
  assert.equal(config.listenHost, "127.0.0.1");
  assert.deepEqual(config.allowedOrigins, ["http://127.0.0.1:3000"]);
  assert.equal(config.sql.server, "127.0.0.1");
  assert.equal(config.sql.port, 14330);
  assert.equal(config.sql.database, "SmartRoomLocal");
  assert.equal(config.sql.user, "smartroom_local_dev");
  assert.equal(config.sql.password, password);
  assert.equal(config.firebaseProjectId, "demo-smartroom-local");
  assert.equal(environment.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:9099");
  assert.equal(environment.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8080");
  assert.equal(environment.GCLOUD_PROJECT, "demo-smartroom-local");
  assert.equal(config.emailFlowUrl, "http://127.0.0.1:8790/email");
  assert.equal(config.lookupFlowUrl, "http://127.0.0.1:8790/mailbox");
  assert.equal(config.flowRedirect, "error");
});

test("rejects an incomplete local credential or endpoint overrides in the local file", () => {
  assert.throws(() => createLocalConfig({}, {}), /SQL_PASSWORD/);
  assert.throws(() => createLocalConfig({ SQL_PASSWORD: password, SQL_SERVER: "external.invalid" }, {}), /SQL_SERVER/);
  assert.throws(() => createLocalConfig({ SQL_PASSWORD: password, POWER_AUTOMATE_VERIFICATION_FLOW_URL: "https://external.invalid" }, {}), /POWER_AUTOMATE/);
});

test("rejects inherited Firebase credentials, emulator conflicts and proxies before modifying the environment", () => {
  for (const key of ["GOOGLE_APPLICATION_CREDENTIALS", "FIREBASE_CONFIG", "FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "GCLOUD_PROJECT", "https_proxy"]) {
    const environment = { [key]: "external.invalid" };
    assert.throws(() => createLocalConfig({ SQL_PASSWORD: password }, environment), new RegExp(key, "i"));
    assert.deepEqual(environment, { [key]: "external.invalid" });
  }
});

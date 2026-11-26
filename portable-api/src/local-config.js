const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");

const firebaseProjectId = "demo-smartroom-local";
const emulatorEnvironment = Object.freeze({
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
  GCLOUD_PROJECT: firebaseProjectId,
  GOOGLE_CLOUD_PROJECT: firebaseProjectId,
});
const blockedEnvironment = new Set([
  "FIREBASE_CONFIG",
  "FIREBASE_DATABASE_ID",
  "FIREBASE_SERVICE_ACCOUNT_PATH",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CLOUD_UNIVERSE_DOMAIN",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "GRPC_PROXY",
  "NODE_USE_ENV_PROXY",
]);

function createLocalConfig(values, environment) {
  for (const key of Object.keys(values)) {
    if (key !== "SQL_PASSWORD") {
      throw new Error(`Local API configuration does not allow ${key} overrides.`);
    }
  }
  if (!values.SQL_PASSWORD || values.SQL_PASSWORD.trim().length < 12) {
    throw new Error("Set SQL_PASSWORD in portable-api/.env.local to a dedicated local password of at least 12 characters.");
  }

  for (const [key, value] of Object.entries(environment)) {
    if (!value) continue;
    const normalizedKey = key.toUpperCase();
    if (blockedEnvironment.has(normalizedKey) ||
        (Object.hasOwn(emulatorEnvironment, normalizedKey) && emulatorEnvironment[normalizedKey] !== value)) {
      throw new Error(`Local API startup blocked by incompatible ${key}.`);
    }
  }
  Object.assign(environment, emulatorEnvironment);

  const appBaseUrl = "http://127.0.0.1:3000";
  return Object.freeze({
    port: 8787,
    listenHost: "127.0.0.1",
    appBaseUrl,
    allowedOrigins: [appBaseUrl],
    yageoDomain: "yageo.com",
    allowAnonymousInternalAuth: true,
    trustProxy: false,
    adminSessionSecret: "",
    firebaseProjectId,
    emailFlowUrl: "http://127.0.0.1:8790/email",
    lookupFlowUrl: "http://127.0.0.1:8790/mailbox",
    flowRedirect: "error",
    sql: {
      server: "127.0.0.1",
      port: 14330,
      database: "SmartRoomLocal",
      user: "smartroom_local_dev",
      password: values.SQL_PASSWORD,
      options: { encrypt: true, trustServerCertificate: true },
    },
  });
}

function getLocalConfig() {
  const envPath = path.resolve(__dirname, "..", ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error("Create portable-api/.env.local and set SQL_PASSWORD to the dedicated local login password.");
  }
  return createLocalConfig(parseEnv(fs.readFileSync(envPath, "utf8")), process.env);
}

module.exports = { createLocalConfig, getLocalConfig };

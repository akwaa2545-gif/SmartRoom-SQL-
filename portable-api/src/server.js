const fs = require("node:fs");
const crypto = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const localMode = process.argv.includes("--local");
const localConfig = localMode ? require("./local-config").getLocalConfig() : null;
const admin = require("firebase-admin");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const sql = require("mssql");
const { getConfig } = require("./config");
const { createHealthResponse } = require("./health");
const {
  currentBangkokMonth,
  leaderboardEntries,
  monthlyMascotRewards,
  rankedLeaderboardRows,
  leaderboardScoresQuery,
} = require("./leaderboard");
const {
  ApiError,
  assertYageoEmail,
  assertBookingId,
  extractLookupUsers,
  normalizeUser,
  emailsForUser,
  toDate,
  getCheckInWindowState,
  createToken,
  hashToken,
} = require("./core");
const {
  verifyPassword,
  createSession,
  verifySession,
} = require("./admin-auth");
const {
  getAdminDeviceLabel,
  getClientIp,
} = require("./admin-activity");

const config = localConfig ?? getConfig();
if (localMode) {
  admin.initializeApp({ projectId: config.firebaseProjectId });
} else {
  const serviceAccount = JSON.parse(
    fs.readFileSync(config.serviceAccountPath, "utf8"),
  );
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const databaseId = localMode ? undefined : process.env.FIREBASE_DATABASE_ID;
const db = databaseId ? getFirestore(databaseId) : getFirestore();
const pool = new sql.ConnectionPool(config.sql);
const requestTimes = new Map();
const adminLoginTimes = new Map();
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ADMIN_SESSION_ACTIVE_WINDOW_MS = 5 * 60 * 1000;
const ADMIN_SESSION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const BANGKOK_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
let adminActivityWarningShown = false;
const MASCOT_IDS = new Set([
  "king-cat", "penguin", "bunny", "pig", "fox", "panda",
  "shiba", "hamster", "otter", "unicorn", "minion",
]);
const ANNOUNCEMENT_TARGET_PAGES = new Set([
  "all", "dashboard", "status", "timeline", "grid",
]);
const ANNOUNCEMENT_AUDIENCES = new Set(["all", "guests", "logged_in"]);
const ANNOUNCEMENT_CATEGORIES = new Set([
  "info", "alert", "warning", "success", "maintenance", "event",
]);

function currentBangkokDayStart(now = new Date()) {
  const bangkokNow = new Date(now.getTime() + BANGKOK_UTC_OFFSET_MS);
  return new Date(
    Date.UTC(
      bangkokNow.getUTCFullYear(),
      bangkokNow.getUTCMonth(),
      bangkokNow.getUTCDate(),
    ) - BANGKOK_UTC_OFFSET_MS,
  );
}

function json(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function error(response, value) {
  const known =
    value instanceof ApiError
      ? value
      : new ApiError(500, "internal", "The mail service failed.");
  if (!(value instanceof ApiError))
    console.error("portable-api error", {
      message: value?.message,
      stack: value?.stack,
    });
  json(response, known.status, {
    success: false,
    error: { code: known.code, message: known.message },
  });
}

function requireOrigin(request, response) {
  const origin = request.headers.origin;
  if (!origin) return true;
  if (!config.allowedOrigins.includes(origin)) {
    error(
      response,
      new ApiError(
        403,
        "origin-not-allowed",
        "This website is not allowed to use the mail service.",
      ),
    );
    return false;
  }
  response.setHeader("access-control-allow-origin", origin);
  response.setHeader("vary", "Origin");
  return true;
}

async function requireFirebaseUser(request) {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice("Bearer ".length)
    : "";
  if (!token)
    throw new ApiError(
      401,
      "authentication-required",
      "Sign in is required to use the mail service.",
    );
  try {
    const user = await admin.auth().verifyIdToken(token);
    if (
      user.firebase?.sign_in_provider === "anonymous" &&
      !config.allowAnonymousInternalAuth
    ) {
      throw new ApiError(
        403,
        "corporate-sign-in-required",
        "Sign in with an approved company account to use the mail service.",
      );
    }
    return user;
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    throw new ApiError(
      401,
      "invalid-authentication",
      "Your sign-in session is invalid. Please refresh and try again.",
    );
  }
}

function limit(request) {
  const key = `${request.socket.remoteAddress || "unknown"}:${new URL(request.url, "http://local").pathname}`;
  const cutoff = Date.now() - 60_000;
  const recent = (requestTimes.get(key) || []).filter((time) => time > cutoff);
  if (recent.length >= 40)
    throw new ApiError(
      429,
      "rate-limited",
      "Too many requests. Please try again shortly.",
    );
  recent.push(Date.now());
  requestTimes.set(key, recent);
}

async function body(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
    if (Buffer.concat(chunks).length > 64 * 1024)
      throw new ApiError(413, "payload-too-large", "Request is too large.");
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "invalid-json", "Request body must be valid JSON.");
  }
}

async function callFlow(flowUrl, payload, label) {
  let response;
  try {
    response = await fetch(flowUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
      redirect: config.flowRedirect,
    });
  } catch (cause) {
    throw new ApiError(
      503,
      `${label}-unavailable`,
      "The Power Automate flow could not be reached.",
    );
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) {
    console.error("Power Automate flow rejected request", {
      label,
      status: response.status,
    });
    throw new ApiError(
      503,
      `${label}-rejected`,
      "The Power Automate flow did not accept the request.",
    );
  }
  return text;
}

async function searchMailboxes(query) {
  if (
    typeof query !== "string" ||
    query.trim().length < 1 ||
    query.trim().length > 254
  ) {
    throw new ApiError(
      400,
      "invalid-query",
      "query must be between 1 and 254 characters.",
    );
  }
  const users = extractLookupUsers(
    await callFlow(
      config.lookupFlowUrl,
      { query: query.trim() },
      "mailbox-lookup",
    ),
  );
  const seen = new Set();
  return users
    .map(normalizeUser)
    .filter((user) => {
      const key = user.mail || user.userPrincipalName;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
}

async function lookupMailbox(email) {
  const normalizedEmail = assertYageoEmail(email, config.yageoDomain);
  const users = await searchMailboxes(normalizedEmail);
  const user = users.find((candidate) =>
    emailsForUser(candidate).includes(normalizedEmail),
  );
  if (!user)
    throw new ApiError(
      404,
      "mailbox-not-found",
      "No active YAGEO mailbox matched this email address.",
    );
  return { exists: true, email: normalizedEmail, user };
}

async function getAdminAccount(username) {
  if (!config.adminSessionSecret) {
    throw new ApiError(
      503,
      "admin-auth-not-configured",
      "Admin tools have not been configured on this PC.",
    );
  }
  try {
    const connection = await pool.connect();
    const result = await connection
      .request()
      .input("username", sql.NVarChar(128), username)
      .query(
        "SELECT TOP 1 Id, Username, DisplayName, Role, PasswordHash, CONVERT(nvarchar(36), SessionVersion) AS SessionVersion FROM dbo.SmartRoomAdmins WHERE Username = @username AND IsActive = 1;",
      );
    return result.recordset[0] || null;
  } catch {
    throw new ApiError(
      503,
      "admin-auth-not-configured",
      "Admin tools configuration is invalid.",
    );
  }
}

function getAdminSessionRequestMetadata(request) {
  const rawUserAgent = request?.headers?.["user-agent"];
  const userAgent = Array.isArray(rawUserAgent)
    ? rawUserAgent[0]
    : rawUserAgent;
  const safeUserAgent = typeof userAgent === "string"
    ? userAgent.slice(0, 512)
    : "";

  return {
    ipAddress: getClientIp(request, config.trustProxy),
    userAgent: safeUserAgent,
    deviceLabel: getAdminDeviceLabel(safeUserAgent),
  };
}

function reportAdminActivityError(cause) {
  if (adminActivityWarningShown) return;
  adminActivityWarningShown = true;
  console.error("admin session activity is unavailable", {
    message: cause?.message,
  });
}

async function createAdminSessionActivity(sessionId, account, request, expiresAt) {
  if (!sessionId || !account?.Id) return;
  try {
    const metadata = getAdminSessionRequestMetadata(request);
    const connection = await pool.connect();
    await connection
      .request()
      .input("sessionId", sql.UniqueIdentifier, sessionId)
      .input("adminId", sql.UniqueIdentifier, account.Id)
      .input("username", sql.NVarChar(128), account.Username)
      .input("role", sql.NVarChar(20), account.Role)
      .input("ipAddress", sql.NVarChar(64), metadata.ipAddress)
      .input("userAgent", sql.NVarChar(512), metadata.userAgent)
      .input("deviceLabel", sql.NVarChar(120), metadata.deviceLabel)
      .input("expiresAt", sql.DateTime2, expiresAt)
      .input(
        "retentionCutoff",
        sql.DateTime2,
        new Date(Date.now() - ADMIN_SESSION_RETENTION_MS),
      )
      .query(`INSERT INTO dbo.SmartRoomAdminSessions
          (SessionId, AdminId, Username, Role, IpAddress, UserAgent, DeviceLabel, ExpiresAt)
        VALUES
          (@sessionId, @adminId, @username, @role, @ipAddress, @userAgent, @deviceLabel, @expiresAt);
        DELETE FROM dbo.SmartRoomAdminSessions
        WHERE ExpiresAt < @retentionCutoff
          OR RevokedAt < @retentionCutoff;`);
  } catch (cause) {
    // The activity table is an observability feature. A missing migration must
    // not prevent a valid administrator from signing in.
    reportAdminActivityError(cause);
  }
}

async function touchAdminSession(session, request) {
  if (!session?.sid) return;
  try {
    const metadata = getAdminSessionRequestMetadata(request);
    const connection = await pool.connect();
    await connection
      .request()
      .input("sessionId", sql.UniqueIdentifier, session.sid)
      .input("username", sql.NVarChar(128), session.username)
      .input("ipAddress", sql.NVarChar(64), metadata.ipAddress)
      .input("userAgent", sql.NVarChar(512), metadata.userAgent)
      .input("deviceLabel", sql.NVarChar(120), metadata.deviceLabel)
      .query(`UPDATE dbo.SmartRoomAdminSessions
        SET LastSeenAt = SYSUTCDATETIME(),
            IpAddress = @ipAddress,
            UserAgent = @userAgent,
            DeviceLabel = @deviceLabel
        WHERE SessionId = @sessionId
          AND Username = @username
          AND RevokedAt IS NULL
          AND ExpiresAt > SYSUTCDATETIME();`);
  } catch (cause) {
    reportAdminActivityError(cause);
  }
}

async function revokeAdminSession(session) {
  if (!session?.sid) return;
  try {
    const connection = await pool.connect();
    await connection
      .request()
      .input("sessionId", sql.UniqueIdentifier, session.sid)
      .query(`UPDATE dbo.SmartRoomAdminSessions
        SET RevokedAt = SYSUTCDATETIME()
        WHERE SessionId = @sessionId AND RevokedAt IS NULL;`);
  } catch (cause) {
    reportAdminActivityError(cause);
  }
}

async function listAdminSessions(session) {
  if (session.role !== "SUPER_ADMIN")
    throw new ApiError(
      403,
      "admin-role-required",
      "Only super admins can view admin activity.",
    );

  try {
    const connection = await pool.connect();
    const activeSince = new Date(Date.now() - ADMIN_SESSION_ACTIVE_WINDOW_MS);
    const result = await connection
      .request()
      .input("activeSince", sql.DateTime2, activeSince)
      .query(`SELECT
          CONVERT(nvarchar(36), SessionId) AS SessionId,
          Username,
          Role,
          IpAddress,
          DeviceLabel,
          CreatedAt,
          LastSeenAt,
          ExpiresAt
        FROM dbo.SmartRoomAdminSessions
        WHERE RevokedAt IS NULL
          AND ExpiresAt > SYSUTCDATETIME()
          AND LastSeenAt >= @activeSince
        ORDER BY LastSeenAt DESC, Username ASC;`);
    const summaryResult = await connection.request()
      .input("activeSince", sql.DateTime2, activeSince)
      .query(`SELECT
          (SELECT COUNT(*) FROM dbo.SmartRoomAdmins WHERE IsActive = 1) AS TotalAdminAccounts,
          COUNT(DISTINCT Username) AS ActiveAdminCount,
          COUNT(*) AS ActiveSessionCount,
          COUNT(DISTINCT CASE
            WHEN IpAddress IS NOT NULL AND IpAddress <> N'' AND IpAddress <> N'unknown'
            THEN IpAddress END) AS UniqueIpCount
        FROM dbo.SmartRoomAdminSessions
        WHERE RevokedAt IS NULL
          AND ExpiresAt > SYSUTCDATETIME()
          AND LastSeenAt >= @activeSince;`);
    const summary = summaryResult.recordset[0] || {};

    return {
      sessions: result.recordset.map((record) => ({
        id: String(record.SessionId || ""),
        username: String(record.Username || ""),
        role: record.Role,
        ipAddress: record.IpAddress || "unknown",
        deviceLabel: record.DeviceLabel || "Unknown device",
        createdAt: toIsoDate(record.CreatedAt),
        lastSeenAt: toIsoDate(record.LastSeenAt),
        expiresAt: toIsoDate(record.ExpiresAt),
        isCurrent: Boolean(session.sid && record.SessionId === session.sid),
      })),
      summary: {
        totalAdminAccounts: Number(summary.TotalAdminAccounts || 0),
        activeAdminCount: Number(summary.ActiveAdminCount || 0),
        activeSessionCount: Number(summary.ActiveSessionCount || 0),
        uniqueIpCount: Number(summary.UniqueIpCount || 0),
        activeWindowMinutes: ADMIN_SESSION_ACTIVE_WINDOW_MS / 60_000,
      },
    };
  } catch (cause) {
    throw new ApiError(
      503,
      "admin-activity-not-configured",
      "Admin activity tracking is not configured. Run sql/010_admin_sessions.sql first.",
    );
  }
}

function limitAdminLogin(request, username) {
  const key = `${request.socket.remoteAddress || "unknown"}:${username}`;
  const cutoff = Date.now() - 15 * 60 * 1000;
  const recent = (adminLoginTimes.get(key) || []).filter(
    (time) => time > cutoff,
  );
  if (recent.length >= 5)
    throw new ApiError(
      429,
      "admin-login-rate-limited",
      "Too many login attempts. Please wait 15 minutes.",
    );
  recent.push(Date.now());
  adminLoginTimes.set(key, recent);
}

async function loginAdmin(request, input) {
  const username =
    typeof input.username === "string" ? input.username.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (
    !/^[A-Za-z0-9_.-]{1,128}$/.test(username) ||
    !password ||
    password.length > 256
  ) {
    throw new ApiError(
      401,
      "invalid-admin-login",
      "Invalid username or password.",
    );
  }
  limitAdminLogin(request, username);
  const account = await getAdminAccount(username);
  if (
    !account ||
    !["SUPER_ADMIN", "APPROVER"].includes(account.Role) ||
    !verifyPassword(password, account.PasswordHash)
  )
    throw new ApiError(
      401,
      "invalid-admin-login",
      "Invalid username or password.",
    );
  const sessionVersion =
    typeof account.SessionVersion === "string" ? account.SessionVersion : "";
  if (!sessionVersion)
    throw new ApiError(
      503,
      "admin-auth-not-configured",
      "Admin credentials need to be initialized again on this PC.",
    );
  const user = {
    id: account.Id || username,
    username,
    role: account.Role,
    name: account.DisplayName || username,
  };
  const sessionId = crypto.randomUUID();
  const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
  const token = createSession(
    { ...user, sessionVersion, sid: sessionId },
    config.adminSessionSecret,
    expiresAt,
  );
  await createAdminSessionActivity(
    sessionId,
    account,
    request,
    new Date(expiresAt),
  );
  return {
    user,
    token,
  };
}

async function requireAdminSession(request) {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const session = verifySession(token, config.adminSessionSecret);
  if (!session)
    throw new ApiError(
      401,
      "admin-session-required",
      "Please sign in to Admin again.",
    );
  const account = await getAdminAccount(session.username);
  if (
    !account ||
    account.Role !== session.role ||
    account.SessionVersion !== session.sessionVersion
  )
    throw new ApiError(
      401,
      "admin-session-required",
      "Please sign in to Admin again.",
    );
  await touchAdminSession(session, request);
  return session;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function requiredText(value, name, maxLength) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > maxLength)
    throw new ApiError(400, `invalid-${name}`, `${name} is invalid.`);
  return text;
}

function optionalText(value, name, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string")
    throw new ApiError(400, `invalid-${name}`, `${name} is invalid.`);
  const text = value.trim();
  if (text.length > maxLength)
    throw new ApiError(400, `invalid-${name}`, `${name} is invalid.`);
  return text;
}

function parseBookingTime(value, name) {
  if (typeof value !== "string" || value.length > 64) {
    throw new ApiError(
      400,
      "invalid-booking-time",
      `${name} must be a valid ISO date-time.`,
    );
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    throw new ApiError(
      400,
      "invalid-booking-time",
      `${name} must be a valid ISO date-time.`,
    );
  return date;
}

function sqlBookingFromRecord(record) {
  if (!record) return null;
  return {
    id: record.Id,
    roomId: record.RoomId,
    roomName: record.RoomName,
    title: record.Title,
    organizer: record.Organizer,
    department: record.Department,
    employeeId: record.EmployeeId,
    deskNumber: record.DeskNumber,
    email: record.Email,
    startTime: record.StartTime,
    endTime: record.EndTime,
    status: record.Status,
    verificationEmailStatus: record.VerificationEmailStatus,
    verificationEmailSentAt: record.VerificationEmailSentAt,
    createdByUid: record.CreatedByUid,
    verificationEmailScheduledAt: record.VerificationEmailScheduledAt,
    verificationWindowOpenedAt: record.VerificationWindowOpenedAt,
    verificationWindowClosedAt: record.VerificationWindowClosedAt,
    verificationTokenHash: record.VerificationTokenHash,
    verificationTokenUsedHash: record.VerificationTokenUsedHash,
    verificationTokenExpiresAt: record.VerificationTokenExpiresAt,
    actualStartTime: record.ActualStartTime,
  };
}

function toIsoDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toDateOnly(value) {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function parseDateFilter(value, name) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(
      400,
      `invalid-${name}`,
      `${name} must be a valid ISO date or date-time.`,
    );
  }
  return date;
}

function sqlBookingAvailabilityForClient(record) {
  return {
    id: record.Id,
    roomId: record.RoomId,
    title: record.Title,
    organizer: record.Organizer,
    department: record.Department,
    employeeId: record.EmployeeId || undefined,
    deskNumber: record.DeskNumber || undefined,
    email: record.Email || undefined,
    emailDisplayName: record.EmailDisplayName || undefined,
    emailJobTitle: record.EmailJobTitle || undefined,
    emailDepartment: record.EmailDepartment || undefined,
    startTime: toIsoDate(record.StartTime),
    endTime: toIsoDate(record.EndTime),
    status: record.Status,
    actualStartTime: toIsoDate(record.ActualStartTime),
    actualEndTime: toIsoDate(record.ActualEndTime),
    verifiedAt: toIsoDate(record.VerifiedAt),
    verificationEmailStatus: record.VerificationEmailStatus || undefined,
    createdAt: toIsoDate(record.CreatedAt),
    verificationEmailScheduledAt: toIsoDate(
      record.VerificationEmailScheduledAt,
    ),
    verificationWindowOpenedAt: toIsoDate(record.VerificationWindowOpenedAt),
    verificationWindowClosedAt: toIsoDate(record.VerificationWindowClosedAt),
    canCancel: Boolean(record.CanCancel),
  };
}

async function listSqlRooms() {
  const connection = await pool.connect();
  const result = await connection.request()
    .query(`SELECT r.Id, r.Name, r.RoomType, r.Capacity, r.ImageUrl,
      r.IsClosed, r.ClosureReason, r.ClosureStartDate, r.ClosureEndDate, r.ClosureStartTime, r.ClosureEndTime,
      a.Amenity
    FROM dbo.Rooms AS r
    LEFT JOIN dbo.RoomAmenities AS a ON a.RoomId = r.Id
    ORDER BY r.Name ASC, a.Amenity ASC;`);
  const rooms = new Map();
  for (const record of result.recordset) {
    let room = rooms.get(record.Id);
    if (!room) {
      room = {
        id: record.Id,
        name: record.Name,
        type: record.RoomType,
        capacity: record.Capacity,
        imageUrl: record.ImageUrl || "",
        isClosed: Boolean(record.IsClosed),
        closureReason: record.ClosureReason || undefined,
        closureStartDate: toDateOnly(record.ClosureStartDate) || undefined,
        closureEndDate: toDateOnly(record.ClosureEndDate) || undefined,
        closureStartTime: record.ClosureStartTime ?? undefined,
        closureEndTime: record.ClosureEndTime ?? undefined,
        amenities: [],
      };
      rooms.set(record.Id, room);
    }
    if (record.Amenity) room.amenities.push(record.Amenity);
  }
  return [...rooms.values()];
}

async function listSqlBookings(from, end, requesterUid) {
  const connection = await pool.connect();
  const query = `SELECT Id, RoomId, Title, Organizer, Department, EmployeeId, DeskNumber, Email, EmailDisplayName, EmailJobTitle, EmailDepartment, CreatedByUid, CreatedAt, StartTime, EndTime, Status, ActualStartTime, ActualEndTime, VerifiedAt,
      VerificationEmailStatus, VerificationEmailScheduledAt,
      VerificationWindowOpenedAt, VerificationWindowClosedAt,
      CASE WHEN CreatedByUid = @requesterUid THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS CanCancel
    FROM dbo.Bookings
    WHERE (@from IS NULL OR EndTime >= @from)
      AND (@end IS NULL OR StartTime <= @end)
    ORDER BY StartTime ASC, Id ASC;`;
  const result = await connection
    .request()
    .input("from", sql.DateTime2, from)
    .input("end", sql.DateTime2, end)
    .input("requesterUid", sql.NVarChar(128), requesterUid)
    .query(query);
  const activeBookings = result.recordset.map(sqlBookingAvailabilityForClient);
  const historyResult = await connection
    .request()
    .query("SELECT Id, Payload FROM dbo.MissedCheckInHistory ORDER BY ArchivedAt DESC;");
  const missedCheckIns = historyResult.recordset.flatMap((record) => {
    try {
      const payload = JSON.parse(record.Payload);
      const startTime = toDate(payload.startTime);
      const endTime = toDate(payload.endTime);
      if (!startTime || !endTime) return [];
      if (from && endTime < from) return [];
      if (end && startTime > end) return [];
      return [{
        id: record.Id,
        roomId: payload.roomId || "",
        title: payload.title || "",
        organizer: payload.organizer || "",
        department: payload.department || "",
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        status: "MISSED_CHECK_IN",
      }];
    } catch {
      return [];
    }
  });
  return [...activeBookings, ...missedCheckIns].sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime() || a.id.localeCompare(b.id),
  );
}

async function listSqlLeaderboard(now = new Date()) {
  const { start, end } = currentBangkokMonth(now);
  const connection = await pool.connect();
  const scoreResult = await connection
    .request()
    .input("periodStart", sql.DateTime2, start)
    .input("periodEnd", sql.DateTime2, end)
    .input("now", sql.DateTime2, now)
    .query(leaderboardScoresQuery());

  const rankedRows = rankedLeaderboardRows(scoreResult.recordset);
  const leaders = leaderboardEntries(scoreResult.recordset);
  if (rankedRows.length === 0)
    return {
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      leaders,
      bookingRanks: [],
    };

  const leaderRanks = new Map(rankedRows.map((row) => [row.emailKey, row.rank]));
  const rankRequest = connection
    .request()
    .input("periodStart", sql.DateTime2, start)
    .input("periodEnd", sql.DateTime2, end)
    .input("now", sql.DateTime2, now);
  const emailParameters = rankedRows.map((row, index) => {
    const name = `leaderEmail${index}`;
    rankRequest.input(name, sql.NVarChar(254), row.emailKey);
    return `@${name}`;
  });
  const bookingsResult = await rankRequest.query(`SELECT Id,
      CASE WHEN NULLIF(LTRIM(RTRIM(Email)), N'') IS NOT NULL
        THEN N'email:' + LOWER(LTRIM(RTRIM(Email)))
      WHEN NULLIF(LTRIM(RTRIM(EmployeeId)), N'') IS NOT NULL
        AND LTRIM(RTRIM(EmployeeId)) <> N'1111111'
        THEN N'employee:' + LOWER(LTRIM(RTRIM(EmployeeId)))
        ELSE N'booking:' + CONVERT(nvarchar(128), Id)
      END AS EmailKey
    FROM dbo.Bookings
    WHERE Status = N'VERIFIED'
      AND ActualStartTime IS NOT NULL
      AND StartTime >= @periodStart
      AND EndTime < @periodEnd
      AND EndTime <= @now
      AND CASE WHEN NULLIF(LTRIM(RTRIM(Email)), N'') IS NOT NULL
        THEN N'email:' + LOWER(LTRIM(RTRIM(Email)))
      WHEN NULLIF(LTRIM(RTRIM(EmployeeId)), N'') IS NOT NULL
        AND LTRIM(RTRIM(EmployeeId)) <> N'1111111'
        THEN N'employee:' + LOWER(LTRIM(RTRIM(EmployeeId)))
        ELSE N'booking:' + CONVERT(nvarchar(128), Id)
      END IN (${emailParameters.join(", ")});`);

  return {
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
    leaders,
    bookingRanks: bookingsResult.recordset.flatMap((record) => {
      const rank = leaderRanks.get(record.EmailKey);
      return rank ? [{ bookingId: record.Id, rank }] : [];
    }),
  };
}

async function listSqlRoomMaintenanceHistory() {
  const connection = await pool.connect();
  const result = await connection.request()
    .query(`SELECT Id, RoomId, RoomName, Reason, StartDate, EndDate,
      StartTime, EndTime, CreatedAt
    FROM dbo.RoomMaintenanceHistory
    ORDER BY CreatedAt DESC, Id ASC;`);
  return result.recordset.map((record) => ({
    id: record.Id,
    roomId: record.RoomId,
    roomName: record.RoomName,
    reason: record.Reason,
    startDate: toDateOnly(record.StartDate),
    endDate: toDateOnly(record.EndDate),
    startTime: record.StartTime,
    endTime: record.EndTime,
    createdAt: toIsoDate(record.CreatedAt),
  }));
}

function buildLegacyReminderMessage(bookingId, booking, appUrl) {
  const title = escapeHtml(booking.title || "TOKIN Smart Room booking");
  const roomName = escapeHtml(
    booking.roomName || booking.roomId || "Smart Room",
  );
  const organizer = escapeHtml(
    booking.organizer || booking.email || "Room organizer",
  );
  const start = toDate(booking.startTime);
  const end = toDate(booking.endTime);
  const bookingDate = start
    ? start.toLocaleDateString("en-GB", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Bangkok",
      })
    : "Scheduled date";
  const timeRange =
    start && end
      ? `${start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" })} - ${end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" })}`
      : "See your SmartRoom booking for the scheduled time";
  const safeAppUrl = escapeHtml(appUrl);
  const logoUrl = escapeHtml(
    new URL("/email-logo-white.png", config.appBaseUrl).toString(),
  );
  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TOKIN Smart Room &mdash; แจ้งเตือนการจองห้องประชุม</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;">แจ้งเตือน: ห้องประชุมของคุณจะถึงเวลาในอีก 15 นาที &bull; ${title} &bull; ${roomName}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f1f5f9;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 20px 48px rgba(15,23,42,.14);border:1px solid #e2e8f0;">

        <!-- ═══ HEADER ═══ -->
        <tr><td style="padding:0;background:linear-gradient(135deg,#e5673e 0%,#c74e28 100%);">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr><td style="padding:26px 32px 22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
                <td style="vertical-align:middle;">
                  <!-- Logo mark + wordmark -->
                  <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                    <td style="vertical-align:middle;padding-right:10px;">
                      <img src="${logoUrl}" width="36" height="36" alt="" style="display:block;border:0;border-radius:8px;opacity:0.97;">
                    </td>
                    <td style="vertical-align:middle;">
                      <div style="font-size:19px;font-weight:900;color:#ffffff;letter-spacing:0.2px;line-height:1;">TOKIN</div>
                      <div style="font-size:12px;font-weight:500;color:rgba(255,255,255,0.82);letter-spacing:0.5px;margin-top:1px;">Smart Room System</div>
                    </td>
                  </tr></table>
                </td>
                <td align="right" style="vertical-align:middle;">
                  <div style="display:inline-block;padding:5px 13px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.32);border-radius:100px;font-size:10.5px;font-weight:800;color:#ffffff;letter-spacing:0.8px;text-transform:uppercase;">BOOKING TICKET</div>
                  <div style="margin-top:4px;font-size:12px;font-weight:700;color:rgba(255,255,255,0.85);text-align:right;font-family:monospace;">#${escapeHtml(bookingId)}</div>
                </td>
              </tr></table>
            </td></tr>
            <!-- Orange divider accent -->
            <tr><td style="height:5px;background:linear-gradient(90deg,rgba(255,255,255,0.25) 0%,rgba(255,255,255,0) 100%);"></td></tr>
          </table>
        </td></tr>

        <!-- ═══ HERO SECTION ═══ -->
        <tr><td style="padding:32px 32px 0;">
          <div style="font-size:11px;font-weight:800;letter-spacing:1.2px;color:#e5673e;text-transform:uppercase;margin-bottom:8px;">&#128276; การแจ้งเตือนการจองห้องประชุม</div>
          <div style="font-size:26px;line-height:34px;font-weight:900;color:#0f172a;letter-spacing:-0.5px;">ห้องประชุมของคุณ<br>จะถึงเวลาในอีก 15 นาที!</div>
          <p style="margin:12px 0 0;font-size:14px;line-height:22px;color:#64748b;">Your meeting room is starting in <strong style="color:#0f172a;">15 minutes</strong>. No action required &mdash; simply arrive at the room on time.</p>
        </td></tr>

        <!-- ═══ TICKET CARD ═══ -->
        <tr><td style="padding:24px 32px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fffaf8;border:1.5px solid #fed7aa;border-radius:18px;overflow:hidden;">

            <!-- Meeting title row -->
            <tr><td style="padding:22px 24px 18px;border-bottom:1.5px dashed #fed7aa;">
              <div style="font-size:10.5px;font-weight:800;letter-spacing:1.2px;color:#c2410c;text-transform:uppercase;margin-bottom:6px;">MEETING</div>
              <div style="font-size:20px;line-height:27px;font-weight:900;color:#0f172a;">${title}</div>
              <div style="margin-top:10px;">
                <span style="display:inline-block;padding:5px 14px;background:#ffedd5;border:1px solid #fed7aa;border-radius:999px;font-size:12px;font-weight:800;color:#9a3412;">
                  &#127970;&nbsp; ${roomName}
                </span>
              </div>
            </td></tr>

            <!-- Date / Time row -->
            <tr><td style="padding:18px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
                <td width="50%" style="vertical-align:top;padding-right:16px;border-right:1.5px solid #ffedd5;">
                  <div style="font-size:10px;font-weight:800;letter-spacing:1px;color:#9a3412;text-transform:uppercase;margin-bottom:5px;">DATE</div>
                  <div style="font-size:15px;font-weight:800;color:#0f172a;">${escapeHtml(bookingDate)}</div>
                </td>
                <td width="50%" style="vertical-align:top;padding-left:18px;">
                  <div style="font-size:10px;font-weight:800;letter-spacing:1px;color:#9a3412;text-transform:uppercase;margin-bottom:5px;">TIME</div>
                  <div style="font-size:15px;font-weight:800;color:#e5673e;">${escapeHtml(timeRange)}</div>
                </td>
              </tr></table>
            </td></tr>

          </table>
        </td></tr>

        <!-- ═══ META INFO ═══ -->
        <tr><td style="padding:14px 32px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
            <tr><td style="padding:13px 18px;font-size:13px;line-height:22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="width:100px;color:#64748b;font-weight:600;">Booked by:</td>
                  <td style="color:#0f172a;font-weight:800;">${organizer}</td>
                </tr>
                <tr>
                  <td style="color:#64748b;font-weight:600;">Booking ID:</td>
                  <td style="color:#64748b;font-family:monospace;font-size:12px;">${escapeHtml(bookingId)}</td>
                </tr>
              </table>
            </td></tr>
          </table>
        </td></tr>

        <!-- ═══ CTA BUTTON ═══ -->
        <tr><td style="padding:28px 32px 8px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr><td align="center">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="border-radius:14px;background:linear-gradient(135deg,#e5673e 0%,#c74e28 100%);box-shadow:0 8px 20px rgba(229,103,62,0.32);">
                  <a href="${safeAppUrl}" target="_blank" style="display:inline-block;padding:15px 38px;font-size:15px;font-weight:800;color:#ffffff;text-decoration:none;border-radius:14px;letter-spacing:0.3px;">&#127968;&nbsp; เปิด TOKIN Smart Room</a>
                </td></tr>
              </table>
            </td></tr>
          </table>
        </td></tr>

        <!-- ═══ NOTE BOX ═══ -->
        <tr><td style="padding:12px 32px 28px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;">
            <tr><td style="padding:12px 16px;font-size:12.5px;line-height:19px;color:#166534;">
              <strong>&#10003; ไม่ต้องกด Verify ใดๆ</strong> &mdash; ระบบจองห้องประชุมอัตโนมัติแล้ว เพียงไปที่ห้องประชุมตามเวลาที่นัดหมาย<br>
              <span style="color:#15803d;font-size:12px;">No action required. Simply arrive at the room on time.</span>
            </td></tr>
          </table>
        </td></tr>

        <!-- ═══ FOOTER ═══ -->
        <tr><td style="padding:20px 32px;background:#0f172a;border-top:1px solid #1e293b;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            <td>
              <div style="font-size:13px;font-weight:800;color:#ffffff;">TOKIN Smart Room</div>
              <div style="font-size:11px;color:#64748b;margin-top:3px;">Automated booking notification &bull; Please do not reply to this email.</div>
            </td>
            <td align="right" style="vertical-align:middle;font-size:11px;color:#475569;">&copy; TOKIN Corporation</td>
          </tr></table>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function buildBookingNotificationFields(bookingId, booking, appUrl) {
  const isTemplatePreview = booking.templatePreview === true;
  const title = String(
    booking.title || (isTemplatePreview ? "Sample booking template" : "TOKIN Smart Room booking"),
  );
  const roomName = String(
    booking.roomName || booking.roomId || (isTemplatePreview ? "Sample Meeting Room" : "Smart Room"),
  );
  const organizer = String(
    isTemplatePreview ? "-" : (booking.organizer || booking.email || "Room organizer"),
  );
  const department = String(isTemplatePreview ? "-" : (booking.department || "-"));
  const displayBookingId = bookingId ? String(bookingId) : "-";
  const ticketLabel = isTemplatePreview ? "TEMPLATE PREVIEW" : "BOOKING TICKET";
  const start = toDate(booking.startTime);
  const end = toDate(booking.endTime);
  const bookingDate = start
    ? start.toLocaleDateString("en-GB", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Bangkok",
      })
    : "Scheduled date";
  const timeRange =
    start && end
      ? `${start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" })} – ${end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" })}`
      : "See Smart Room for the scheduled time";
  return {
    title,
    roomName,
    organizer,
    department,
    bookingId: displayBookingId,
    ticketLabel,
    bookingDate,
    timeRange,
    appUrl: String(appUrl),
    cancelUrl: !isTemplatePreview && bookingId && booking.endTime
      ? buildBookingCancellationUrl(bookingId, booking.endTime, appUrl)
      : "",
    logoUrl: new URL("/favicon.png", config.appBaseUrl).toString(),
  };
}

function createBookingCancellationToken(bookingId, expiresAt) {
  const expiration = toDate(expiresAt);
  if (!bookingId || !expiration) return "";
  const payload = Buffer.from(
    `${bookingId}.${Math.floor(expiration.getTime() / 1000)}`,
    "utf8",
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", serviceAccount.private_key)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function verifyBookingCancellationToken(token, bookingId, bookingEndTime) {
  if (typeof token !== "string" || token.length > 512) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  const expectedSignature = crypto
    .createHmac("sha256", serviceAccount.private_key)
    .update(payload)
    .digest();
  let suppliedSignature;
  try {
    suppliedSignature = Buffer.from(signature, "base64url");
  } catch {
    return false;
  }
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(suppliedSignature, expectedSignature)
  ) return false;

  let decoded;
  try {
    decoded = Buffer.from(payload, "base64url").toString("utf8");
  } catch {
    return false;
  }
  const match = decoded.match(/^([A-Za-z0-9_-]{1,128})\.(\d{10})$/);
  if (!match || match[1] !== bookingId) return false;
  const tokenExpiration = Number(match[2]) * 1000;
  const bookingExpiration = toDate(bookingEndTime)?.getTime() || 0;
  return tokenExpiration > Date.now() && tokenExpiration <= bookingExpiration + 1000;
}

function buildBookingCancellationUrl(bookingId, expiresAt, appUrl) {
  const cancellationUrl = new URL(appUrl);
  cancellationUrl.searchParams.set("cancelBooking", String(bookingId));
  cancellationUrl.searchParams.set(
    "cancelToken",
    createBookingCancellationToken(bookingId, expiresAt),
  );
  return cancellationUrl.toString();
}

function buildTeamsAdaptiveCard(bookingId, booking, appUrl) {
  const fields = buildBookingNotificationFields(bookingId, booking, appUrl);
  return JSON.stringify({
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.2",
    body: [
      {
        type: "Container",
        bleed: true,
        items: [
          {
            type: "ColumnSet",
            columns: [
              {
                type: "Column",
                width: "auto",
                items: [
                  {
                    type: "Image",
                    url: fields.logoUrl,
                    altText: "TOKIN Smart Room",
                    size: "Small",
                  },
                ],
              },
              {
                type: "Column",
                width: "stretch",
                verticalContentAlignment: "Center",
                items: [
                  {
                    type: "TextBlock",
                    text: "TOKIN",
                    color: "Attention",
                    size: "Medium",
                    weight: "Bolder",
                  },
                  {
                    type: "TextBlock",
                    text: "Smart Room",
                    size: "Small",
                    isSubtle: true,
                    spacing: "None",
                  },
                ],
              },
              {
                type: "Column",
                width: "auto",
                verticalContentAlignment: "Center",
                items: [
                  {
                    type: "TextBlock",
                    text: fields.ticketLabel,
                    color: "Attention",
                    size: "Small",
                    weight: "Bolder",
                    wrap: true,
                    horizontalAlignment: "Right",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: "Container",
        spacing: "Large",
        items: [
          {
            type: "TextBlock",
            text: "STARTING SOON",
            color: "Attention",
            size: "Small",
            weight: "Bolder",
          },
          {
            type: "TextBlock",
            text: "Your meeting starts in 15 minutes",
            size: "Large",
            weight: "Bolder",
            wrap: true,
            spacing: "Small",
          },
          {
            type: "TextBlock",
            text: "ห้องประชุมของคุณใกล้ถึงเวลาแล้ว กรุณาไปที่ห้องตามเวลาที่จองไว้",
            wrap: true,
            isSubtle: true,
            spacing: "Small",
          },
        ],
      },
      {
        type: "Container",
        style: "emphasis",
        spacing: "Medium",
        items: [
          {
            type: "TextBlock",
            text: "MEETING",
            color: "Attention",
            size: "Small",
            weight: "Bolder",
          },
          {
            type: "TextBlock",
            text: fields.title,
            size: "Medium",
            weight: "Bolder",
            wrap: true,
            spacing: "Small",
          },
          {
            type: "TextBlock",
            text: `Room · ${fields.roomName}`,
            color: "Attention",
            weight: "Bolder",
            wrap: true,
            spacing: "Small",
          },
          {
            type: "ColumnSet",
            separator: true,
            spacing: "Medium",
            columns: [
              {
                type: "Column",
                width: "stretch",
                items: [
                  {
                    type: "TextBlock",
                    text: "DATE",
                    size: "Small",
                    isSubtle: true,
                    weight: "Bolder",
                  },
                  {
                    type: "TextBlock",
                    text: fields.bookingDate,
                    weight: "Bolder",
                    wrap: true,
                    spacing: "Small",
                  },
                ],
              },
              {
                type: "Column",
                width: "stretch",
                separator: true,
                items: [
                  {
                    type: "TextBlock",
                    text: "TIME",
                    size: "Small",
                    isSubtle: true,
                    weight: "Bolder",
                  },
                  {
                    type: "TextBlock",
                    text: fields.timeRange,
                    color: "Attention",
                    weight: "Bolder",
                    wrap: true,
                    spacing: "Small",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: "Container",
        spacing: "Medium",
        items: [
          {
            type: "FactSet",
            facts: [
              { title: "Booked by", value: fields.organizer },
              { title: "Department", value: fields.department },
              { title: "Booking ID", value: fields.bookingId },
            ],
          },
        ],
      },
      {
        type: "ActionSet",
        spacing: "Medium",
        actions: [
          {
            type: "Action.OpenUrl",
            title: "Open TOKIN Smart Room",
            url: fields.appUrl,
          },
          ...(fields.cancelUrl
            ? [{
                type: "Action.OpenUrl",
                title: "Cancel booking",
                url: fields.cancelUrl,
              }]
            : []),
        ],
      },
      {
        type: "Container",
        style: "good",
        spacing: "Medium",
        items: [
          {
            type: "TextBlock",
            text: "✓ ไม่ต้องกด Verify ใดๆ — ระบบจองห้องประชุมอัตโนมัติแล้ว เพียงไปที่ห้องประชุมตามเวลาที่นัดหมาย",
            wrap: true,
            color: "Good",
          },
          {
            type: "TextBlock",
            text: fields.cancelUrl
              ? "Plans changed? Use Cancel booking to release the room time."
              : "No action is required. Simply arrive at the room on time.",
            wrap: true,
            size: "Small",
            isSubtle: true,
            spacing: "Small",
          },
        ],
      },
      {
        type: "Container",
        style: "emphasis",
        spacing: "Medium",
        items: [
          {
            type: "TextBlock",
            text: "TOKIN Smart Room",
            weight: "Bolder",
          },
          {
            type: "TextBlock",
            text: "Automated booking notification · Please do not reply to this message.",
            size: "Small",
            isSubtle: true,
            wrap: true,
            spacing: "Small",
          },
        ],
      },
    ],
  });
}

function buildBookingFlowPayload({
  email,
  bookingId,
  booking,
  subject,
  message,
  notificationType = "booking_reminder",
  teams,
  teamsCard,
}) {
  const notificationFields = buildBookingNotificationFields(
    bookingId,
    booking,
    config.appBaseUrl,
  );
  return {
    to: email,
    email,
    recipient: email,
    recipientEmail: email,
    To: email,
    Email: email,
    RecipientEmail: email,
    subject,
    Subject: subject,
    body: message,
    html: message,
    message,
    Body: message,
    Html: message,
    Message: message,
    senderName: "TOKIN Smart Room",
    notificationType,
    teams: teams || notificationFields,
    teamsCard: teamsCard || buildTeamsAdaptiveCard(bookingId, booking, config.appBaseUrl),
  };
}

function buildReminderMessage(bookingId, booking, appUrl) {
  const fields = buildBookingNotificationFields(bookingId, booking, appUrl);
  const title = escapeHtml(fields.title);
  const roomName = escapeHtml(fields.roomName);
  const organizer = escapeHtml(fields.organizer);
  const department = escapeHtml(fields.department);
  const displayBookingId = escapeHtml(fields.bookingId);
  const ticketLabel = fields.ticketLabel;
  const bookingDate = fields.bookingDate;
  const timeRange = fields.timeRange;
  const safeAppUrl = escapeHtml(fields.appUrl);
  const safeCancelUrl = escapeHtml(fields.cancelUrl);
  const logoUrl = escapeHtml(fields.logoUrl);

  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TOKIN Smart Room booking reminder</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;">Your meeting starts in 15 minutes: ${title} at ${roomName}.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#f8fafc;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;">
        <tr><td style="background:#ffffff;border-bottom:4px solid #e5673e;padding:22px 28px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                <td style="padding-right:10px;vertical-align:middle;"><img src="${logoUrl}" width="32" height="32" alt="TOKIN Smart Room" style="display:block;border:0;"></td>
                <td style="vertical-align:middle;"><div style="font-size:18px;line-height:20px;font-weight:800;color:#e5673e;letter-spacing:-0.2px;">TOKIN</div><div style="margin-top:2px;font-size:11px;color:#64748b;">Smart Room</div></td>
              </tr></table>
            </td>
            <td align="right" style="font-size:10px;font-weight:700;letter-spacing:1px;color:#c2410c;text-transform:uppercase;">${ticketLabel}</td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:30px 28px 12px;">
          <div style="font-size:12px;font-weight:800;letter-spacing:0.8px;color:#e5673e;text-transform:uppercase;">Starting soon</div>
          <h1 style="margin:8px 0 0;font-size:25px;line-height:32px;font-weight:800;color:#0f172a;">Your meeting starts in 15 minutes</h1>
          <p style="margin:10px 0 0;font-size:14px;line-height:22px;color:#64748b;">ห้องประชุมของคุณใกล้ถึงเวลาแล้ว กรุณาไปที่ห้องตามเวลาที่จองไว้</p>
        </td></tr>
        <tr><td style="padding:16px 28px 8px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #fed7aa;border-radius:14px;background:#fffaf7;">
            <tr><td style="padding:20px 20px 16px;border-bottom:1px solid #fed7aa;">
              <div style="font-size:11px;font-weight:800;letter-spacing:0.8px;color:#c2410c;text-transform:uppercase;">Meeting</div>
              <div style="margin-top:6px;font-size:19px;line-height:26px;font-weight:800;color:#0f172a;">${title}</div>
              <div style="margin-top:10px;font-size:13px;font-weight:700;color:#9a3412;">Room · ${roomName}</div>
            </td></tr>
            <tr><td style="padding:16px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
                <td width="50%" style="vertical-align:top;padding-right:12px;border-right:1px solid #fed7aa;"><div style="font-size:10px;font-weight:800;letter-spacing:0.7px;color:#94a3b8;text-transform:uppercase;">Date</div><div style="margin-top:5px;font-size:14px;font-weight:700;color:#0f172a;">${escapeHtml(bookingDate)}</div></td>
                <td width="50%" style="vertical-align:top;padding-left:16px;"><div style="font-size:10px;font-weight:800;letter-spacing:0.7px;color:#94a3b8;text-transform:uppercase;">Time</div><div style="margin-top:5px;font-size:14px;font-weight:700;color:#e5673e;">${escapeHtml(timeRange)}</div></td>
              </tr></table>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:14px 28px 8px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
            <tr><td style="padding:13px 16px;font-size:13px;line-height:21px;"><span style="display:inline-block;width:92px;color:#64748b;">Booked by</span><strong style="color:#0f172a;">${organizer}</strong><br><span style="display:inline-block;width:92px;color:#64748b;">Department</span><strong style="color:#0f172a;">${department}</strong><br><span style="display:inline-block;width:92px;color:#64748b;">Booking ID</span><span style="font-family:monospace;font-size:12px;color:#475569;">${displayBookingId}</span></td></tr>
          </table>
        </td></tr>
        <tr><td align="center" style="padding:24px 28px 28px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="background:#e5673e;border-radius:10px;"><a href="${safeAppUrl}" target="_blank" style="display:inline-block;padding:13px 24px;border-radius:10px;font-size:14px;font-weight:800;color:#ffffff;text-decoration:none;">Open TOKIN Smart Room</a></td></tr></table>${fields.cancelUrl ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:12px;"><tr><td style="border:1px solid #fecaca;border-radius:10px;"><a href="${safeCancelUrl}" target="_blank" style="display:inline-block;padding:11px 20px;border-radius:10px;font-size:13px;font-weight:800;color:#b91c1c;text-decoration:none;">Cancel booking</a></td></tr></table>` : ""}<p style="margin:14px 0 0;font-size:12px;line-height:18px;color:#64748b;">Use Cancel booking if your plans change. Please arrive at the room on time.</p></td></tr>
        <tr><td style="padding:18px 28px;background:#0f172a;"><div style="font-size:12px;font-weight:700;color:#ffffff;">TOKIN Smart Room</div><div style="margin-top:4px;font-size:11px;color:#94a3b8;">Automated booking notification · Please do not reply to this email.</div></td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function formatNotificationTime(value) {
  const date = toDate(value);
  return date
    ? date.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Bangkok",
      })
    : "-";
}

function buildCancellationMessage(bookingId, booking, cancellation) {
  const fields = buildBookingNotificationFields(bookingId, booking, config.appBaseUrl);
  const isEarlyRelease = cancellation.action === "ended-early";
  const heading = isEarlyRelease ? "Room time released" : "Booking cancelled";
  const description = isEarlyRelease
    ? "The booking has ended early. The room is available for the remaining time."
    : "The booking has been cancelled and the reserved room time has been released.";
  const originalTimeRange = `${formatNotificationTime(booking.startTime)} – ${formatNotificationTime(cancellation.originalEndTime)}`;
  const updatedTimeRange = fields.timeRange;

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>TOKIN Smart Room booking update</title></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#f8fafc;padding:32px 12px;"><tr><td align="center">
    <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#fff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;">
      <tr><td style="padding:22px 28px;border-bottom:4px solid #e5673e;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding-right:10px;"><img src="${escapeHtml(fields.logoUrl)}" width="32" height="32" alt="TOKIN Smart Room" style="display:block;border:0;"></td><td><div style="font-size:18px;line-height:20px;font-weight:800;color:#e5673e;">TOKIN</div><div style="margin-top:2px;font-size:11px;color:#64748b;">Smart Room</div></td></tr></table></td></tr>
      <tr><td style="padding:30px 28px 12px;"><div style="font-size:12px;font-weight:800;letter-spacing:.8px;color:#e5673e;text-transform:uppercase;">Booking update</div><h1 style="margin:8px 0 0;font-size:25px;line-height:32px;font-weight:800;color:#0f172a;">${heading}</h1><p style="margin:10px 0 0;font-size:14px;line-height:22px;color:#64748b;">${description}</p></td></tr>
      <tr><td style="padding:16px 28px 8px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #fed7aa;border-radius:14px;background:#fffaf7;"><tr><td style="padding:20px;"><div style="font-size:11px;font-weight:800;letter-spacing:.8px;color:#c2410c;text-transform:uppercase;">${escapeHtml(fields.roomName)}</div><div style="margin-top:6px;font-size:19px;line-height:26px;font-weight:800;color:#0f172a;">${escapeHtml(fields.title)}</div><div style="margin-top:10px;font-size:13px;color:#64748b;">${escapeHtml(fields.bookingDate)}</div><div style="margin-top:12px;font-size:13px;color:#64748b;">Original time: <strong style="color:#475569;">${escapeHtml(originalTimeRange)}</strong></div><div style="margin-top:5px;font-size:13px;color:#64748b;">${isEarlyRelease ? "Updated time" : "Released time"}: <strong style="color:#c2410c;">${escapeHtml(updatedTimeRange)}</strong></div><div style="margin-top:12px;font-size:12px;color:#64748b;">Booked by ${escapeHtml(fields.organizer)} · ${escapeHtml(fields.department)}</div><div style="margin-top:4px;font-size:11px;color:#94a3b8;">Booking ID: ${escapeHtml(fields.bookingId)}</div></td></tr></table></td></tr>
      <tr><td align="center" style="padding:24px 28px 28px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="background:#e5673e;border-radius:10px;"><a href="${escapeHtml(fields.appUrl)}" target="_blank" style="display:inline-block;padding:13px 24px;border-radius:10px;font-size:14px;font-weight:800;color:#fff;text-decoration:none;">Open TOKIN Smart Room</a></td></tr></table></td></tr>
      <tr><td style="padding:18px 28px;background:#0f172a;"><div style="font-size:12px;font-weight:700;color:#fff;">TOKIN Smart Room</div><div style="margin-top:4px;font-size:11px;color:#94a3b8;">Booking update · Automated notification</div></td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

function buildCancellationAdaptiveCard(bookingId, booking, cancellation) {
  const fields = buildBookingNotificationFields(bookingId, booking, config.appBaseUrl);
  const isEarlyRelease = cancellation.action === "ended-early";
  const originalTimeRange = `${formatNotificationTime(booking.startTime)} – ${formatNotificationTime(cancellation.originalEndTime)}`;
  return JSON.stringify({
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.2",
    body: [
      {
        type: "ColumnSet",
        columns: [
          {
            type: "Column",
            width: "auto",
            items: [{ type: "Image", url: fields.logoUrl, altText: "TOKIN Smart Room", size: "Small" }],
          },
          {
            type: "Column",
            width: "stretch",
            verticalContentAlignment: "Center",
            items: [
              { type: "TextBlock", text: "TOKIN", color: "Attention", size: "Medium", weight: "Bolder" },
              { type: "TextBlock", text: "Smart Room", size: "Small", isSubtle: true, spacing: "None" },
            ],
          },
        ],
      },
      {
        type: "TextBlock",
        text: isEarlyRelease ? "Room time released" : "Booking cancelled",
        size: "Large",
        weight: "Bolder",
        wrap: true,
        spacing: "Large",
      },
      {
        type: "TextBlock",
        text: isEarlyRelease
          ? "The booking ended early. The remaining room time is available."
          : "The booking was cancelled and its room time is available again.",
        wrap: true,
        isSubtle: true,
      },
      {
        type: "Container",
        style: "emphasis",
        spacing: "Medium",
        items: [
          { type: "TextBlock", text: fields.title, size: "Medium", weight: "Bolder", wrap: true },
          { type: "TextBlock", text: fields.roomName, color: "Attention", wrap: true, spacing: "Small" },
          { type: "TextBlock", text: fields.bookingDate, wrap: true, spacing: "Small" },
          {
            type: "FactSet",
            facts: [
              { title: "Original time", value: originalTimeRange },
              { title: isEarlyRelease ? "Updated time" : "Released time", value: fields.timeRange },
              { title: "Booked by", value: fields.organizer },
              { title: "Booking ID", value: fields.bookingId },
            ],
          },
        ],
      },
    ],
    actions: [{ type: "Action.OpenUrl", title: "Open TOKIN Smart Room", url: fields.appUrl }],
  });
}

async function recordAudit({
  email,
  subject,
  status,
  purpose = "Booking Verification",
  bookingId = null,
  bookingTitle = null,
  roomId = null,
  roomName = null,
  errorCode = null,
  errorMessage = null,
}) {
  const connection = await pool.connect();
  await connection
    .request()
    .input("id", sql.UniqueIdentifier, require("node:crypto").randomUUID())
    .input("email", sql.NVarChar(254), email)
    .input("subject", sql.NVarChar(500), subject)
    .input("purpose", sql.NVarChar(100), purpose)
    .input("status", sql.NVarChar(20), status)
    .input("bookingId", sql.NVarChar(128), bookingId)
    .input("bookingTitle", sql.NVarChar(500), bookingTitle)
    .input("roomId", sql.NVarChar(128), roomId)
    .input("roomName", sql.NVarChar(500), roomName)
    .input("errorCode", sql.NVarChar(100), errorCode)
    .input(
      "errorMessage",
      sql.NVarChar(1000),
      errorMessage ? String(errorMessage).slice(0, 1000) : null,
    )
    .query(
      `INSERT INTO dbo.EmailAudit (Id, RecipientEmail, Subject, Purpose, Status, RelatedBookingId, RelatedBookingTitle, RelatedRoomId, RelatedRoomName, ErrorCode, ErrorMessage) VALUES (@id, @email, @subject, @purpose, @status, @bookingId, @bookingTitle, @roomId, @roomName, @errorCode, @errorMessage);`,
    );
}

async function recordAuditBestEffort(entry) {
  try {
    await recordAudit(entry);
  } catch (cause) {
    console.error("Email audit write failed.", {
      status: entry.status,
      purpose: entry.purpose || "Booking Verification",
      message: cause instanceof Error ? cause.message : "Unknown error",
    });
  }
}

async function enqueueVerificationEmail(bookingId, scheduledAt) {
  const connection = await pool.connect();
  await connection
    .request()
    .input("bookingId", sql.NVarChar(128), bookingId)
    .input("scheduledAt", sql.DateTime2, scheduledAt)
    .query(`MERGE dbo.EmailQueue WITH (HOLDLOCK) AS target
      USING (SELECT @bookingId AS BookingId, @scheduledAt AS ScheduledAt) AS source
      ON target.BookingId = source.BookingId
      WHEN MATCHED THEN UPDATE SET ScheduledAt = source.ScheduledAt, Status = N'queued', ProcessingStartedAt = NULL, LastError = NULL, UpdatedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (BookingId, ScheduledAt, Status) VALUES (source.BookingId, source.ScheduledAt, N'queued');`);
}

async function claimDueVerificationEmails(limitValue = 20) {
  const connection = await pool.connect();
  await connection.request().query(`UPDATE dbo.EmailQueue
    SET Status = N'queued', ProcessingStartedAt = NULL, LastError = N'Email worker lease expired; delivery will be retried.', UpdatedAt = SYSUTCDATETIME()
    WHERE Status = N'processing' AND ProcessingStartedAt < DATEADD(minute, -10, SYSUTCDATETIME());`);
  const result = await connection.request().input("limit", sql.Int, limitValue)
    .query(`;WITH due AS (
      SELECT TOP (@limit) * FROM dbo.EmailQueue WITH (UPDLOCK, READPAST, ROWLOCK)
      WHERE Status = N'queued' AND ScheduledAt <= SYSUTCDATETIME()
      ORDER BY ScheduledAt ASC
    )
    UPDATE due SET Status = N'processing', ProcessingStartedAt = SYSUTCDATETIME(), AttemptCount = AttemptCount + 1, UpdatedAt = SYSUTCDATETIME()
    OUTPUT inserted.BookingId;`);
  return result.recordset.map((record) => record.BookingId);
}

async function cancelQueuedVerificationEmail(bookingId) {
  const connection = await pool.connect();
  await connection.request().input("bookingId", sql.NVarChar(128), bookingId)
    .query(`UPDATE dbo.EmailQueue SET Status = N'cancelled', LastError = N'Superseded by an admin force-send.', UpdatedAt = SYSUTCDATETIME()
      WHERE BookingId = @bookingId AND Status IN (N'queued', N'processing');`);
}

async function finishQueuedVerificationEmail(
  bookingId,
  status,
  errorMessage = null,
) {
  const connection = await pool.connect();
  await connection
    .request()
    .input("bookingId", sql.NVarChar(128), bookingId)
    .input("status", sql.NVarChar(20), status)
    .input(
      "errorMessage",
      sql.NVarChar(1000),
      errorMessage ? String(errorMessage).slice(0, 1000) : null,
    )
    .query(`UPDATE dbo.EmailQueue SET Status = @status, LastError = @errorMessage, ProcessingStartedAt = NULL, UpdatedAt = SYSUTCDATETIME()
      WHERE BookingId = @bookingId AND Status = N'processing';`);
}

async function claimImmediateVerificationEmail(bookingId) {
  const connection = await pool.connect();
  const result = await connection
    .request()
    .input("bookingId", sql.NVarChar(128), bookingId)
    .query(`MERGE dbo.EmailQueue WITH (HOLDLOCK) AS target
      USING (SELECT @bookingId AS BookingId) AS source ON target.BookingId = source.BookingId
      WHEN MATCHED AND target.Status <> N'processing' THEN UPDATE SET Status = N'processing', ScheduledAt = SYSUTCDATETIME(), ProcessingStartedAt = SYSUTCDATETIME(), AttemptCount = AttemptCount + 1, LastError = NULL, UpdatedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (BookingId, ScheduledAt, Status, AttemptCount, ProcessingStartedAt) VALUES (source.BookingId, SYSUTCDATETIME(), N'processing', 1, SYSUTCDATETIME())
      OUTPUT inserted.BookingId;`);
  if (!result.recordset.length)
    throw new ApiError(
      409,
      "verification-email-in-progress",
      "A verification email is already being sent. Please wait before retrying.",
    );
}

async function loadSqlBooking(bookingId) {
  const connection = await pool.connect();
  const result = await connection
    .request()
    .input("bookingId", sql.NVarChar(128), bookingId)
    .query(`SELECT TOP 1 b.*, r.Name AS RoomName
      FROM dbo.Bookings AS b
      LEFT JOIN dbo.Rooms AS r ON r.Id = b.RoomId
      WHERE b.Id = @bookingId;`);
  return sqlBookingFromRecord(result.recordset[0]);
}

async function getSqlCancellationContext(bookingId, token) {
  const id = assertBookingId(bookingId);
  const booking = await loadSqlBooking(id);
  if (!booking)
    throw new ApiError(404, "booking-not-found", "Booking was not found.");
  if (!verifyBookingCancellationToken(token, id, booking.endTime))
    throw new ApiError(
      403,
      "invalid-cancellation-link",
      "This cancellation link is invalid or has expired.",
    );
  return {
    id: booking.id,
    roomId: booking.roomId,
    roomName: booking.roomName || "",
    title: booking.title,
    startTime: toIsoDate(booking.startTime),
    endTime: toIsoDate(booking.endTime),
    status: booking.status,
  };
}

async function createSqlBooking(input, requesterUid) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "invalid-booking", "Booking details are invalid.");
  }
  const id =
    input.id === undefined || input.id === null
      ? require("node:crypto").randomUUID()
      : assertBookingId(input.id);
  const roomId = assertBookingId(input.roomId);
  const title = requiredText(input.title, "title", 200);
  const organizer = requiredText(input.organizer, "organizer", 100);
  const email = assertYageoEmail(input.email, config.yageoDomain);
  const department = optionalText(input.department, "department", 120);
  const employeeId = optionalText(input.employeeId, "employee-id", 60);
  const deskNumber = optionalText(input.deskNumber, "desk-number", 60);
  const emailDisplayName = optionalText(
    input.emailDisplayName,
    "email-display-name",
    200,
  );
  const emailJobTitle = optionalText(
    input.emailJobTitle,
    "email-job-title",
    200,
  );
  const emailDepartment = optionalText(
    input.emailDepartment,
    "email-department",
    200,
  );
  const startTime = parseBookingTime(input.startTime, "startTime");
  const endTime = parseBookingTime(input.endTime, "endTime");
  if (endTime <= startTime)
    throw new ApiError(400, "invalid-booking-time", "Booking time is invalid.");
  const bookingWindow = getCheckInWindowState({ startTime, endTime });
  if (bookingWindow.state === "invalid" || bookingWindow.state === "expired")
    throw new ApiError(
      412,
      "invalid-booking-time",
      "Booking time is no longer available.",
    );
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const roomLock = await transaction
      .request()
      .input("resource", sql.NVarChar(255), `SmartRoom.Booking.Room.${roomId}`)
      .query(`DECLARE @lockResult int;
        EXEC @lockResult = sp_getapplock
          @Resource = @resource,
          @LockMode = N'Exclusive',
          @LockOwner = N'Transaction',
          @LockTimeout = 10000;
        SELECT @lockResult AS LockResult;`);
    if ((roomLock.recordset[0]?.LockResult ?? -999) < 0)
      throw new ApiError(
        503,
        "booking-lock-timeout",
        "Another booking for this room is being processed. Please try again.",
      );
    const request = transaction.request();
    const room = await request
      .input("roomId", sql.NVarChar(128), roomId)
      .query(
        "SELECT TOP 1 Id FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = @roomId;",
      );
    if (!room.recordset.length)
      throw new ApiError(
        404,
        "room-not-found",
        "The selected room does not exist.",
      );
    const overlap = await request
      .input("startTime", sql.DateTime2, startTime)
      .input("endTime", sql.DateTime2, endTime)
      .query(`SELECT TOP 1 Id FROM dbo.Bookings WITH (UPDLOCK, HOLDLOCK)
        WHERE RoomId = @roomId
          AND Status NOT IN (N'REJECTED', N'NO_SHOW')
          AND NOT (Status = N'CONFIRMED' AND ActualStartTime IS NULL AND DATEADD(minute, 15, StartTime) < SYSUTCDATETIME())
          AND StartTime < @endTime AND EndTime > @startTime;`);
    if (overlap.recordset.length)
      throw new ApiError(
        409,
        "booking-conflict",
        "This room is already booked for the selected time.",
      );
    const scheduledAt = bookingWindow.window.opensAt;
    await transaction
      .request()
      .input("id", sql.NVarChar(128), id)
      .input("roomId", sql.NVarChar(128), roomId)
      .input("title", sql.NVarChar(200), title)
      .input("organizer", sql.NVarChar(100), organizer)
      .input("department", sql.NVarChar(120), department)
      .input("employeeId", sql.NVarChar(60), employeeId)
      .input("deskNumber", sql.NVarChar(60), deskNumber)
      .input("email", sql.NVarChar(254), email)
      .input("displayName", sql.NVarChar(200), emailDisplayName)
      .input("jobTitle", sql.NVarChar(200), emailJobTitle)
      .input("emailDepartment", sql.NVarChar(200), emailDepartment)
      .input("createdByUid", sql.NVarChar(128), requesterUid)
      .input("startTime", sql.DateTime2, startTime)
      .input("endTime", sql.DateTime2, endTime)
      .input("scheduledAt", sql.DateTime2, scheduledAt)
      .input("closedAt", sql.DateTime2, bookingWindow.window.closesAt)
      .query(`INSERT INTO dbo.Bookings (Id, RoomId, Title, Organizer, Department, EmployeeId, DeskNumber, Email, EmailDisplayName, EmailJobTitle, EmailDepartment, CreatedByUid, StartTime, EndTime, VerificationEmailStatus, VerificationEmailScheduledAt, VerificationWindowOpenedAt, VerificationWindowClosedAt, VerificationTokenHash, VerificationTokenCreatedAt, VerificationTokenExpiresAt)
        VALUES (@id, @roomId, @title, @organizer, @department, @employeeId, @deskNumber, @email, @displayName, @jobTitle, @emailDepartment, @createdByUid, @startTime, @endTime, N'queued', @scheduledAt, @scheduledAt, @closedAt, NULL, NULL, NULL);`);
    await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), id)
      .input("scheduledAt", sql.DateTime2, scheduledAt)
      .query(`INSERT INTO dbo.EmailQueue (BookingId, ScheduledAt, Status)
        VALUES (@bookingId, @scheduledAt, N'queued');`);
    await transaction.commit();
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
  return {
    booking: {
      id,
      roomId,
      title,
      organizer,
      department,
      employeeId,
      deskNumber,
      email,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      status: "CONFIRMED",
      verificationEmailStatus: "queued",
    },
    status: "queued",
    scheduledAt: bookingWindow.window.opensAt.toISOString(),
  };
}

async function deliverBookingEmail(bookingId, booking) {
  const email = assertYageoEmail(booking.email, config.yageoDomain);
  const subject = `[TOKIN Smart Room] แจ้งเตือนห้องประชุม - ${booking.title || booking.roomName || bookingId} ใกล้ถึงเวลาแล้ว!`;
  const appUrl = config.appBaseUrl;
  const message = buildReminderMessage(bookingId, booking, appUrl);
  const payload = buildBookingFlowPayload({
    email,
    bookingId,
    booking,
    subject,
    message,
  });
  try {
    await callFlow(config.emailFlowUrl, payload, "email");
  } catch (cause) {
    try {
      await db.collection("bookings").doc(bookingId).update({
        verificationEmailStatus: "failed",
        verificationEmailFailedAt: FieldValue.serverTimestamp(),
      });
    } catch (statusCause) {
      console.error("Booking email failure status update failed.", {
        bookingId,
        message:
          statusCause instanceof Error ? statusCause.message : "Unknown error",
      });
    }
    await recordAuditBestEffort({
      email,
      subject,
      status: "failed",
      bookingId,
      bookingTitle: booking.title || "",
      roomId: booking.roomId || "",
      roomName: booking.roomName || "",
      errorCode: cause.code || "internal",
      errorMessage: cause.message,
    });
    throw cause;
  }
  try {
    await db.collection("bookings").doc(bookingId).update({
      verificationEmailStatus: "sent",
      verificationEmailSentAt: FieldValue.serverTimestamp(),
    });
  } catch (cause) {
    console.error(
      "Booking email was delivered but Firestore status update failed.",
      {
        bookingId,
        message: cause instanceof Error ? cause.message : "Unknown error",
      },
    );
    await recordAuditBestEffort({
      email,
      subject,
      status: "successful",
      bookingId,
      bookingTitle: booking.title || "",
      roomId: booking.roomId || "",
      roomName: booking.roomName || "",
    });
    return { statusSyncPending: true };
  }
  await recordAuditBestEffort({
    email,
    subject,
    status: "successful",
    bookingId,
    bookingTitle: booking.title || "",
    roomId: booking.roomId || "",
    roomName: booking.roomName || "",
  });
  return { statusSyncPending: false };
}

async function deliverSqlBookingEmail(bookingId, booking) {
  const email = assertYageoEmail(booking.email, config.yageoDomain);
  const subject = `[TOKIN Smart Room] แจ้งเตือนห้องประชุม - ${booking.title || booking.roomName || bookingId} ใกล้ถึงเวลาแล้ว!`;
  const appUrl = config.appBaseUrl;
  const message = buildReminderMessage(bookingId, booking, appUrl);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await acquireBookingTransactionLock(transaction, bookingId);
    const claimed = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(`UPDATE dbo.Bookings
        SET VerificationEmailStatus = N'sending',
            VerificationEmailFailedAt = NULL, UpdatedAt = SYSUTCDATETIME()
        WHERE Id = @bookingId AND Status = N'CONFIRMED' AND ActualStartTime IS NULL;
        SELECT @@ROWCOUNT AS UpdatedCount;`);
    if ((claimed.recordset[0]?.UpdatedCount || 0) !== 1) {
      throw new ApiError(
        410,
        "booking-not-active",
        "Booking no longer exists or is no longer eligible for verification email.",
      );
    }
    await callFlow(
      config.emailFlowUrl,
      buildBookingFlowPayload({
        email,
        bookingId,
        booking,
        subject,
        message,
      }),
      "email",
    );
  } catch (cause) {
    const errorMessage =
      cause instanceof Error ? cause.message : "Email delivery failed.";
    await transaction.rollback().catch(() => undefined);
    await recordAuditBestEffort({
      email,
      subject,
      status: "failed",
      bookingId,
      bookingTitle: booking.title || "",
      roomId: booking.roomId || "",
      errorCode: cause instanceof ApiError ? cause.code : "internal",
      errorMessage,
    });
    throw cause;
  }
  try {
    await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(
        `UPDATE dbo.Bookings SET VerificationEmailStatus = N'sent', VerificationEmailSentAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME() WHERE Id = @bookingId;`,
      );
    await transaction.commit();
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
  await recordAuditBestEffort({
    email,
    subject,
    status: "successful",
    bookingId,
    bookingTitle: booking.title || "",
    roomId: booking.roomId || "",
  });
}

async function queueOrSendBookingEmail(input, requesterUid) {
  const bookingId =
    typeof input.bookingId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(input.bookingId)
      ? input.bookingId
      : "";
  if (!bookingId)
    throw new ApiError(400, "invalid-booking-id", "bookingId is invalid.");
  const email = assertYageoEmail(input.email, config.yageoDomain);
  const booking = await loadSqlBooking(bookingId);
  if (!booking)
    throw new ApiError(404, "booking-not-found", "Booking was not found.");
  if (!booking.createdByUid || booking.createdByUid !== requesterUid)
    throw new ApiError(
      403,
      "booking-owner-required",
      "Only the booking requester can send its verification email.",
    );
  if (
    ["REJECTED", "NO_SHOW", "MISSED_CHECK_IN", "VERIFIED"].includes(
      booking.status,
    ) ||
    booking.actualStartTime
  ) {
    throw new ApiError(
      412,
      "booking-not-active",
      "Only active bookings can receive verification email.",
    );
  }
  const lastSentAt = toDate(booking.verificationEmailSentAt);
  if (lastSentAt && Date.now() - lastSentAt.getTime() < 2 * 60 * 1000)
    throw new ApiError(
      429,
      "resend-cooldown",
      "Verification email was sent recently. Please wait before retrying.",
    );
  if (booking.email?.toLowerCase() !== email)
    throw new ApiError(
      403,
      "email-mismatch",
      "Verification email must match the booking email.",
    );
  const windowState = getCheckInWindowState(booking);
  if (windowState.state === "invalid")
    throw new ApiError(
      412,
      "invalid-booking-time",
      "Booking start time is invalid.",
    );
  if (windowState.state === "expired")
    throw new ApiError(
      410,
      "check-in-expired",
      "The check-in window has expired.",
    );
  if (windowState.state === "active") {
    await claimImmediateVerificationEmail(bookingId);
    try {
      await deliverSqlBookingEmail(bookingId, booking);
      await finishQueuedVerificationEmail(bookingId, "sent");
    } catch (cause) {
      await finishQueuedVerificationEmail(
        bookingId,
        "failed",
        cause instanceof Error ? cause.message : "Email delivery failed.",
      );
      throw cause;
    }
    return { bookingId, status: "sent", sentAt: new Date().toISOString() };
  }
  try {
    await enqueueVerificationEmail(bookingId, windowState.window.opensAt);
  } catch {
    throw new ApiError(
      503,
      "email-queue-unavailable",
      "The email queue is not available. Please contact an administrator.",
    );
  }
  return {
    bookingId,
    status: "queued",
    scheduledAt: windowState.window.opensAt.toISOString(),
    windowStart: windowState.window.opensAt.toISOString(),
    windowEnd: windowState.window.closesAt.toISOString(),
  };
}

function buildTemplateBookingPreview() {
  const startTime = new Date(Date.now() + 15 * 60 * 1000);
  return {
    templatePreview: true,
    title: "Sample booking template",
    roomName: "Sample Meeting Room",
    roomId: "",
    organizer: "",
    department: "",
    email: "",
    startTime,
    endTime: new Date(startTime.getTime() + 60 * 60 * 1000),
  };
}

async function sendAdminTestEmail(email) {
  const recipient = assertYageoEmail(email, config.yageoDomain);
  const bookingPreview = buildTemplateBookingPreview();
  const subject = "[TOKIN Smart Room] Booking template preview";
  const message = buildReminderMessage("", bookingPreview, config.appBaseUrl);
  const payload = buildBookingFlowPayload({
    email: recipient,
    bookingId: "",
    booking: bookingPreview,
    subject,
    message,
  });
  try {
    await callFlow(
      config.emailFlowUrl,
      payload,
      "email",
    );
  } catch (cause) {
    await recordAuditBestEffort({
      email: recipient,
      subject,
      status: "failed",
      purpose: "Booking Template Preview",
      errorCode: cause.code || "internal",
      errorMessage: cause.message,
    });
    throw cause;
  }
  await recordAuditBestEffort({
    email: recipient,
    subject,
    status: "successful",
    purpose: "Booking Template Preview",
  });
  return { email: recipient, status: "sent" };
}

async function forceSendBookingEmail(bookingId, username) {
  const id = assertBookingId(bookingId);
  const transaction = new sql.Transaction(pool);
  let bookingForDelivery;
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const result = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), id)
      .query(`SELECT TOP 1 b.*, r.Name AS RoomName
        FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
        LEFT JOIN dbo.Rooms AS r ON r.Id = b.RoomId
        WHERE b.Id = @bookingId;`);
    const booking = sqlBookingFromRecord(result.recordset[0]);
    if (!booking)
      throw new ApiError(404, "booking-not-found", "Booking was not found.");
    if (booking.status !== "CONFIRMED" || booking.actualStartTime)
      throw new ApiError(
        412,
        "booking-not-active",
        "Only confirmed bookings that have not started can be force-sent.",
      );
    const windowState = getCheckInWindowState(booking);
    if (windowState.state === "invalid")
      throw new ApiError(
        412,
        "invalid-booking-time",
        "Booking start time is invalid.",
      );
    if (windowState.state === "expired")
      throw new ApiError(
        410,
        "check-in-expired",
        "The check-in window has expired.",
      );
    const email = assertYageoEmail(booking.email, config.yageoDomain);
    bookingForDelivery = { ...booking, email };
    await transaction.commit();
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
  await cancelQueuedVerificationEmail(id);
  await deliverSqlBookingEmail(id, bookingForDelivery);
  return { bookingId: id, status: "sent", forced: true };
}

async function updateBookingVerificationStatus(input) {
  const status =
    typeof input.targetStatus === "string" ? input.targetStatus : "";
  if (!["CONFIRMED", "VERIFIED", "NO_SHOW"].includes(status))
    throw new ApiError(400, "invalid-status", "Target status is invalid.");
  const allBookings = input.allBookings === true;
  const bookingIds = Array.isArray(input.bookingIds)
    ? [...new Set(input.bookingIds.map(assertBookingId))]
    : [];
  if (!allBookings && bookingIds.length === 0)
    throw new ApiError(400, "booking-required", "Select at least one booking.");
  const connection = await pool.connect();
  const idParameters = bookingIds.map((_, index) => `@id${index}`);
  const addIdParameters = (request) =>
    bookingIds.reduce(
      (next, id, index) => next.input(`id${index}`, sql.NVarChar(128), id),
      request,
    );
  const where = allBookings ? "" : ` WHERE Id IN (${idParameters.join(", ")})`;
  const existing = allBookings
    ? null
    : await addIdParameters(connection.request()).query(
        `SELECT Id FROM dbo.Bookings${where};`,
      );
  const existingIds = new Set(
    (existing?.recordset || []).map((record) => record.Id),
  );
  const missingIds = allBookings
    ? []
    : bookingIds.filter((id) => !existingIds.has(id));
  const update =
    status === "VERIFIED"
      ? `Status = N'VERIFIED', VerifiedAt = SYSUTCDATETIME(), ActualStartTime = SYSUTCDATETIME(), VerificationTokenHash = NULL, VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL, UpdatedAt = SYSUTCDATETIME()`
      : status === "NO_SHOW"
        ? `Status = N'NO_SHOW', VerifiedAt = NULL, ActualStartTime = NULL, VerificationTokenHash = NULL, VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL, UpdatedAt = SYSUTCDATETIME()`
        : `Status = N'CONFIRMED', VerifiedAt = NULL, ActualStartTime = NULL, UpdatedAt = SYSUTCDATETIME()`;
  const result = await addIdParameters(connection.request()).query(
    `UPDATE dbo.Bookings SET ${update}${where}; SELECT @@ROWCOUNT AS UpdatedCount;`,
  );
  return { updatedCount: result.recordset[0]?.UpdatedCount || 0, missingIds };
}

function assertSafeId(value, name, maxLength = 128) {
  const id = typeof value === "string" ? value.trim() : "";
  if (!new RegExp(`^[A-Za-z0-9_-]{1,${maxLength}}$`).test(id)) {
    throw new ApiError(400, `invalid-${name}`, `${name} is invalid.`);
  }
  return id;
}

function assertRoomImageUrl(value) {
  const imageUrl = optionalText(value, "room-image-url", 1_000_000);
  if (!imageUrl) return "";
  if (
    !/^https?:\/\/\S{1,999980}$/i.test(imageUrl) &&
    !/^data:image\/(jpeg|jpg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(imageUrl)
  ) {
    throw new ApiError(
      400,
      "invalid-room-image-url",
      "room image URL is invalid.",
    );
  }
  return imageUrl;
}

function parseRoomDate(value, name, required) {
  const date = optionalText(value, name, 10);
  if (!date && !required) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new ApiError(400, `invalid-${name}`, `${name} is invalid.`);
  }
  return date;
}

function parseRoomHour(value, name, fallback) {
  const hour =
    value === undefined || value === null || value === ""
      ? fallback
      : Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 24)
    throw new ApiError(400, `invalid-${name}`, `${name} is invalid.`);
  return hour;
}

function sanitizeAdminRoom(input) {
  const room = input && typeof input === "object" ? input : null;
  if (!room) throw new ApiError(400, "invalid-room", "room is required.");
  const id = assertSafeId(room.id, "room-id");
  const name = requiredText(room.name, "room-name", 200);
  const type = requiredText(room.type, "room-type", 80);
  if (!["Meeting Room", "Reception Area", "Training Room"].includes(type))
    throw new ApiError(400, "invalid-room-type", "room type is invalid.");
  const capacity = Number(room.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000)
    throw new ApiError(
      400,
      "invalid-room-capacity",
      "room capacity is invalid.",
    );
  if (!Array.isArray(room.amenities) || room.amenities.length > 20)
    throw new ApiError(
      400,
      "invalid-room-amenities",
      "room amenities are invalid.",
    );
  const amenities = [
    ...new Set(
      room.amenities.map((amenity) =>
        requiredText(amenity, "room-amenity", 100),
      ),
    ),
  ];
  const isClosed = room.isClosed === true;
  const closureStartDate = parseRoomDate(
    room.closureStartDate,
    "closure-start-date",
    isClosed,
  );
  const closureEndDate = parseRoomDate(
    room.closureEndDate,
    "closure-end-date",
    isClosed,
  );
  const closureStartTime = parseRoomHour(
    room.closureStartTime,
    "closure-start-time",
    7,
  );
  const closureEndTime = parseRoomHour(
    room.closureEndTime,
    "closure-end-time",
    19,
  );
  if (
    closureEndTime <= closureStartTime ||
    (isClosed && closureEndDate < closureStartDate)
  )
    throw new ApiError(
      400,
      "invalid-room-closure",
      "room closure range is invalid.",
    );
  return {
    id,
    name,
    type,
    capacity,
    amenities,
    imageUrl: assertRoomImageUrl(room.imageUrl),
    isClosed,
    closureReason: optionalText(room.closureReason, "closure-reason", 200),
    closureStartDate,
    closureEndDate,
    closureStartTime,
    closureEndTime,
  };
}

function sanitizeMaintenanceRecord(input, room) {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object")
    throw new ApiError(
      400,
      "invalid-maintenance-record",
      "maintenance record is invalid.",
    );
  const id = assertSafeId(input.id, "maintenance-record-id", 180);
  const roomId = assertSafeId(input.roomId || room.id, "maintenance-room-id");
  if (roomId !== room.id)
    throw new ApiError(
      400,
      "invalid-maintenance-room",
      "maintenance record must belong to this room.",
    );
  const startDate = parseRoomDate(
    input.startDate,
    "maintenance-start-date",
    true,
  );
  const endDate = parseRoomDate(input.endDate, "maintenance-end-date", true);
  const startTime = parseRoomHour(
    input.startTime,
    "maintenance-start-time",
    -1,
  );
  const endTime = parseRoomHour(input.endTime, "maintenance-end-time", -1);
  if (endDate < startDate || endTime <= startTime)
    throw new ApiError(
      400,
      "invalid-maintenance-range",
      "maintenance range is invalid.",
    );
  return {
    id,
    roomId,
    roomName: optionalText(
      input.roomName || room.name,
      "maintenance-room-name",
      200,
    ),
    reason: requiredText(input.reason, "maintenance-reason", 200),
    startDate,
    endDate,
    startTime,
    endTime,
  };
}

async function saveSqlRoom(input) {
  const room = sanitizeAdminRoom(input.room);
  const maintenance = sanitizeMaintenanceRecord(input.maintenanceRecord, room);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await transaction
      .request()
      .input("id", sql.NVarChar(128), room.id)
      .input("name", sql.NVarChar(200), room.name)
      .input("type", sql.NVarChar(80), room.type)
      .input("capacity", sql.Int, room.capacity)
      .input("imageUrl", sql.NVarChar(sql.MAX), room.imageUrl)
      .input("isClosed", sql.Bit, room.isClosed)
      .input("reason", sql.NVarChar(200), room.closureReason || null)
      .input(
        "startDate",
        sql.Date,
        room.isClosed ? room.closureStartDate : null,
      )
      .input("endDate", sql.Date, room.isClosed ? room.closureEndDate : null)
      .input("startTime", sql.Int, room.isClosed ? room.closureStartTime : null)
      .input("endTime", sql.Int, room.isClosed ? room.closureEndTime : null)
      .query(`MERGE dbo.Rooms WITH (HOLDLOCK) AS target USING (SELECT @id AS Id) AS source ON target.Id = source.Id
        WHEN MATCHED THEN UPDATE SET Name=@name, RoomType=@type, Capacity=@capacity, ImageUrl=@imageUrl, IsClosed=@isClosed, ClosureReason=@reason, ClosureStartDate=@startDate, ClosureEndDate=@endDate, ClosureStartTime=@startTime, ClosureEndTime=@endTime, UpdatedAt=SYSUTCDATETIME()
        WHEN NOT MATCHED THEN INSERT (Id, Name, RoomType, Capacity, ImageUrl, IsClosed, ClosureReason, ClosureStartDate, ClosureEndDate, ClosureStartTime, ClosureEndTime) VALUES (@id, @name, @type, @capacity, @imageUrl, @isClosed, @reason, @startDate, @endDate, @startTime, @endTime);`);
    await transaction
      .request()
      .input("roomId", sql.NVarChar(128), room.id)
      .query("DELETE FROM dbo.RoomAmenities WHERE RoomId = @roomId;");
    for (const amenity of room.amenities)
      await transaction
        .request()
        .input("roomId", sql.NVarChar(128), room.id)
        .input("amenity", sql.NVarChar(200), amenity)
        .query(
          "INSERT INTO dbo.RoomAmenities (RoomId, Amenity) VALUES (@roomId, @amenity);",
        );
    if (maintenance)
      await transaction
        .request()
        .input("id", sql.NVarChar(180), maintenance.id)
        .input("roomId", sql.NVarChar(128), maintenance.roomId)
        .input("roomName", sql.NVarChar(200), maintenance.roomName)
        .input("reason", sql.NVarChar(200), maintenance.reason)
        .input("startDate", sql.Date, maintenance.startDate)
        .input("endDate", sql.Date, maintenance.endDate)
        .input("startTime", sql.Int, maintenance.startTime)
        .input("endTime", sql.Int, maintenance.endTime)
        .query(`MERGE dbo.RoomMaintenanceHistory WITH (HOLDLOCK) AS target USING (SELECT @id AS Id) AS source ON target.Id = source.Id
        WHEN MATCHED THEN UPDATE SET RoomId=@roomId, RoomName=@roomName, Reason=@reason, StartDate=@startDate, EndDate=@endDate, StartTime=@startTime, EndTime=@endTime
        WHEN NOT MATCHED THEN INSERT (Id, RoomId, RoomName, Reason, StartDate, EndDate, StartTime, EndTime) VALUES (@id, @roomId, @roomName, @reason, @startDate, @endDate, @startTime, @endTime);`);
    await transaction.commit();
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
  return {
    roomId: room.id,
    saved: true,
    maintenanceRecordId: maintenance?.id || null,
  };
}

async function deleteSqlRoom(input) {
  const roomId = assertSafeId(input.roomId, "room-id");
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const existing = await transaction
      .request()
      .input("roomId", sql.NVarChar(128), roomId)
      .query(
        "SELECT TOP 1 Id FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = @roomId;",
      );
    if (!existing.recordset.length)
      throw new ApiError(404, "room-not-found", "Room was not found.");
    await transaction
      .request()
      .input("roomId", sql.NVarChar(128), roomId)
      .query(
        "DELETE FROM dbo.EmailQueue WHERE BookingId IN (SELECT Id FROM dbo.Bookings WHERE RoomId = @roomId);",
      );
    const deletedBookings = await transaction
      .request()
      .input("roomId", sql.NVarChar(128), roomId)
      .query(
        "DELETE FROM dbo.Bookings WHERE RoomId = @roomId; SELECT @@ROWCOUNT AS DeletedCount;",
      );
    await transaction
      .request()
      .input("roomId", sql.NVarChar(128), roomId)
      .query(
        "DELETE FROM dbo.RoomAmenities WHERE RoomId = @roomId; DELETE FROM dbo.Rooms WHERE Id = @roomId;",
      );
    await transaction.commit();
    return {
      roomId,
      deleted: true,
      deletedRelatedBookings: deletedBookings.recordset[0]?.DeletedCount || 0,
    };
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
}

async function acquireBookingTransactionLock(transaction, bookingId) {
  const result = await transaction
    .request()
    .input("lockResource", sql.NVarChar(255), `smartroom-booking:${bookingId}`)
    .query(`DECLARE @result int;
      EXEC @result = sp_getapplock @Resource = @lockResource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
      SELECT @result AS Result;`);
  if ((result.recordset[0]?.Result ?? -999) < 0) {
    throw new ApiError(
      409,
      "booking-operation-in-progress",
      "This booking is currently being updated. Please try again.",
    );
  }
}

async function deleteSqlBooking(input) {
  const bookingId = assertBookingId(input.bookingId);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await acquireBookingTransactionLock(transaction, bookingId);
    const existing = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(
        "SELECT TOP 1 Id FROM dbo.Bookings WITH (UPDLOCK, HOLDLOCK) WHERE Id = @bookingId;",
      );
    if (!existing.recordset.length)
      throw new ApiError(404, "booking-not-found", "Booking was not found.");

    const deletedQueue = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(
        "DELETE FROM dbo.EmailQueue WHERE BookingId = @bookingId; SELECT @@ROWCOUNT AS DeletedCount;",
      );
    await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query("DELETE FROM dbo.Bookings WHERE Id = @bookingId;");

    await transaction.commit();
    return {
      bookingId,
      deleted: true,
      deletedQueuedVerificationEmail:
        (deletedQueue.recordset[0]?.DeletedCount || 0) > 0,
    };
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
}

async function sendBookingCancellationNotification(
  bookingId,
  originalBooking,
  updatedBooking,
  cancellation,
) {
  const email = assertYageoEmail(originalBooking.email, config.yageoDomain);
  const actionLabel = cancellation.action === "ended-early"
    ? "Room time released"
    : "Booking cancelled";
  const subject = `[TOKIN Smart Room] ${actionLabel} - ${originalBooking.title || originalBooking.roomName || bookingId}`;
  const notificationBooking = {
    ...updatedBooking,
    notificationType: "booking_cancellation",
  };
  const teamsFields = {
    ...buildBookingNotificationFields(bookingId, notificationBooking, config.appBaseUrl),
    cancelUrl: "",
    notificationType: "booking_cancellation",
    cancellationAction: cancellation.action,
    originalTimeRange: `${formatNotificationTime(originalBooking.startTime)} – ${formatNotificationTime(cancellation.originalEndTime)}`,
  };
  const message = buildCancellationMessage(
    bookingId,
    notificationBooking,
    cancellation,
  );

  try {
    await callFlow(
      config.emailFlowUrl,
      buildBookingFlowPayload({
        email,
        bookingId,
        booking: notificationBooking,
        subject,
        message,
        notificationType: "booking_cancellation",
        teams: teamsFields,
        teamsCard: buildCancellationAdaptiveCard(
          bookingId,
          notificationBooking,
          cancellation,
        ),
      }),
      "booking-cancellation",
    );
    await recordAuditBestEffort({
      email,
      subject,
      status: "successful",
      purpose: "Booking Cancellation",
      bookingId,
      bookingTitle: originalBooking.title || "",
      roomId: originalBooking.roomId || "",
      roomName: originalBooking.roomName || "",
    });
    return { notificationStatus: "sent" };
  } catch (cause) {
    await recordAuditBestEffort({
      email,
      subject,
      status: "failed",
      purpose: "Booking Cancellation",
      bookingId,
      bookingTitle: originalBooking.title || "",
      roomId: originalBooking.roomId || "",
      roomName: originalBooking.roomName || "",
      errorCode: cause.code || "internal",
      errorMessage: cause.message,
    });
    console.error("Booking cancellation notification failed.", {
      bookingId,
      message: cause instanceof Error ? cause.message : "Unknown error",
    });
    return {
      notificationStatus: "failed",
      notificationError: "The booking changed, but its email and Teams notice could not be sent.",
    };
  }
}

async function cancelSqlBooking(input, requesterUid) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ApiError(400, "invalid-booking", "Booking details are invalid.");
  const bookingId = assertBookingId(input.bookingId);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

  let booking;
  let updatedBooking;
  let cancellation;
  try {
    await acquireBookingTransactionLock(transaction, bookingId);
    const result = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(`SELECT TOP 1 b.*, r.Name AS RoomName
        FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
        LEFT JOIN dbo.Rooms AS r ON r.Id = b.RoomId
        WHERE b.Id = @bookingId;`);
    booking = sqlBookingFromRecord(result.recordset[0]);
    if (!booking)
      throw new ApiError(404, "booking-not-found", "Booking was not found.");
    const signedLinkIsValid = verifyBookingCancellationToken(
      input.token,
      bookingId,
      booking.endTime,
    );
    if (!signedLinkIsValid && booking.createdByUid !== requesterUid)
      throw new ApiError(
        403,
        "booking-owner-required",
        "Only the booking owner or someone with its cancellation link can cancel it.",
      );
    if (["REJECTED", "NO_SHOW"].includes(booking.status))
      throw new ApiError(
        409,
        "booking-not-cancellable",
        "This booking has already been cancelled or closed.",
      );

    const now = new Date();
    const startTime = toDate(booking.startTime);
    const originalEndTime = toDate(booking.endTime);
    if (!startTime || !originalEndTime || originalEndTime <= now)
      throw new ApiError(
        409,
        "booking-not-cancellable",
        "This booking has already ended.",
      );

    if (now <= startTime) {
      cancellation = { action: "cancelled", originalEndTime };
      await transaction
        .request()
        .input("bookingId", sql.NVarChar(128), bookingId)
        .query(`UPDATE dbo.Bookings
          SET Status = N'REJECTED', VerificationTokenHash = NULL,
              VerificationTokenCreatedAt = NULL, VerificationTokenExpiresAt = NULL,
              UpdatedAt = SYSUTCDATETIME()
          WHERE Id = @bookingId;`);
      updatedBooking = { ...booking, status: "REJECTED" };
    } else {
      cancellation = { action: "ended-early", originalEndTime };
      await transaction
        .request()
        .input("bookingId", sql.NVarChar(128), bookingId)
        .input("endTime", sql.DateTime2, now)
        .query(`UPDATE dbo.Bookings
          SET EndTime = @endTime, UpdatedAt = SYSUTCDATETIME()
          WHERE Id = @bookingId;`);
      updatedBooking = { ...booking, endTime: now, actualEndTime: now };
    }

    await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query("DELETE FROM dbo.EmailQueue WHERE BookingId = @bookingId;");
    await transaction.commit();
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }

  const notification = await sendBookingCancellationNotification(
    bookingId,
    booking,
    updatedBooking,
    cancellation,
  );
  return {
    bookingId,
    action: cancellation.action,
    status: updatedBooking.status,
    endTime: toIsoDate(updatedBooking.endTime),
    ...notification,
  };
}

async function listMascotAssignments() {
  const { start, end } = currentBangkokMonth();
  const connection = await pool.connect();
  const [manualResult, leaderboardResult] = await Promise.all([
    connection.request().query(
    "SELECT Email, MascotId FROM dbo.MascotEmailAssignments ORDER BY Email ASC;",
    ),
    connection
      .request()
      .input("periodStart", sql.DateTime2, start)
      .input("periodEnd", sql.DateTime2, end)
      .input("now", sql.DateTime2, new Date())
      .query(leaderboardScoresQuery()),
  ]);

  const assignments = new Map();
  for (const reward of monthlyMascotRewards(leaderboardResult.recordset)) {
    try {
      assignments.set(assertYageoEmail(reward.email, config.yageoDomain), reward.mascotId);
    } catch {
      // A legacy leaderboard row without a valid corporate mailbox cannot receive a mascot.
    }
  }

  for (const record of manualResult.recordset) {
    let email = "";
    try {
      email = assertYageoEmail(record.Email, config.yageoDomain);
    } catch {
      continue;
    }
    const mascotId = typeof record.MascotId === "string" ? record.MascotId.trim() : "";
    if (MASCOT_IDS.has(mascotId)) assignments.set(email, mascotId);
  }

  return Array.from(assignments, ([email, mascotId]) => ({ email, mascotId }))
    .sort((left, right) => left.email.localeCompare(right.email));
}

async function listAdminMascotAssignments() {
  const connection = await pool.connect();
  const result = await connection.request().query(
    "SELECT Email, MascotId, UpdatedBy, UpdatedAt FROM dbo.MascotEmailAssignments ORDER BY Email ASC;",
  );
  return result.recordset.flatMap((record) => {
    let email = "";
    try {
      email = assertYageoEmail(record.Email, config.yageoDomain);
    } catch {
      return [];
    }
    const mascotId = typeof record.MascotId === "string" ? record.MascotId.trim() : "";
    if (!MASCOT_IDS.has(mascotId)) return [];
    return [{
      email,
      mascotId,
      updatedBy: typeof record.UpdatedBy === "string" ? record.UpdatedBy : "",
      updatedAt: record.UpdatedAt ? new Date(record.UpdatedAt).toISOString() : null,
    }];
  });
}

async function saveMascotAssignment(input, username) {
  let email = "";
  try {
    email = assertYageoEmail(input.email, config.yageoDomain);
  } catch {
    throw new ApiError(400, "invalid-mascot-email", "Enter a valid YAGEO email address.");
  }
  const mascotId = input.mascotId;
  const connection = await pool.connect();
  if (mascotId === null || mascotId === undefined || mascotId === "") {
    await connection.request().input("email", sql.NVarChar(254), email)
      .query("DELETE FROM dbo.MascotEmailAssignments WHERE Email = @email;");
    return { email, mascotId: null, deleted: true };
  }
  if (typeof mascotId !== "string" || !MASCOT_IDS.has(mascotId))
    throw new ApiError(400, "invalid-mascot-id", "Mascot selection is invalid.");
  await connection.request()
    .input("email", sql.NVarChar(254), email)
    .input("mascotId", sql.NVarChar(40), mascotId)
    .input("username", sql.NVarChar(100), username)
    .query(`MERGE dbo.MascotEmailAssignments WITH (HOLDLOCK) AS target
      USING (SELECT @email AS Email) AS source ON target.Email = source.Email
      WHEN MATCHED THEN UPDATE SET MascotId = @mascotId, UpdatedBy = @username, UpdatedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (Email, MascotId, UpdatedBy) VALUES (@email, @mascotId, @username);`);
  return { email, mascotId, deleted: false };
}

function parseAnnouncementTargetPages(value) {
  let pages = value;
  if (typeof value === "string") {
    try {
      pages = JSON.parse(value);
    } catch {
      pages = [];
    }
  }
  if (!Array.isArray(pages)) return ["all"];
  const validPages = [...new Set(pages
    .map((page) => String(page || "").trim().toLowerCase())
    .filter((page) => ANNOUNCEMENT_TARGET_PAGES.has(page)))];
  return validPages.includes("all") ? ["all"] : validPages.length ? validPages : ["all"];
}

function sqlAnnouncementFromRecord(record) {
  return {
    id: String(record.Id),
    title: record.Title || "",
    message: record.Message || "",
    category: ANNOUNCEMENT_CATEGORIES.has(record.Category) ? record.Category : "info",
    imageUrl: record.ImageUrl || "",
    buttonText: record.ButtonText || "",
    buttonUrl: record.ButtonUrl || "",
    startAt: toIsoDate(record.StartAt),
    endAt: toIsoDate(record.EndAt),
    isActive: Boolean(record.IsActive),
    showOnce: Boolean(record.ShowOnce),
    targetPages: parseAnnouncementTargetPages(record.TargetPages),
    audience: ANNOUNCEMENT_AUDIENCES.has(record.Audience) ? record.Audience : "all",
    priority: Number.isInteger(record.Priority) ? record.Priority : Number(record.Priority || 0),
    createdAt: toIsoDate(record.CreatedAt),
    updatedAt: toIsoDate(record.UpdatedAt),
    publishedAt: toIsoDate(record.PublishedAt),
    disabledAt: toIsoDate(record.DisabledAt),
  };
}

function parseAnnouncementTime(value, name) {
  if (typeof value !== "string" || value.length > 64)
    throw new ApiError(400, `invalid-${name}`, `${name} must be a valid ISO date-time.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    throw new ApiError(400, `invalid-${name}`, `${name} must be a valid ISO date-time.`);
  return date;
}

function validateAnnouncementUrl(value, name, maxLength, allowRelative = false) {
  const text = optionalText(value, name, maxLength);
  if (!text) return "";
  if (allowRelative && /^\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*$/.test(text) && !text.startsWith("//"))
    return text;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new ApiError(400, `invalid-${name}`, `${name} must be a valid HTTPS URL.`);
  }
  if (url.protocol !== "https:")
    throw new ApiError(400, `invalid-${name}`, `${name} must use HTTPS.`);
  return url.toString();
}

function normalizeAnnouncementInput(input) {
  const id = input.id ? requiredText(input.id, "announcement-id", 128) : crypto.randomUUID();
  const title = requiredText(input.title, "announcement-title", 160);
  const message = requiredText(input.message, "announcement-message", 2000);
  const category = optionalText(input.category || "info", "announcement-category", 40).toLowerCase();
  if (!ANNOUNCEMENT_CATEGORIES.has(category))
    throw new ApiError(400, "invalid-announcement-category", "Select a valid announcement category.");

  const rawPages = Array.isArray(input.targetPages) ? input.targetPages : [];
  const targetPages = [...new Set(rawPages
    .map((page) => String(page || "").trim().toLowerCase())
    .filter((page) => ANNOUNCEMENT_TARGET_PAGES.has(page)))];
  if (targetPages.length === 0)
    throw new ApiError(400, "invalid-announcement-pages", "Select at least one valid announcement page.");
  const normalizedPages = targetPages.includes("all") ? ["all"] : targetPages;

  const audience = optionalText(input.audience || "all", "announcement-audience", 30).toLowerCase();
  if (!ANNOUNCEMENT_AUDIENCES.has(audience))
    throw new ApiError(400, "invalid-announcement-audience", "Select a valid announcement audience.");

  const startAt = parseAnnouncementTime(input.startAt, "announcement-start");
  const endAt = parseAnnouncementTime(input.endAt, "announcement-end");
  if (endAt <= startAt)
    throw new ApiError(400, "invalid-announcement-dates", "Announcement end time must be after its start time.");

  const buttonText = optionalText(input.buttonText, "announcement-button-text", 80);
  const buttonUrl = validateAnnouncementUrl(input.buttonUrl, "announcement-button-url", 2048, true);
  if (Boolean(buttonText) !== Boolean(buttonUrl))
    throw new ApiError(400, "invalid-announcement-button", "Button text and URL must both be provided, or both left blank.");

  const priority = Number(input.priority ?? 0);
  if (!Number.isInteger(priority) || priority < 0 || priority > 9999)
    throw new ApiError(400, "invalid-announcement-priority", "Announcement priority must be an integer from 0 to 9999.");

  return {
    id,
    title,
    message,
    category,
    imageUrl: validateAnnouncementUrl(input.imageUrl, "announcement-image-url", 2048, true),
    buttonText,
    buttonUrl,
    startAt,
    endAt,
    isActive: input.isActive === true,
    showOnce: input.showOnce === true,
    targetPages: normalizedPages,
    audience,
    priority,
  };
}

async function listSqlAnnouncements() {
  const connection = await pool.connect();
  const result = await connection.request().query(`SELECT TOP (200) Id, Title, Message, Category, ImageUrl, ButtonText, ButtonUrl,
      StartAt, EndAt, IsActive, ShowOnce, TargetPages, Audience, Priority,
      CreatedAt, UpdatedAt, PublishedAt, DisabledAt
    FROM dbo.Announcements
    ORDER BY UpdatedAt DESC, Id ASC;`);
  return result.recordset.map(sqlAnnouncementFromRecord);
}

async function saveSqlAnnouncement(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ApiError(400, "invalid-announcement", "Announcement details are invalid.");
  const announcement = normalizeAnnouncementInput(input);
  const connection = await pool.connect();
  const existingResult = await connection.request()
    .input("id", sql.NVarChar(128), announcement.id)
    .query("SELECT TOP 1 IsActive, CreatedAt, PublishedAt, DisabledAt FROM dbo.Announcements WHERE Id = @id;");
  const existing = existingResult.recordset[0] || null;
  const now = new Date();
  const createdAt = existing?.CreatedAt || now;
  const publishedAt = announcement.isActive && !existing?.IsActive
    ? now
    : existing?.PublishedAt || null;
  const disabledAt = !announcement.isActive && existing?.IsActive
    ? now
    : existing?.DisabledAt || null;

  await connection.request()
    .input("id", sql.NVarChar(128), announcement.id)
    .input("title", sql.NVarChar(200), announcement.title)
    .input("message", sql.NVarChar(sql.MAX), announcement.message)
    .input("category", sql.NVarChar(40), announcement.category)
    .input("imageUrl", sql.NVarChar(sql.MAX), announcement.imageUrl)
    .input("buttonText", sql.NVarChar(100), announcement.buttonText)
    .input("buttonUrl", sql.NVarChar(2048), announcement.buttonUrl)
    .input("startAt", sql.DateTime2, announcement.startAt)
    .input("endAt", sql.DateTime2, announcement.endAt)
    .input("isActive", sql.Bit, announcement.isActive)
    .input("showOnce", sql.Bit, announcement.showOnce)
    .input("targetPages", sql.NVarChar(sql.MAX), JSON.stringify(announcement.targetPages))
    .input("audience", sql.NVarChar(30), announcement.audience)
    .input("priority", sql.Int, announcement.priority)
    .input("createdAt", sql.DateTime2, createdAt)
    .input("updatedAt", sql.DateTime2, now)
    .input("publishedAt", sql.DateTime2, publishedAt)
    .input("disabledAt", sql.DateTime2, disabledAt)
    .query(`MERGE dbo.Announcements WITH (HOLDLOCK) AS target
      USING (SELECT @id AS Id) AS source ON target.Id = source.Id
      WHEN MATCHED THEN UPDATE SET Title = @title, Message = @message,
        Category = @category, ImageUrl = @imageUrl, ButtonText = @buttonText,
        ButtonUrl = @buttonUrl, StartAt = @startAt, EndAt = @endAt,
        IsActive = @isActive, ShowOnce = @showOnce, TargetPages = @targetPages,
        Audience = @audience, Priority = @priority, UpdatedAt = @updatedAt,
        PublishedAt = @publishedAt, DisabledAt = @disabledAt
      WHEN NOT MATCHED THEN INSERT (Id, Title, Message, Category, ImageUrl,
        ButtonText, ButtonUrl, StartAt, EndAt, IsActive, ShowOnce, TargetPages,
        Audience, Priority, CreatedAt, UpdatedAt, PublishedAt, DisabledAt)
      VALUES (@id, @title, @message, @category, @imageUrl, @buttonText,
        @buttonUrl, @startAt, @endAt, @isActive, @showOnce, @targetPages,
        @audience, @priority, @createdAt, @updatedAt, @publishedAt, @disabledAt);`);

  const savedResult = await connection.request()
    .input("id", sql.NVarChar(128), announcement.id)
    .query(`SELECT TOP 1 Id, Title, Message, Category, ImageUrl, ButtonText, ButtonUrl,
        StartAt, EndAt, IsActive, ShowOnce, TargetPages, Audience, Priority,
        CreatedAt, UpdatedAt, PublishedAt, DisabledAt
      FROM dbo.Announcements WHERE Id = @id;`);
  return sqlAnnouncementFromRecord(savedResult.recordset[0]);
}

async function deleteSqlAnnouncement(idValue) {
  const id = requiredText(idValue, "announcement-id", 128);
  const connection = await pool.connect();
  const result = await connection.request()
    .input("id", sql.NVarChar(128), id)
    .query("DELETE FROM dbo.Announcements WHERE Id = @id;");
  if (!result.rowsAffected?.[0])
    throw new ApiError(404, "announcement-not-found", "Announcement was not found.");
  return { id, deleted: true };
}

async function getActiveSqlAnnouncement(pageValue, audienceValue) {
  const page = String(pageValue || "dashboard").trim().toLowerCase();
  const audience = String(audienceValue || "guests").trim().toLowerCase();
  if (!ANNOUNCEMENT_TARGET_PAGES.has(page))
    throw new ApiError(400, "invalid-announcement-page", "This announcement page is not supported.");
  if (!ANNOUNCEMENT_AUDIENCES.has(audience) || audience === "all")
    throw new ApiError(400, "invalid-announcement-audience", "Announcement audience must be guests or logged_in.");

  const connection = await pool.connect();
  const result = await connection.request()
    .input("now", sql.DateTime2, new Date())
    .input("audience", sql.NVarChar(30), audience)
    .query(`SELECT TOP (200) Id, Title, Message, Category, ImageUrl, ButtonText, ButtonUrl,
        StartAt, EndAt, IsActive, ShowOnce, TargetPages, Audience, Priority,
        CreatedAt, UpdatedAt, PublishedAt, DisabledAt
      FROM dbo.Announcements
      WHERE IsActive = 1 AND StartAt <= @now AND EndAt >= @now
        AND Audience IN (N'all', @audience)
      ORDER BY Priority DESC, UpdatedAt DESC, Id ASC;`);
  const match = result.recordset
    .map(sqlAnnouncementFromRecord)
    .find((announcement) => announcement.targetPages.includes("all") || announcement.targetPages.includes(page));
  return { announcement: match || null };
}

async function runAdminTool(session, input) {
  const tool = typeof input.tool === "string" ? input.tool : "";
  const payload =
    input.payload && typeof input.payload === "object" ? input.payload : {};
  const requireSuperAdmin = () => {
    if (session.role !== "SUPER_ADMIN")
      throw new ApiError(
        403,
        "admin-role-required",
        "Only super admins can run this administrative action.",
      );
  };
  if (tool === "send_test_email") {
    requireSuperAdmin();
    return sendAdminTestEmail(payload.email);
  }
  if (tool === "force_send_booking_email") {
    requireSuperAdmin();
    return forceSendBookingEmail(payload.bookingId, session.username);
  }
  if (tool === "update_booking_verify_status") {
    if (payload.allBookings === true) requireSuperAdmin();
    return updateBookingVerificationStatus(payload);
  }
  if (
    tool === "save_room" ||
    tool === "save_room_as_admin" ||
    tool === "save_room_maintenance"
  ) {
    if (session.role !== "SUPER_ADMIN")
      throw new ApiError(
        403,
        "admin-role-required",
        "Only super admins can manage rooms.",
      );
    return saveSqlRoom(payload);
  }
  if (tool === "delete_room" || tool === "delete_room_as_admin") {
    if (session.role !== "SUPER_ADMIN")
      throw new ApiError(
        403,
        "admin-role-required",
        "Only super admins can manage rooms.",
      );
    return deleteSqlRoom(payload);
  }
  if (tool === "delete_booking" || tool === "delete_booking_as_admin") {
    requireSuperAdmin();
    return deleteSqlBooking(payload);
  }
  if (tool === "save_email_mascot_assignment") {
    requireSuperAdmin();
    return saveMascotAssignment(payload, session.username);
  }
  if (tool === "list_announcements")
    return { announcements: await listSqlAnnouncements() };
  if (tool === "save_announcement")
    return { announcement: await saveSqlAnnouncement(payload.announcement) };
  if (tool === "delete_announcement")
    return deleteSqlAnnouncement(payload.id || payload.announcementId);
  throw new ApiError(
    400,
    "unsupported-admin-tool",
    "This admin tool has not been migrated yet.",
  );
}

async function listAdminEmailHistory(limitValue) {
  const limit = Number.isInteger(limitValue)
    ? Math.min(Math.max(limitValue, 1), 200)
    : 200;
  const connection = await pool.connect();
  const result = await connection
    .request()
    .input("limit", sql.Int, limit)
    .query(
      "SELECT TOP (@limit) Id, RecipientEmail, Subject, Purpose, Status, RelatedBookingId, RelatedBookingTitle, RelatedRoomId, RelatedRoomName, ErrorCode, ErrorMessage, CreatedAt FROM dbo.EmailAudit ORDER BY CreatedAt DESC;",
    );
  return result.recordset.map((record) => ({
    id: String(record.Id),
    recipientEmail: record.RecipientEmail,
    recipientName: "",
    subject: record.Subject,
    purpose: record.Purpose,
    sentAt: record.CreatedAt,
    status: record.Status,
    relatedBookingId: record.RelatedBookingId || "",
    relatedBookingTitle: record.RelatedBookingTitle || "",
    relatedRoomId: record.RelatedRoomId || "",
    relatedRoomName: record.RelatedRoomName || "",
    errorCode: record.ErrorCode || "",
    errorMessage: record.ErrorMessage || "",
    createdAt: record.CreatedAt,
  }));
}

function missedCheckInArchive(bookingId, booking) {
  return {
    ...booking,
    id: bookingId,
    originalBookingId: bookingId,
    originalStatus: booking.status || "",
    status: "MISSED_CHECK_IN",
    missedCheckInAt: new Date().toISOString(),
    archivedAt: new Date().toISOString(),
    archivedReason: "Missed check-in window",
    archivedFromPath: `bookings/${bookingId}`,
    createdAt: booking.createdAt || new Date().toISOString(),
  };
}

async function archiveExpiredBooking(bookingId) {
  const id = assertBookingId(bookingId);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const result = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), id)
      .query(
        "SELECT TOP 1 * FROM dbo.Bookings WITH (UPDLOCK, HOLDLOCK) WHERE Id = @bookingId;",
      );
    const booking = sqlBookingFromRecord(result.recordset[0]);
    if (!booking) {
      const history = await transaction
        .request()
        .input("bookingId", sql.NVarChar(128), id)
        .query(
          "SELECT TOP 1 Id FROM dbo.MissedCheckInHistory WHERE Id = @bookingId;",
        );
      await transaction.commit();
      return history.recordset.length > 0;
    }
    if (
      ["REJECTED", "VERIFIED", "NO_SHOW"].includes(booking.status) ||
      booking.actualStartTime ||
      getCheckInWindowState(booking).state !== "expired"
    ) {
      await transaction.commit();
      return false;
    }
    const payload = JSON.stringify(
      missedCheckInArchive(id, sqlBookingFromRecord(result.recordset[0])),
    );
    await transaction
      .request()
      .input("id", sql.NVarChar(128), id)
      .input("payload", sql.NVarChar(sql.MAX), payload)
      .query(`MERGE dbo.MissedCheckInHistory WITH (HOLDLOCK) AS target
        USING (SELECT @id AS Id) AS source ON target.Id = source.Id
        WHEN NOT MATCHED THEN INSERT (Id, OriginalBookingId, Payload, ArchivedAt, ArchiveReason)
          VALUES (@id, @id, @payload, SYSUTCDATETIME(), N'Missed check-in window');
        DELETE FROM dbo.Bookings WHERE Id = @id;`);
    await transaction.commit();
    return true;
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
}

async function finalizePastIncompleteSqlBookings() {
  const todayStart = currentBangkokDayStart();
  const connection = await pool.connect();
  const result = await connection
    .request()
    .input("todayStart", sql.DateTime2, todayStart)
    .query(`UPDATE dbo.Bookings
      SET ActualEndTime = EndTime, UpdatedAt = SYSUTCDATETIME()
      WHERE StartTime < @todayStart
        AND ActualStartTime IS NOT NULL
        AND ActualEndTime IS NULL
        AND Status NOT IN (N'REJECTED', N'NO_SHOW');`);
  const finalizedCount = result.rowsAffected?.[0] || 0;
  if (finalizedCount > 0)
    console.info("Finalized past incomplete SQL bookings.", {
      count: finalizedCount,
    });
  return finalizedCount;
}

async function maintainSqlBookingHistory() {
  try {
    await finalizePastIncompleteSqlBookings();
  } catch (cause) {
    console.error("SQL booking history maintenance failed.", {
      message: cause?.message || String(cause),
    });
  }
}

async function processQueue() {
  const bookingIds = await claimDueVerificationEmails();
  for (const bookingId of bookingIds) {
    try {
      const booking = await loadSqlBooking(bookingId);
      if (!booking) {
        await finishQueuedVerificationEmail(
          bookingId,
          "cancelled",
          "Booking no longer exists.",
        );
        continue;
      }
      const windowState = getCheckInWindowState(booking);
      if (booking.status !== "CONFIRMED" || windowState.state === "expired") {
        await finishQueuedVerificationEmail(
          bookingId,
          "cancelled",
          "Booking is no longer eligible for verification email.",
        );
        continue;
      }
      if (windowState.state !== "active") {
        await finishQueuedVerificationEmail(bookingId, "queued");
        continue;
      }
      await deliverSqlBookingEmail(bookingId, booking);
      await finishQueuedVerificationEmail(bookingId, "sent");
    } catch (cause) {
      await finishQueuedVerificationEmail(
        bookingId,
        "failed",
        cause instanceof Error ? cause.message : "Email processing failed.",
      );
      console.error("queued verification email failed", {
        bookingId,
        message: cause instanceof Error ? cause.message : "Unknown error",
      });
    }
  }
}

async function verifyBookingToken(input) {
  const bookingId =
    typeof input.bookingId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(input.bookingId)
      ? input.bookingId
      : "";
  const token = typeof input.token === "string" ? input.token : "";
  if (!bookingId || !token)
    throw new ApiError(
      400,
      "invalid-verification-link",
      "Verification link is invalid.",
    );
  const ref = db.collection("bookings").doc(bookingId);
  let result;
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists)
      throw new ApiError(
        404,
        "booking-not-found",
        "Booking was not found or has already been released.",
      );
    const booking = snapshot.data() || {};
    const suppliedHash = hashToken(token);
    const activeHash =
      typeof booking.verificationTokenHash === "string"
        ? booking.verificationTokenHash
        : "";
    const usedHash =
      typeof booking.verificationTokenUsedHash === "string"
        ? booking.verificationTokenUsedHash
        : "";
    const matches = (value) =>
      value.length === suppliedHash.length &&
      value.length > 0 &&
      require("node:crypto").timingSafeEqual(
        Buffer.from(value, "hex"),
        Buffer.from(suppliedHash, "hex"),
      );
    if (booking.status === "VERIFIED" || booking.actualStartTime) {
      if (!matches(usedHash))
        throw new ApiError(
          403,
          "invalid-verification-token",
          "Verification link is invalid.",
        );
      result = { title: booking.title || "", alreadyVerified: true };
      return;
    }
    const windowState = getCheckInWindowState(booking);
    if (windowState.state === "too-early")
      throw new ApiError(
        412,
        "check-in-not-available",
        "Check-in is not available yet.",
      );
    if (windowState.state === "expired")
      throw new ApiError(
        410,
        "check-in-expired",
        "The check-in window has expired.",
      );
    if (!matches(activeHash)) {
      throw new ApiError(
        403,
        "invalid-verification-token",
        "Verification link is invalid.",
      );
    }
    const expiresAt = toDate(booking.verificationTokenExpiresAt);
    if (expiresAt && expiresAt.getTime() < Date.now())
      throw new ApiError(
        410,
        "verification-token-expired",
        "Verification link has expired.",
      );
    transaction.update(ref, {
      status: "VERIFIED",
      actualStartTime: FieldValue.serverTimestamp(),
      verifiedAt: FieldValue.serverTimestamp(),
      verificationTokenUsedHash: suppliedHash,
      verificationTokenHash: FieldValue.delete(),
      verificationTokenCreatedAt: FieldValue.delete(),
      verificationTokenExpiresAt: FieldValue.delete(),
      verifyUrl: FieldValue.delete(),
    });
    result = { title: booking.title || "", alreadyVerified: false };
  });
  return result;
}

function verificationTokenMatches(expectedHash, suppliedHash) {
  if (
    typeof expectedHash !== "string" ||
    expectedHash.length !== suppliedHash.length
  )
    return false;
  return crypto.timingSafeEqual(
    Buffer.from(expectedHash, "utf8"),
    Buffer.from(suppliedHash, "utf8"),
  );
}

async function getSqlVerificationContext(bookingId, token) {
  const id = assertBookingId(bookingId);
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
    throw new ApiError(
      401,
      "verification-token-required",
      "A valid verification link is required.",
    );
  }
  const booking = await loadSqlBooking(id);
  if (!booking) return null;
  const suppliedHash = hashToken(token);
  const expectedHash =
    booking.status === "VERIFIED" || booking.actualStartTime
      ? booking.verificationTokenUsedHash
      : booking.verificationTokenHash;
  if (!verificationTokenMatches(expectedHash, suppliedHash)) {
    throw new ApiError(
      403,
      "invalid-verification-token",
      "Verification link is invalid.",
    );
  }
  const expiresAt = toDate(booking.verificationTokenExpiresAt);
  if (
    !(booking.status === "VERIFIED" || booking.actualStartTime) &&
    expiresAt &&
    expiresAt.getTime() < Date.now()
  ) {
    throw new ApiError(
      410,
      "verification-token-expired",
      "Verification link has expired.",
    );
  }
  return {
    id: booking.id,
    title: booking.title,
    roomId: booking.roomId,
    startTime: booking.startTime,
    endTime: booking.endTime,
    status: booking.status,
    actualStartTime: booking.actualStartTime,
    verificationWindowOpenedAt: booking.verificationWindowOpenedAt,
    verificationWindowClosedAt: booking.verificationWindowClosedAt,
  };
}

async function verifySqlBookingToken(input) {
  const bookingId = typeof input.bookingId === "string" ? input.bookingId : "";
  const token = typeof input.token === "string" ? input.token : "";
  if (!bookingId || !token)
    throw new ApiError(
      400,
      "invalid-verification-link",
      "Verification link is invalid.",
    );
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const result = await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), assertBookingId(bookingId))
      .query(
        `SELECT TOP 1 * FROM dbo.Bookings WITH (UPDLOCK, HOLDLOCK) WHERE Id = @bookingId;`,
      );
    const booking = sqlBookingFromRecord(result.recordset[0]);
    if (!booking) {
      await transaction.rollback();
      return null;
    }
    const suppliedHash = hashToken(token);
    const activeHash = booking.verificationTokenHash || "";
    const usedHash = booking.verificationTokenUsedHash || "";
    const matches = (value) =>
      value.length === suppliedHash.length &&
      value.length > 0 &&
      require("node:crypto").timingSafeEqual(
        Buffer.from(value, "hex"),
        Buffer.from(suppliedHash, "hex"),
      );
    if (booking.status === "VERIFIED" || booking.actualStartTime) {
      if (!matches(usedHash))
        throw new ApiError(
          403,
          "invalid-verification-token",
          "Verification link is invalid.",
        );
      await transaction.commit();
      return { title: booking.title, alreadyVerified: true };
    }
    const windowState = getCheckInWindowState(booking);
    if (windowState.state === "too-early")
      throw new ApiError(
        412,
        "check-in-not-available",
        "Check-in is not available yet.",
      );
    if (windowState.state === "expired")
      throw new ApiError(
        410,
        "check-in-expired",
        "Check-in window has expired.",
      );
    if (!matches(activeHash))
      throw new ApiError(
        403,
        "invalid-verification-token",
        "Verification link is invalid.",
      );
    await transaction
      .request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .input("hash", sql.Char(64), suppliedHash)
      .query(
        `UPDATE dbo.Bookings SET Status = N'VERIFIED', ActualStartTime = SYSUTCDATETIME(), VerifiedAt = SYSUTCDATETIME(), VerificationTokenUsedHash = @hash, VerificationTokenHash = NULL, UpdatedAt = SYSUTCDATETIME() WHERE Id = @bookingId;`,
      );
    await transaction.commit();
    return { title: booking.title, alreadyVerified: false };
  } catch (cause) {
    await transaction.rollback().catch(() => undefined);
    throw cause;
  }
}

const requestHandler = async (request, response) => {
  try {
    if (!requireOrigin(request, response)) return;
    if (request.method === "OPTIONS") {
      const preflightHeaders = {
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "content-type, authorization",
      };
      if (
        request.headers["access-control-request-private-network"] === "true"
      ) {
        preflightHeaders["access-control-allow-private-network"] = "true";
        response.setHeader(
          "vary",
          "Origin, Access-Control-Request-Private-Network",
        );
      }
      response.writeHead(204, preflightHeaders);
      return response.end();
    }
    limit(request);
    const url = new URL(request.url, "http://local");
    if (request.method === "GET" && url.pathname === "/health")
      return json(response, 200, createHealthResponse());
    if (request.method === "POST" && url.pathname === "/api/admin/session")
      return json(response, 200, {
        success: true,
        data: await loginAdmin(request, await body(request)),
      });
    if (
      request.method === "POST" &&
      url.pathname === "/api/admin/session/heartbeat"
    ) {
      const session = await requireAdminSession(request);
      return json(response, 200, {
        success: true,
        data: { lastSeenAt: new Date().toISOString(), username: session.username },
      });
    }
    if (
      request.method === "POST" &&
      url.pathname === "/api/admin/session/logout"
    ) {
      const session = await requireAdminSession(request);
      await revokeAdminSession(session);
      return json(response, 200, { success: true, data: { revoked: true } });
    }
    if (request.method === "GET" && url.pathname === "/api/admin/sessions") {
      return json(response, 200, {
        success: true,
        data: await listAdminSessions(await requireAdminSession(request)),
      });
    }
    if (request.method === "POST" && url.pathname === "/api/admin/tools")
      return json(response, 200, {
        success: true,
        data: await runAdminTool(
          await requireAdminSession(request),
          await body(request),
        ),
      });
    if (
      request.method === "GET" &&
      url.pathname === "/api/admin/email-history"
    ) {
      await requireAdminSession(request);
      const requestedLimit = url.searchParams.has("limit")
        ? Number(url.searchParams.get("limit"))
        : undefined;
      return json(response, 200, {
        success: true,
        data: { history: await listAdminEmailHistory(requestedLimit) },
      });
    }
    if (
      request.method === "GET" &&
      url.pathname === "/api/admin/mascot-assignments"
    ) {
      const session = await requireAdminSession(request);
      if (session.role !== "SUPER_ADMIN")
        throw new ApiError(
          403,
          "admin-role-required",
          "Only super admins can view mascot assignments.",
        );
      return json(response, 200, {
        success: true,
        data: { assignments: await listAdminMascotAssignments() },
      });
    }
    if (request.method === "GET" && url.pathname === "/api/mailboxes") {
      await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: {
          users: await searchMailboxes(url.searchParams.get("query") || ""),
        },
      });
    }
    if (request.method === "POST" && url.pathname === "/api/mailboxes/lookup") {
      await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: await lookupMailbox((await body(request)).email),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/rooms") {
      await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: { rooms: await listSqlRooms() },
      });
    }
    if (
      request.method === "GET" &&
      url.pathname === "/api/announcements/active"
    ) {
      return json(response, 200, {
        success: true,
        data: await getActiveSqlAnnouncement(
          url.searchParams.get("page"),
          url.searchParams.get("audience"),
        ),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/bookings") {
      const user = await requireFirebaseUser(request);
      const from = parseDateFilter(url.searchParams.get("from"), "from");
      const end = parseDateFilter(url.searchParams.get("end"), "end");
      if (from && end && end < from)
        throw new ApiError(
          400,
          "invalid-date-range",
          "end must be on or after from.",
        );
      return json(response, 200, {
        success: true,
        data: { bookings: await listSqlBookings(from, end, user.uid) },
      });
    }
    if (
      request.method === "GET" &&
      /^\/api\/bookings\/[^/]+\/cancellation-context$/.test(url.pathname)
    ) {
      await requireFirebaseUser(request);
      const bookingId = decodeURIComponent(url.pathname.split("/")[3]);
      return json(response, 200, {
        success: true,
        data: await getSqlCancellationContext(
          bookingId,
          url.searchParams.get("token"),
        ),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/leaderboard") {
      await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: await listSqlLeaderboard(),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/mascot-assignments") {
      await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: { assignments: await listMascotAssignments() },
      });
    }
    if (
      request.method === "POST" &&
      /^\/api\/bookings\/[^/]+\/archive-expired$/.test(url.pathname)
    ) {
      await requireFirebaseUser(request);
      const bookingId = decodeURIComponent(url.pathname.split("/")[3]);
      return json(response, 200, {
        success: true,
        data: { bookingId, archived: await archiveExpiredBooking(bookingId) },
      });
    }
    if (
      request.method === "GET" &&
      url.pathname === "/api/room-maintenance-history"
    ) {
      await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: { history: await listSqlRoomMaintenanceHistory() },
      });
    }
    if (request.method === "POST" && url.pathname === "/api/bookings") {
      const user = await requireFirebaseUser(request);
      return json(response, 201, {
        success: true,
        data: await createSqlBooking(await body(request), user.uid),
      });
    }
    if (
      request.method === "POST" &&
      url.pathname === "/api/bookings/cancel"
    ) {
      const user = await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: await cancelSqlBooking(await body(request), user.uid),
      });
    }
    if (
      request.method === "GET" &&
      /^\/api\/bookings\/[^/]+\/verification-context$/.test(url.pathname)
    ) {
      const bookingId = url.pathname.split("/")[3];
      const context = await getSqlVerificationContext(
        bookingId,
        url.searchParams.get("token"),
      );
      if (!context)
        throw new ApiError(404, "booking-not-found", "Booking was not found.");
      return json(response, 200, { success: true, data: context });
    }
    if (
      request.method === "POST" &&
      url.pathname === "/api/booking-verification-emails"
    ) {
      const user = await requireFirebaseUser(request);
      return json(response, 200, {
        success: true,
        data: await queueOrSendBookingEmail(await body(request), user.uid),
      });
    }
    if (
      request.method === "POST" &&
      url.pathname === "/api/bookings/verify-token"
    ) {
      const input = await body(request);
      const sqlResult = await verifySqlBookingToken(input);
      return json(response, 200, {
        success: true,
        data: sqlResult || (await verifyBookingToken(input)),
      });
    }
    throw new ApiError(404, "not-found", "Endpoint was not found.");
  } catch (cause) {
    error(response, cause);
  }
};

const server = config.tlsPfxPath
  ? https.createServer(
      {
        pfx: fs.readFileSync(config.tlsPfxPath),
        passphrase: config.tlsPfxPassword,
        minVersion: "TLSv1.2",
      },
      requestHandler,
    )
  : http.createServer(requestHandler);

server.listen(config.port, config.listenHost, () =>
  console.log(
    `Smart Room portable API listening on ${config.tlsPfxPath ? "https" : "http"}://${config.listenHost}:${config.port}`,
  ),
);
void maintainSqlBookingHistory();
setInterval(maintainSqlBookingHistory, 60_000).unref();
setInterval(
  () =>
    processQueue().catch((cause) =>
      console.error("background email processing failed", {
        message: cause.message,
      }),
    ),
  60_000,
).unref();

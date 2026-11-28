const crypto = require("crypto");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const PROJECT_ID = "sutsmartbus-495306";
const DATABASE_ID = "ai-studio-28114784-a066-482c-9738-dfb6c9d68ce0";
const DEFAULT_BOOTSTRAP_PASSWORD_HASH = "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3";
const BOOTSTRAP_SUPER_ADMINS = [
  { id: "admin1", username: "admin", password: DEFAULT_BOOTSTRAP_PASSWORD_HASH, role: "SUPER_ADMIN" },
];
const BOOTSTRAP_ADMINS = [
  ...BOOTSTRAP_SUPER_ADMINS,
  { id: "approver1", username: "approver", password: DEFAULT_BOOTSTRAP_PASSWORD_HASH, role: "APPROVER" },
];

admin.initializeApp();
const db = getFirestore(DATABASE_ID);
const DEFAULT_YAGEO_EMAIL_DOMAIN = "yageo.com";
const TOKEN_BYTES = 32;
const TOKEN_TTL_AFTER_END_MS = 24 * 60 * 60 * 1000;
const EMAIL_RESEND_COOLDOWN_MS = 2 * 60 * 1000;
const EMAIL_HISTORY_RETENTION_DAYS = 7;
const EMAIL_HISTORY_CLEANUP_BATCH_SIZE = 500;
const ANNOUNCEMENT_TARGET_PAGES = new Set(["all", "dashboard", "status", "timeline", "grid"]);
const ANNOUNCEMENT_AUDIENCES = new Set(["all", "guests", "logged_in"]);
const ANNOUNCEMENT_CATEGORIES = new Set(["info", "alert", "warning", "success", "maintenance", "event"]);

const CHECK_IN_WINDOW_BEFORE_MS = 15 * 60 * 1000;
const CHECK_IN_WINDOW_AFTER_MS = 15 * 60 * 1000;
const POWER_AUTOMATE_VERIFICATION_FLOW_URL = defineSecret("POWER_AUTOMATE_VERIFICATION_FLOW_URL");
const POWER_AUTOMATE_USER_LOOKUP_FLOW_URL = defineSecret("POWER_AUTOMATE_USER_LOOKUP_FLOW_URL");
const DEFAULT_APP_BASE_URL = "https://tokinsmartroom-495306.web.app/";
const LEGACY_APP_BASE_URLS = new Set([
  "https://tokinsmartroom.web.app",
  "https://sutsmartbus-495306.web.app",
]);
const APP_BASE_URL = getConfiguredAppBaseUrl();
const APP_CORS_ORIGINS = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  /^http:\/\/10\.\d+\.\d+\.\d+:\d+$/,
  /^http:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+:\d+$/,
  /^http:\/\/192\.168\.\d+\.\d+:\d+$/,
  /^https:\/\/.*\.web\.app$/,
  /^https:\/\/.*\.firebaseapp\.com$/,
  APP_BASE_URL || null,
].filter(Boolean);
const APP_HTTPS_OPTIONS = {
  region: "us-central1",
  invoker: "public",
  cors: APP_CORS_ORIGINS,
};
const EMAIL_HTTPS_OPTIONS = {
  ...APP_HTTPS_OPTIONS,
  secrets: [POWER_AUTOMATE_VERIFICATION_FLOW_URL],
};
const INTERNAL_TOOL_HTTPS_OPTIONS = {
  ...APP_HTTPS_OPTIONS,
};
const INTERNAL_TOOL_EMAIL_HTTPS_OPTIONS = {
  ...APP_HTTPS_OPTIONS,
  secrets: [POWER_AUTOMATE_VERIFICATION_FLOW_URL],
};
const USER_LOOKUP_HTTPS_OPTIONS = {
  ...APP_HTTPS_OPTIONS,
  secrets: [POWER_AUTOMATE_USER_LOOKUP_FLOW_URL],
};

function isLocalOrLegacyAppUrl(value) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return url.protocol !== "https:" ||
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
      LEGACY_APP_BASE_URLS.has(url.origin);
  } catch (error) {
    return true;
  }
}

function getConfiguredAppBaseUrl() {
  const configuredUrl = (process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || DEFAULT_APP_BASE_URL).trim().replace(/\/+$/, "");
  return isLocalOrLegacyAppUrl(configuredUrl) ? DEFAULT_APP_BASE_URL.replace(/\/+$/, "") : configuredUrl;
}

function getYageoEmailDomain() {
  return (process.env.YAGEO_EMAIL_DOMAIN || DEFAULT_YAGEO_EMAIL_DOMAIN).toLowerCase();
}

function assertYageoEmail(value) {
  const email = assertString(value, "email").toLowerCase();
  const domain = getYageoEmailDomain().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^[^\\s@]+@${domain}$`, "i");

  if (!pattern.test(email) || email.length > 254) {
    throw new HttpsError("invalid-argument", `email must be a valid @${getYageoEmailDomain()} address.`);
  }

  return email;
}

function createToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString("base64url");
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

function constantTimeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }

  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch (error) {
    return false;
  }
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getTokenExpiresAt(bookingData) {
  const endTime = toDate(bookingData.endTime);
  const fallback = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const expiryMs = endTime ? endTime.getTime() + TOKEN_TTL_AFTER_END_MS : fallback;
  return new Date(Math.max(Date.now() + TOKEN_TTL_AFTER_END_MS, expiryMs));
}

function getCheckInWindow(booking) {
  const startTime = toDate(booking.startTime);
  if (!startTime) return null;

  const createdAt = toDate(booking.createdAt);
  const baseClosesAtMs = startTime.getTime() + CHECK_IN_WINDOW_AFTER_MS;
  const graceClosesAtMs = createdAt ? createdAt.getTime() + CHECK_IN_WINDOW_AFTER_MS : baseClosesAtMs;
  const closesAtMs = Math.max(baseClosesAtMs, graceClosesAtMs);

  return {
    startTime,
    opensAt: new Date(startTime.getTime() - CHECK_IN_WINDOW_BEFORE_MS),
    closesAt: new Date(closesAtMs),
  };
}

function getCheckInWindowState(booking, nowMs = Date.now()) {
  const window = getCheckInWindow(booking);
  if (!window) {
    return { state: "invalid", window: null };
  }

  if (nowMs < window.opensAt.getTime()) {
    return { state: "too-early", window };
  }

  if (nowMs > window.closesAt.getTime()) {
    return { state: "expired", window };
  }

  return { state: "active", window };
}

function buildMissedCheckInArchive(bookingId, booking) {
  return {
    ...booking,
    id: bookingId,
    originalBookingId: bookingId,
    originalStatus: booking.status || "",
    status: "MISSED_CHECK_IN",
    missedCheckInAt: FieldValue.serverTimestamp(),
    archivedAt: FieldValue.serverTimestamp(),
    archivedReason: "Missed check-in window",
    archivedFromPath: `bookings/${bookingId}`,
    createdAt: booking.createdAt || FieldValue.serverTimestamp(),
  };
}

function archiveMissedCheckInInTransaction(transaction, bookingRef, historyRef, bookingId, booking) {
  transaction.set(historyRef, buildMissedCheckInArchive(bookingId, booking), { merge: true });
  transaction.delete(bookingRef);
}

async function archiveMissedCheckInById(bookingId) {
  const bookingRef = db.collection("bookings").doc(bookingId);
  const historyRef = db.collection("missedCheckInHistory").doc(bookingId);

  let archived = false;
  await db.runTransaction(async (transaction) => {
    const bookingSnap = await transaction.get(bookingRef);
    const historySnap = await transaction.get(historyRef);
    if (!bookingSnap.exists) {
      archived = historySnap.exists;
      return;
    }

    const booking = bookingSnap.data() || {};
    if (booking.status === "REJECTED" || booking.status === "VERIFIED" || booking.actualStartTime) {
      return;
    }

    const checkInWindow = getCheckInWindowState(booking);
    if (checkInWindow.state !== "expired") {
      return;
    }

    archiveMissedCheckInInTransaction(transaction, bookingRef, historyRef, bookingId, booking);
    archived = true;
  });

  return archived;
}

function getOriginFromCallable() {
  return APP_BASE_URL;
}

function buildVerifyUrl(origin, bookingId, token) {
  if (!origin) {
    throw new HttpsError("failed-precondition", "APP_BASE_URL is required when the request origin is unavailable.");
  }

  const url = new URL("/verify", origin);
  url.searchParams.set("bookingId", bookingId);
  url.searchParams.set("token", token);
  return url.toString();
}

function canonicalizeVerifyUrl(value, bookingId) {
  const rawUrl = typeof value === "string" && value.trim() ? value.trim() : "";
  if (!rawUrl) {
    throw new HttpsError("failed-precondition", "Verification URL is missing.");
  }

  try {
    const url = new URL(rawUrl);
    const token = url.searchParams.get("token");
    if (!token) {
      throw new Error("Verification token is missing.");
    }
    return buildVerifyUrl(APP_BASE_URL, bookingId, token);
  } catch (error) {
    throw new HttpsError("failed-precondition", "Verification URL is invalid.");
  }
}

function serializeDate(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

function formatDateTimeForEmail(value) {
  const date = toDate(value);
  if (!date) return "";

  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function getRoomName(roomId) {
  if (!roomId) return "-";
  try {
    const snap = await db.collection("rooms").doc(roomId).get();
    if (snap.exists) {
      const data = snap.data();
      return data.name || roomId;
    }
  } catch (e) {
    // ignore
  }
  return roomId;
}

function buildVerificationEmailPayload(email, bookingId, verifyUrl, booking, roomName = "-", options = {}) {
  const isTemplatePreview = options.templatePreview === true || booking.templatePreview === true;
  const title = booking.title || (isTemplatePreview ? "Booking template preview" : "TOKIN Smart Room booking");
  const startTime = formatDateTimeForEmail(booking.startTime);
  const endTime = formatDateTimeForEmail(booking.endTime);
  const displayRoom = roomName && roomName !== "-" ? roomName : (booking.roomName || booking.roomId || "-");
  const displayBookingId = bookingId ? `#${escapeHtml(bookingId)}` : "-";
  const displayOrganizer = isTemplatePreview ? "-" : (booking.organizer || "-");
  const displayDepartment = isTemplatePreview ? "-" : (booking.department || "-");
  const displayDeskNumber = isTemplatePreview ? "-" : (booking.deskNumber || "-");

  return {
    to: email,
    subject: isTemplatePreview
      ? "[TOKIN Smart Room] Booking template preview"
      : `[TOKIN Smart Room] แจ้งเตือน: อีก 15 นาทีจะเริ่มการประชุม (${displayRoom})`,
    senderName: "TOKIN Smart Room",
    message: [
      '<div style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">',
      '<div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden;box-shadow:0 10px 25px -5px rgba(0,0,0,0.07);">',
      
      '<!-- Header Banner -->',
      '<div style="background:linear-gradient(135deg, #0284c7 0%, #0369a1 100%);padding:28px 24px;color:#ffffff;text-align:center;">',
      '<div style="display:inline-block;background:rgba(255,255,255,0.2);padding:4px 14px;border-radius:20px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;margin-bottom:8px;">',
      'TOKIN Smart Room',
      '</div>',
      '<div style="font-size:22px;line-height:28px;font-weight:800;margin:0;">',
      '⏳ อีก 15 นาทีจะถึงเวลาใช้งานห้องประชุม',
      '</div>',
      '<div style="font-size:13px;opacity:0.9;margin-top:6px;">',
      'Meeting Room Starting in 15 Minutes',
      '</div>',
      '</div>',

      '<!-- Content Container -->',
      '<div style="padding:28px 24px;">',
      `<p style="margin:0 0 12px;font-size:15px;line-height:22px;font-weight:700;color:#0f172a;">เรียนคุณ ${escapeHtml(booking.organizer || "ผู้จอง")},</p>`,
      '<p style="margin:0 0 20px;font-size:14px;line-height:22px;color:#475569;">',
      `คุณมีรายการจองห้องประชุม <strong>"${escapeHtml(displayRoom)}"</strong> ไว้ในช่วงเวลานี้ ระบบขอแจ้งเตือนว่า <strong>อีก 15 นาทีจะถึงเวลาเริ่มการประชุม</strong> โดยสามารถเข้าใช้งานห้องได้ตามกำหนดการดังนี้:`,
      '</p>',

      '<!-- Details Card -->',
      '<div style="border:1px solid #e2e8f0;border-radius:14px;background:#f8fafc;padding:20px;margin:0 0 20px;">',
      `<div style="font-size:16px;font-weight:800;color:#0369a1;margin-bottom:14px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">📌 ${escapeHtml(title)}</div>`,
      '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px;line-height:20px;">',
      `<tr><td style="width:110px;padding:6px 0;color:#64748b;font-weight:700;">🏢 ห้องประชุม</td><td style="padding:6px 0;color:#0f172a;font-weight:800;">${escapeHtml(displayRoom)}</td></tr>`,
      `<tr><td style="width:110px;padding:6px 0;color:#64748b;font-weight:700;">⏰ เวลาประชุม</td><td style="padding:6px 0;color:#0284c7;font-weight:800;">${escapeHtml(startTime)} - ${escapeHtml(endTime)}</td></tr>`,
      `<tr><td style="width:110px;padding:6px 0;color:#64748b;font-weight:700;">👤 ผู้จอง</td><td style="padding:6px 0;color:#0f172a;font-weight:700;">${escapeHtml(displayOrganizer)}</td></tr>`,
      `<tr><td style="width:110px;padding:6px 0;color:#64748b;font-weight:700;">🏢 แผนก</td><td style="padding:6px 0;color:#0f172a;">${escapeHtml(displayDepartment)}</td></tr>`,
      `<tr><td style="width:110px;padding:6px 0;color:#64748b;font-weight:700;">☎️ เบอร์โต๊ะ/ติดต่อ</td><td style="padding:6px 0;color:#0f172a;">${escapeHtml(displayDeskNumber)}</td></tr>`,
      `<tr><td style="width:110px;padding:6px 0;color:#64748b;font-weight:700;">🏷️ รหัสการจอง</td><td style="padding:6px 0;color:#64748b;">${displayBookingId}</td></tr>`,
      '</table>',
      '</div>',

      '<!-- Cancellation Notice Box (Highlight Extension 9) -->',
      '<div style="background:#fffbeb;border:1.5px solid #fde68a;border-radius:14px;padding:16px 18px;margin:0 0 20px;">',
      '<div style="display:flex;align-items:center;margin-bottom:6px;">',
      '<span style="font-size:18px;margin-right:8px;">📞</span>',
      '<strong style="color:#b45309;font-size:14px;">ต้องการยกเลิกการจองหรือไม่?</strong>',
      '</div>',
      '<p style="margin:0;font-size:13px;line-height:20px;color:#92400e;">',
      'หากท่าน <span style="font-weight:800;text-decoration:underline;">ไม่สะดวกใช้งาน หรือต้องการยกเลิกห้องประชุม</span> กรุณาติดต่อ <strong>เบอร์ 9 (โทรภายใน: เบอร์ 9)</strong> หรือแจ้งเจ้าหน้าที่ผู้ดูแลระบบ เพื่อทำการยกเลิกและเปิดให้ผู้อื่นสามารถเข้าใช้งานห้องต่อได้ครับ',
      '</p>',
      '</div>',

      '<!-- Environmental Tip -->',
      '<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:12px 16px;color:#166534;font-size:12px;line-height:18px;">',
      '🌱 <strong>ความร่วมมือในการใช้ห้อง:</strong> กรุณาช่วยรักษาความสะอาด ปิดไฟและเครื่องปรับอากาศเมื่อเสร็จสิ้นการประชุม',
      '</div>',
      '</div>',

      '<!-- Footer -->',
      '<div style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;color:#94a3b8;font-size:11px;line-height:16px;">',
      'ระบบบริหารจัดการห้องประชุม TOKIN Smart Room — อีเมลนี้เป็นการแจ้งเตือนอัตโนมัติ',
      '</div>',
      '</div>',
      '</div>',
    ].join(""),
  };
}

function buildEmailConfigError(kind, adminMessage) {
  const publicMessage = "Verification email service is not configured. Please contact an administrator.";
  return new HttpsError("failed-precondition", publicMessage, {
    code: kind,
    missingEnv: kind === "email-service-not-configured" ? "POWER_AUTOMATE_VERIFICATION_FLOW_URL" : undefined,
    invalidEnv: kind === "email-service-invalid-url" ? "POWER_AUTOMATE_VERIFICATION_FLOW_URL" : undefined,
    adminMessage,
    setup: "Set Firebase Functions secret POWER_AUTOMATE_VERIFICATION_FLOW_URL to the Power Automate HTTP trigger URL, then redeploy functions.",
  });
}

function getPowerAutomateFlowUrl() {
  let secretValue = "";
  try {
    secretValue = POWER_AUTOMATE_VERIFICATION_FLOW_URL.value() || "";
  } catch (error) {
    if (!process.env.POWER_AUTOMATE_VERIFICATION_FLOW_URL) {
      console.warn("Could not read POWER_AUTOMATE_VERIFICATION_FLOW_URL secret", {
        message: error && error.message,
      });
    }
  }

  const flowUrl = (secretValue || process.env.POWER_AUTOMATE_VERIFICATION_FLOW_URL || "").trim();
  if (!flowUrl) {
    throw buildEmailConfigError(
      "email-service-not-configured",
      "POWER_AUTOMATE_VERIFICATION_FLOW_URL is missing. Set it as a Firebase Functions secret for production or in functions/.env for local development."
    );
  }

  let parsed;
  try {
    parsed = new URL(flowUrl);
  } catch (error) {
    throw buildEmailConfigError(
      "email-service-invalid-url",
      "POWER_AUTOMATE_VERIFICATION_FLOW_URL is not a valid URL."
    );
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw buildEmailConfigError(
      "email-service-invalid-url",
      "POWER_AUTOMATE_VERIFICATION_FLOW_URL must be an HTTP(S) URL."
    );
  }

  return flowUrl;
}

function getEmailFailureCode(error) {
  if (error && error.details && typeof error.details.code === "string") {
    return error.details.code;
  }
  if (error && typeof error.code === "string") {
    return error.code;
  }
  return "";
}

function getEmailFailureMessage(error) {
  if (error && error.details && typeof error.details.adminMessage === "string") {
    return error.details.adminMessage;
  }
  if (error && error.details && typeof error.details.body === "string" && error.details.body.trim()) {
    const statusPart = error.details.status ? `[HTTP ${error.details.status}] ` : "";
    return `${statusPart}${error.message} Details: ${error.details.body}`;
  }
  if (error && typeof error.message === "string") {
    return error.message;
  }
  return String(error);
}

async function sendPowerAutomateEmail(payload) {
  const flowUrl = getPowerAutomateFlowUrl();
  const to = payload.to || payload.email || payload.recipientEmail || payload.recipient || "";
  const subject = payload.subject || "";
  const htmlBody = payload.message || payload.body || payload.html || "";
  const requestPayload = {
    ...payload,
    to,
    email: to,
    recipient: to,
    recipientEmail: to,
    To: to,
    Email: to,
    RecipientEmail: to,
    subject,
    Subject: subject,
    body: htmlBody,
    html: htmlBody,
    message: htmlBody,
    Body: htmlBody,
    Html: htmlBody,
    Message: htmlBody,
  };

  let response;
  try {
    response = await fetch(flowUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requestPayload),
    });
  } catch (error) {
    console.error("Power Automate email flow request failed", {
      message: error && error.message,
      stack: error && error.stack,
    });
    throw new HttpsError("unavailable", "Power Automate email flow request failed.", {
      reason: error && error.message ? error.message : String(error),
    });
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const details = {
      status: response.status,
      statusText: response.statusText,
      body: body.slice(0, 1000),
    };
    console.error("Power Automate email flow failed", {
      ...details,
      payload: {
        to: requestPayload.to,
        subject: requestPayload.subject,
        senderName: requestPayload.senderName,
      },
    });
    throw new HttpsError("unavailable", "Power Automate email flow did not accept the request.", details);
  }

  const responseBody = await response.text().catch(() => "");
  const parsedResponseBody = parseJsonText(responseBody);
  if (parsedResponseBody && typeof parsedResponseBody === "object" && Array.isArray(parsedResponseBody.users)) {
    const details = {
      code: "email-service-wrong-flow",
      adminMessage: "POWER_AUTOMATE_VERIFICATION_FLOW_URL is pointing to the mailbox lookup flow instead of the verification email flow.",
      setup: "Set Firebase Functions secret POWER_AUTOMATE_VERIFICATION_FLOW_URL to the Power Automate HTTP trigger URL that sends email, then redeploy functions.",
    };
    console.error("Power Automate email flow returned a mailbox lookup response", {
      payload: {
        to: requestPayload.to,
        subject: requestPayload.subject,
        senderName: requestPayload.senderName,
      },
    });
    throw new HttpsError("failed-precondition", "Verification email service is configured to the wrong Power Automate flow.", details);
  }

  console.log("Power Automate email flow accepted request", {
    status: response.status,
    statusText: response.statusText,
    responseBody: responseBody.slice(0, 500),
    payload: {
      to: requestPayload.to,
      subject: requestPayload.subject,
      senderName: requestPayload.senderName,
      bodyLength: htmlBody.length,
    },
  });

  return {
    status: response.status,
    statusText: response.statusText,
    responseBody: responseBody.slice(0, 1000),
  };
}

function parseJsonText(value) {
  if (typeof value !== "string" || !value.trim()) {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    return value;
  }
}

function extractLookupUsers(value) {
  const parsed = parseJsonText(value);
  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (!parsed || typeof parsed !== "object") {
    return [];
  }

  for (const key of ["users", "value", "body", "data", "results"]) {
    if (Object.prototype.hasOwnProperty.call(parsed, key)) {
      const users = extractLookupUsers(parsed[key]);
      if (users.length > 0) {
        return users;
      }
    }
  }

  return [];
}

function normalizeEmailValue(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function getLookupUserEmails(user) {
  if (!user || typeof user !== "object") {
    return [];
  }

  return [
    user.mail,
    user.email,
    user.userPrincipalName,
    user.userprincipalname,
    user.userPrincipalname,
    user.upn,
  ].map(normalizeEmailValue).filter(Boolean);
}

function sanitizeLookupUser(user) {
  if (!user || typeof user !== "object") {
    return {};
  }

  return {
    displayName: typeof user.displayName === "string" ? user.displayName : "",
    mail: normalizeEmailValue(user.mail || user.email),
    userPrincipalName: normalizeEmailValue(user.userPrincipalName || user.userprincipalname || user.upn),
    department: typeof user.department === "string" ? user.department : "",
    jobTitle: typeof user.jobTitle === "string" ? user.jobTitle : "",
  };
}

function assertSearchQuery(value) {
  const query = assertString(value, "query");
  if (query.length < 1 || query.length > 254) {
    throw new HttpsError("invalid-argument", "query must be between 1 and 254 characters.");
  }

  return query;
}

function uniqueSanitizedUsers(users) {
  const seen = new Set();
  const result = [];

  for (const user of users) {
    const sanitized = sanitizeLookupUser(user);
    const key = sanitized.mail || sanitized.userPrincipalName;
    if (!key || seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(sanitized);
  }

  return result;
}

async function lookupPowerAutomateYageoUsers(query) {
  const flowUrl = (POWER_AUTOMATE_USER_LOOKUP_FLOW_URL.value() || process.env.POWER_AUTOMATE_USER_LOOKUP_FLOW_URL || "").trim();
  if (!flowUrl) {
    throw new HttpsError(
      "failed-precondition",
      "POWER_AUTOMATE_USER_LOOKUP_FLOW_URL is not configured.",
      { missingEnv: "POWER_AUTOMATE_USER_LOOKUP_FLOW_URL" }
    );
  }

  let response;
  try {
    response = await fetch(flowUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query }),
    });
  } catch (error) {
    console.error("Power Automate user lookup request failed", {
      message: error && error.message,
      stack: error && error.stack,
    });
    throw new HttpsError("unavailable", "Power Automate user lookup request failed.", {
      reason: error && error.message ? error.message : String(error),
    });
  }

  const responseText = await response.text().catch(() => "");
  if (!response.ok) {
    const details = {
      status: response.status,
      statusText: response.statusText,
      body: responseText.slice(0, 1000),
    };
    console.error("Power Automate user lookup failed", details);
    throw new HttpsError("unavailable", "Power Automate user lookup did not accept the request.", details);
  }

  const payload = parseJsonText(responseText);
  return extractLookupUsers(payload);
}

async function lookupPowerAutomateYageoUser(email) {
  const users = await lookupPowerAutomateYageoUsers(email);
  return users.find(user => getLookupUserEmails(user).includes(email)) || null;
}

exports.lookupYageoMailbox = onCall(USER_LOOKUP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const email = assertYageoEmail(data.email || data.query);
    const matchedUser = await lookupPowerAutomateYageoUser(email);

    if (!matchedUser) {
      throw new HttpsError("not-found", "No active YAGEO mailbox matched this email address.", {
        email,
      });
    }

    return {
      exists: true,
      email,
      user: sanitizeLookupUser(matchedUser),
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("lookupYageoMailbox failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `YAGEO mailbox lookup failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.searchYageoMailboxes = onCall(USER_LOOKUP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const query = assertSearchQuery(data.query || data.email);
    const users = await lookupPowerAutomateYageoUsers(query);

    return {
      users: uniqueSanitizedUsers(users).slice(0, 10),
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("searchYageoMailboxes failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `YAGEO mailbox search failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

async function getRoomName(roomId) {
  if (!roomId || typeof roomId !== "string") return "";

  try {
    const roomSnap = await db.collection("rooms").doc(roomId).get();
    if (roomSnap.exists) {
      const room = roomSnap.data() || {};
      return typeof room.name === "string" ? room.name : "";
    }
  } catch (error) {
    console.warn("Could not resolve room name for email history", {
      roomId,
      message: error && error.message,
    });
  }

  return "";
}

async function recordEmailSentHistory(history) {
  const historyRef = db.collection("emailSentHistory").doc();
  await cleanupExpiredEmailSentHistory();
  await historyRef.set({
    id: historyRef.id,
    recipientEmail: history.recipientEmail || "",
    recipientName: history.recipientName || "",
    subject: history.subject || "",
    purpose: history.purpose || "Email",
    sentAt: FieldValue.serverTimestamp(),
    status: history.status,
    relatedBookingId: history.relatedBookingId || "",
    relatedBookingTitle: history.relatedBookingTitle || "",
    relatedRoomId: history.relatedRoomId || "",
    relatedRoomName: history.relatedRoomName || "",
    errorCode: history.errorCode || "",
    errorMessage: history.errorMessage || "",
    createdAt: FieldValue.serverTimestamp(),
  });
  return historyRef.id;
}

function serializeEmailHistoryRecord(snap) {
  const data = snap.data() || {};
  return {
    id: data.id || snap.id,
    recipientEmail: data.recipientEmail || "",
    recipientName: data.recipientName || "",
    subject: data.subject || "",
    purpose: data.purpose || "",
    sentAt: serializeDate(data.sentAt || data.createdAt),
    status: data.status || "",
    relatedBookingId: data.relatedBookingId || "",
    relatedBookingTitle: data.relatedBookingTitle || "",
    relatedRoomId: data.relatedRoomId || "",
    relatedRoomName: data.relatedRoomName || "",
    errorCode: data.errorCode || "",
    errorMessage: data.errorMessage || "",
    createdAt: serializeDate(data.createdAt),
  };
}

function getEmailHistoryRetentionCutoff() {
  return new Date(Date.now() - EMAIL_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

async function deleteEmailHistoryOlderThan(fieldName, cutoff) {
  let deletedCount = 0;

  while (true) {
    const snap = await db
      .collection("emailSentHistory")
      .where(fieldName, "<", cutoff)
      .limit(EMAIL_HISTORY_CLEANUP_BATCH_SIZE)
      .get();

    if (snap.empty) break;

    const batch = db.batch();
    snap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    await batch.commit();
    deletedCount += snap.size;

    if (snap.size < EMAIL_HISTORY_CLEANUP_BATCH_SIZE) break;
  }

  return deletedCount;
}

async function cleanupExpiredEmailSentHistory() {
  const cutoff = getEmailHistoryRetentionCutoff();
  const sentAtDeleted = await deleteEmailHistoryOlderThan("sentAt", cutoff);
  const createdAtDeleted = await deleteEmailHistoryOlderThan("createdAt", cutoff);
  return sentAtDeleted + createdAtDeleted;
}
async function dispatchVerificationEmailForBooking(bookingId, booking) {
  if (!booking || typeof booking !== "object") {
    throw new HttpsError("invalid-argument", "booking is required.");
  }

  if (booking.status !== "CONFIRMED" || booking.actualStartTime) {
    return { success: false, bookingId, skipped: true };
  }

  const email = typeof booking.email === "string" ? booking.email.toLowerCase() : "";
  if (!email) {
    throw new HttpsError("failed-precondition", "Booking email is missing.");
  }

  // Link-based bookings already store their verification URL. Reminder-only
  // bookings can be queued without one.
  const verifyUrl = typeof booking.verifyUrl === "string" ? booking.verifyUrl : "";
  const roomName = await getRoomName(booking.roomId);
  const emailPayload = buildVerificationEmailPayload(email, bookingId, verifyUrl, booking, roomName);
  const historyBase = {
    recipientEmail: email,
    recipientName: booking.organizer || "",
    subject: emailPayload.subject,
    purpose: "Meeting Reminder",
    relatedBookingId: bookingId,
    relatedBookingTitle: booking.title || "",
    relatedRoomId: booking.roomId || "",
    relatedRoomName: roomName,
  };

  try {
    await sendPowerAutomateEmail(emailPayload);
  } catch (error) {
    await Promise.all([
      db.collection("bookings").doc(bookingId).update({
        verificationEmailStatus: "failed",
        verificationEmailFailedAt: FieldValue.serverTimestamp(),
      }),
      recordEmailSentHistory({
        ...historyBase,
        status: "failed",
        errorCode: getEmailFailureCode(error),
        errorMessage: getEmailFailureMessage(error),
      }),
    ]);
    throw error;
  }

  await Promise.all([
    db.collection("bookings").doc(bookingId).update({
      verificationEmailStatus: "sent",
      verificationEmailSentAt: FieldValue.serverTimestamp(),
    }),
    recordEmailSentHistory({
      ...historyBase,
      status: "successful",
    }),
  ]);

  return {
    success: true,
    bookingId,
    email,
    verifyUrl,
    status: "sent",
  };
}

async function recordVerificationEmailSetupFailure(bookingRef, bookingId, booking, email, error) {
  const roomName = await getRoomName(booking.roomId);
  await Promise.all([
    bookingRef.update({
      verificationEmailStatus: "failed",
      verificationEmailFailedAt: FieldValue.serverTimestamp(),
      verificationEmailFailureCode: getEmailFailureCode(error),
      verificationEmailFailureMessage: getEmailFailureMessage(error),
    }),
    recordEmailSentHistory({
      recipientEmail: email,
      recipientName: booking.organizer || "",
      subject: "Booking Verification",
      purpose: "Booking Verification",
      relatedBookingId: bookingId,
      relatedBookingTitle: booking.title || "",
      relatedRoomId: booking.roomId || "",
      relatedRoomName: roomName,
      status: "failed",
      errorCode: getEmailFailureCode(error),
      errorMessage: getEmailFailureMessage(error),
    }),
  ]);
}

function assertString(value, name) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new HttpsError("invalid-argument", `${name} is required.`);
  }
  return value.trim();
}

function assertDocumentId(value, name) {
  const id = assertString(value, name);
  if (id.includes("/") || id.length > 1500) {
    throw new HttpsError("invalid-argument", `${name} is not a valid Firestore document ID.`);
  }
  return id;
}

function normalizeId(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function getAuthEmail(request) {
  return request &&
    request.auth &&
    request.auth.token &&
    typeof request.auth.token.email === "string"
    ? request.auth.token.email
    : "";
}

function normalizeAdminRoleValue(value) {
  const normalized = String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (normalized === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (normalized === "APPROVER") return "APPROVER";
  return "";
}

async function isFirebaseSuperAdminAuth(request) {
  if (!request || !request.auth) return false;

  const token = request.auth.token || {};
  if (token.super_admin === true || normalizeAdminRoleValue(token.role) === "SUPER_ADMIN") {
    return true;
  }

  const email = getAuthEmail(request);
  if (email === "phooriwat456@gmail.com") return true;

  const candidateIds = [
    normalizeId(request.auth.uid),
    normalizeId(email),
  ].filter(Boolean);

  for (const candidateId of [...new Set(candidateIds)]) {
    const snap = await db.collection("admins").doc(candidateId).get();
    if (snap.exists && normalizeAdminRoleValue((snap.data() || {}).role) === "SUPER_ADMIN") {
      return true;
    }
  }

  if (email) {
    const querySnap = await db
      .collection("admins")
      .where("username", "==", email)
      .limit(1)
      .get();
    if (!querySnap.empty && normalizeAdminRoleValue((querySnap.docs[0].data() || {}).role) === "SUPER_ADMIN") {
      return true;
    }
  }

  return false;
}

async function isFirebaseAdminAuth(request) {
  if (!request || !request.auth) return false;

  // 1. Check custom claims token properties
  const tokenRole = request.auth.token.role;
  if (tokenRole === "SUPER_ADMIN" || tokenRole === "super_admin" || tokenRole === "APPROVER" || tokenRole === "approver") {
    return true;
  }
  if (request.auth.token.super_admin === true) {
    return true;
  }

  // 2. Check hardcoded developer email fallback
  const email = getAuthEmail(request);
  if (email === "phooriwat456@gmail.com") return true;

  // 3. Check document matching
  const candidateIds = [
    normalizeId(request.auth.uid),
    normalizeId(email),
  ].filter(Boolean);

  for (const candidateId of [...new Set(candidateIds)]) {
    const snap = await db.collection("admins").doc(candidateId).get();
    if (snap.exists) return true;
  }

  if (email) {
    const querySnap = await db
      .collection("admins")
      .where("username", "==", email)
      .limit(1)
      .get();
    if (!querySnap.empty) return true;
  }

  return false;
}

function isMatchingPassword(expectedPassword, actualPassword) {
  if (!expectedPassword || !actualPassword) return false;
  if (expectedPassword === actualPassword) return true;
  if (expectedPassword.toLowerCase() === actualPassword.toLowerCase()) return true;

  try {
    const hashActual = crypto.createHash("sha256").update(actualPassword, "utf8").digest("hex");
    if (expectedPassword.toLowerCase() === hashActual.toLowerCase()) return true;
  } catch (e) {}

  try {
    const hashExpected = crypto.createHash("sha256").update(expectedPassword, "utf8").digest("hex");
    if (hashExpected.toLowerCase() === actualPassword.toLowerCase()) return true;
  } catch (e) {}

  return false;
}

function isMatchingSuperAdmin(data, credentials) {
  return (
    data &&
    normalizeAdminRoleValue(data.role) === "SUPER_ADMIN" &&
    typeof data.password === "string" &&
    typeof data.username === "string" &&
    data.username.toLowerCase() === credentials.username.toLowerCase() &&
    isMatchingPassword(data.password, credentials.password)
  );
}

function isMatchingAdmin(data, credentials) {
  return (
    data &&
    Boolean(normalizeAdminRoleValue(data.role)) &&
    typeof data.password === "string" &&
    typeof data.username === "string" &&
    data.username.toLowerCase() === credentials.username.toLowerCase() &&
    isMatchingPassword(data.password, credentials.password)
  );
}

function findBootstrapSuperAdmin(credentials) {
  return BOOTSTRAP_SUPER_ADMINS.find((user) => (
    normalizeAdminRoleValue(user.role) === "SUPER_ADMIN" &&
    user.username.toLowerCase() === credentials.username.toLowerCase() &&
    isMatchingPassword(user.password, credentials.password)
  )) || null;
}

function findBootstrapAdmin(credentials) {
  return BOOTSTRAP_ADMINS.find((user) => (
    Boolean(normalizeAdminRoleValue(user.role)) &&
    user.username.toLowerCase() === credentials.username.toLowerCase() &&
    isMatchingPassword(user.password, credentials.password)
  )) || null;
}

async function findSuperAdmin(credentials) {
  const bootstrapUser = findBootstrapSuperAdmin(credentials);
  if (bootstrapUser) {
    return { docId: bootstrapUser.id, data: bootstrapUser, source: "bootstrap" };
  }

  const candidateIds = [
    normalizeId(credentials.firestoreDocId),
    normalizeId(credentials.id),
    normalizeId(credentials.username),
    normalizeId(credentials.username?.toLowerCase()),
  ].filter(Boolean);

  for (const candidateId of [...new Set(candidateIds)]) {
    const snap = await db.collection("admins").doc(candidateId).get();
    if (snap.exists && isMatchingSuperAdmin(snap.data(), credentials)) {
      return { docId: snap.id, data: snap.data(), source: "firestore" };
    }
  }

  let querySnap = await db
    .collection("admins")
    .where("username", "==", credentials.username)
    .limit(5)
    .get();

  if (!querySnap.empty) {
    const match = querySnap.docs.find((snap) => isMatchingSuperAdmin(snap.data(), credentials));
    if (match) return { docId: match.id, data: match.data(), source: "firestore" };
  }

  const allAdminsSnap = await db.collection("admins").get();
  const matchedDoc = allAdminsSnap.docs.find((snap) => isMatchingSuperAdmin(snap.data(), credentials));
  if (matchedDoc) {
    return { docId: matchedDoc.id, data: matchedDoc.data(), source: "firestore" };
  }

  return null;
}

async function findAdmin(credentials) {
  const bootstrapUser = findBootstrapAdmin(credentials);
  if (bootstrapUser) {
    return { docId: bootstrapUser.id, data: bootstrapUser, source: "bootstrap" };
  }

  const candidateIds = [
    normalizeId(credentials.firestoreDocId),
    normalizeId(credentials.id),
    normalizeId(credentials.username),
    normalizeId(credentials.username?.toLowerCase()),
  ].filter(Boolean);

  for (const candidateId of [...new Set(candidateIds)]) {
    const snap = await db.collection("admins").doc(candidateId).get();
    if (snap.exists && isMatchingAdmin(snap.data(), credentials)) {
      return { docId: snap.id, data: snap.data(), source: "firestore" };
    }
  }

  let querySnap = await db
    .collection("admins")
    .where("username", "==", credentials.username)
    .limit(5)
    .get();

  if (!querySnap.empty) {
    const match = querySnap.docs.find((snap) => isMatchingAdmin(snap.data(), credentials));
    if (match) return { docId: match.id, data: match.data(), source: "firestore" };
  }

  const allAdminsSnap = await db.collection("admins").get();
  const matchedDoc = allAdminsSnap.docs.find((snap) => isMatchingAdmin(snap.data(), credentials));
  if (matchedDoc) {
    return { docId: matchedDoc.id, data: matchedDoc.data(), source: "firestore" };
  }

  return null;
}

async function findAdminByUsernameAndRole(credentials) {
  if (!credentials || !credentials.username) return null;
  const usernameLower = credentials.username.toLowerCase();

  const bootstrapUser = BOOTSTRAP_ADMINS.find(
    (u) => u.username.toLowerCase() === usernameLower && Boolean(normalizeAdminRoleValue(u.role))
  );
  if (bootstrapUser) {
    return { docId: bootstrapUser.id, data: bootstrapUser, source: "bootstrap" };
  }

  const querySnap = await db
    .collection("admins")
    .where("username", "==", credentials.username)
    .limit(5)
    .get();

  if (!querySnap.empty) {
    const match = querySnap.docs.find((snap) => normalizeAdminRoleValue((snap.data() || {}).role));
    if (match) return { docId: match.id, data: match.data(), source: "firestore" };
  }

  const allAdminsSnap = await db.collection("admins").get();
  const matchedDoc = allAdminsSnap.docs.find(
    (snap) => String(snap.data()?.username || "").toLowerCase() === usernameLower && Boolean(normalizeAdminRoleValue(snap.data()?.role))
  );
  if (matchedDoc) {
    return { docId: matchedDoc.id, data: matchedDoc.data(), source: "firestore" };
  }

  return null;
}

async function assertAdminAccess(request, data) {
  if (await isFirebaseAdminAuth(request)) {
    return { source: "firebase-auth" };
  }

  const adminUser = (data && data.admin) || {};
  const username = typeof adminUser.username === "string" ? adminUser.username.trim() : "";
  const password = typeof adminUser.password === "string" ? adminUser.password : "";
  const role = normalizeAdminRoleValue(adminUser.role);

  if ((!username || !password) && request && request.auth && request.auth.uid) {
    const adminByUid = await db.collection("admins").doc(request.auth.uid).get();
    if (adminByUid.exists && normalizeAdminRoleValue((adminByUid.data() || {}).role)) {
      return { docId: adminByUid.id, data: adminByUid.data(), source: "firebase-uid" };
    }
  }

  if (!username) {
    throw new HttpsError("invalid-argument", "admin.username is required.");
  }

  const credentials = {
    id: normalizeId(adminUser.id),
    firestoreDocId: normalizeId(adminUser.firestoreDocId),
    username: username,
    password: password,
    role: role || "SUPER_ADMIN",
  };

  if (credentials.role !== "SUPER_ADMIN" && credentials.role !== "APPROVER") {
    throw new HttpsError("permission-denied", "Only Admin users can access this operation.");
  }

  const verifiedAdmin = await findAdmin(credentials);
  if (verifiedAdmin) {
    return verifiedAdmin;
  }

  const verifiedByUsername = await findAdminByUsernameAndRole(credentials);
  if (verifiedByUsername) {
    return verifiedByUsername;
  }

  throw new HttpsError("permission-denied", "Admin credentials could not be verified.");
}

function assertSafeDocumentId(value, name, maxLength = 128) {
  const id = assertDocumentId(value, name);
  if (id.length > maxLength || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new HttpsError("invalid-argument", `${name} is not a valid document ID.`);
  }
  return id;
}

function assertOptionalString(value, name, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new HttpsError("invalid-argument", `${name} must be a string.`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new HttpsError("invalid-argument", `${name} is too long.`);
  }
  return normalized;
}

function assertRoomImageUrl(value) {
  const imageUrl = assertOptionalString(value, "room.imageUrl", 1000000);
  if (!imageUrl) return "";

  const isRemoteUrl = /^https?:\/\/\S{1,999980}$/i.test(imageUrl);
  const isDataImage = /^data:image\/(jpeg|jpg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(imageUrl);
  if (!isRemoteUrl && !isDataImage) {
    throw new HttpsError("invalid-argument", "room.imageUrl must be an HTTP(S) URL or a supported image data URL.");
  }

  return imageUrl;
}

function sanitizePlainText(value, name, maxLength, required = false) {
  const text = assertOptionalString(value, name, maxLength)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[<>]/g, "")
    .trim();

  if (required && !text) {
    throw new HttpsError("invalid-argument", `${name} is required.`);
  }

  return text;
}

function assertAnnouncementUrl(value, name, maxLength, allowRelative = false) {
  const rawUrl = assertOptionalString(value, name, maxLength);
  if (!rawUrl) return "";

  if (allowRelative && /^\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*$/.test(rawUrl) && !rawUrl.startsWith("//")) {
    return rawUrl;
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch (error) {
    throw new HttpsError("invalid-argument", `${name} must be a valid HTTPS URL.`);
  }

  if (url.protocol !== "https:") {
    throw new HttpsError("invalid-argument", `${name} must use HTTPS.`);
  }

  return url.toString();
}

function assertAnnouncementDate(value, name) {
  const date = toDate(value);
  if (!date) {
    throw new HttpsError("invalid-argument", `${name} must be a valid date.`);
  }
  return date;
}

function sanitizeAnnouncementCategory(value) {
  const category = String(value || "info").trim().toLowerCase();
  if (!ANNOUNCEMENT_CATEGORIES.has(category)) {
    throw new HttpsError("invalid-argument", "announcement.category must be info, alert, warning, success, maintenance, or event.");
  }
  return category;
}

function stripUndefinedValues(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entryValue]) => entryValue !== undefined)
  );
}

function sanitizeAnnouncement(rawAnnouncement, existing = {}) {
  const raw = rawAnnouncement || {};
  const id = raw.id
    ? assertSafeDocumentId(raw.id, "announcement.id")
    : normalizeId(existing.id) || crypto.randomUUID();

  const targetPages = Array.isArray(raw.targetPages)
    ? [...new Set(raw.targetPages.map((page) => String(page || "").trim().toLowerCase()).filter(Boolean))]
    : ["all"];
  const validTargetPages = targetPages.filter((page) => ANNOUNCEMENT_TARGET_PAGES.has(page));

  if (validTargetPages.length === 0) {
    throw new HttpsError("invalid-argument", "announcement.targetPages must include at least one valid page.");
  }

  const audience = String(raw.audience || "all").trim().toLowerCase();
  if (!ANNOUNCEMENT_AUDIENCES.has(audience)) {
    throw new HttpsError("invalid-argument", "announcement.audience must be all, guests, or logged_in.");
  }

  const startAt = assertAnnouncementDate(raw.startAt, "announcement.startAt");
  const endAt = assertAnnouncementDate(raw.endAt, "announcement.endAt");
  if (endAt <= startAt) {
    throw new HttpsError("invalid-argument", "announcement.endAt must be after startAt.");
  }

  const buttonText = sanitizePlainText(raw.buttonText, "announcement.buttonText", 80, false);
  const buttonUrl = assertAnnouncementUrl(raw.buttonUrl, "announcement.buttonUrl", 2048, true);
  if (buttonText && !buttonUrl) {
    throw new HttpsError("invalid-argument", "announcement.buttonUrl is required when buttonText is set.");
  }
  if (buttonUrl && !buttonText) {
    throw new HttpsError("invalid-argument", "announcement.buttonText is required when buttonUrl is set.");
  }

  const priority = Number(raw.priority ?? 0);
  if (!Number.isInteger(priority) || priority < 0 || priority > 9999) {
    throw new HttpsError("invalid-argument", "announcement.priority must be an integer between 0 and 9999.");
  }

  const now = FieldValue.serverTimestamp();
  return {
    id,
    title: sanitizePlainText(raw.title, "announcement.title", 160, true),
    message: sanitizePlainText(raw.message, "announcement.message", 2000, true),
    category: sanitizeAnnouncementCategory(raw.category),
    imageUrl: assertAnnouncementUrl(raw.imageUrl, "announcement.imageUrl", 2048, true),
    buttonText,
    buttonUrl,
    startAt,
    endAt,
    isActive: raw.isActive === true,
    showOnce: raw.showOnce === true,
    targetPages: validTargetPages,
    audience,
    priority,
    createdAt: existing.createdAt || now,
    updatedAt: now,
    publishedAt: raw.isActive === true && existing.isActive !== true ? now : existing.publishedAt || null,
    disabledAt: raw.isActive === false && existing.isActive === true ? now : existing.disabledAt || null,
  };
}

function serializeAnnouncement(id, data) {
  return {
    id: data.id || id,
    title: data.title || "",
    message: data.message || "",
    category: ANNOUNCEMENT_CATEGORIES.has(data.category) ? data.category : "info",
    imageUrl: data.imageUrl || "",
    buttonText: data.buttonText || "",
    buttonUrl: data.buttonUrl || "",
    startAt: serializeDate(data.startAt),
    endAt: serializeDate(data.endAt),
    isActive: data.isActive === true,
    showOnce: data.showOnce === true,
    targetPages: Array.isArray(data.targetPages) ? data.targetPages : ["all"],
    audience: ANNOUNCEMENT_AUDIENCES.has(data.audience) ? data.audience : "all",
    priority: Number.isInteger(data.priority) ? data.priority : 0,
    createdAt: serializeDate(data.createdAt),
    updatedAt: serializeDate(data.updatedAt),
    publishedAt: serializeDate(data.publishedAt),
    disabledAt: serializeDate(data.disabledAt),
  };
}

function announcementMatchesRequest(announcement, page, audience, nowMs) {
  if (announcement.isActive !== true) return false;

  const startAt = toDate(announcement.startAt);
  const endAt = toDate(announcement.endAt);
  if (!startAt || !endAt || nowMs < startAt.getTime() || nowMs > endAt.getTime()) {
    return false;
  }

  const targetPages = Array.isArray(announcement.targetPages) ? announcement.targetPages : ["all"];
  if (!targetPages.includes("all") && !targetPages.includes(page)) return false;

  if (announcement.audience !== "all" && announcement.audience !== audience) return false;

  return true;
}

function assertInternalVerificationStatus(value) {
  const status = assertString(value, "targetStatus").toUpperCase();
  if (!["CONFIRMED", "VERIFIED", "NO_SHOW"].includes(status)) {
    throw new HttpsError("invalid-argument", "targetStatus must be CONFIRMED, VERIFIED, or NO_SHOW.");
  }
  return status;
}

function buildInternalVerificationStatusUpdate(targetStatus) {
  const update = {
    status: targetStatus,
    internalToolUpdatedAt: FieldValue.serverTimestamp(),
  };

  if (targetStatus === "VERIFIED") {
    return {
      ...update,
      verifiedAt: FieldValue.serverTimestamp(),
      actualStartTime: FieldValue.serverTimestamp(),
      actualEndTime: FieldValue.delete(),
      noShowMarkedAt: FieldValue.delete(),
      verificationMethod: "admin-internal-tool",
      verificationTokenHash: FieldValue.delete(),
      verificationTokenCreatedAt: FieldValue.delete(),
      verificationTokenExpiresAt: FieldValue.delete(),
      verifyUrl: FieldValue.delete(),
    };
  }

  if (targetStatus === "NO_SHOW") {
    return {
      ...update,
      noShowMarkedAt: FieldValue.serverTimestamp(),
      verifiedAt: FieldValue.delete(),
      actualStartTime: FieldValue.delete(),
      actualEndTime: FieldValue.delete(),
      verificationMethod: FieldValue.delete(),
      verificationTokenHash: FieldValue.delete(),
      verificationTokenCreatedAt: FieldValue.delete(),
      verificationTokenExpiresAt: FieldValue.delete(),
      verifyUrl: FieldValue.delete(),
    };
  }

  return {
    ...update,
    noShowMarkedAt: FieldValue.delete(),
    verifiedAt: FieldValue.delete(),
    actualStartTime: FieldValue.delete(),
    actualEndTime: FieldValue.delete(),
    verificationMethod: FieldValue.delete(),
  };
}

function isAllowedBookingStatus(status) {
  return ["PENDING", "CONFIRMED", "VERIFIED", "REJECTED", "NO_SHOW"].includes(status);
}

function isValidBookingEmailValue(email) {
  if (typeof email !== "string" || !email.trim()) return false;
  const domain = getYageoEmailDomain().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^[^\\s@]+@${domain}$`, "i").test(email.trim());
}

function buildBookingRepairIssue(bookingId, booking, issueType, detail, safeRepair) {
  return {
    bookingId,
    title: booking.title || "",
    organizer: booking.organizer || "",
    roomId: booking.roomId || "",
    status: booking.status || "",
    startTime: serializeDate(booking.startTime),
    endTime: serializeDate(booking.endTime),
    issueType,
    detail,
    safeRepair: safeRepair === true,
  };
}

async function scanBookingDataRepairIssues() {
  const [bookingsSnap, roomsSnap] = await Promise.all([
    db.collection("bookings").get(),
    db.collection("rooms").get(),
  ]);
  const roomIds = new Set(roomsSnap.docs.map((snap) => snap.id));
  const issues = [];
  const summary = {
    missingEmail: 0,
    invalidStatus: 0,
    missingRoom: 0,
    expiredVerificationWindow: 0,
  };

  bookingsSnap.docs.forEach((snap) => {
    const booking = snap.data() || {};
    const status = typeof booking.status === "string" ? booking.status : "";

    if (!isValidBookingEmailValue(booking.email)) {
      summary.missingEmail += 1;
      issues.push(buildBookingRepairIssue(
        snap.id,
        booking,
        "missing_email",
        `Booking email is missing or is not a valid @${getYageoEmailDomain()} address.`,
        false
      ));
    }

    if (!isAllowedBookingStatus(status)) {
      summary.invalidStatus += 1;
      issues.push(buildBookingRepairIssue(
        snap.id,
        booking,
        "invalid_status",
        "Booking status is not one of PENDING, CONFIRMED, VERIFIED, REJECTED, or NO_SHOW.",
        false
      ));
    }

    if (!booking.roomId || !roomIds.has(booking.roomId)) {
      summary.missingRoom += 1;
      issues.push(buildBookingRepairIssue(
        snap.id,
        booking,
        "missing_room",
        "Booking references a room document that does not exist.",
        false
      ));
    }

    const windowState = getCheckInWindowState(booking);
    const isExpiredActiveBooking = (
      windowState.state === "expired" &&
      status === "CONFIRMED" &&
      !booking.actualStartTime
    );
    if (isExpiredActiveBooking) {
      summary.expiredVerificationWindow += 1;
      issues.push(buildBookingRepairIssue(
        snap.id,
        booking,
        "expired_verification_window",
        "Booking passed the check-in window without verification. Safe repair archives it as missed check-in.",
        true
      ));
    }
  });

  return {
    success: true,
    checkedCount: bookingsSnap.size,
    issues,
    summary,
    repairableCount: issues.filter((issue) => issue.safeRepair).length,
  };
}

async function applyBookingDataRepairs() {
  const scan = await scanBookingDataRepairIssues();
  const repairableIssues = scan.issues.filter((issue) => issue.issueType === "expired_verification_window");
  const repairedIds = [];
  const failed = [];

  for (const issue of repairableIssues) {
    try {
      const archived = await archiveMissedCheckInById(issue.bookingId);
      if (archived) {
        repairedIds.push(issue.bookingId);
      }
    } catch (error) {
      failed.push({
        bookingId: issue.bookingId,
        message: error && error.message ? error.message : String(error),
      });
    }
  }

  const afterScan = await scanBookingDataRepairIssues();
  return {
    success: failed.length === 0,
    repairedCount: repairedIds.length,
    repairedIds,
    failed,
    scan: afterScan,
  };
}

function sanitizeRoomMaintenanceRecord(rawRecord, room) {
  if (!rawRecord || typeof rawRecord !== "object") return null;

  const id = assertSafeDocumentId(rawRecord.id, "maintenanceRecord.id", 180);
  const roomId = assertSafeDocumentId(rawRecord.roomId || room.id, "maintenanceRecord.roomId");
  if (roomId !== room.id) {
    throw new HttpsError("invalid-argument", "maintenanceRecord.roomId must match room.id.");
  }

  const startDate = assertString(rawRecord.startDate, "maintenanceRecord.startDate");
  const endDate = assertString(rawRecord.endDate, "maintenanceRecord.endDate");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
    throw new HttpsError("invalid-argument", "maintenanceRecord date range is invalid.");
  }

  const startTime = Number(rawRecord.startTime);
  const endTime = Number(rawRecord.endTime);
  if (
    !Number.isInteger(startTime) ||
    !Number.isInteger(endTime) ||
    startTime < 0 ||
    endTime > 24 ||
    endTime <= startTime
  ) {
    throw new HttpsError("invalid-argument", "maintenanceRecord time range is invalid.");
  }

  return {
    id,
    roomId,
    roomName: assertOptionalString(rawRecord.roomName || room.name, "maintenanceRecord.roomName", 200),
    reason: assertString(rawRecord.reason, "maintenanceRecord.reason").slice(0, 200),
    startDate,
    endDate,
    startTime,
    endTime,
  };
}

function sanitizeRoom(rawRoom) {
  if (!rawRoom || typeof rawRoom !== "object") {
    throw new HttpsError("invalid-argument", "room is required.");
  }

  const id = assertSafeDocumentId(rawRoom.id, "room.id");
  const name = assertString(rawRoom.name, "room.name");
  if (name.length > 200) {
    throw new HttpsError("invalid-argument", "room.name is too long.");
  }

  const type = assertString(rawRoom.type, "room.type");
  if (!["Meeting Room", "Reception Area", "Training Room"].includes(type)) {
    throw new HttpsError("invalid-argument", "room.type is invalid.");
  }

  const capacity = Number(rawRoom.capacity);
  if (!Number.isFinite(capacity) || capacity <= 0 || capacity > 1000) {
    throw new HttpsError("invalid-argument", "room.capacity is invalid.");
  }

  const amenities = Array.isArray(rawRoom.amenities)
    ? rawRoom.amenities
      .slice(0, 20)
      .map((item) => assertOptionalString(item, "room.amenities[]", 100))
      .filter(Boolean)
    : [];

  const isClosed = rawRoom.isClosed === true;
  const closureStartDate = assertOptionalString(rawRoom.closureStartDate, "room.closureStartDate", 10);
  const closureEndDate = assertOptionalString(rawRoom.closureEndDate, "room.closureEndDate", 10);
  const closureStartTime = Number(rawRoom.closureStartTime ?? 7);
  const closureEndTime = Number(rawRoom.closureEndTime ?? 19);

  if (
    !Number.isInteger(closureStartTime) ||
    !Number.isInteger(closureEndTime) ||
    closureStartTime < 0 ||
    closureEndTime > 24 ||
    closureEndTime <= closureStartTime
  ) {
    throw new HttpsError("invalid-argument", "room closure time range is invalid.");
  }

  if (isClosed) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(closureStartDate) || !/^\d{4}-\d{2}-\d{2}$/.test(closureEndDate)) {
      throw new HttpsError("invalid-argument", "room closure date is required.");
    }
    if (closureEndDate < closureStartDate) {
      throw new HttpsError("invalid-argument", "room closure date range is invalid.");
    }
  }

  return {
    id,
    name,
    type,
    capacity,
    amenities,
    imageUrl: assertRoomImageUrl(rawRoom.imageUrl),
    isClosed,
    closureReason: assertOptionalString(rawRoom.closureReason, "room.closureReason", 200),
    closureStartDate,
    closureEndDate,
    closureStartTime,
    closureEndTime,
  };
}

exports.saveRoomAsAdmin = onCall(APP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);

    const room = sanitizeRoom(data.room);
    const maintenanceRecord = sanitizeRoomMaintenanceRecord(data.maintenanceRecord, room);
    const roomRef = db.collection("rooms").doc(room.id);
    const maintenanceRef = maintenanceRecord
      ? db.collection("roomMaintenanceHistory").doc(maintenanceRecord.id)
      : null;

    await db.runTransaction(async (transaction) => {
      const existingSnap = await transaction.get(roomRef);
      const existingRoom = existingSnap.exists ? existingSnap.data() || {} : {};
      const existingHistory = Array.isArray(existingRoom.maintenanceHistory)
        ? existingRoom.maintenanceHistory.filter((item) => item && item.id !== (maintenanceRecord && maintenanceRecord.id)).slice(-99)
        : [];

      const embeddedHistory = maintenanceRecord
        ? [
          ...existingHistory,
          {
            ...maintenanceRecord,
            createdAt: new Date().toISOString(),
          },
        ]
        : existingHistory;

      transaction.set(roomRef, {
        ...room,
        maintenanceHistory: embeddedHistory,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (maintenanceRecord && maintenanceRef) {
        transaction.set(maintenanceRef, {
          ...maintenanceRecord,
          createdAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
    });

    return {
      success: true,
      roomId: room.id,
      imageStoredIn: "firestore.rooms.imageUrl",
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("saveRoomAsAdmin failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Room save failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.deleteRoomAsAdmin = onCall(APP_HTTPS_OPTIONS, async (request) => {
  let roomId = "";
  try {
    const data = request.data || {};
    roomId = assertSafeDocumentId(data.roomId, "roomId");

    if (!(await isFirebaseAdminAuth(request))) {
      throw new HttpsError("permission-denied", "Only authorized Admin users can delete room records.");
    }

    const roomRef = db.collection("rooms").doc(roomId);
    const roomSnap = await roomRef.get();
    if (!roomSnap.exists) {
      throw new HttpsError("not-found", `Room document not found: rooms/${roomId}`);
    }

    const relatedBookingsSnap = await db
      .collection("bookings")
      .where("roomId", "==", roomId)
      .get();

    const relatedBookingDocs = relatedBookingsSnap.docs;
    let deletedBookingCount = 0;

    for (let index = 0; index < relatedBookingDocs.length; index += 449) {
      const batch = db.batch();
      const chunk = relatedBookingDocs.slice(index, index + 449);

      for (const bookingDoc of chunk) {
        batch.delete(bookingDoc.ref);
        deletedBookingCount += 1;
      }

      if (index + 449 >= relatedBookingDocs.length) {
        batch.delete(roomRef);
      }

      await batch.commit();
    }

    if (relatedBookingDocs.length === 0) {
      const batch = db.batch();
      batch.delete(roomRef);
      await batch.commit();
    }

    const verifySnap = await roomRef.get();
    if (verifySnap.exists) {
      throw new HttpsError("internal", `Room document still exists after delete: rooms/${roomId}`);
    }

    return {
      deleted: true,
      roomId,
      path: `rooms/${roomId}`,
      collection: "rooms",
      deletedRelatedBookings: deletedBookingCount,
      relatedBookingCollection: "bookings",
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      console.error("deleteRoomAsAdmin failed", {
        itemType: "room",
        collection: "rooms",
        documentId: roomId,
        code: error && error.code,
        message: error && error.message,
      });
      throw error;
    }

    console.error("deleteRoomAsAdmin failed", {
      itemType: "room",
      collection: "rooms",
      documentId: roomId,
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Room deletion failed: ${error && error.message ? error.message : String(error)}`,
      {
        code: error && error.code,
        message: error && error.message,
        collection: "rooms",
        documentId: roomId,
      }
    );
  }
});

function sanitizeAdminAccount(rawAdmin) {
  if (!rawAdmin || typeof rawAdmin !== "object") {
    throw new HttpsError("invalid-argument", "adminAccount is required.");
  }

  const id = rawAdmin.id
    ? assertSafeDocumentId(rawAdmin.id, "adminAccount.id")
    : assertSafeDocumentId(`admin_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`, "adminAccount.id");
  const username = assertString(rawAdmin.username, "adminAccount.username").trim();
  if (!username || username.length > 254) {
    throw new HttpsError("invalid-argument", "adminAccount.username is required and must be 254 characters or fewer.");
  }

  const password = assertString(rawAdmin.password, "adminAccount.password").trim();
  if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password)) {
    throw new HttpsError("invalid-argument", "adminAccount.password must be at least 8 characters and include lowercase, uppercase, and a number.");
  }

  const employeeId = assertString(rawAdmin.employeeId, "adminAccount.employeeId").trim();
  if (!/^\d{7}$/.test(employeeId)) {
    throw new HttpsError("invalid-argument", "adminAccount.employeeId must be exactly 7 digits.");
  }

  const phone = assertString(rawAdmin.phone, "adminAccount.phone").trim();
  if (!/^\d{4}$/.test(phone)) {
    throw new HttpsError("invalid-argument", "adminAccount.phone must be exactly 4 digits.");
  }

  const department = assertString(rawAdmin.department, "adminAccount.department").trim();
  if (!department || department.length > 120) {
    throw new HttpsError("invalid-argument", "adminAccount.department is required and must be 120 characters or fewer.");
  }

  const role = normalizeAdminRoleValue(assertString(rawAdmin.role, "adminAccount.role"));
  if (role !== "SUPER_ADMIN" && role !== "APPROVER") {
    throw new HttpsError("invalid-argument", "adminAccount.role must be SUPER_ADMIN or APPROVER.");
  }

  return {
    id,
    username,
    password,
    role,
    employeeId,
    department,
    phone,
  };
}

exports.createAdminAccount = onCall(APP_HTTPS_OPTIONS, async (request) => {
  let adminAccount = null;
  try {
    const data = request.data || {};

    if (!(await isFirebaseSuperAdminAuth(request))) {
      const superAdmin = data.superAdmin || data.admin || {};
      const credentials = {
        id: normalizeId(superAdmin.id),
        firestoreDocId: normalizeId(superAdmin.firestoreDocId),
        username: assertString(superAdmin.username, "superAdmin.username"),
        password: assertString(superAdmin.password, "superAdmin.password"),
        role: normalizeAdminRoleValue(assertString(superAdmin.role, "superAdmin.role")),
      };

      if (credentials.role !== "SUPER_ADMIN") {
        throw new HttpsError("permission-denied", "Only Super Admin users can create Admin accounts.");
      }

      const verifiedSuperAdmin = await findSuperAdmin(credentials);
      if (!verifiedSuperAdmin) {
        throw new HttpsError("permission-denied", "Super Admin credentials could not be verified.");
      }
    }

    adminAccount = sanitizeAdminAccount(data.adminAccount || data.newAdmin || data.adminUser);
    const targetRef = db.collection("admins").doc(adminAccount.id);

    const [targetSnap, usernameSnap] = await Promise.all([
      targetRef.get(),
      db.collection("admins").where("username", "==", adminAccount.username).limit(1).get(),
    ]);

    if (targetSnap.exists) {
      throw new HttpsError("already-exists", `Admin document already exists: admins/${adminAccount.id}`);
    }

    if (!usernameSnap.empty) {
      throw new HttpsError("already-exists", `Admin username already exists: ${adminAccount.username}`);
    }

    await targetRef.set({
      ...adminAccount,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      created: true,
      admin: adminAccount,
      path: `admins/${adminAccount.id}`,
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
    };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }

    console.error("createAdminAccount failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
      adminId: adminAccount && adminAccount.id,
    });

    throw new HttpsError(
      "internal",
      `Admin create failed on the server: ${error && error.message ? error.message : String(error)}`,
      {
        code: error && error.code,
        message: error && error.message,
      }
    );
  }
});

exports.deleteAdminAccount = onCall(APP_HTTPS_OPTIONS, async (request) => {
  let targetAdminDocId = "";
  try {
    const data = request.data || {};
    targetAdminDocId = assertDocumentId(data.targetAdminDocId, "targetAdminDocId");

    let verifiedSuperAdmin = null;
    let credentials = {
      id: normalizeId(request.auth && request.auth.uid),
      firestoreDocId: normalizeId(request.auth && request.auth.uid),
      username: getAuthEmail(request),
      password: "",
      role: "SUPER_ADMIN",
    };

    if (await isFirebaseSuperAdminAuth(request)) {
      verifiedSuperAdmin = {
        docId: normalizeId(request.auth && request.auth.uid) || getAuthEmail(request),
        data: { username: getAuthEmail(request), role: "SUPER_ADMIN" },
        source: "firebase-auth",
      };
    } else {
      const superAdmin = data.superAdmin || {};
      credentials = {
        id: normalizeId(superAdmin.id),
        firestoreDocId: normalizeId(superAdmin.firestoreDocId),
        username: assertString(superAdmin.username, "superAdmin.username"),
        password: assertString(superAdmin.password, "superAdmin.password"),
        role: normalizeAdminRoleValue(assertString(superAdmin.role, "superAdmin.role")),
      };

      if (credentials.role !== "SUPER_ADMIN") {
        throw new HttpsError("permission-denied", "Only Super Admin users can delete Admin accounts.");
      }

      verifiedSuperAdmin = await findSuperAdmin(credentials);
      if (!verifiedSuperAdmin) {
        throw new HttpsError("permission-denied", "Super Admin credentials could not be verified.");
      }
    }

    if (
      targetAdminDocId === verifiedSuperAdmin.docId ||
      targetAdminDocId === credentials.id ||
      targetAdminDocId === credentials.username
    ) {
      throw new HttpsError("failed-precondition", "Super Admin users cannot delete their own account.");
    }

    const targetRef = db.collection("admins").doc(targetAdminDocId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
      throw new HttpsError("not-found", `Admin document not found: admins/${targetAdminDocId}`);
    }

    const targetData = targetSnap.data() || {};
    if (normalizeAdminRoleValue(targetData.role) === "SUPER_ADMIN") {
      throw new HttpsError("failed-precondition", "Super Admin accounts are protected and cannot be deleted from this screen.");
    }

    await targetRef.delete();

    const verifySnap = await targetRef.get();
    if (verifySnap.exists) {
      throw new HttpsError("internal", `Admin document still exists after delete: admins/${targetAdminDocId}`);
    }

    return {
      deleted: true,
      path: `admins/${targetAdminDocId}`,
      collection: "admins",
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
    };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }

    console.error("deleteAdminAccount failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
      targetAdminDocId,
    });

    throw new HttpsError(
      "internal",
      `Admin delete failed on the server: ${error && error.message ? error.message : String(error)}`,
      {
        code: error && error.code,
        message: error && error.message,
        targetAdminDocId,
      }
    );
  }
});

exports.sendBookingVerificationEmail = onCall(EMAIL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const bookingId = assertDocumentId(data.bookingId, "bookingId");
    const email = assertYageoEmail(data.email);

    const bookingRef = db.collection("bookings").doc(bookingId);
    const bookingSnap = await bookingRef.get();
    if (!bookingSnap.exists) {
      throw new HttpsError("not-found", `Booking document not found: bookings/${bookingId}`);
    }

    const booking = bookingSnap.data() || {};
    if (booking.status === "REJECTED" || booking.status === "NO_SHOW" || booking.status === "MISSED_CHECK_IN" || booking.status === "VERIFIED" || booking.actualStartTime) {
      throw new HttpsError("failed-precondition", "Only active bookings can receive verification email.");
    }

    const checkInWindow = getCheckInWindowState(booking);
    if (checkInWindow.state === "invalid") {
      throw new HttpsError("failed-precondition", "Booking start time is invalid.");
    }

    if (checkInWindow.state === "expired") {
      await archiveMissedCheckInById(bookingId);
      throw new HttpsError("deadline-exceeded", "The check-in window has expired and this booking has been released.");
    }

    const bookingEmail = typeof booking.email === "string" ? booking.email.toLowerCase() : "";
    if (bookingEmail !== email) {
      throw new HttpsError("permission-denied", "Verification email must match the booking email.");
    }

    const lastSentAt = toDate(booking.verificationEmailSentAt);
    if (lastSentAt && Date.now() - lastSentAt.getTime() < EMAIL_RESEND_COOLDOWN_MS) {
      throw new HttpsError("resource-exhausted", "Verification email was sent recently. Please wait before retrying.");
    }

    try {
      getPowerAutomateFlowUrl();
    } catch (configError) {
      await recordVerificationEmailSetupFailure(bookingRef, bookingId, booking, email, configError);
      throw configError;
    }

    const token = createToken();
    const tokenHash = hashToken(token);
    const tokenExpiresAt = getTokenExpiresAt(booking);
    const verifyUrl = buildVerifyUrl(getOriginFromCallable(), bookingId, token);
    const windowStart = checkInWindow.window.opensAt;
    const windowEnd = checkInWindow.window.closesAt;
    const shouldSendNow = checkInWindow.state === "active";

    await bookingRef.update({
      email,
      verificationTokenHash: tokenHash,
      verificationTokenCreatedAt: FieldValue.serverTimestamp(),
      verificationTokenExpiresAt: tokenExpiresAt,
      verificationEmailStatus: shouldSendNow ? "sending" : "queued",
      verificationEmailQueuedAt: FieldValue.serverTimestamp(),
      verificationEmailScheduledAt: windowStart,
      verificationWindowOpenedAt: windowStart,
      verificationWindowClosedAt: windowEnd,
      verifyUrl,
    });

    if (shouldSendNow) {
      const delivery = await dispatchVerificationEmailForBooking(bookingId, {
        ...booking,
        email,
        verificationTokenHash: tokenHash,
        verificationTokenExpiresAt: tokenExpiresAt,
        verificationEmailStatus: "sending",
        verificationEmailScheduledAt: windowStart,
        verificationWindowOpenedAt: windowStart,
        verificationWindowClosedAt: windowEnd,
        verifyUrl,
      });

      return {
        ...delivery,
        status: "sent",
        scheduledAt: serializeDate(windowStart),
        windowStart: serializeDate(windowStart),
        windowEnd: serializeDate(windowEnd),
        sentAt: serializeDate(new Date()),
      };
    }

    return {
      success: true,
      bookingId,
      email,
      verifyUrl,
      status: "queued",
      scheduledAt: serializeDate(windowStart),
      windowStart: serializeDate(windowStart),
      windowEnd: serializeDate(windowEnd),
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("sendBookingVerificationEmail failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Verification email failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.processVerificationEmailQueue = onSchedule({
  schedule: "every 1 minutes",
  timeZone: "Asia/Bangkok",
  region: "us-central1",
  secrets: [POWER_AUTOMATE_VERIFICATION_FLOW_URL],
}, async () => {
  const nowMs = Date.now();

  try {
    const queuedSnap = await db.collection("bookings")
      .where("verificationEmailStatus", "==", "queued")
      .get();

    for (const snap of queuedSnap.docs) {
      const booking = snap.data() || {};
      const scheduledAt = toDate(booking.verificationEmailScheduledAt);
      if (!scheduledAt) {
        continue;
      }

      if (nowMs < scheduledAt.getTime()) {
        continue;
      }

      try {
        await dispatchVerificationEmailForBooking(snap.id, booking);
      } catch (dispatchError) {
        console.error("processVerificationEmailQueue: failed to dispatch reminder email for booking", {
          bookingId: snap.id,
          message: dispatchError && dispatchError.message,
          code: dispatchError && dispatchError.code,
        });
      }
    }
  } catch (error) {
    console.error("processVerificationEmailQueue failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });
    throw error;
  }
});

exports.cleanupEmailSentHistory = onSchedule({
  schedule: "30 3 * * *",
  timeZone: "Asia/Bangkok",
  region: "us-central1",
}, async () => {
  const deletedCount = await cleanupExpiredEmailSentHistory();
  console.log("cleanupEmailSentHistory completed", {
    retentionDays: EMAIL_HISTORY_RETENTION_DAYS,
    deletedCount,
  });
});
exports.listEmailSentHistory = onCall(APP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);

    await cleanupExpiredEmailSentHistory();

    const limit = Number.isInteger(data.limit) && data.limit > 0 && data.limit <= 500
      ? data.limit
      : 200;
    const retentionCutoff = getEmailHistoryRetentionCutoff();
    const snap = await db
      .collection("emailSentHistory")
      .where("sentAt", ">=", retentionCutoff)
      .orderBy("sentAt", "desc")
      .limit(limit)
      .get();

    return {
      history: snap.docs.map(serializeEmailHistoryRecord),
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("listEmailSentHistory failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Email history load failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.listAnnouncements = onCall(INTERNAL_TOOL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);

    const snapshot = await db
      .collection("announcements")
      .orderBy("updatedAt", "desc")
      .limit(200)
      .get();

    return {
      announcements: snapshot.docs.map((docSnap) => serializeAnnouncement(docSnap.id, docSnap.data() || {})),
    };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }
    console.error("listAnnouncements failed", { message: error && error.message, stack: error && error.stack });
    throw new HttpsError("internal", "Announcement list failed.");
  }
});

exports.saveAnnouncement = onCall(INTERNAL_TOOL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);

    const rawAnnouncement = data.announcement || {};
    const existingId = normalizeId(rawAnnouncement.id);
    const docRef = existingId
      ? db.collection("announcements").doc(assertSafeDocumentId(existingId, "announcement.id"))
      : db.collection("announcements").doc();
    const existingSnap = await docRef.get();
    const existingData = existingSnap.exists ? existingSnap.data() || {} : {};
    const announcement = sanitizeAnnouncement({ ...rawAnnouncement, id: docRef.id }, existingData);

    await docRef.set(stripUndefinedValues(announcement), { merge: false });
    const savedSnap = await docRef.get();
    const savedAnnouncement = savedSnap.exists ? savedSnap.data() || announcement : announcement;

    return {
      announcement: serializeAnnouncement(docRef.id, savedAnnouncement),
    };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }
    console.error("saveAnnouncement failed", { message: error && error.message, stack: error && error.stack });
    throw new HttpsError("internal", "Announcement save failed.");
  }
});

exports.deleteAnnouncement = onCall(INTERNAL_TOOL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);

    const announcementId = assertSafeDocumentId(data.id || data.announcementId, "announcement.id");
    await db.collection("announcements").doc(announcementId).delete();

    return { success: true, id: announcementId };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }
    console.error("deleteAnnouncement failed", { message: error && error.message, stack: error && error.stack });
    throw new HttpsError("internal", "Announcement delete failed.");
  }
});

exports.getActiveAnnouncement = onCall(INTERNAL_TOOL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const page = String(data.page || "dashboard").trim().toLowerCase();
    const audience = String(data.audience || "guests").trim().toLowerCase();

    if (!ANNOUNCEMENT_TARGET_PAGES.has(page)) {
      throw new HttpsError("invalid-argument", "page is not a supported announcement target.");
    }
    if (!ANNOUNCEMENT_AUDIENCES.has(audience) || audience === "all") {
      throw new HttpsError("invalid-argument", "audience must be guests or logged_in.");
    }

    const nowMs = Date.now();
    const snapshot = await db
      .collection("announcements")
      .where("isActive", "==", true)
      .limit(100)
      .get();

    const matches = snapshot.docs
      .map((docSnap) => serializeAnnouncement(docSnap.id, docSnap.data() || {}))
      .filter((announcement) => announcementMatchesRequest(announcement, page, audience, nowMs))
      .sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return new Date(b.updatedAt || b.startAt).getTime() - new Date(a.updatedAt || a.startAt).getTime();
      });

    return {
      announcement: matches[0] || null,
    };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }
    console.error("getActiveAnnouncement failed", { message: error && error.message, stack: error && error.stack });
    throw new HttpsError("internal", "Active announcement lookup failed.");
  }
});

function buildTemplateBookingPreview() {
  const startTime = new Date(Date.now() + 15 * 60 * 1000);
  return {
    templatePreview: true,
    title: "Sample booking template",
    roomName: "Sample Meeting Room",
    roomId: "",
    organizer: "",
    department: "",
    deskNumber: "",
    email: "",
    startTime,
    endTime: new Date(startTime.getTime() + 60 * 60 * 1000),
  };
}

async function runInternalSendTestEmailTool(payload) {
  const email = assertYageoEmail(payload.email);
  const bookingPreview = buildTemplateBookingPreview();
  const emailPayload = buildVerificationEmailPayload(
    email,
    "",
    APP_BASE_URL,
    bookingPreview,
    bookingPreview.roomName,
    { templatePreview: true },
  );
  const subject = emailPayload.subject;
  const historyBase = {
    recipientEmail: email,
    recipientName: "",
    subject,
    purpose: "Booking Template Preview",
  };

  try {
    await sendPowerAutomateEmail(emailPayload);

    const historyId = await recordEmailSentHistory({
      ...historyBase,
      status: "successful",
    });

    return {
      success: true,
      email,
      historyId,
    };
  } catch (error) {
    await recordEmailSentHistory({
      ...historyBase,
      status: "failed",
      errorCode: getEmailFailureCode(error),
      errorMessage: getEmailFailureMessage(error),
    });
    throw error;
  }
}

async function runInternalBookingStatusTool(payload) {
  const targetStatus = assertInternalVerificationStatus(payload.targetStatus);
  const update = buildInternalVerificationStatusUpdate(targetStatus);
  const updateAll = payload.allBookings === true;
  const bookingIds = Array.isArray(payload.bookingIds)
    ? [...new Set(payload.bookingIds.map((id) => assertDocumentId(id, "bookingId")))]
    : [];

  if (!updateAll && bookingIds.length === 0) {
    throw new HttpsError("invalid-argument", "At least one bookingId is required unless allBookings is true.");
  }

  const bookingRefs = updateAll
    ? (await db.collection("bookings").get()).docs.map((snap) => snap.ref)
    : bookingIds.map((id) => db.collection("bookings").doc(id));

  if (bookingRefs.length === 0) {
    return {
      success: true,
      targetStatus,
      updatedCount: 0,
      missingIds: [],
    };
  }

  const existingRefs = [];
  const missingIds = [];
  if (updateAll) {
    existingRefs.push(...bookingRefs);
  } else {
    const snapshots = await Promise.all(bookingRefs.map((ref) => ref.get()));
    snapshots.forEach((snap, index) => {
      if (snap.exists) {
        existingRefs.push(snap.ref);
      } else {
        missingIds.push(bookingIds[index]);
      }
    });
  }

  let updatedCount = 0;
  for (let i = 0; i < existingRefs.length; i += 450) {
    const batch = db.batch();
    existingRefs.slice(i, i + 450).forEach((ref) => {
      batch.update(ref, update);
      updatedCount += 1;
    });
    await batch.commit();
  }

  return {
    success: true,
    targetStatus,
    updatedCount,
    missingIds,
  };
}

async function runInternalForceSendBookingEmailTool(payload) {
  const bookingId = assertDocumentId(payload.bookingId, "bookingId");
  const bookingRef = db.collection("bookings").doc(bookingId);
  const bookingSnap = await bookingRef.get();
  if (!bookingSnap.exists) {
    throw new HttpsError("not-found", `Booking document not found: bookings/${bookingId}`);
  }

  const booking = bookingSnap.data() || {};
  if (booking.status !== "CONFIRMED" || booking.actualStartTime) {
    throw new HttpsError("failed-precondition", "Only confirmed bookings that have not started can be force-sent.");
  }

  const email = assertYageoEmail(booking.email);
  const checkInWindow = getCheckInWindowState(booking);
  if (checkInWindow.state === "invalid") {
    throw new HttpsError("failed-precondition", "Booking start time is invalid.");
  }

  if (checkInWindow.state === "expired") {
    await archiveMissedCheckInById(bookingId);
    throw new HttpsError("deadline-exceeded", "The check-in window has expired and this booking has been released.");
  }

  try {
    getPowerAutomateFlowUrl();
  } catch (configError) {
    await recordVerificationEmailSetupFailure(bookingRef, bookingId, booking, email, configError);
    throw configError;
  }

  const token = createToken();
  const tokenHash = hashToken(token);
  const tokenExpiresAt = getTokenExpiresAt(booking);
  const verifyUrl = buildVerifyUrl(getOriginFromCallable(), bookingId, token);
  const windowStart = checkInWindow.window.opensAt;
  const windowEnd = checkInWindow.window.closesAt;

  await bookingRef.update({
    email,
    verificationTokenHash: tokenHash,
    verificationTokenCreatedAt: FieldValue.serverTimestamp(),
    verificationTokenExpiresAt: tokenExpiresAt,
    verificationEmailStatus: "sending",
    verificationEmailQueuedAt: FieldValue.serverTimestamp(),
    verificationEmailScheduledAt: FieldValue.serverTimestamp(),
    verificationWindowOpenedAt: windowStart,
    verificationWindowClosedAt: windowEnd,
    verificationEmailForceSentAt: FieldValue.serverTimestamp(),
    verifyUrl,
  });

  const delivery = await dispatchVerificationEmailForBooking(bookingId, {
    ...booking,
    email,
    verificationTokenHash: tokenHash,
    verificationTokenExpiresAt: tokenExpiresAt,
    verificationEmailStatus: "sending",
    verificationEmailScheduledAt: new Date(),
    verificationWindowOpenedAt: windowStart,
    verificationWindowClosedAt: windowEnd,
    verifyUrl,
  });

  return {
    ...delivery,
    forced: true,
    scheduledAt: serializeDate(new Date()),
    windowStart: serializeDate(windowStart),
    windowEnd: serializeDate(windowEnd),
    sentAt: serializeDate(new Date()),
  };
}

async function runInternalAdminToolByName(tool, payload, data) {
  if (tool === "send_test_email") {
    return runInternalSendTestEmailTool(payload, data);
  }
  if (tool === "update_booking_verify_status") {
    return runInternalBookingStatusTool(payload);
  }
  if (tool === "force_send_booking_email") {
    return runInternalForceSendBookingEmailTool(payload);
  }
  if (tool === "scan_booking_data_repair") {
    return scanBookingDataRepairIssues();
  }
  if (tool === "apply_booking_data_repair") {
    return applyBookingDataRepairs();
  }

  throw new HttpsError("invalid-argument", `Unsupported internal admin tool: ${tool}`);
}

exports.runInternalAdminTool = onCall(INTERNAL_TOOL_EMAIL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);
    const tool = assertString(data.tool, "tool");
    const payload = data.payload && typeof data.payload === "object" ? data.payload : {};
    return await runInternalAdminToolByName(tool, payload, data);
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("runInternalAdminTool failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Internal admin tool failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.sendInternalTestEmail = onCall(INTERNAL_TOOL_EMAIL_HTTPS_OPTIONS, async (request) => {
  const data = request.data || {};
  await assertAdminAccess(request, data);
  return runInternalSendTestEmailTool(data, data);
});

exports.updateInternalBookingVerificationStatus = onCall(INTERNAL_TOOL_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);
    return await runInternalBookingStatusTool(data);
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("updateInternalBookingVerificationStatus failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Internal booking status update failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

async function verifyBookingTokenInternal(bookingId, token) {
  const tokenHash = hashToken(assertString(token, "token"));
  const bookingRef = db.collection("bookings").doc(bookingId);
  const historyRef = db.collection("missedCheckInHistory").doc(bookingId);

  let result = null;
  await db.runTransaction(async (transaction) => {
    const bookingSnap = await transaction.get(bookingRef);
    const historySnap = await transaction.get(historyRef);
    if (!bookingSnap.exists) {
      if (historySnap.exists) {
        result = {
          success: false,
          bookingId,
          expired: true,
          archived: true,
          errorCode: "deadline-exceeded",
          message: "The check-in window has expired and this booking has been released.",
        };
        return;
      }
      throw new HttpsError("not-found", `Booking document not found: bookings/${bookingId}`);
    }

    const booking = bookingSnap.data() || {};
    const storedTokenHash = booking.verificationTokenHash;
    const usedTokenHash = booking.verificationTokenUsedHash;
    const alreadyVerified = booking.status === "VERIFIED" || !!booking.actualStartTime;
    const tokenMatchesActive = constantTimeEqualHex(storedTokenHash, tokenHash);
    const tokenMatchesUsed = constantTimeEqualHex(usedTokenHash, tokenHash);

    if (alreadyVerified) {
      if (!storedTokenHash || tokenMatchesUsed) {
        result = {
          success: true,
          alreadyVerified: true,
          bookingId,
          status: "VERIFIED",
          roomId: booking.roomId || "",
          title: booking.title || "",
          organizer: booking.organizer || "",
          startTime: serializeDate(booking.startTime),
          endTime: serializeDate(booking.endTime),
        };
        return;
      }

      if (!tokenMatchesActive) {
        throw new HttpsError("permission-denied", "Verification token is invalid.");
      }
    }

    if (!tokenMatchesActive) {
      throw new HttpsError("permission-denied", "Verification token is invalid.");
    }

    const expiresAt = toDate(booking.verificationTokenExpiresAt);
    if (expiresAt && expiresAt.getTime() < Date.now()) {
      throw new HttpsError("deadline-exceeded", "Verification token has expired.");
    }

    if (booking.status === "REJECTED" || booking.status === "NO_SHOW" || booking.status === "MISSED_CHECK_IN") {
      throw new HttpsError("failed-precondition", "This booking can no longer be verified.");
    }

    const checkInWindow = getCheckInWindowState(booking);
    if (checkInWindow.state === "invalid") {
      throw new HttpsError("failed-precondition", "Booking start time is invalid.");
    }

    if (checkInWindow.state === "too-early") {
      result = {
        success: false,
        bookingId,
        tooEarly: true,
        errorCode: "failed-precondition",
        message: "Check-in is not available yet. Please verify during the allowed check-in window.",
        checkInOpensAt: checkInWindow.window.opensAt.toISOString(),
        checkInClosesAt: checkInWindow.window.closesAt.toISOString(),
      };
      return;
    }

    if (checkInWindow.state === "expired") {
      archiveMissedCheckInInTransaction(transaction, bookingRef, historyRef, bookingId, booking);
      result = {
        success: false,
        bookingId,
        expired: true,
        archived: true,
        errorCode: "deadline-exceeded",
        message: "The check-in window has expired and this booking has been released.",
        checkInOpensAt: checkInWindow.window.opensAt.toISOString(),
        checkInClosesAt: checkInWindow.window.closesAt.toISOString(),
      };
      return;
    }

    const update = {
      status: "VERIFIED",
      verifiedAt: FieldValue.serverTimestamp(),
      verificationMethod: "qr",
      verificationTokenUsedHash: tokenHash,
      verificationTokenHash: FieldValue.delete(),
      verificationTokenCreatedAt: FieldValue.delete(),
      verificationTokenExpiresAt: FieldValue.delete(),
      verifyUrl: FieldValue.delete(),
      checkInWindowOpenedAt: checkInWindow.window.opensAt,
      checkInWindowClosedAt: checkInWindow.window.closesAt,
    };

    update.actualStartTime = FieldValue.serverTimestamp();

    transaction.update(bookingRef, update);

    result = {
      success: true,
      alreadyVerified,
      bookingId,
      status: "VERIFIED",
      roomId: booking.roomId || "",
      title: booking.title || "",
      organizer: booking.organizer || "",
      startTime: serializeDate(booking.startTime),
      endTime: serializeDate(booking.endTime),
    };
  });

  if (result && result.tooEarly) {
    throw new HttpsError("failed-precondition", result.message, {
      bookingId: result.bookingId,
      checkInOpensAt: result.checkInOpensAt,
      checkInClosesAt: result.checkInClosesAt,
    });
  }

  if (result && result.expired) {
    throw new HttpsError("deadline-exceeded", result.message, {
      bookingId: result.bookingId,
      archived: result.archived === true,
      checkInOpensAt: result.checkInOpensAt,
      checkInClosesAt: result.checkInClosesAt,
    });
  }

  return result;
}

exports.verifyBookingToken = onCall(APP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const bookingId = assertDocumentId(data.bookingId, "bookingId");
    const token = assertString(data.token, "token");
    return await verifyBookingTokenInternal(bookingId, token);
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("verifyBookingToken failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Booking verification failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.verifyBooking = onRequest(APP_HTTPS_OPTIONS, async (request, response) => {
  try {
    const bookingId = assertDocumentId(request.query.bookingId || request.body && request.body.bookingId, "bookingId");
    const token = assertString(request.query.token || request.body && request.body.token, "token");
    const result = await verifyBookingTokenInternal(bookingId, token);
    response.status(200).json(result);
  } catch (error) {
    const status = error instanceof HttpsError && error.code === "not-found" ? 404 :
      error instanceof HttpsError && error.code === "permission-denied" ? 403 :
        error instanceof HttpsError && error.code === "deadline-exceeded" ? 410 : 400;

    response.status(status).json({
      success: false,
      error: error && error.message ? error.message : String(error),
    });
  }
});

exports.markBookingNoShow = onCall(APP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const bookingId = assertDocumentId(data.bookingId, "bookingId");
    const bookingRef = db.collection("bookings").doc(bookingId);
    const historyRef = db.collection("missedCheckInHistory").doc(bookingId);

    let result = null;
    await db.runTransaction(async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      const historySnap = await transaction.get(historyRef);
      if (!bookingSnap.exists) {
        if (historySnap.exists) {
          result = { success: true, bookingId, archived: true, alreadyArchived: true };
          return;
        }
        throw new HttpsError("not-found", `Booking document not found: bookings/${bookingId}`);
      }

      const booking = bookingSnap.data() || {};
      if (booking.status === "REJECTED" || booking.status === "VERIFIED" || booking.actualStartTime) {
        throw new HttpsError("failed-precondition", "This booking is not eligible for no-show marking.");
      }

      const startTime = toDate(booking.startTime);
      if (!startTime) {
        throw new HttpsError("failed-precondition", "Booking start time is invalid.");
      }

      const checkInWindow = getCheckInWindowState(booking);
      if (checkInWindow.state !== "expired") {
        throw new HttpsError("failed-precondition", "Booking is not past the no-show cutoff.");
      }

      archiveMissedCheckInInTransaction(transaction, bookingRef, historyRef, bookingId, booking);

      result = {
        success: true,
        bookingId,
        archived: true,
        alreadyArchived: historySnap.exists,
      };
    });

    return result;
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("markBookingNoShow failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `No-show update failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.deleteBookingAsAdmin = onCall(APP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    await assertAdminAccess(request, data);

    const bookingId = assertDocumentId(data.bookingId, "bookingId");
    const bookingRef = db.collection("bookings").doc(bookingId);
    const historyRef = db.collection("missedCheckInHistory").doc(bookingId);

    const [bookingSnap, historySnap] = await Promise.all([
      bookingRef.get(),
      historyRef.get(),
    ]);

    await Promise.all([
      bookingSnap.exists ? bookingRef.delete() : null,
      historySnap.exists ? historyRef.delete() : null,
    ]);

    return {
      success: true,
      bookingId,
      deletedFromBookings: bookingSnap.exists,
      deletedFromHistory: historySnap.exists,
    };
  } catch (error) {
    if (error instanceof HttpsError || typeof (error && error.code) === "string") {
      throw error;
    }

    console.error("deleteBookingAsAdmin failed", {
      message: error && error.message,
      code: error && error.code,
      stack: error && error.stack,
    });

    throw new HttpsError(
      "internal",
      `Booking deletion failed: ${error && error.message ? error.message : String(error)}`
    );
  }
});

exports.setAdminCustomClaims = onCall(APP_HTTPS_OPTIONS, async (request) => {
  try {
    const data = request.data || {};
    const username = typeof data.username === "string" ? data.username.trim() : "";
    const password = typeof data.password === "string" ? data.password : "";

    if (!username || !password) {
      throw new HttpsError("invalid-argument", "Username and password are required.");
    }

    if (!request.auth || !request.auth.uid) {
      throw new HttpsError("unauthenticated", "User must be signed in anonymously first.");
    }

    const credentials = { username, password };
    const adminMatch = await findAdmin(credentials);

    if (!adminMatch) {
      throw new HttpsError("unauthenticated", "Invalid username or password.");
    }

    const adminDoc = adminMatch.data || {};
    const role = adminDoc.role || "SUPER_ADMIN";

    await admin.auth().setCustomUserClaims(request.auth.uid, {
      role: role,
      super_admin: role === "SUPER_ADMIN"
    });

    return {
      success: true,
      user: {
        id: adminMatch.docId,
        username: adminDoc.username || username,
        role: role,
        name: adminDoc.name || adminDoc.username || username
      }
    };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error("setAdminCustomClaims failed", error);
    throw new HttpsError("internal", error.message || String(error));
  }
});

// Browser transactions cannot read a room-schedule query. This callable keeps
// the availability query and booking write together in one Admin transaction.
const CONCURRENCY_BOOKING_FIELDS = new Set([
  "id", "roomId", "title", "organizer", "department", "employeeId", "deskNumber", "email",
  "emailDisplayName", "emailJobTitle", "emailDepartment", "createdByUid", "startTime", "endTime",
  "status", "createdAt", "actualStartTime", "actualEndTime", "verifiedAt", "verificationEmailStatus",
  "verificationEmailScheduledAt", "verificationWindowOpenedAt", "verificationWindowClosedAt",
  "verificationEmailSentAt", "verificationEmailFailedAt",
]);
const CONCURRENCY_TIME_FIELDS = new Set([
  "startTime", "endTime", "createdAt", "actualStartTime", "actualEndTime", "verifiedAt",
  "verificationEmailScheduledAt", "verificationWindowOpenedAt", "verificationWindowClosedAt",
  "verificationEmailSentAt", "verificationEmailFailedAt",
]);
const MAX_CONCURRENCY_BATCH_BOOKINGS = 24;
const CONCURRENCY_BOOKING_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function concurrencyTimestamp(value, field) {
  if (value instanceof admin.firestore.Timestamp) return value;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new HttpsError("invalid-argument", `${field} must be a valid date.`);
  return admin.firestore.Timestamp.fromDate(date);
}

function concurrencyBookingData(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpsError("invalid-argument", "Booking details are invalid.");
  }
  const output = {};
  for (const [field, value] of Object.entries(input)) {
    if (!CONCURRENCY_BOOKING_FIELDS.has(field) || value === undefined) continue;
    output[field] = CONCURRENCY_TIME_FIELDS.has(field) && value !== null ? concurrencyTimestamp(value, field) : value;
  }
  return output;
}

function concurrencyBlocksRoom(status) {
  return status !== "REJECTED" && status !== "NO_SHOW";
}

function concurrencyBookingId(value) {
  const bookingId = typeof value === "string" ? value.trim() : "";
  if (!bookingId || bookingId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(bookingId)) {
    throw new HttpsError("invalid-argument", "Booking ID is invalid.");
  }
  return bookingId;
}

function concurrencyBookingInterval(candidate) {
  if (typeof candidate.roomId !== "string" || !candidate.roomId || !candidate.startTime || !candidate.endTime) {
    throw new HttpsError("invalid-argument", "Room and booking times are required.");
  }
  const start = concurrencyTimestamp(candidate.startTime, "startTime").toMillis();
  const end = concurrencyTimestamp(candidate.endTime, "endTime").toMillis();
  if (end <= start) {
    throw new HttpsError("invalid-argument", "Booking end time must be after its start time.");
  }
  return { start, end };
}

function assertConcurrencyAvailability(roomBookings, candidate, interval) {
  const conflict = concurrencyBlocksRoom(candidate.status) && roomBookings.docs.some((snapshot) => {
    if (snapshot.id === candidate.id) return false;
    const existing = snapshot.data();
    return concurrencyBlocksRoom(existing.status) && existing.startTime && existing.endTime &&
      existing.startTime.toMillis() < interval.end && existing.endTime.toMillis() > interval.start;
  });
  if (conflict) throw new HttpsError("already-exists", "This room is already booked for the selected time.");
}

async function readConcurrencyRoom(transaction, roomId) {
  // Each write updates the same room document, including when the room query is empty.
  const lockId = crypto.createHash("sha256").update(roomId).digest("hex");
  const lockRef = db.collection("_bookingRoomLocks").doc(lockId);
  await transaction.get(lockRef);
  const bookings = await transaction.get(db.collection("bookings").where("roomId", "==", roomId));
  return { lockRef, bookings };
}

async function createConcurrencyBookingBatch(input) {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_CONCURRENCY_BATCH_BOOKINGS) {
    throw new HttpsError("invalid-argument", `Provide 1 to ${MAX_CONCURRENCY_BATCH_BOOKINGS} bookings.`);
  }
  const bookings = input.map((booking) => {
    const data = concurrencyBookingData(booking);
    const candidate = { ...data, id: concurrencyBookingId(data.id) };
    return { candidate, interval: concurrencyBookingInterval(candidate) };
  });
  const roomId = bookings[0].candidate.roomId;
  const day = CONCURRENCY_BOOKING_DAY.format(bookings[0].interval.start);
  const ids = new Set();
  let previousEnd = -Infinity;
  bookings.sort((a, b) => a.interval.start - b.interval.start);
  for (const { candidate, interval } of bookings) {
    if (ids.has(candidate.id)) throw new HttpsError("invalid-argument", "Booking IDs must be unique.");
    ids.add(candidate.id);
    if (candidate.roomId !== roomId || CONCURRENCY_BOOKING_DAY.format(interval.start) !== day ||
      CONCURRENCY_BOOKING_DAY.format(interval.end - 1) !== day) {
      throw new HttpsError("invalid-argument", "Bookings must be for the same room and day.");
    }
    if (interval.start < previousEnd) {
      throw new HttpsError("invalid-argument", "Booking times must not overlap.");
    }
    previousEnd = interval.end;
  }

  const bookingCollection = db.collection("bookings");
  const refs = bookings.map(({ candidate }) => bookingCollection.doc(candidate.id));
  await db.runTransaction(async (transaction) => {
    const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
    if (snapshots.some((snapshot) => snapshot.exists)) {
      throw new HttpsError("already-exists", "This booking was already created.");
    }
    const room = await readConcurrencyRoom(transaction, roomId);
    for (const { candidate, interval } of bookings) {
      assertConcurrencyAvailability(room.bookings, candidate, interval);
    }
    for (const [index, { candidate }] of bookings.entries()) {
      transaction.create(refs[index], candidate);
    }
    transaction.set(room.lockRef, { updatedAt: FieldValue.serverTimestamp() });
  });
}

exports.saveBookingWithConcurrency = onCall(APP_HTTPS_OPTIONS, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in is required before booking a room.");
  const operation = request.data?.operation;
  if (operation === "createBatch") {
    await createConcurrencyBookingBatch(request.data.bookings);
    return { success: true };
  }
  const changes = concurrencyBookingData(request.data?.booking);
  const bookingId = concurrencyBookingId(request.data?.bookingId);
  if (operation !== "create" && operation !== "update") {
    throw new HttpsError("invalid-argument", "Booking operation is invalid.");
  }

  const bookingRef = db.collection("bookings").doc(bookingId);
  await db.runTransaction(async (transaction) => {
    const currentSnapshot = await transaction.get(bookingRef);
    if (operation === "create" && currentSnapshot.exists) throw new HttpsError("already-exists", "This booking was already created.");
    if (operation === "update" && !currentSnapshot.exists) throw new HttpsError("not-found", "Booking was not found.");

    const candidate = { ...(currentSnapshot.exists ? currentSnapshot.data() : {}), ...changes, id: bookingId };
    const interval = concurrencyBookingInterval(candidate);
    const room = await readConcurrencyRoom(transaction, candidate.roomId);
    assertConcurrencyAvailability(room.bookings, candidate, interval);

    if (operation === "create") {
      transaction.create(bookingRef, candidate);
    } else transaction.update(bookingRef, changes);
    transaction.set(room.lockRef, { updatedAt: FieldValue.serverTimestamp() });
  });
  return { success: true };
});


const { createHmac, randomBytes, randomUUID, timingSafeEqual } = require("node:crypto");
const { ApiError, assertBookingId } = require("./core");
const { encodeBookingVersion } = require("./booking-management");
const { bookingIsNotDeleted } = require("./booking-deletion");

const ISSUER = "smartroom-local-simulator";
const AUDIENCE = "smartroom-local-teams-callback";
const TENANT_ID = "10000000-0000-4000-8000-000000000001";
const ORGANIZERS = new Map([
  ["20000000-0000-4000-8000-000000000001", "fixture"],
  ["20000000-0000-4000-8000-000000000002", "teams-other-fixture"],
]);
const EVENT_ID = /^booking_(?:confirmation|reminder):[a-f0-9]{64}$/;
const MAX_ASSERTION_AGE = 60_000;
const CONFIRMATION_LIFETIME = 120_000;

function denied() {
  return new ApiError(403, "teams-callback-forbidden", "The verified responder cannot manage this booking.");
}

function createLocalTeamsCallback({ secret, domain, lookup, manage, now = Date.now }) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32)
    throw new Error("A 32-byte secret is required for the local Teams simulator.");

  const confirmationSecret = randomBytes(32);
  const signature = (purpose, encoded) => createHmac("sha256", purpose === "callback" ? secret : confirmationSecret)
    .update(`${purpose}:${encoded}`).digest();
  function verify(token, purpose, failure) {
    if (typeof token !== "string" || token.length > 6000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))
      throw failure;
    const [encoded, mac] = token.split(".");
    const supplied = Buffer.from(mac, "base64url");
    if (supplied.length !== 32 || supplied.toString("base64url") !== mac || !timingSafeEqual(signature(purpose, encoded), supplied))
      throw failure;
    try {
      const claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
      if (claims && typeof claims === "object" && !Array.isArray(claims)) return claims;
    } catch {
      // Return the same error as an invalid signature.
    }
    throw failure;
  }

  return async function handle(input) {
    const unauthenticated = new ApiError(401, "teams-callback-unauthenticated", "A current local simulator assertion is required.");
    const claims = verify(input?.assertion, "callback", unauthenticated);
    const current = now();
    if (claims.iss !== ISSUER || claims.aud !== AUDIENCE || !Number.isSafeInteger(claims.iat) ||
        !Number.isSafeInteger(claims.exp) || claims.iat > current || claims.exp <= current ||
        claims.exp <= claims.iat || claims.exp - claims.iat > MAX_ASSERTION_AGE)
      throw unauthenticated;

    const tenantId = typeof claims.responder?.tenantId === "string" && claims.responder.tenantId.toLowerCase();
    const objectId = typeof claims.responder?.objectId === "string" && claims.responder.objectId.toLowerCase();
    const mailbox = ORGANIZERS.get(objectId);
    if (tenantId !== TENANT_ID || !mailbox) throw denied();
    const organizer = `${mailbox}@${domain}`.toLowerCase();
    const bookingId = assertBookingId(claims.bookingId);
    const { eventId } = claims;
    if (typeof eventId !== "string" || !EVENT_ID.test(eventId)) throw denied();

    if (claims.step === "prepare") {
      const booking = await lookup({ eventId, bookingId });
      if (booking?.Id !== bookingId || booking.Email?.toLowerCase() !== organizer) throw denied();
      const version = encodeBookingVersion(booking.BookingVersion);
      const expires = Math.min(now() + CONFIRMATION_LIFETIME, +booking.StartTime);
      if (!version || expires <= now() || booking.ActualEndTime ||
          !["PENDING", "CONFIRMED", "VERIFIED"].includes(booking.Status)) {
        throw new ApiError(409, "booking-action-not-available", "This booking can no longer be cancelled.");
      }
      const grant = { bookingId, eventId, tenantId, objectId, action: "cancel", version, requestId: randomUUID(), expires };
      const encoded = Buffer.from(JSON.stringify(grant)).toString("base64url");
      return {
        bookingId, eventId, action: "cancel", bookingVersion: version,
        expiresAt: new Date(expires).toISOString(),
        confirmation: encoded + "." + signature("confirmation", encoded).toString("base64url"),
      };
    }
    if (claims.step !== "confirm" || claims.confirmed !== true)
      throw new ApiError(400, "teams-confirmation-required", "Explicit confirmation is required.");

    const grant = verify(claims.confirmation, "confirmation",
      new ApiError(400, "teams-confirmation-required", "A valid confirmation is required."));
    if (grant.bookingId !== bookingId || grant.eventId !== eventId || grant.tenantId !== tenantId ||
        grant.objectId !== objectId || grant.action !== "cancel") throw denied();
    const requireFreshConfirmation = () => {
      if (grant.expires <= now()) throw new ApiError(410, "teams-confirmation-expired", "Prepare a new confirmation.");
    };
    requireFreshConfirmation();
    return manage({ bookingId, action: "cancel", bookingVersion: grant.version, requestId: grant.requestId },
      `teams-local:${tenantId}:${objectId}`, {
        rejectReplay: true,
        async authorizeBooking(transaction, booking) {
          const delivered = await lookup({ eventId, bookingId, transaction });
          if (delivered?.Id !== bookingId || booking.Email?.toLowerCase() !== organizer) throw denied();
          requireFreshConfirmation();
        },
      });
  };
}

function createLocalTeamsCallbackFromEnvironment({ sql, pool, domain, manage, secret }) {
  if (!secret) return null;
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error("SMARTROOM_LOCAL_TEAMS_SECRET must be 64 hex characters.");
  return createLocalTeamsCallback({
    secret: Buffer.from(secret, "hex"), domain, manage,
    async lookup({ eventId, bookingId, transaction }) {
      const connection = transaction ?? await pool.connect();
      const { recordset: [booking] } = await connection.request()
        .input("bookingId", sql.NVarChar(128), bookingId)
        .input("eventId", sql.NVarChar(90), eventId)
        .query(`SELECT b.Id, b.Email, b.BookingVersion, b.Status, b.StartTime, b.ActualEndTime
          FROM dbo.BookingNotificationEvents AS e JOIN dbo.Bookings AS b ON b.Id = e.BookingId
          WHERE DB_NAME() = N'SmartRoomLocal' AND e.EventId = @eventId AND b.Id = @bookingId
            AND e.EventType IN (N'booking_confirmation', N'booking_reminder')
            AND e.Status = N'accepted' AND e.CompletedAt IS NOT NULL
            AND e.RecipientEmail = b.Email AND ${bookingIsNotDeleted("b.Id")};`);
      return booking;
    },
  });
}

module.exports = { createLocalTeamsCallback, createLocalTeamsCallbackFromEnvironment };

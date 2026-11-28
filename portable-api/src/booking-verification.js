const { timingSafeEqual } = require("node:crypto");
const { ApiError, assertBookingId, getCheckInWindowState, hashToken, toDate } = require("./core");
const { bookingIsNotDeleted } = require("./booking-deletion");

const isVerificationToken = token => typeof token === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(token);

function verifyBookingCredential(booking, token) {
  const alreadyVerified = booking.status === "VERIFIED" || Boolean(booking.actualStartTime);
  const expected = alreadyVerified ? booking.verificationTokenUsedHash : booking.verificationTokenHash;
  const hash = hashToken(token);
  if (typeof expected !== "string" || !/^[a-f0-9]{64}$/i.test(expected) ||
      !timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(hash, "hex"))) {
    throw new ApiError(403, "invalid-verification-token", "Verification link is invalid.");
  }

  const expiresAt = toDate(booking.verificationTokenExpiresAt);
  if (!alreadyVerified && expiresAt && expiresAt.getTime() < Date.now())
    throw new ApiError(410, "verification-token-expired", "Verification link has expired.");
  return { hash, alreadyVerified };
}

async function verifySqlBookingToken({ sql, pool, mapBooking }, input) {
  if (!input?.bookingId || !isVerificationToken(input.token))
    throw new ApiError(400, "invalid-verification-link", "Verification link is invalid.");

  const bookingId = assertBookingId(input.bookingId);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const result = await transaction.request()
      .input("bookingId", sql.NVarChar(128), bookingId)
      .query(`SELECT TOP 1 b.* FROM dbo.Bookings AS b WITH (UPDLOCK, HOLDLOCK)
        WHERE b.Id = @bookingId AND ${bookingIsNotDeleted("b.Id")};`);
    const booking = mapBooking(result.recordset[0]);
    if (!booking) throw new ApiError(404, "booking-not-found", "Booking was not found.");

    const { hash, alreadyVerified } = verifyBookingCredential(booking, input.token);
    if (["REJECTED", "NO_SHOW", "MISSED_CHECK_IN"].includes(booking.status))
      throw new ApiError(410, "booking-not-active", "This booking can no longer be verified.");

    if (!alreadyVerified) {
      const { state } = getCheckInWindowState(booking);
      if (state === "expired")
        throw new ApiError(410, "check-in-expired", "Check-in window has expired.");
      if (state !== "active")
        throw new ApiError(412, "check-in-not-available", "Check-in is not available yet.");

      await transaction.request()
        .input("bookingId", sql.NVarChar(128), bookingId)
        .input("hash", sql.Char(64), hash)
        .query(`UPDATE dbo.Bookings SET Status = N'VERIFIED', ActualStartTime = SYSUTCDATETIME(),
          VerifiedAt = SYSUTCDATETIME(), VerificationTokenUsedHash = @hash, VerificationTokenHash = NULL,
          UpdatedAt = SYSUTCDATETIME() WHERE Id = @bookingId;`);
    }
    await transaction.commit();
    return { title: booking.title, alreadyVerified };
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  }
}

module.exports = { isVerificationToken, verifyBookingCredential, verifySqlBookingToken };

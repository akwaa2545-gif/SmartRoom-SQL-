const { toDate } = require("./core");

const iso = value => toDate(value)?.toISOString() ?? null;

// These fields are needed for the shared room schedule and booking cards.
// Do not spread the booking row into the response, even for privileged viewers.
function projectBooking(booking, { owner = false, admin = false } = {}) {
  const display = {
    id: booking.id,
    roomId: booking.roomId,
    title: booking.title,
    organizer: booking.organizer,
    department: booking.department,
    deskNumber: booking.deskNumber || undefined,
    emailJobTitle: booking.emailJobTitle || undefined,
    startTime: iso(booking.startTime),
    endTime: iso(booking.endTime),
    status: booking.status,
    hasCheckedIn: Boolean(booking.actualStartTime),
    actualEndTime: iso(booking.actualEndTime),
    canCancel: owner,
  };
  if (!owner && !admin) return display;

  return {
    ...display,
    actualStartTime: iso(booking.actualStartTime),
    employeeId: booking.employeeId || undefined,
    email: booking.email || undefined,
    emailDisplayName: booking.emailDisplayName || undefined,
    emailDepartment: booking.emailDepartment || undefined,
    createdAt: iso(booking.createdAt),
    verifiedAt: iso(booking.verifiedAt),
    verificationEmailStatus: booking.verificationEmailStatus || undefined,
    verificationEmailScheduledAt: iso(booking.verificationEmailScheduledAt),
    verificationWindowOpenedAt: iso(booking.verificationWindowOpenedAt),
    verificationWindowClosedAt: iso(booking.verificationWindowClosedAt),
    notificationEligibility: booking.notificationEligibility,
    ...(owner && { bookingVersion: booking.bookingVersion }),
    ...(admin && { adminEditVersion: booking.bookingVersion }),
    ...(admin && booking.status === "REJECTED" && booking.cancelledByOwner === true && { cancelledByOwner: true }),
  };
}

function matchBookingMascots(bookings, assignments) {
  const byEmail = new Map(assignments.map(({ email, mascotId }) => [email, mascotId]));
  return bookings.flatMap(({ Id, Email }) => {
    const mascotId = byEmail.get(Email?.trim().toLowerCase());
    return mascotId ? [{ bookingId: Id, mascotId }] : [];
  });
}

module.exports = { projectBooking, matchBookingMascots };

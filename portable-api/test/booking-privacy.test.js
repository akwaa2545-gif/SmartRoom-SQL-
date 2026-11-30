const assert = require("node:assert/strict");
const test = require("node:test");
const { projectBooking, matchBookingMascots } = require("../src/booking-privacy");

const booking = {
  id: "synthetic-booking", roomId: "room", title: "Sample meeting", organizer: "Fixture Organizer",
  department: "IT", startTime: new Date("2026-11-30T03:00:00Z"), endTime: new Date("2026-11-30T04:00:00Z"),
  status: "CONFIRMED", createdAt: new Date("2026-11-29T03:00:00Z"), employeeId: "0000000",
  email: "fixture@example.test", deskNumber: "0000", emailDisplayName: "Fixture Full Name",
  emailDepartment: "Information Technology", emailJobTitle: "Fixture Analyst",
  createdByUid: "private-owner-uid", bookingVersion: "0000000000001234",
  verificationTokenHash: "private-token", verificationWindowClosedAt: new Date("2026-11-30T03:15:00Z"),
};

test("schedule watchers receive only display and availability fields, regardless of row contents", () => {
  const result = projectBooking(booking);
  assert.deepEqual(result, {
    id: booking.id, roomId: booking.roomId, title: booking.title, organizer: booking.organizer,
    department: booking.department, deskNumber: booking.deskNumber, emailJobTitle: booking.emailJobTitle,
    startTime: booking.startTime.toISOString(), endTime: booking.endTime.toISOString(),
    status: booking.status, hasCheckedIn: false, actualEndTime: null, canCancel: false,
  });
  const checkedIn = projectBooking({ ...booking, actualStartTime: booking.startTime });
  assert.equal(checkedIn.hasCheckedIn, true);
  assert.ok(!Object.hasOwn(checkedIn, "actualStartTime"));
  assert.equal(projectBooking({ ...booking, canCancel: true }).canCancel, false);
});

test("owners keep their saved details and action version, and admins get only operational private fields", () => {
  for (const viewer of [{ owner: true }, { admin: true }]) {
    const result = projectBooking(booking, viewer);
    assert.equal(result.employeeId, booking.employeeId);
    assert.equal(result.email, booking.email);
    assert.equal(result.deskNumber, booking.deskNumber);
    assert.equal(result.emailJobTitle, booking.emailJobTitle);
    assert.equal(result.verificationWindowClosedAt, booking.verificationWindowClosedAt.toISOString());
    assert.equal(result.canCancel, Boolean(viewer.owner));
    assert.equal(result.bookingVersion, viewer.owner ? booking.bookingVersion : undefined);
    assert.ok(!Object.hasOwn(result, "createdByUid"));
    assert.ok(!Object.hasOwn(result, "verificationTokenHash"));
  }
});

test("only admins see a recorded owner cancellation on a rejected booking", () => {
  const cancelled = { ...booking, status: "REJECTED", cancelledByOwner: true };
  assert.equal(projectBooking(cancelled, { admin: true }).cancelledByOwner, true);
  assert.equal(projectBooking(cancelled, { owner: true }).cancelledByOwner, undefined);
  assert.equal(projectBooking(cancelled).cancelledByOwner, undefined);
  assert.equal(projectBooking({ ...cancelled, cancelledByOwner: false }, { admin: true }).cancelledByOwner, undefined);
  assert.equal(projectBooking({ ...cancelled, status: "CONFIRMED" }, { admin: true }).cancelledByOwner, undefined);
});

test("mascot assignment results use booking IDs and contain no mailboxes", () => {
  assert.deepEqual(matchBookingMascots([
    { Id: "synthetic-booking", Email: " Fixture@EXAMPLE.TEST " },
    { Id: "unassigned", Email: "unassigned@example.test" },
  ], [{ email: "fixture@example.test", mascotId: "bunny" }]), [
    { bookingId: "synthetic-booking", mascotId: "bunny" },
  ]);
});

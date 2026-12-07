const test = require("node:test");
const assert = require("node:assert/strict");
const { createSqlBookingManagementService } = require("../src/booking-management");

const start = new Date("2026-01-01T10:00:00Z");
const end = new Date("2026-01-01T11:00:00Z");
const version = "0000000000000001";
const input = { bookingId: "booking-1", action: "cancel", bookingVersion: version, requestId: "00000000-0000-4000-8000-000000000001" };

function fixture({ now = new Date("2026-01-01T10:59:59Z"), failAudit = false } = {}) {
  let state = {
    booking: { Id: input.bookingId, CreatedByUid: "owner", StartTime: start, EndTime: end, Status: "CONFIRMED", BookingVersion: Buffer.from(version, "hex") },
    reminder: "queued",
    actions: [],
  };
  const sql = {
    ISOLATION_LEVEL: { SERIALIZABLE: "serializable" },
    NVarChar: (length) => length,
    Char: (length) => length,
    DateTime2: "datetime2",
    UniqueIdentifier: "uuid",
    MAX: -1,
    Transaction: class {
      async begin() { this.next = { ...state, booking: { ...state.booking }, actions: [...state.actions] }; }
      request() {
        const transaction = this;
        const fields = {};
        return {
          input(name, _type, value) { fields[name] = value; return this; },
          async query(statement) {
            const next = transaction.next;
            if (statement.includes("SELECT ActorUid")) return { recordset: next.actions.filter(row => row.RequestId === fields.requestId) };
            if (statement.includes("SELECT b.*")) return { recordset: [{ ...next.booking, CurrentTime: now }] };
            if (statement.includes("UPDATE dbo.Bookings")) {
              assert.match(statement, /SET Status = N'REJECTED'/);
              Object.assign(next.booking, {
                Status: "REJECTED",
                BookingVersion: Buffer.from("0000000000000002", "hex"),
              });
              return { recordset: [next.booking] };
            }
            if (statement.includes("UPDATE dbo.EmailQueue")) { next.reminder = "cancelled"; return {}; }
            assert.match(statement, /INSERT INTO dbo\.BookingManagementActions/);
            if (failAudit) throw new Error("outbox unavailable");
            next.actions.push({
              RequestId: fields.requestId, ActorUid: fields.actorUid, Action: fields.action,
              ExpectedVersion: fields.version, ResultJson: fields.result, OriginalStartTime: fields.originalStart,
              OriginalEndTime: fields.originalEnd, EventId: fields.eventId,
            });
            return {};
          },
        };
      }
      async commit() { state = this.next; }
      async rollback() {}
    },
  };
  const pool = { async connect() { return this; } };
  const manage = createSqlBookingManagementService({ sql, pool, lockBooking: async () => {} });
  return { manage, state: () => state };
}

test("rejects end-early requests without changing the booking or reminder", async () => {
  const { manage, state } = fixture();
  await assert.rejects(manage({ ...input, action: "end-early" }, "owner"), { code: "invalid-booking-action" });
  assert.equal(state().booking.EndTime, end);
  assert.equal(state().booking.Status, "CONFIRMED");
  assert.equal(state().reminder, "queued");
  assert.deepEqual(state().actions, []);
});

test("preserves the original interval and replays a cancellation only for the creator", async () => {
  const { manage, state } = fixture({ now: new Date("2026-01-01T09:00:00Z") });
  const result = await manage(input, "owner");
  assert.equal(result.action, "cancelled");
  assert.equal(result.endTime, end.toISOString());
  assert.equal(result.actualEndTime, null);
  assert.equal(state().booking.Status, "REJECTED");
  assert.equal(state().reminder, "cancelled");
  assert.equal(state().actions[0].OriginalStartTime, start);
  assert.equal(state().actions[0].OriginalEndTime, end);
  assert.equal(result.notificationStatus, "queued");
  assert.deepEqual(await manage(input, "owner"), result);
  assert.equal(state().actions.length, 1);
  await assert.rejects(manage({ ...input, bookingVersion: "0000000000000002" }, "owner"), { code: "booking-request-reused" });
  await assert.rejects(manage(input, "other-user"), { code: "booking-owner-required" });
});

test("requires the creator, an explicit action, a request ID, and a current booking version", async () => {
  const { manage, state } = fixture();
  await assert.rejects(manage({ ...input, token: "legacy-bearer" }, "other-user"), { code: "booking-owner-required" });
  await assert.rejects(manage({ ...input, action: undefined }, "owner"), { code: "invalid-booking-action" });
  await assert.rejects(manage({ ...input, requestId: undefined }, "owner"), { code: "invalid-booking-request-id" });
  await assert.rejects(manage({ ...input, bookingVersion: "0000000000000000" }, "owner"), { code: "stale-booking-version" });
  await assert.rejects(manage({ ...input, action: "cancel" }, "owner"), { code: "booking-action-not-available" });
  assert.equal(state().reminder, "queued");
  assert.deepEqual(state().actions, []);
});

test("cancels an upcoming booking and rolls back when the notification event cannot be saved", async () => {
  const options = { now: new Date("2026-01-01T09:00:00Z") };
  const request = { ...input, action: "cancel" };
  const { manage, state } = fixture(options);
  assert.equal((await manage(request, "owner")).status, "REJECTED");
  assert.equal(state().reminder, "cancelled");
  assert.equal(state().actions.length, 1);

  const failing = fixture({ ...options, failAudit: true });
  await assert.rejects(failing.manage(request, "owner"), /outbox unavailable/);
  assert.equal(failing.state().booking.Status, "CONFIRMED");
  assert.equal(failing.state().reminder, "queued");
});

test("never changes an unavailable booking when a confirmation crosses the start or end", async () => {
  const atStart = fixture({ now: start });
  await assert.rejects(atStart.manage({ ...input, action: "cancel" }, "owner"), { code: "booking-action-not-available" });
  const atEnd = fixture({ now: end });
  await assert.rejects(atEnd.manage(input, "owner"), { code: "booking-action-not-available" });
  assert.equal(atStart.state().actions.length, 0);
  assert.equal(atEnd.state().actions.length, 0);
});

test("uses transaction-scoped authorization for trusted callbacks and rejects duplicate submissions", async () => {
  const { manage, state } = fixture({ now: new Date("2026-01-01T09:00:00Z") });
  const request = { ...input, action: "cancel" };
  const actor = "teams-local:synthetic-responder";
  const denied = async () => { throw new Error("organizer mismatch"); };
  await assert.rejects(manage(request, actor, { authorizeBooking: denied, rejectReplay: true }), /organizer mismatch/);
  assert.equal(state().booking.Status, "CONFIRMED");
  assert.equal(state().reminder, "queued");
  const options = {
    rejectReplay: true,
    async authorizeBooking(transaction, booking) {
      assert.equal(booking.CreatedByUid, "owner");
      assert.deepEqual(transaction.next.actions, []);
    },
  };
  assert.equal((await manage(request, actor, options)).status, "REJECTED");
  await assert.rejects(manage(request, actor, options), { code: "booking-action-already-submitted" });
  assert.equal(state().reminder, "cancelled");
  assert.equal(state().actions.length, 1);
  assert.equal(state().actions[0].ActorUid, actor);
});

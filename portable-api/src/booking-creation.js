const { randomUUID } = require("node:crypto");
const {
  ApiError,
  assertBookingId,
  assertYageoEmail,
  currentBangkokDayStart,
  getCheckInWindowState,
  optionalText,
  parseBookingTime,
  requiredText,
} = require("./core");
const { bookingMinimums, parseBangkokBookingDate, roomSchedule, freeBookingIntervals,
  readBookingClock, BLOCKING_BOOKING_STATUSES, MINUTE_MS } = require("./booking-availability");
const { CONFIRMATION, bookingNotificationEventId, notificationLanguage } = require("./teams-booking-notifications");

const MAX_BATCH_BOOKINGS = 24;
const DAY_MS = 24 * 60 * 60 * 1000;

function parseReservationTime(value, name) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new ApiError(400, "invalid-booking-time", `${name} must include a valid ISO date-time and UTC offset.`);
  }
  parseBangkokBookingDate(value.slice(0, 10));
  return parseBookingTime(value, name);
}

function parseBooking(input, yageoDomain) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "invalid-booking", "Booking details are invalid.");
  }
  const id =
    input.id === undefined || input.id === null
      ? randomUUID()
      : assertBookingId(input.id);
  const roomId = assertBookingId(input.roomId);
  const title = requiredText(input.title, "title", 200);
  const organizer = requiredText(input.organizer, "organizer", 100);
  const email = assertYageoEmail(input.email, yageoDomain);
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
  const startTime = parseReservationTime(input.startTime, "startTime");
  const endTime = parseReservationTime(input.endTime, "endTime");
  if (endTime <= startTime)
    throw new ApiError(400, "invalid-booking-time", "Booking time is invalid.");
  const mode = input.mode ?? "advance";
  if (mode !== "advance" && mode !== "book-now")
    throw new ApiError(400, "invalid-booking-mode", "Choose advance or book-now.");
  const latestStartTime = input.latestStartTime === undefined ? null : parseReservationTime(input.latestStartTime, "latestStartTime");
  if (latestStartTime && (mode !== "book-now" || latestStartTime <= startTime || latestStartTime > endTime))
    throw new ApiError(400, "invalid-booking-time", "The latest Book Now start is invalid.");
  return {
    id,
    roomId,
    title,
    organizer,
    department,
    employeeId,
    deskNumber,
    email,
    emailDisplayName,
    emailJobTitle,
    emailDepartment,
    startTime,
    endTime,
    mode,
    latestStartTime,
    notificationLanguage: notificationLanguage(input.notificationLanguage),
  };
}

function resolveBooking(booking, schedule, now, minimums) {
  const isBookNow = booking.mode === "book-now";
  if (isBookNow
    ? now < booking.startTime || now >= booking.endTime ||
      (booking.latestStartTime && now >= booking.latestStartTime) ||
      +currentBangkokDayStart(now) !== +currentBangkokDayStart(booking.startTime)
    : booking.startTime <= now) {
    throw new ApiError(409, "stale-booking-time", "The requested start has changed. Refresh availability and try again.");
  }
  const startTime = isBookNow ? now : booking.startTime;
  const { endTime } = booking;
  if (+startTime < schedule.open || +endTime > schedule.close)
    throw new ApiError(400, "outside-booking-hours", "Choose times between 07:00 and 19:00 Bangkok time.");
  const closure = schedule.closure;
  if (closure && +startTime < closure.end && +endTime > closure.start)
    throw new ApiError(409, "booking-room-closed", "The room is closed during the selected time.");
  const minimum = isBookNow ? minimums.bookNowMinutes : minimums.advanceMinutes;
  if (+endTime - +startTime < minimum * MINUTE_MS)
    throw new ApiError(422, "insufficient-booking-duration", `This reservation requires at least ${minimum} minutes.`);

  const { window } = getCheckInWindowState({ startTime }, +now);
  const scheduledAt = window.opensAt > now ? window.opensAt : null;
  return { ...booking, startTime, scheduledAt, opensAt: window.opensAt, closesAt: window.closesAt };
}

function parseBatch(input, yageoDomain) {
  const entries = input?.bookings;
  if (
    !Array.isArray(entries) ||
    entries.length === 0 ||
    entries.length > MAX_BATCH_BOOKINGS
  ) {
    throw new ApiError(
      400,
      "invalid-booking-batch",
      `Provide between 1 and ${MAX_BATCH_BOOKINGS} booking ranges.`,
    );
  }
  const bookings = entries.map((entry) => parseBooking(entry, yageoDomain));
  const { roomId, startTime } = bookings[0];
  const dayStart = currentBangkokDayStart(startTime).getTime();
  const dayEnd = dayStart + DAY_MS;
  if (
    bookings.some((booking) =>
      booking.roomId !== roomId ||
      booking.startTime < dayStart ||
      booking.endTime > dayEnd
    )
  ) {
    throw new ApiError(
      400,
      "invalid-booking-batch",
      "All booking ranges must be for the same room and day.",
    );
  }
  if (new Set(bookings.map(({ id }) => id)).size !== bookings.length) {
    throw new ApiError(400, "invalid-booking-batch", "Booking IDs must be unique.");
  }
  const sorted = [...bookings].sort(
    (first, second) => first.startTime - second.startTime,
  );
  if (
    sorted.some(
      (booking, index) => index > 0 && booking.startTime < sorted[index - 1].endTime,
    )
  ) {
    throw new ApiError(400, "invalid-booking-batch", "Booking ranges must not overlap.");
  }
  return bookings;
}

function bookingResponse(booking) {
  return {
    ...booking,
    startTime: booking.startTime.toISOString(),
    endTime: booking.endTime.toISOString(),
    createdAt: booking.createdAt.toISOString(),
    verificationEmailScheduledAt: booking.verificationEmailScheduledAt?.toISOString() ?? null,
    notificationEligibility: booking.verificationEmailStatus === "queued" ? "confirmation-and-reminder" : "confirmation-only",
    canCancel: true,
  };
}

async function lockBookingRoom(sql, transaction, roomId) {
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
  const room = await transaction
    .request()
    .input("roomId", sql.NVarChar(128), roomId)
    .query(
      "SELECT TOP 1 Id, IsClosed, ClosureStartDate, ClosureEndDate, ClosureStartTime, ClosureEndTime FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = @roomId;",
    );
  if (!room.recordset.length)
    throw new ApiError(
      404,
      "room-not-found",
      "The selected room does not exist.",
    );
  return room.recordset[0];
}

async function assertBookingSlotAvailable(sql, transaction, { roomId, startTime, endTime }, excludeId = null) {
  const overlap = await transaction
    .request()
    .input("roomId", sql.NVarChar(128), roomId)
    .input("startTime", sql.DateTime2, startTime)
    .input("endTime", sql.DateTime2, endTime)
    .input("excludeId", sql.NVarChar(128), excludeId)
    .query(`SELECT TOP 1 Id FROM dbo.Bookings WITH (UPDLOCK, HOLDLOCK)
      WHERE RoomId = @roomId
        AND (@excludeId IS NULL OR Id <> @excludeId)
        AND ${BLOCKING_BOOKING_STATUSES}
        AND StartTime < @endTime AND EndTime > @startTime;`);
  if (overlap.recordset.length)
    throw new ApiError(409, "booking-conflict", "This room is already booked for the selected time.");
}

async function writeBooking(sql, transaction, booking, requesterUid) {
  const {
    id,
    roomId,
    title,
    organizer,
    department,
    employeeId,
    deskNumber,
    email,
    emailDisplayName,
    emailJobTitle,
    emailDepartment,
    startTime,
    endTime,
    scheduledAt,
    opensAt,
    closesAt,
  } = booking;
  await assertBookingSlotAvailable(sql, transaction, booking);
  const saved = await transaction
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
    .input("openedAt", sql.DateTime2, opensAt)
    .input("closedAt", sql.DateTime2, closesAt)
    .input("emailStatus", sql.NVarChar(20), scheduledAt ? "queued" : "skipped")
    .query(`INSERT INTO dbo.Bookings (Id, RoomId, Title, Organizer, Department, EmployeeId, DeskNumber, Email, EmailDisplayName, EmailJobTitle, EmailDepartment, CreatedByUid, StartTime, EndTime, VerificationEmailStatus, VerificationEmailScheduledAt, VerificationWindowOpenedAt, VerificationWindowClosedAt, VerificationTokenHash, VerificationTokenCreatedAt, VerificationTokenExpiresAt)
      OUTPUT inserted.Id AS id, inserted.RoomId AS roomId, inserted.Title AS title, inserted.Organizer AS organizer,
        inserted.Department AS department, inserted.EmployeeId AS employeeId, inserted.DeskNumber AS deskNumber,
        inserted.Email AS email, inserted.EmailDisplayName AS emailDisplayName, inserted.EmailJobTitle AS emailJobTitle,
        inserted.EmailDepartment AS emailDepartment, inserted.StartTime AS startTime, inserted.EndTime AS endTime,
        inserted.CreatedAt AS createdAt, inserted.Status AS status, inserted.VerificationEmailStatus AS verificationEmailStatus,
        inserted.VerificationEmailScheduledAt AS verificationEmailScheduledAt,
        LOWER(CONVERT(char(16), inserted.BookingVersion, 2)) AS bookingVersion
      VALUES (@id, @roomId, @title, @organizer, @department, @employeeId, @deskNumber, @email, @displayName, @jobTitle, @emailDepartment, @createdByUid, @startTime, @endTime, @emailStatus, @scheduledAt, @openedAt, @closedAt, NULL, NULL, NULL);`);
  if (scheduledAt) {
    await transaction.request()
      .input("bookingId", sql.NVarChar(128), id)
      .input("scheduledAt", sql.DateTime2, scheduledAt)
      .query(`INSERT INTO dbo.EmailQueue (BookingId, ScheduledAt, Status)
        VALUES (@bookingId, @scheduledAt, N'queued');`);
  }
  return bookingResponse(saved.recordset[0]);
}

function createSqlBookingService({ sql, pool, yageoDomain, minimums = bookingMinimums(), prepareLocalNotifications = false }) {
  async function inTransaction(work) {
    const transaction = new sql.Transaction(await pool.connect());
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const result = await work(transaction);
      await transaction.commit();
      return result;
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  }

  function writeBookings(bookings, requesterUid) {
    return inTransaction(async transaction => {
      const room = await lockBookingRoom(sql, transaction, bookings[0].roomId);
      const now = await readBookingClock(transaction);
      const schedule = roomSchedule(room, currentBangkokDayStart(bookings[0].startTime));
      const resolved = bookings.map(booking => resolveBooking(booking, schedule, now, minimums));
      const saved = [];
      for (const booking of resolved) {
        saved.push(await writeBooking(sql, transaction, booking, requesterUid));
        if (prepareLocalNotifications) {
          await transaction.request()
            .input("eventId", sql.NVarChar(90), bookingNotificationEventId(CONFIRMATION, booking.id))
            .input("bookingId", sql.NVarChar(128), booking.id)
            .input("language", sql.NVarChar(5), booking.notificationLanguage)
            .query(`INSERT INTO dbo.BookingNotificationEvents (EventId, BookingId, EventType, Language, Status)
              VALUES (@eventId, @bookingId, N'booking_confirmation', @language, N'queued');`);
        }
      }
      return saved;
    });
  }

  return {
    async createSingle(input, requesterUid) {
      const booking = parseBooking(input, yageoDomain);
      const [savedBooking] = await writeBookings([booking], requesterUid);
      return {
        booking: savedBooking,
        status: savedBooking.verificationEmailStatus,
        scheduledAt: savedBooking.verificationEmailScheduledAt,
      };
    },

    async createBatch(input, requesterUid) {
      const bookings = parseBatch(input, yageoDomain);
      return { bookings: await writeBookings(bookings, requesterUid) };
    },

    async listAvailability(value, date) {
      const roomId = assertBookingId(value);
      const dayStart = parseBangkokBookingDate(date);
      return inTransaction(async transaction => {
        const { recordset: [room] } = await transaction.request().input("roomId", sql.NVarChar(128), roomId)
          .query(`SELECT Id, IsClosed, ClosureStartDate, ClosureEndDate, ClosureStartTime, ClosureEndTime
            FROM dbo.Rooms WHERE Id = @roomId;`);
        if (!room) throw new ApiError(404, "room-not-found", "The selected room does not exist.");
        const schedule = roomSchedule(room, dayStart);
        const { recordset: occupied } = await transaction.request()
          .input("roomId", sql.NVarChar(128), roomId)
          .input("open", sql.DateTime2, new Date(schedule.open))
          .input("close", sql.DateTime2, new Date(schedule.close))
          .query(`SELECT StartTime, EndTime FROM dbo.Bookings
            WHERE RoomId = @roomId AND ${BLOCKING_BOOKING_STATUSES} AND StartTime < @close AND EndTime > @open;`);
        const now = await readBookingClock(transaction);
        return {
          roomId, date, serverTime: now.toISOString(), minimums,
          freeIntervals: freeBookingIntervals(schedule, occupied, now).map(({ startTime, endTime }) => ({
            startTime: startTime.toISOString(), endTime: endTime.toISOString(),
          })),
        };
      });
    },
  };
}

module.exports = { createSqlBookingService, lockBookingRoom, assertBookingSlotAvailable };

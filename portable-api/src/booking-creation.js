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

const MAX_BATCH_BOOKINGS = 24;
const DAY_MS = 24 * 60 * 60 * 1000;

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
    scheduledAt: bookingWindow.window.opensAt,
    closesAt: bookingWindow.window.closesAt,
  };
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
        AND Status NOT IN (N'REJECTED', N'NO_SHOW')
        AND NOT (@excludeId IS NULL AND Status = N'CONFIRMED' AND ActualStartTime IS NULL
          AND ActualEndTime IS NULL AND DATEADD(minute, 15, StartTime) < SYSUTCDATETIME())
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
    .input("closedAt", sql.DateTime2, closesAt)
    .query(`INSERT INTO dbo.Bookings (Id, RoomId, Title, Organizer, Department, EmployeeId, DeskNumber, Email, EmailDisplayName, EmailJobTitle, EmailDepartment, CreatedByUid, StartTime, EndTime, VerificationEmailStatus, VerificationEmailScheduledAt, VerificationWindowOpenedAt, VerificationWindowClosedAt, VerificationTokenHash, VerificationTokenCreatedAt, VerificationTokenExpiresAt)
      OUTPUT inserted.Id AS id, inserted.RoomId AS roomId, inserted.Title AS title, inserted.Organizer AS organizer,
        inserted.Department AS department, inserted.EmployeeId AS employeeId, inserted.DeskNumber AS deskNumber,
        inserted.Email AS email, inserted.EmailDisplayName AS emailDisplayName, inserted.EmailJobTitle AS emailJobTitle,
        inserted.EmailDepartment AS emailDepartment, inserted.StartTime AS startTime, inserted.EndTime AS endTime,
        inserted.CreatedAt AS createdAt, inserted.Status AS status, inserted.VerificationEmailStatus AS verificationEmailStatus,
        LOWER(CONVERT(char(16), inserted.BookingVersion, 2)) AS bookingVersion
      VALUES (@id, @roomId, @title, @organizer, @department, @employeeId, @deskNumber, @email, @displayName, @jobTitle, @emailDepartment, @createdByUid, @startTime, @endTime, N'queued', @scheduledAt, @scheduledAt, @closedAt, NULL, NULL, NULL);`);
  await transaction
    .request()
    .input("bookingId", sql.NVarChar(128), id)
    .input("scheduledAt", sql.DateTime2, scheduledAt)
    .query(`INSERT INTO dbo.EmailQueue (BookingId, ScheduledAt, Status)
      VALUES (@bookingId, @scheduledAt, N'queued');`);
  return bookingResponse(saved.recordset[0]);
}

function createSqlBookingService({ sql, pool, yageoDomain }) {
  async function writeBookings(bookings, requesterUid) {
    const transaction = new sql.Transaction(await pool.connect());
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      await lockBookingRoom(sql, transaction, bookings[0].roomId);
      const savedBookings = [];
      for (const booking of bookings) {
        savedBookings.push(await writeBooking(sql, transaction, booking, requesterUid));
      }
      await transaction.commit();
      return savedBookings;
    } catch (cause) {
      await transaction.rollback().catch(() => undefined);
      throw cause;
    }
  }

  return {
    async createSingle(input, requesterUid) {
      const booking = parseBooking(input, yageoDomain);
      const [savedBooking] = await writeBookings([booking], requesterUid);
      return {
        booking: savedBooking,
        status: "queued",
        scheduledAt: booking.scheduledAt.toISOString(),
      };
    },

    async createBatch(input, requesterUid) {
      const bookings = parseBatch(input, yageoDomain);
      return { bookings: await writeBookings(bookings, requesterUid) };
    },
  };
}

module.exports = { createSqlBookingService, lockBookingRoom, assertBookingSlotAvailable };

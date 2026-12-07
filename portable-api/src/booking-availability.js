const { ApiError, parseBookingTime } = require("./core");

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const OPERATING_START = 7;
const OPERATING_END = 19;
const BOOK_NOW_CUTOFF_MINUTE = 45;
const BLOCKING_BOOKING_STATUSES = "Status IN (N'PENDING', N'CONFIRMED', N'VERIFIED')";

function hourlyBookingBounds(startTime, endTime) {
  return {
    start: Math.floor(+startTime / HOUR_MS) * HOUR_MS,
    end: Math.ceil(+endTime / HOUR_MS) * HOUR_MS,
  };
}

function earliestBookableTime(now) {
  const hour = Math.floor(+now / HOUR_MS) * HOUR_MS;
  return +now - hour >= (BOOK_NOW_CUTOFF_MINUTE + 1) * MINUTE_MS ? hour + HOUR_MS : +now;
}

function bookingMinimums(environment = {}) {
  function minutes(key, fallback) {
    const input = environment[key];
    if (input === undefined) return fallback;
    const value = Number(input);
    if (!/^\d+$/.test(input) || !Number.isInteger(value) || value < 1 || value > (OPERATING_END - OPERATING_START) * 60) {
      throw new Error(`${key} must be a whole number of minutes within the operating day.`);
    }
    return value;
  }
  return {
    advanceMinutes: minutes("BOOKING_MIN_ADVANCE_MINUTES", 20),
    bookNowMinutes: minutes("BOOKING_MIN_BOOK_NOW_MINUTES", 5),
  };
}

function parseBangkokBookingDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, "invalid-booking-date", "Choose a date in YYYY-MM-DD format.");
  }
  const dayStart = new Date(`${value}T00:00:00+07:00`);
  if (!Number.isFinite(+dayStart) || new Date(+dayStart + 7 * HOUR_MS).toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, "invalid-booking-date", "Choose a valid Bangkok calendar date.");
  }
  return dayStart;
}

function parseReservationTime(value, name) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new ApiError(400, "invalid-booking-time", `${name} must include a valid ISO date-time and UTC offset.`);
  }
  parseBangkokBookingDate(value.slice(0, 10));
  return parseBookingTime(value, name);
}

function roomSchedule(room, dayStart) {
  const date = new Date(+dayStart + 7 * HOUR_MS).toISOString().slice(0, 10);
  const open = +dayStart + OPERATING_START * HOUR_MS;
  const close = +dayStart + OPERATING_END * HOUR_MS;
  const closureStartDate = room.ClosureStartDate?.toISOString().slice(0, 10);
  const closureEndDate = room.ClosureEndDate?.toISOString().slice(0, 10);
  const hasClosure = room.IsClosed && (!closureStartDate || date >= closureStartDate) &&
    (!closureEndDate || date <= closureEndDate);
  const closure = hasClosure ? {
    start: Math.max(open, +dayStart + (room.ClosureStartTime ?? 0) * HOUR_MS),
    end: Math.min(close, +dayStart + (room.ClosureEndTime ?? 24) * HOUR_MS),
  } : null;
  return { open, close, closure: closure && closure.start < closure.end ? closure : null };
}

function assertBookingRoomSchedule({ startTime, endTime }, { open, close, closure }) {
  if (+startTime < open || +endTime > close)
    throw new ApiError(400, "outside-booking-hours", "Choose times between 07:00 and 19:00 Bangkok time.");
  if (closure && +startTime < closure.end && +endTime > closure.start)
    throw new ApiError(409, "booking-room-closed", "The room is closed during the selected time.");
}

function assertBookingInterval(slot, schedule, minimum) {
  if (slot.endTime <= slot.startTime)
    throw new ApiError(400, "invalid-booking-time", "Booking time is invalid.");
  assertBookingRoomSchedule(slot, schedule);
  if (slot.endTime - slot.startTime < minimum * MINUTE_MS)
    throw new ApiError(422, "insufficient-booking-duration", `This reservation requires at least ${minimum} minutes.`);
}

function freeBookingIntervals(schedule, occupied, now) {
  const blocks = occupied.map(row => hourlyBookingBounds(row.StartTime, row.EndTime));
  if (schedule.closure) blocks.push(schedule.closure);
  blocks.sort((a, b) => a.start - b.start);
  const free = [];
  let cursor = Math.max(schedule.open, earliestBookableTime(now));
  for (const block of blocks) {
    if (cursor >= schedule.close || block.start >= schedule.close) break;
    if (block.end <= cursor) continue;
    if (block.start > cursor) free.push({ startTime: new Date(cursor), endTime: new Date(block.start) });
    cursor = Math.max(cursor, block.end);
  }
  if (cursor < schedule.close) free.push({ startTime: new Date(cursor), endTime: new Date(schedule.close) });
  return free;
}

async function readBookingClock(transaction) {
  // Match the millisecond precision used by Node without rounding the start backward.
  const result = await transaction.request().query(`DECLARE @now datetime2(7) = SYSUTCDATETIME();
    SELECT DATEADD(nanosecond, (1000000 - DATEPART(nanosecond, @now) % 1000000) % 1000000, @now) AS ServerTime;`);
  return result.recordset[0].ServerTime;
}

module.exports = { bookingMinimums, parseBangkokBookingDate, parseReservationTime, roomSchedule,
  assertBookingRoomSchedule, assertBookingInterval, freeBookingIntervals,
  readBookingClock, hourlyBookingBounds, earliestBookableTime, BOOK_NOW_CUTOFF_MINUTE, BLOCKING_BOOKING_STATUSES, MINUTE_MS };

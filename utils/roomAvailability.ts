import { BOOKABLE_HOURS, BOOKING_END_HOUR, BOOKING_START_HOUR } from '../constants';
import { BookingStatus, type Booking } from '../types';
import { isBookingNoCheckIn } from './bookingStatus';

type RoomAvailability = {
  kind: 'availableUntil' | 'nextAvailable';
  time: Date;
} | null;

export function getRoomAvailability(
  date: Date,
  now: Date,
  bookings: Booking[],
  isClosedDuringHour: (hour: number) => boolean,
): RoomAvailability {
  const atHour = (hour: number) => new Date(date).setHours(hour, 0, 0, 0);
  const closingTime = atHour(BOOKING_END_HOUR);
  const nowTime = now.getTime();
  let freeFrom = Math.max(nowTime, atHour(BOOKING_START_HOUR));
  if (freeFrom >= closingTime) return null;

  const blocked = bookings.flatMap(booking => {
    if (booking.status === BookingStatus.REJECTED || booking.status === BookingStatus.NO_SHOW ||
        isBookingNoCheckIn(booking, now)) return [];

    const start = booking.startTime.getTime();
    const end = booking.endTime.getTime();
    return end > Math.max(start, freeFrom) && start < closingTime ? [{ start, end }] : [];
  });

  for (const hour of BOOKABLE_HOURS) {
    if (isClosedDuringHour(hour)) blocked.push({ start: atHour(hour), end: atHour(hour + 1) });
  }
  blocked.sort((left, right) => left.start - right.start);

  let freeUntil = closingTime;
  for (const { start, end } of blocked) {
    if (end <= freeFrom) continue;
    if (start > freeFrom) {
      freeUntil = Math.min(start, closingTime);
      break;
    }
    freeFrom = end;
    if (freeFrom >= closingTime) return null;
  }

  return freeFrom === nowTime
    ? { kind: 'availableUntil', time: new Date(freeUntil) }
    : { kind: 'nextAvailable', time: new Date(freeFrom) };
}

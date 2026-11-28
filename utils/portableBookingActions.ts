import { BookingStatus, type Booking } from '../types';

export type PortableBookingAction = 'cancel' | 'end-early';

export function getPortableBookingAction(booking: Booking, now: Date): PortableBookingAction | undefined {
  if (!booking.canCancel || !booking.bookingVersion || booking.actualEndTime || now >= booking.endTime) return;
  const canEndEarly = booking.status === BookingStatus.CONFIRMED || booking.status === BookingStatus.VERIFIED;
  if (now < booking.startTime && (canEndEarly || booking.status === BookingStatus.PENDING)) return 'cancel';
  if (now > booking.startTime && canEndEarly) return 'end-early';
}

export function getPortableBookingActionFailure(cause: unknown): 'stale' | 'forbidden' | 'retry' | 'failed' {
  const { status, code } = (cause ?? {}) as { status?: number; code?: string };
  if (code === 'booking-operation-in-progress') return 'retry';
  if (status === 404 || status === 409) return 'stale';
  if (status === 401 || status === 403) return 'forbidden';
  if (!status || (status >= 200 && status < 300) || status === 408 || status === 429 || status >= 500) return 'retry';
  return 'failed';
}

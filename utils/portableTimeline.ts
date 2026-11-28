import type { BookingTimeRange } from './bookingRanges';
import type { PortableBookingAvailability } from './portableMailApi';

export const HOUR_MS = 3_600_000;
export const MINUTE_MS = 60_000;

export interface TimeSpan {
  start: number;
  end: number;
}

export interface FreeFragment extends TimeSpan {
  hour: number;
  bookNow: boolean;
}

export interface OccupiedSpan extends TimeSpan {
  ended: boolean;
}

export type Segment = TimeSpan & { kind: 'booked' | 'ended' | 'elapsed' | 'available' | 'unavailable' };

export function bangkokHour(date: string, hour: number) {
  return Date.parse(`${date}T00:00:00+07:00`) + hour * HOUR_MS;
}

export function bangkokBookingDate(time: number) {
  return new Date(time + 7 * HOUR_MS).toISOString().slice(0, 10);
}

export function getFreeSpans(availability: PortableBookingAvailability, now: number): TimeSpan[] {
  return availability.freeIntervals.map(interval => ({
    start: Math.max(Date.parse(interval.startTime), now),
    end: Date.parse(interval.endTime),
  })).filter(interval => interval.start < interval.end);
}

export function getHourFragments(date: string, hour: number, free: TimeSpan[], now: number): FreeFragment[] {
  const start = bangkokHour(date, hour);
  const end = start + HOUR_MS;
  return free.flatMap(interval => {
    const left = Math.max(start, interval.start);
    const right = Math.min(end, interval.end);
    return left < right ? [{ hour, start: left, end: right, bookNow: left === now }] : [];
  });
}

export function getHourSegments(slot: TimeSpan, free: TimeSpan[], occupied: OccupiedSpan[], now: number): Segment[] {
  const boundaries = [slot.start, slot.end, now, ...[...free, ...occupied].flatMap(span => [span.start, span.end])];
  const edges = [...new Set(boundaries.filter(value => value >= slot.start && value <= slot.end))].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let index = 0; index < edges.length - 1; index++) {
    const start = edges[index];
    const end = edges[index + 1];
    const booking = occupied.find(span => span.start <= start && span.end >= end);
    const kind = free.some(span => span.start <= start && span.end >= end) ? 'available'
      : booking ? booking.ended || booking.end <= now ? 'ended' : 'booked'
        : end <= now ? 'elapsed' : 'unavailable';
    const previous = segments.at(-1);
    if (previous?.kind === kind) previous.end = end;
    else segments.push({ start, end, kind });
  }
  return segments;
}

export function dragFreeFragments(fragments: FreeFragment[], anchorEnd: number, target: number) {
  const anchorIndex = fragments.findIndex(fragment => fragment.end === anchorEnd);
  if (anchorIndex < 0) return [];
  const anchor = fragments[anchorIndex];
  const result = [anchor];
  const forward = target >= anchor.end;
  const step = forward ? 1 : -1;
  for (let index = anchorIndex + step; fragments[index]; index += step) {
    const next = fragments[index];
    const previous = result.at(-1)!;
    if (forward ? next.start !== previous.end || target < next.start : next.end !== previous.start || target >= next.end) break;
    result.push(next);
  }
  return forward ? result : result.reverse();
}

export interface PortableSelectionRange extends TimeSpan {
  bookNow: boolean;
  latestStart: number;
}

export function mergeSelectedFragments(fragments: FreeFragment[]): PortableSelectionRange[] {
  const ranges: PortableSelectionRange[] = [];
  for (const fragment of [...fragments].sort((a, b) => a.start - b.start)) {
    const last = ranges.at(-1);
    if (last?.end === fragment.start) last.end = fragment.end;
    else ranges.push({ start: fragment.start, end: fragment.end, bookNow: fragment.bookNow, latestStart: fragment.end });
  }
  return ranges;
}

export function checkPortableSelection(ranges: PortableSelectionRange[], availability: PortableBookingAvailability, now: number) {
  const free = getFreeSpans(availability, now);
  let minimum = 0;
  for (const range of ranges) {
    const start = range.bookNow ? Math.max(now, range.start) : range.start;
    if ((range.bookNow ? start >= range.latestStart : start <= now) ||
        !free.some(interval => interval.start <= start && interval.end >= range.end)) {
      return { kind: 'stale' } as const;
    }
    const required = range.bookNow ? availability.minimums.bookNowMinutes : availability.minimums.advanceMinutes;
    if (range.end - start < required * MINUTE_MS) minimum = Math.max(minimum, required);
  }
  return minimum > 0 ? { kind: 'short', minimum } as const : null;
}

export function toPortableBookingRanges(ranges: PortableSelectionRange[]): BookingTimeRange[] {
  return ranges.map(range => ({
    startTime: new Date(range.start),
    endTime: new Date(range.end),
    ...(range.bookNow && { mode: 'book-now', latestStartTime: new Date(range.latestStart) }),
  }));
}

export function getPortableStatusAvailability(availability: PortableBookingAvailability, now: number) {
  for (const interval of getFreeSpans(availability, now)) {
    const immediate = interval.start === now;
    const minimum = immediate ? availability.minimums.bookNowMinutes : availability.minimums.advanceMinutes;
    if (interval.end - interval.start >= minimum * MINUTE_MS) {
      return { kind: immediate ? 'availableUntil' : 'nextAvailable', time: new Date(immediate ? interval.end : interval.start) };
    }
  }
  return null;
}

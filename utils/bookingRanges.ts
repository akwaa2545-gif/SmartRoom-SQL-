export interface BookingTimeRange {
  startTime: Date;
  endTime: Date;
  mode?: 'advance' | 'book-now';
  latestStartTime?: Date;
}

export function groupBookingHours(hours: readonly number[]) {
  const ranges: { startHour: number; endHour: number }[] = [];
  for (const hour of [...new Set(hours)].sort((a, b) => a - b)) {
    const lastRange = ranges.at(-1);
    if (lastRange && hour === lastRange.endHour) {
      lastRange.endHour = hour + 1;
    } else {
      ranges.push({ startHour: hour, endHour: hour + 1 });
    }
  }
  return ranges;
}

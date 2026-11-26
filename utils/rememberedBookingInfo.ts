const BOOKING_INFO_KEY = 'smartroom_booking_info';

type BookingInfo = {
  email: string;
  organizer: string;
  department: string;
  employeeId: string;
  deskNumber: string;
};

function bookingInfoFields({ email, organizer, department, employeeId, deskNumber }: BookingInfo): BookingInfo {
  return { email, organizer, department, employeeId, deskNumber };
}

export function readBookingInfo(): BookingInfo | null {
  try {
    const info = JSON.parse(localStorage.getItem(BOOKING_INFO_KEY) ?? 'null');
    if (!info || [info.email, info.organizer, info.department, info.employeeId, info.deskNumber]
      .some(value => typeof value !== 'string')) return null;
    return bookingInfoFields(info);
  } catch {
    return null;
  }
}

export function saveBookingInfo(info: BookingInfo): BookingInfo | null {
  const fields = bookingInfoFields(info);
  try {
    localStorage.setItem(BOOKING_INFO_KEY, JSON.stringify(fields));
    return fields;
  } catch {
    return null;
  }
}

export function clearBookingInfo(): void {
  try {
    localStorage.removeItem(BOOKING_INFO_KEY);
  } catch {
    // Browser storage can be unavailable.
  }
}

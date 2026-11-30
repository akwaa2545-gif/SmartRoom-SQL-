import React, { useState, useMemo, useEffect, useRef } from 'react';
import { httpsCallable } from 'firebase/functions';
import { Room, Booking, BookingStatus, RoomMaintenanceRecord } from '../types';
import {
  Users,
  Clock,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Calendar,
  Plus,
  FileText,
  Check,
  X,
  CircleStop,
  User,
  Lock,
  ShieldAlert,
  LayoutGrid,
  Building2,
  IdCard,
  AlertCircle,
  Trash2,
  CheckCircle
} from 'lucide-react';
import { TRANSLATIONS, formatTimeString, formatDate, translateText, isRoomClosedAt, isRoomClosedAllDay, formatDepartment, getDepartmentSelectOptions, formatTimeRange, localeOf, uiText, type Language } from '../translations';
import { getBookingDepartmentClassForState } from '../bookingVisualStyles';
import BookingCard from './BookingCard';
import PortableTimelineCell, { formatPortableClock, formatPortableInterval, needsPortableFragmentLane } from './PortableTimelineCell';
import BookingDepartmentDropdown from './BookingDepartmentDropdown';
import CheckInValidationModal from './CheckInValidationModal';
import ConfirmationModal from './ConfirmationModal';
import { clearBookingInfo, readBookingInfo, saveBookingInfo } from '../utils/rememberedBookingInfo';

import { BOOKABLE_HOURS, BOOKING_START_HOUR, BOOKING_END_HOUR, DEPARTMENTS } from '../constants';
import { functions } from '../firebase';
import { BookingDisplayState, getBookingDisplayState as getSharedBookingDisplayState, isBookingNoCheckIn } from '../utils/bookingStatus';
import { getPortableLeaderboard, isPortableMailApiEnabled, lookupPortableMailbox, PortableLeaderboard, searchPortableMailboxes, type PortableMailboxLookupResponse, type PortableMailboxUser as YageoMailboxUser } from '../utils/portableMailApi';
import { calculateLeaderboardStats, getLeaderboardHonorInfo } from '../utils/leaderboardStats';
import { groupBookingHours } from '../utils/bookingRanges';
import { getPortableBookingStatusLabel, hasPortableBookingEndedEarly } from '../utils/portableBookingPresentation';
import { getPortableBookingAction, type PortableBookingAction } from '../utils/portableBookingActions';
import { getRoomAvailability } from '../utils/roomAvailability';
import { readVisibleTimeSlotEdges } from '../utils/timelineScroll';
import { useTimelineDragSelection } from '../utils/useTimelineDragSelection';
import { fetchAvailabilitySample, readServerTime, usePortableAvailability, type AvailabilitySample } from '../utils/usePortableAvailability';
import {
  bangkokBookingDate, bangkokHour, checkPortableSelection, dragFreeFragments, getFreeSpans, getHourFragments, getHourSegments,
  getPortableStatusAvailability, HOUR_MS, mergeSelectedFragments, MINUTE_MS, toPortableBookingRanges, type FreeFragment, type TimeSpan,
} from '../utils/portableTimeline';
import { MascotAssignments, normalizeMascotEmail } from '../utils/mascots';
import { AssignedMascot } from './LeaderboardPanel';

export type DashboardMainView = 'status' | 'timeline';

interface TimelineSelection {
  roomId: string;
  date: string;
  hours: number[];
  fragments?: FreeFragment[];
}

interface DashboardProps {
  rooms: Room[];
  bookings: Booking[];
  maintenanceHistory?: RoomMaintenanceRecord[];
  language: Language;
  onDeleteBooking?: (id: string) => void;
  onCancelBooking?: (booking: Booking, action: PortableBookingAction) => void;
  onConfirmBooking?: (bookingData: any) => Promise<boolean>;
  onUpdateBooking?: (id: string, updatedFields: Partial<Booking>) => Promise<boolean>;
  selectedRoomId: string;
  setSelectedRoomId: (id: string) => void;
  activeView?: DashboardMainView;
  onActiveViewChange?: (view: DashboardMainView) => void;
  onTimelineBookingPanelChange?: (isOpen: boolean) => void;
  mascotAssignments?: MascotAssignments;
  portableAvailabilityRevision?: number;
}

const getMailboxEmail = (user: YageoMailboxUser) => (
  user.mail || user.userPrincipalName || ''
).trim().toLowerCase();

const Dashboard: React.FC<DashboardProps> = ({
  rooms,
  bookings,
  maintenanceHistory = [],
  language,
  onDeleteBooking,
  onCancelBooking,
  onConfirmBooking,
  onUpdateBooking,
  selectedRoomId,
  setSelectedRoomId,
  activeView,
  onActiveViewChange,
  onTimelineBookingPanelChange,
  mascotAssignments = {},
  portableAvailabilityRevision = 0,
}) => {
  const t = TRANSLATIONS[language];
  const isPortable = isPortableMailApiEnabled();
  const getAssignedMascot = (booking: Booking) => {
    if (isPortable) return Object.hasOwn(mascotAssignments, booking.id) ? mascotAssignments[booking.id] : undefined;
    const email = normalizeMascotEmail(booking.email);
    return email ? mascotAssignments[email] : undefined;
  };
  const checkInWindowTooltip = uiText(language, 'Check in within 15 minutes before or after the booking start time. For example, if the booking starts at 15:00, check-in is allowed from 14:45 to 15:15.', 'Check in ได้ภายใน 15 นาทีก่อนหรือหลังเวลาเริ่มจอง เช่น หากเริ่มเวลา 15:00 น. สามารถ Check in ได้ตั้งแต่ 14:45 น. ถึง 15:15 น.', "予約開始の前後15分以内にチェックインできます。例えば15:00開始の場合は14:45～15:15です。", "可於預約開始前後 15 分鐘內簽到。例如 15:00 開始的預約可在 14:45 至 15:15 簽到。", "可在预订开始前后 15 分钟内签到。例如 15:00 开始的预订可在 14:45 至 15:15 签到。");

  // Live running clock state
  const [liveTime, setLiveTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Helper to format Date into YYYY-MM-DD in local timezone
  const getTodayLocalDateString = (d: Date = new Date()): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Date selection state - defaults to current day on web refresh
  const [dateStr, setDateStr] = useState<string>(() => isPortable ? bangkokBookingDate(Date.now()) : getTodayLocalDateString());
  const availabilityRoomKeys = isPortable ? rooms.map(room => room.id).sort().join(',') : '';
  const availabilityRevision = isPortable ? JSON.stringify([
    portableAvailabilityRevision,
    bookings.map(booking => [booking.id, +booking.startTime, +booking.endTime, booking.status]),
    rooms.map(room => [room.id, room.isClosed, room.closureStartDate, room.closureEndDate, room.closureStartTime, room.closureEndTime]),
  ]) : '';
  const portableAvailability = usePortableAvailability(availabilityRoomKeys, dateStr, availabilityRevision);
  const serverClock = portableAvailability.samples?.values().next().value;
  const dashboardNow = serverClock ? readServerTime(serverClock) : +liveTime;

  const selectedDateObj = useMemo(() => {
    return new Date(`${dateStr}T00:00:00`);
  }, [dateStr]);

  const isToday = dateStr === (isPortable ? bangkokBookingDate(dashboardNow) : getTodayLocalDateString(liveTime));

  // Custom Calendar States & Logic
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarYear, setCalendarYear] = useState(() => {
    return selectedDateObj.getFullYear();
  });
  const [calendarMonth, setCalendarMonth] = useState(() => {
    return selectedDateObj.getMonth();
  });

  useEffect(() => {
    if (isCalendarOpen && dateStr) {
      const parsed = new Date(`${dateStr}T00:00:00`);
      if (!isNaN(parsed.getTime())) {
        setCalendarYear(parsed.getFullYear());
        setCalendarMonth(parsed.getMonth());
      }
    }
  }, [dateStr, isCalendarOpen]);

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(calendarYear, calendarMonth, 1);
    const lastDayOfMonth = new Date(calendarYear, calendarMonth + 1, 0);
    const numDays = lastDayOfMonth.getDate();
    const startDayOfWeek = firstDayOfMonth.getDay();

    const days: (Date | null)[] = [];
    for (let i = 0; i < startDayOfWeek; i++) {
      days.push(null);
    }
    for (let d = 1; d <= numDays; d++) {
      days.push(new Date(calendarYear, calendarMonth, d));
    }
    return days;
  }, [calendarYear, calendarMonth]);

  // Inline Booking Form States:
  const [rememberedBookingInfo, setRememberedBookingInfo] = useState(readBookingInfo);
  const [rememberBookingInfo, setRememberBookingInfo] = useState(!!rememberedBookingInfo);
  const [title, setTitle] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [department, setDepartment] = useState('');
  const [isDepartmentManuallySelected, setIsDepartmentManuallySelected] = useState(false);
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [emailSuggestions, setEmailSuggestions] = useState<YageoMailboxUser[]>([]);
  const [selectedEmailUser, setSelectedEmailUser] = useState<YageoMailboxUser | null>(null);
  const [isEmailLookupLoading, setIsEmailLookupLoading] = useState(false);
  const [isEmailSuggestionsOpen, setIsEmailSuggestionsOpen] = useState(false);
  const [deskNumber, setDeskNumber] = useState('');
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [selectedHours, setSelectedHours] = useState<number[]>([]);
  const [timelineSelection, setTimelineSelection] = useState<TimelineSelection | null>(null);
  const [lastTimelinePanelDetails, setLastTimelinePanelDetails] = useState<{
    roomName: string;
    selection: TimelineSelection;
  } | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [emailConfirmModal, setEmailConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    onConfirm: () => void;
    timelineSelection?: TimelineSelection;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => { },
  });
  const [internalActiveView, setInternalActiveView] = useState<DashboardMainView>('status');
  const [timelineRoomFocus, setTimelineRoomFocus] = useState<{ roomId: string; date: string } | null>(null);
  const dashboardActiveView = activeView || internalActiveView;
  const isAdaptiveTimeline = selectedRoomId === 'ALL' && dashboardActiveView === 'timeline';
  const setDashboardActiveView = (view: DashboardMainView) => {
    setInternalActiveView(view);
    onActiveViewChange?.(view);
  };
  const [checkInBooking, setCheckInBooking] = useState<Booking | null>(null);
  const [leaderboard, setLeaderboard] = useState<PortableLeaderboard | null>(null);
  const emailLookupRequestIdRef = useRef(0);

  useEffect(() => {
    if (!isPortableMailApiEnabled()) return;
    let active = true;
    const loadLeaderboard = async () => {
      try {
        const result = await getPortableLeaderboard();
        if (active) setLeaderboard(result);
      } catch {
        // The booking dashboard remains usable if the optional leaderboard is unavailable.
      }
    };
    void loadLeaderboard();
    const refresh = window.setInterval(() => void loadLeaderboard(), 60_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, []);

  const leaderboardRanks = useMemo(
    () => new Map((leaderboard?.bookingRanks || []).map((entry) => [entry.bookingId, entry.rank])),
    [leaderboard],
  );

  const currentMonthLeaderboardStats = useMemo(() => {
    return calculateLeaderboardStats(bookings, rooms, 'current_month', leaderboard?.leaders);
  }, [bookings, rooms, leaderboard]);

  const organizerLeaderboardRankMap = useMemo(() => {
    const map = new Map<string, number>();
    currentMonthLeaderboardStats.users.forEach((u) => {
      if (u.name) {
        map.set(u.name.trim().toLowerCase(), u.rank);
        const stripped = u.name.trim().toLowerCase().replace(/\s*\.?\s*[a-z]\.?$/i, '').trim();
        if (stripped) map.set(stripped, u.rank);
      }
      if (u.employeeId) map.set(u.employeeId.trim().toLowerCase(), u.rank);
      if (u.email) map.set(u.email.trim().toLowerCase(), u.rank);
    });
    return map;
  }, [currentMonthLeaderboardStats]);

  const getBookingLeaderboardRank = (booking?: Booking | null): number | undefined => {
    if (!booking) return undefined;
    if (isPortable) return leaderboardRanks.get(booking.id);
    if (leaderboardRanks.has(booking.id)) {
      return leaderboardRanks.get(booking.id);
    }
    // Check by unique email first to prevent duplicate name collisions
    if (booking.email && organizerLeaderboardRankMap.has(booking.email.trim().toLowerCase())) {
      return organizerLeaderboardRankMap.get(booking.email.trim().toLowerCase());
    }
    if (booking.emailDisplayName && organizerLeaderboardRankMap.has(booking.emailDisplayName.trim().toLowerCase())) {
      return organizerLeaderboardRankMap.get(booking.emailDisplayName.trim().toLowerCase());
    }
    if (booking.employeeId && organizerLeaderboardRankMap.has(booking.employeeId.trim().toLowerCase())) {
      return organizerLeaderboardRankMap.get(booking.employeeId.trim().toLowerCase());
    }
    const organizerKey = (booking.emailDisplayName || booking.organizer || '').trim().toLowerCase();
    if (organizerKey && organizerLeaderboardRankMap.has(organizerKey)) {
      return organizerLeaderboardRankMap.get(organizerKey);
    }
    return undefined;
  };

  // Load selected room details
  const selectedRoom = useMemo(() => {
    return rooms.find(r => r.id === selectedRoomId);
  }, [rooms, selectedRoomId]);

  // Reset selected roomId if the current room is not part of the filtered list
  useEffect(() => {
    if (selectedRoomId !== 'ALL' && !rooms.some(r => r.id === selectedRoomId)) {
      setSelectedRoomId('ALL');
    }
  }, [rooms, selectedRoomId]);

  const fillBookingInfo = (info: ReturnType<typeof readBookingInfo>) => {
    setRememberedBookingInfo(info);
    setRememberBookingInfo(!!info);
    setOrganizer(info?.organizer ?? '');
    setDepartment(info?.department ?? '');
    setIsDepartmentManuallySelected(false);
    setEmployeeId(info?.employeeId ?? '');
    setEmail(info?.email ?? '');
    setSelectedEmailUser(null);
    setEmailSuggestions([]);
    setIsEmailSuggestionsOpen(false);
    setDeskNumber(info?.deskNumber ?? '');
  };

  const forgetBookingInfo = () => {
    clearBookingInfo();
    fillBookingInfo(null);
  };

  // Clean form selection states on active room change
  useEffect(() => {
    setSelectedHours([]);
    setBookingError(null);
    setTitle('');
    fillBookingInfo(readBookingInfo());
  }, [selectedRoomId, dateStr]);

  useEffect(() => {
    setTimelineSelection(null);
    setTimelineRoomFocus(previous => dashboardActiveView === 'timeline' && selectedRoomId === 'ALL' && previous?.date === dateStr
      ? previous
      : null);
  }, [dashboardActiveView, dateStr, selectedRoomId]);

  useEffect(() => {
    const query = email.trim();
    const requestId = emailLookupRequestIdRef.current + 1;
    emailLookupRequestIdRef.current = requestId;
    const selectedMailbox = (selectedEmailUser?.mail || selectedEmailUser?.userPrincipalName || '').trim().toLowerCase();

    if (selectedMailbox && selectedMailbox === query.toLowerCase()) {
      setEmailSuggestions([]);
      setIsEmailLookupLoading(false);
      setIsEmailSuggestionsOpen(false);
      return;
    }

    if (query.length < 1 || query === rememberedBookingInfo?.email) {
      setEmailSuggestions([]);
      setIsEmailLookupLoading(false);
      return;
    }

    const timeout = window.setTimeout(async () => {
      setIsEmailLookupLoading(true);
      try {
        const response = isPortableMailApiEnabled()
          ? { data: await searchPortableMailboxes(query) }
          : await httpsCallable(functions, 'searchYageoMailboxes')({ query });
        if (emailLookupRequestIdRef.current !== requestId) return;

        const data = response.data as { users?: YageoMailboxUser[] };
        const directoryUsers = Array.isArray(data.users) ? data.users : [];
        setEmailSuggestions(directoryUsers.slice(0, 10));
        setIsEmailSuggestionsOpen(true);
      } catch (error) {
        if (emailLookupRequestIdRef.current !== requestId) return;
        console.error('YAGEO mailbox search failed:', error);
        setEmailSuggestions([]);
        setIsEmailSuggestionsOpen(true);
      } finally {
        if (emailLookupRequestIdRef.current === requestId) {
          setIsEmailLookupLoading(false);
        }
      }
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [email, selectedEmailUser, rememberedBookingInfo?.email]);

  // Define bookable blocks: 07:00 - 19:00, with the last selectable block ending at 19:00.
  const hours = useMemo(() => BOOKABLE_HOURS, []);
  const timelineGridScrollRef = useRef<HTMLDivElement | null>(null);
  const focusedTimelineRoomId = timelineRoomFocus?.date === dateStr ? timelineRoomFocus.roomId : undefined;
  const hasFocusedAvailability = !!focusedTimelineRoomId && portableAvailability.samples?.has(focusedTimelineRoomId) === true;
  const dashboardHour = isPortable ? new Date(dashboardNow + 7 * HOUR_MS).getUTCHours() : liveTime.getHours();
  const currentTimelineHour = Math.min(Math.max(dashboardHour, BOOKING_START_HOUR), BOOKING_END_HOUR - 1);

  const getLocalDateString = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  useEffect(() => {
    if (selectedRoomId !== 'ALL' || dashboardActiveView !== 'timeline' || !isToday || focusedTimelineRoomId) return;

    const currentHourIndex = hours.findIndex(hour => hour === currentTimelineHour);
    if (currentHourIndex < 0) return;

    const frame = window.requestAnimationFrame(() => {
      if (!timelineGridScrollRef.current) return;
      timelineGridScrollRef.current.scrollTo({
        left: currentHourIndex * 140,
        behavior: 'smooth'
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [dashboardActiveView, currentTimelineHour, hours, isToday, selectedRoomId, focusedTimelineRoomId]);

  useEffect(() => {
    if (selectedRoomId !== 'ALL' || dashboardActiveView !== 'timeline' || !focusedTimelineRoomId) return;

    const frame = window.requestAnimationFrame(() => {
      const grid: HTMLDivElement | null = timelineGridScrollRef.current;
      if (!grid) return;
      const row = Array.from(grid.querySelectorAll<HTMLTableRowElement>('tbody tr[data-room-id]'))
        .find(item => item.dataset.roomId === focusedTimelineRoomId);
      if (!row) return;

      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
      row.cells[0]?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
      const slot = row.querySelector<HTMLButtonElement>('button[data-timeline-slot]:enabled');
      if (!slot) return;
      const column = grid.querySelector(`th[data-timeline-hour="${slot.dataset.timelineSlot}"]`);
      if (column) {
        const { left } = readVisibleTimeSlotEdges(grid);
        grid.scrollTo({ left: grid.scrollLeft + column.getBoundingClientRect().left - left, behavior });
      }
      slot.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [dashboardActiveView, focusedTimelineRoomId, selectedRoomId, hasFocusedAvailability]);

  const getMaintenanceAt = (room: Room, targetDateStr: string, hour?: number): { closed: boolean; reason?: string } => {
    const currentClosure = isRoomClosedAt(room, targetDateStr, hour, liveTime);
    if (currentClosure.closed) return currentClosure;
    if (targetDateStr >= getLocalDateString(liveTime)) return { closed: false };

    const combinedMaintenanceHistory = [
      ...(Array.isArray(room.maintenanceHistory) ? room.maintenanceHistory : []),
      ...maintenanceHistory
    ];

    const historicalRecord = combinedMaintenanceHistory.find(record => {
      if (record.roomId !== room.id) return false;
      if (targetDateStr < record.startDate || targetDateStr > record.endDate) return false;
      if (hour === undefined) return true;

      const startHour = record.startTime !== undefined ? record.startTime : 7;
      const endHour = record.endTime !== undefined ? record.endTime : BOOKING_END_HOUR;
      return hour >= startHour && hour < endHour;
    });

    if (!historicalRecord) return { closed: false };
    return { closed: true, reason: historicalRecord.reason };
  };

  const temporarilyDisabledLabel = uiText(language, 'Temporarily Disabled', 'ปิดใช้งานชั่วคราว', "一時利用停止", "暫停使用", "暂停使用");

  const getDisabledReasonText = (reason?: string) => (
    translateText(reason || '', language) || (uiText(language, 'Temporarily Disabled', 'ปิดใช้งานชั่วคราว', "一時利用停止", "暫停使用", "暂停使用"))
  );

  const getDisabledTimePeriod = (startHour?: number, endHour?: number) => {
    const start = startHour !== undefined ? startHour : BOOKING_START_HOUR;
    const end = endHour !== undefined ? endHour : BOOKING_END_HOUR;
    return `${formatTimeValue(start, language)} - ${formatTimeValue(end, language)}`;
  };

  const getRoomTypeLabel = (type: string) => {
    if (type === 'Meeting' || type === 'Meeting Room') return t.meetingRoom;
    if (type === 'Reception' || type === 'Reception Area') return t.receptionArea;
    if (type === 'Training' || type === 'Training Room') return t.trainingRoom;
    return type;
  };

  const translateAmenities = (amenities: string[] | undefined, lang: Language) => {
    if (!amenities) return [];
    return amenities.map(amenity => translateText(amenity, lang));
  };

  const formatTimeLocal = (d: Date | string, lang: Language) => {
    const dateObj = typeof d === 'string' ? new Date(d) : d;
    const hours = dateObj.getHours();
    const minutes = dateObj.getMinutes().toString().padStart(2, '0');
    if (lang === 'th') {
      const h = hours.toString().padStart(2, '0');
      return `${h}:${minutes} น.`;
    } else {
      return `${hours.toString().padStart(2, '0')}:${minutes}`;
    }
  };

  const formatTimeValue = (hour: number, lang: Language) => {
    if (lang === 'th') {
      const h = hour.toString().padStart(2, '0');
      return `${h}:00 น.`;
    } else {
      return `${hour.toString().padStart(2, '0')}:00`;
    }
  };

  const isNoCheckIn = (b: Booking) => isBookingNoCheckIn(b, liveTime);

  const getBookingDisplayState = (booking: Booking): BookingDisplayState =>
    isPortable && hasPortableBookingEndedEarly(booking.status, booking.actualEndTime)
      ? 'used'
      : getSharedBookingDisplayState(booking, liveTime);

  const getBookingDisplayLabel = (booking: Booking) => {
    if (isPortable) return getPortableBookingStatusLabel(booking.status, language, booking.actualEndTime);
    const state = getBookingDisplayState(booking);
    if (state === 'noCheckIn') return t.cancelledNoVerification;
    if (state === 'pending') return t.pendingApproval;
    if (state === 'waitForVerify') return t.waitForVerify;
    if (state === 'verified') return t.verified;
    if (state === 'roomInUse') return t.roomInUseStatus;
    if (state === 'used') return t.usedRoomStatus;
    return t.waitForVerify;
  };

  const getBookingStatusBadgeClass = (state: BookingDisplayState) => {
    if (state === 'noCheckIn') return 'bg-rose-100 text-rose-800 border-rose-200';
    if (state === 'pending') return 'bg-orange-100 text-orange-800 border-orange-200';

    if (state === 'roomInUse') return 'bg-rose-500 text-white border-rose-300 ring-2 ring-rose-100 shadow-md animate-pulse';
    if (state === 'waitForVerify' || state === 'confirmed') return 'bg-amber-100 text-amber-900 border border-amber-200';
    if (state === 'verified') return 'bg-cyan-100 text-cyan-800 border-cyan-200';
    if (state === 'used') return 'bg-slate-100 text-slate-600 border-slate-205';
    return 'bg-amber-100 text-amber-900';
  };

  const renderOwnerAction = (booking: Booking) => {
    if (!isPortable || !onCancelBooking) return null;
    const action = getPortableBookingAction(booking, new Date(serverClock ? dashboardNow : Date.now()));
    if (!action) return null;
    const Icon = action === 'end-early' ? CircleStop : X;
    const label = action === 'end-early'
      ? uiText(language, 'End early', 'คืนเวลาที่เหลือ', '早めに終了', '提前結束', '提前结束')
      : uiText(language, 'Cancel booking', 'ยกเลิกการจอง', '予約をキャンセル', '取消預約', '取消预订');
    return (
      <button
        type="button"
        onClick={event => { event.stopPropagation(); onCancelBooking(booking, action); }}
        className="inline-flex max-w-full touch-manipulation items-center gap-1.5 rounded-md border border-rose-200 bg-white/90 px-2 py-1 text-left text-[11px] font-semibold text-rose-700 hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-500"
      >
        <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
        {label}
      </button>
    );
  };

  const renderBookingCard = (booking: Booking, { showTime = false, condensed = false, portableTimeline = false } = {}) => {
    const state = getBookingDisplayState(booking);
    const rank = getBookingLeaderboardRank(booking);
    const honor = getLeaderboardHonorInfo(rank, language);
    const mascot = getAssignedMascot(booking);

    return (
      <React.Fragment key={booking.id}>
        <BookingCard
          booking={booking}
          language={language}
          status={state}
          statusLabel={getBookingDisplayLabel(booking)}
          statusTooltip={!isPortable && (state === 'waitForVerify' || state === 'roomInUse' || state === 'noCheckIn') ? checkInWindowTooltip : undefined}
          showTime={showTime}
          condensed={condensed}
          portableTimeline={portableTimeline}
          ownerAction={renderOwnerAction(booking)}
          className={honor?.frameClass}
          organizerAdornment={honor && <span title={honor.shortTitle + ' #' + rank}>{honor.icon}</span>}
          mascot={mascot && <AssignedMascot mascotId={mascot} isUsed={state === 'used'} language={language} />}
        />
      </React.Fragment>
    );
  };

  // Helper inside All-Room cards stats calculation
  const getAllBookingsForDate = useMemo(() => {
    return bookings.filter(b => {
      if (isPortable) {
        return bangkokBookingDate(+b.startTime) === dateStr &&
          b.status !== BookingStatus.REJECTED && b.status !== BookingStatus.NO_SHOW;
      }
      const bDate = new Date(b.startTime);
      const selDate = new Date(selectedDateObj);
      const isSameDate = bDate.getDate() === selDate.getDate() &&
        bDate.getMonth() === selDate.getMonth() &&
        bDate.getFullYear() === selDate.getFullYear();
      if (!isSameDate) return false;

      if (b.status === BookingStatus.REJECTED) return false;
      if (isNoCheckIn(b)) return false;
      return true;
    });
  }, [bookings, selectedDateObj, liveTime, dateStr, isPortable]);

  const sortBookingsByCurrentPriority = (a: Booking, b: Booking) => {
    const nowTime = liveTime.getTime();
    const getSortBucket = (booking: Booking) => {
      const start = booking.startTime.getTime();
      const end = booking.endTime.getTime();
      if (start <= nowTime && end >= nowTime) return 0;
      if (start >= nowTime) return 1;
      return 2;
    };

    const bucketDiff = getSortBucket(a) - getSortBucket(b);
    if (bucketDiff !== 0) return bucketDiff;
    return a.startTime.getTime() - b.startTime.getTime();
  };

  const getRoomStateAtDateStr = (
    room: Room,
    todaysBookings: Booking[],
    isTodayFlag: boolean,
    nowTime: Date
  ) => {
    const roomBookings = todaysBookings.filter(b => b.roomId === room.id);
    const activeBooking = isTodayFlag ? roomBookings.find(b => (
      !(isPortable && b.actualEndTime) && getSharedBookingDisplayState(b, nowTime) === 'roomInUse'
    )) : undefined;

    const pendingBooking = isTodayFlag ? roomBookings.find(b => (
      getSharedBookingDisplayState(b, nowTime) === 'pending' &&
      nowTime >= b.startTime &&
      nowTime <= b.endTime
    )) : undefined;

    return {
      todaysBookings: roomBookings,
      isOccupied: !!activeBooking,
      isPending: !!pendingBooking
    };
  };

  const navigateDate = (days: number) => {
    const d = new Date(selectedDateObj);
    d.setDate(d.getDate() + days);
    setDateStr(getTodayLocalDateString(d));
  };

  const getCellStatus = (roomId: string, hour: number) => {
    const start = new Date(selectedDateObj).setHours(hour, 0, 0, 0);
    const end = new Date(selectedDateObj).setHours(hour + 1, 0, 0, 0);
    const booking = getAllBookingsForDate.find(b =>
      b.roomId === roomId && b.startTime.getTime() < end && b.endTime.getTime() > start
    );

    if (booking) return { status: 'occupied' as const, booking };
    return { status: 'free' as const, booking: null };
  };

  const getTimelineSlot = (room: Room, hour: number) => {
    const today = getLocalDateString(liveTime);
    const currentHour = liveTime.getHours();
    const isPast = dateStr < today || (dateStr === today &&
      (hour < currentHour || (!isPortable && hour === currentHour && liveTime.getMinutes() >= 15)));
    const closureCheck = getMaintenanceAt(room, dateStr, hour);
    return { ...getCellStatus(room.id, hour), isPast, closureCheck };
  };

  const roomTimeline = new Map<string, { sample?: AvailabilitySample; now: number; free: TimeSpan[]; fragments: FreeFragment[] }>((isPortable ? rooms : []).map(room => {
    const sample = portableAvailability.samples?.get(room.id);
    const now = sample ? readServerTime(sample) : +liveTime;
    const free = sample ? getFreeSpans(sample.data, now) : [];
    const fragments = hours.flatMap(hour => getHourFragments(dateStr, hour, free, now));
    return [room.id, { sample, now, free, fragments }] as const;
  }));

  const timelineRoom = selectedRoomId === 'ALL' && dashboardActiveView === 'timeline' && timelineSelection?.date === dateStr
    ? rooms.find(room => room.id === timelineSelection.roomId)
    : undefined;
  const isTimelineBookingPanelOpen = !!timelineRoom;
  React.useLayoutEffect(() => {
    if (!isTimelineBookingPanelOpen || !onTimelineBookingPanelChange) return;
    onTimelineBookingPanelChange(true);
    return () => onTimelineBookingPanelChange(false);
  }, [isTimelineBookingPanelOpen, onTimelineBookingPanelChange]);

  const timelineHours = timelineSelection?.hours ?? [];
  const selectedPortableRanges = mergeSelectedFragments(timelineSelection?.fragments ?? []);
  const selectedSchedule = timelineRoom && roomTimeline.get(timelineRoom.id);
  const portableSelectionIssue = selectedSchedule?.sample
    ? checkPortableSelection(selectedPortableRanges, selectedSchedule.sample.data, selectedSchedule.now)
    : { kind: 'stale' } as const;
  const isTimelineSelectionAvailable = isPortable
    ? !!timelineRoom && selectedPortableRanges.length > 0 && !portableSelectionIssue
    : !!timelineRoom && timelineHours.length > 0 &&
    timelineHours.every(hour => {
      const slot = getTimelineSlot(timelineRoom, hour);
      return slot.status === 'free' && !slot.isPast && !slot.closureCheck.closed;
    });

  const clearTimelineSelection = () => {
    setTimelineSelection(null);
    setBookingError(null);
  };

  const openRoomTimeline = (roomId: string) => {
    clearTimelineSelection();
    setTimelineRoomFocus({ roomId, date: dateStr });
    setDashboardActiveView('timeline');
  };

  const toggleTimelineSlot = (roomId: string, hour: number) => {
    const selected = timelineRoom?.id === roomId ? timelineHours : [];
    const next = selected.includes(hour)
      ? selected.filter(value => value !== hour)
      : [...selected, hour].sort((a, b) => a - b);
    setTimelineSelection(next.length > 0 ? { roomId, date: dateStr, hours: next } : null);
    setBookingError(null);
  };

  const togglePortableSlot = (roomId: string, fragment: FreeFragment) => {
    const selected = timelineRoom?.id === roomId && portableSelectionIssue?.kind !== 'stale' ? timelineSelection?.fragments ?? [] : [];
    const matched = selected.some(item => item.end === fragment.end && (item.bookNow || item.start === fragment.start));
    const next = selected.filter(item => item.start >= fragment.end || item.end <= fragment.start);
    if (!matched) next.push(fragment);
    setTimelineSelection(next.length ? { roomId, date: dateStr, hours: [], fragments: next } : null);
    setBookingError(null);
  };

  const resolveFragments = (roomId: string, ends: number[]) =>
    (roomTimeline.get(roomId)?.fragments ?? []).filter(fragment => ends.includes(fragment.end));

  const timelineDrag = useTimelineDragSelection({
    scrollRef: timelineGridScrollRef,
    panelOpen: isTimelineBookingPanelOpen,
    context: `${selectedRoomId}/${dashboardActiveView}/${dateStr}/${isSubmitting}`,
    fragmentSelection: isPortable,
    readTarget: isPortable ? (grid, _roomId, x, fallback) => {
      const { left, right } = readVisibleTimeSlotEdges(grid);
      if (right <= left) return fallback - 1;
      const cursor = Math.max(left, Math.min(right - 1, x));
      for (const header of grid.querySelectorAll<HTMLElement>('thead th[data-timeline-hour]')) {
        const bounds = header.getBoundingClientRect();
        if (bounds.right <= cursor || bounds.width <= 0) continue;
        const fraction = Math.max(0, (cursor - bounds.left) / bounds.width);
        return bangkokHour(dateStr, Number(header.dataset.timelineHour)) + Math.floor(fraction * HOUR_MS);
      }
      return fallback - 1;
    } : undefined,
    getRange: (roomId, anchorHour, targetHour) => {
      const room = rooms.find(item => item.id === roomId);
      if (!room || isSubmitting) return [];
      if (isPortable) return dragFreeFragments(roomTimeline.get(roomId)?.fragments ?? [], anchorHour, targetHour).map(item => item.end);

      const step = targetHour >= anchorHour ? 1 : -1;
      const range: number[] = [];
      for (let hour = anchorHour; hours.includes(hour); hour += step) {
        const slot = getTimelineSlot(room, hour);
        if (slot.status !== 'free' || slot.isPast || slot.closureCheck.closed) break;
        range.push(hour);
        if (hour === targetHour) break;
      }
      return step === 1 ? range : range.reverse();
    },
    onCommit: ({ roomId, hours }) => {
      setTimelineSelection(isPortable ? { roomId, date: dateStr, hours: [], fragments: resolveFragments(roomId, hours) } : { roomId, date: dateStr, hours });
      setBookingError(null);
    },
  });
  const renderedTimelineRoomId = timelineDrag.preview?.roomId ?? timelineRoom?.id;
  const renderedTimelineHours = timelineDrag.preview?.hours ?? timelineHours;

  const bookingRoom = timelineRoom ?? selectedRoom;
  const bookingHours = timelineRoom ? timelineHours : selectedHours;
  const timelineRoomName = timelineRoom?.name;
  useEffect(() => {
    if (timelineRoomName !== undefined && timelineSelection) {
      setLastTimelinePanelDetails({ roomName: timelineRoomName, selection: timelineSelection });
    }
  }, [timelineRoomName, timelineSelection]);

  const timelinePanelDetails = timelineRoom && timelineSelection
    ? { roomName: timelineRoom.name, selection: timelineSelection }
    : lastTimelinePanelDetails;
  const dragPreview = timelineDrag.preview;
  const dragPreviewRoom = dragPreview && rooms.find(room => room.id === dragPreview.roomId);
  const displayedTimelinePanelDetails = timelineRoom && dragPreview && dragPreviewRoom
    ? { roomName: dragPreviewRoom.name, selection: { ...dragPreview, date: dateStr,
      fragments: isPortable ? resolveFragments(dragPreview.roomId, dragPreview.hours) : undefined } }
    : timelinePanelDetails;
  const displaySelection = displayedTimelinePanelDetails?.selection;
  const timelineSummaryRanges = isPortable
    ? mergeSelectedFragments(displaySelection?.fragments ?? []).map(range => {
      const now = roomTimeline.get(displaySelection!.roomId)?.now ?? range.start;
      const start = range.bookNow ? Math.min(range.end, Math.max(range.start, now)) : range.start;
      return { key: range.start, label: formatPortableInterval({ start, end: range.end }, language),
        durationMinutes: (range.end - start) / MINUTE_MS };
    })
    : groupBookingHours(displaySelection?.hours ?? []).map(({ startHour, endHour }) => ({
      key: startHour, label: formatSelectedRange(startHour, endHour), durationMinutes: (endHour - startHour) * 60,
    }));
  const formatBookingHours = useMemo(
    () => new Intl.NumberFormat(language, { style: 'unit', unit: 'hour', unitDisplay: 'long' }).format,
    [language],
  );
  const formatBookingMinutes = useMemo(
    () => new Intl.NumberFormat(language, { style: 'unit', unit: 'minute', unitDisplay: 'long', maximumFractionDigits: 2 }).format,
    [language],
  );
  const formatBookingDuration = (minutes: number) => isPortable ? formatBookingMinutes(minutes) : formatBookingHours(minutes / 60);
  const isTimelineEmailConfirmation = !!timelinePanelDetails && emailConfirmModal.isOpen &&
    emailConfirmModal.timelineSelection === timelinePanelDetails.selection;
  const staleSelectionText = uiText(language,
    'Availability changed. Select the available time again before confirming.',
    'สถานะห้องเปลี่ยนแปลงแล้ว โปรดเลือกช่วงเวลาที่ว่างอีกครั้งก่อนยืนยัน',
    '空き状況が変わりました。確定前に空いている時間を選び直してください。',
    '空檔已有變更。請重新選取可預約時段後再確認。',
    '空闲时段已有变更。请重新选择可预订的时段后再确认。');
  const portableSelectionText = portableSelectionIssue?.kind === 'short'
    ? uiText(language,
      `Select at least ${formatBookingMinutes(portableSelectionIssue.minimum)} for each time range.`,
      `เลือกอย่างน้อย ${formatBookingMinutes(portableSelectionIssue.minimum)} ต่อช่วงเวลา`,
      `各時間帯を ${formatBookingMinutes(portableSelectionIssue.minimum)} 以上選択してください。`,
      `每個時段請至少選取 ${formatBookingMinutes(portableSelectionIssue.minimum)}。`,
      `每个时段请至少选择 ${formatBookingMinutes(portableSelectionIssue.minimum)}。`)
    : staleSelectionText;
  useEffect(() => {
    if (isPortable && isTimelineEmailConfirmation && portableSelectionIssue?.kind === 'stale') {
      setEmailConfirmModal(previous => ({ ...previous, isOpen: false }));
    }
  }, [isPortable, isTimelineEmailConfirmation, portableSelectionIssue?.kind]);
  const confirmEmailText = uiText(language, 'Yes, correct', 'ใช่, ถูกต้อง', "はい、間違いありません", "是，正確", "是，正确");
  const cancelEmailText = uiText(language, 'No, let me check', 'ไม่ใช่, ตรวจสอบอีกครั้ง', "いいえ、確認します", "否，我要再確認", "否，我要再确认");
  const dismissEmailConfirmation = () => setEmailConfirmModal(prev => ({ ...prev, isOpen: false }));

  // Single Room Detail Sub-State Helpers
  const singleRoomBookings = useMemo(() => {
    return bookings.filter(b => {
      const bDate = new Date(b.startTime);
      const sDate = new Date(selectedDateObj);
      const isSameDate = b.roomId === selectedRoomId &&
        bDate.getDate() === sDate.getDate() &&
        bDate.getMonth() === sDate.getMonth() &&
        bDate.getFullYear() === sDate.getFullYear();
      if (!isSameDate) return false;

      if (b.status === BookingStatus.REJECTED) return false;
      if (isNoCheckIn(b)) return false;
      return true;
    }).sort(sortBookingsByCurrentPriority);
  }, [bookings, selectedRoomId, selectedDateObj, liveTime]);

  const getSingleRoomSlotStatus = (hour: number) => {
    const booking = singleRoomBookings.find(b => {
      const startH = new Date(b.startTime).getHours();
      const endH = new Date(b.endTime).getHours();
      return hour >= startH && hour < endH;
    });

    if (booking) return { status: 'occupied' as const, booking };
    return { status: 'free' as const, booking: null };
  };

  function formatSelectedRange(startHour: number, endHour: number) {
    return formatTimeRange(`${String(startHour).padStart(2, '0')}:00`, `${String(endHour).padStart(2, '0')}:00`, language);
  }
  const getSelectedRangesStr = (hoursList: number[]) => groupBookingHours(hoursList)
    .map(({ startHour, endHour }) => formatSelectedRange(startHour, endHour)).join(', ');

  const canCheckIn = (b: Booking) => {
    if (b.hasCheckedIn || b.actualStartTime) return false;
    if (b.status !== BookingStatus.CONFIRMED) return false;
    const nowTime = new Date();
    const isToday = b.startTime.toDateString() === nowTime.toDateString();
    if (!isToday) return false;

    // Can check in 15 minutes early up to 15 minutes late
    const startCheckIn = new Date(b.startTime.getTime() - 15 * 60 * 1000);
    const cutoffCheckIn = new Date(b.startTime.getTime() + 15 * 60 * 1000);
    return nowTime >= startCheckIn && nowTime <= cutoffCheckIn;
  };

  const canCheckOut = (b: Booking) => {
    return (b.hasCheckedIn || !!b.actualStartTime) && !b.actualEndTime;
  };

  const handleCheckIn = async (bookingId: string) => {
    if (!onUpdateBooking) return;
    const success = await onUpdateBooking(bookingId, {
      actualStartTime: new Date()
    });
    if (!success) {
      throw new Error(uiText(language, "Check-in update failed", "ไม่สามารถอัปเดตการเช็คอินได้", "チェックインを更新できませんでした。", "無法更新簽到。", "无法更新签到。"));
    }
  };

  const handleCheckOut = async (bookingId: string) => {
    if (!onUpdateBooking) return;
    const booking = bookings.find(b => b.id === bookingId);
    if (!booking) return;

    const confirmMsg = uiText(language, 'Are you sure you want to check out and release the remaining time for this room?', 'คุณต้องการเช็คเอาท์และยกเลิกเวลาที่เหลือของห้องประชุมนี้ใช่หรือไม่?', "チェックアウトして残り時間を解放しますか？", "確定要簽退並釋出會議室的剩餘時段嗎？", "确定要签退并释放会议室的剩余时段吗？");

    if (window.confirm(confirmMsg)) {
      try {
        const nowTime = new Date();

        // Calculate elapsed minutes since the scheduled start time
        const elapsedMinutes = (nowTime.getTime() - booking.startTime.getTime()) / (60 * 1000);
        let usedHours = Math.floor(elapsedMinutes / 60);
        const remainingMinutes = elapsedMinutes % 60;

        // If used more than 15 minutes of the current hour, it counts as a used hour
        if (remainingMinutes >= 15) {
          usedHours += 1;
        }

        // Cap usedHours between 0 and total scheduled hours
        const totalScheduledHours = Math.round((booking.endTime.getTime() - booking.startTime.getTime()) / (3600 * 1000));
        if (usedHours < 0) {
          usedHours = 0;
        } else if (usedHours > totalScheduledHours) {
          usedHours = totalScheduledHours;
        }

        const finalEndTime = new Date(booking.startTime);
        finalEndTime.setHours(finalEndTime.getHours() + usedHours);

        await onUpdateBooking(bookingId, {
          actualEndTime: nowTime,
          endTime: finalEndTime
        });
      } catch (err) {
        console.error("Checkout error:", err);
      }
    }
  };

  const getMailboxInitials = (user: YageoMailboxUser) => {
    const label = user.displayName || getMailboxEmail(user);
    const words = label.split(/[\s.]+/).filter(Boolean);
    if (words.length === 0) return 'YG';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  };

  const getMailboxFirstName = (user: YageoMailboxUser) => {
    const displayFirstName = user.displayName?.trim().split(/\s+/).find(Boolean);
    if (displayFirstName) return displayFirstName;

    const localPart = getMailboxEmail(user).split('@')[0] || '';
    const emailFirstName = localPart.split(/[._-]+/).find(Boolean);
    if (!emailFirstName) return '';

    return emailFirstName.charAt(0).toUpperCase() + emailFirstName.slice(1);
  };

  const getMailboxDepartmentValue = (mailboxDepartment?: string) => {
    const normalizedDepartment = formatDepartment(mailboxDepartment);
    if (!normalizedDepartment) return '';

    return getDepartmentSelectOptions(DEPARTMENTS)
      .find(({ label }) => label === normalizedDepartment)?.value || '';
  };

  const getMailboxRoleLine = (user: YageoMailboxUser) => (
    [user.jobTitle, user.department].map(value => value?.trim()).filter(Boolean).join(' - ')
  );

  const handleSelectEmailSuggestion = (user: YageoMailboxUser) => {
    const selectedEmail = getMailboxEmail(user);
    if (!selectedEmail) return;
    const mailboxDepartment = getMailboxDepartmentValue(user.department);

    const emailCard = (
      <div className="mt-3 flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 shadow-sm text-left">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#111827] text-sm font-black text-white shadow-sm">
          {getMailboxInitials(user)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-slate-900">
            {user.displayName || selectedEmail}
          </div>
          <div className="truncate text-xs font-medium text-slate-500 mt-0.5">
            {selectedEmail}
          </div>
          {getMailboxRoleLine(user) && (
            <div className="truncate text-xs font-bold tracking-wide text-indigo-600 mt-1">
              {getMailboxRoleLine(user)}
            </div>
          )}
        </div>
      </div>
    );

    setEmailConfirmModal({
      isOpen: true,
      timelineSelection: timelineRoom ? timelineSelection ?? undefined : undefined,
      title: uiText(language, 'Confirm Your Email', 'ยืนยันอีเมลของคุณ', "メールアドレスを確認", "確認您的電子郵件", "确认您的电子邮箱"),
      message: (
        <div className="space-y-4">
          <p className="text-sm text-slate-500 font-medium leading-relaxed">
            {uiText(language, 'Is this your email? Please check and confirm that this is your own email.', 'นี่คืออีเมลของคุณใช่หรือไม่? กรุณาตรวจสอบให้แน่ใจว่าเป็นอีเมลของคุณเอง', "ご自身のメールアドレスかご確認ください。", "請確認這是您本人的電子郵件。", "请确认这是您本人的电子邮箱。")}
          </p>
          {emailCard}
        </div>
      ),
      onConfirm: () => {
        setSelectedEmailUser(user);
        setEmail(selectedEmail);
        setOrganizer(getMailboxFirstName(user));
        setDepartment(mailboxDepartment);
        setEmployeeId('');
        setDeskNumber('');
        setIsDepartmentManuallySelected(false);
        setEmailSuggestions([]);
        setIsEmailSuggestionsOpen(false);
        setBookingError(null);
        setEmailConfirmModal(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const validateExactYageoMailbox = async (normalizedEmail: string) => {
    const selectedMailbox = selectedEmailUser ? getMailboxEmail(selectedEmailUser) : '';
    if (selectedEmailUser && selectedMailbox === normalizedEmail) {
      return selectedEmailUser;
    }

    const data = isPortableMailApiEnabled()
      ? await lookupPortableMailbox(normalizedEmail)
      : (await httpsCallable(functions, 'lookupYageoMailbox')({ email: normalizedEmail })).data as PortableMailboxLookupResponse;
    const responseEmail = (data.email || '').trim().toLowerCase();
    const responseUserEmail = data.user ? getMailboxEmail(data.user) : '';

    if (!data.exists || (responseEmail !== normalizedEmail && responseUserEmail !== normalizedEmail)) {
      throw new Error(uiText(language, "Select a YAGEO mailbox from the dropdown, or type an exact mailbox email address.", "กรุณาเลือกอีเมล YAGEO จากรายการหรือกรอกที่อยู่อีเมลให้ถูกต้อง", "一覧からYAGEOのメールアドレスを選択するか、正確なアドレスを入力してください。", "請從清單選擇 YAGEO 信箱，或輸入完整且正確的位址。", "请从列表选择 YAGEO 邮箱，或输入完整且正确的地址。"));
    }

    return data.user && getMailboxEmail(data.user) === normalizedEmail
      ? data.user
      : { ...(data.user || {}), mail: normalizedEmail };
  };

  const executeSubmitBooking = async (normalizedEmail: string) => {
    if (!bookingRoom || !onConfirmBooking) return;
    setIsSubmitting(true);
    try {
      let ranges = groupBookingHours(bookingHours).map(({ startHour, endHour }) => {
        const startTime = new Date(new Date(selectedDateObj).setHours(startHour, 0, 0, 0));
        const endTime = new Date(new Date(selectedDateObj).setHours(endHour, 0, 0, 0));
        return { startTime, endTime };
      });

      const verifiedEmailUser = await validateExactYageoMailbox(normalizedEmail);
      setSelectedEmailUser(verifiedEmailUser);
      if (isPortable && timelineRoom) {
        const fresh = await fetchAvailabilitySample(timelineRoom.id, dateStr, AbortSignal.timeout(15_000));
        if (!selectedPortableRanges.length || checkPortableSelection(selectedPortableRanges, fresh.data, readServerTime(fresh))) {
          portableAvailability.refresh();
          dismissEmailConfirmation();
          setBookingError(staleSelectionText);
          return;
        }
        ranges = toPortableBookingRanges(selectedPortableRanges);
      }

      const bookingData = {
        roomId: bookingRoom.id,
        roomName: bookingRoom.name,
        title: title.trim(),
        organizer: organizer.trim(),
        department,
        employeeId: employeeId.trim(),
        email: normalizedEmail,
        emailDisplayName: verifiedEmailUser.displayName || '',
        emailJobTitle: verifiedEmailUser.jobTitle?.trim() || '',
        emailDepartment: verifiedEmailUser.department || '',
        deskNumber: deskNumber.trim(),
        ranges,
        status: BookingStatus.CONFIRMED,
        createdAt: new Date()
      };

      const success = await onConfirmBooking(bookingData);
      if (success) {
        if (timelineRoom) clearTimelineSelection();
        else setSelectedHours([]);
        setTitle('');
        fillBookingInfo(rememberBookingInfo ? saveBookingInfo(bookingData) : null);
        setIsDetailsModalOpen(false);
        setBookingError(null);
      } else {
        if (isPortable && timelineRoom) {
          portableAvailability.refresh();
          dismissEmailConfirmation();
        }
        setBookingError(uiText(language, "Unable to complete booking. Please check the email, selected times, and room availability.", "ไม่สามารถจองได้ กรุณาตรวจสอบอีเมล ช่วงเวลา และสถานะห้อง", "予約できませんでした。メールアドレス、選択した時間、会議室の空き状況を確認してください。", "無法完成預約，請確認電子郵件、所選時段與會議室是否可用。", "无法完成预订，请确认电子邮箱、所选时段和会议室是否可用。"));
      }
    } catch (err: any) {
      if (isPortable && timelineRoom) dismissEmailConfirmation();
      setBookingError(err.message || uiText(language, "Error occurred during booking", "เกิดข้อผิดพลาดระหว่างการจอง", "予約中にエラーが発生しました。", "預約時發生錯誤。", "预订时发生错误。"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInlineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onConfirmBooking || !bookingRoom || dragPreview) return;

    const usesPortableSelection = isPortable && !!timelineRoom;
    if (!usesPortableSelection && bookingHours.length === 0) {
      setBookingError(uiText(language, 'Please select at least 1 hour block on the timeline grid.', 'กรุณาเลือกช่วงเวลาบนตารางอย่างน้อย 1 ชั่วโมง', "タイムラインで1時間以上の枠を選択してください。", "請在時段表上選擇至少一個小時。", "请在时段表上选择至少一个小时。"));
      return;
    }

    if (!usesPortableSelection && bookingHours.some(hour => !Number.isInteger(hour) || hour < BOOKING_START_HOUR || hour >= BOOKING_END_HOUR)) {
      setBookingError(uiText(language, 'Rooms can only be booked between 07:00 and 19:00.', 'สามารถจองห้องได้เฉพาะเวลา 07:00 - 19:00 เท่านั้น', "予約できる時間は07:00～19:00です。", "僅能預約 07:00 至 19:00 的時段。", "仅可预订 07:00 至 19:00 的时段。"));
      return;
    }

    if (timelineRoom && !isTimelineSelectionAvailable) {
      setBookingError(isPortable ? portableSelectionText : t.timelineSelectionUnavailable);
      return;
    }

    if (!title.trim()) {
      setBookingError(uiText(language, 'Please fill in the purpose.', 'กรุณากรอกหัวข้อการประชุม', "利用目的を入力してください。", "請輸入會議用途。", "请输入会议用途。"));
      return;
    }

    if (!organizer.trim()) {
      setBookingError(uiText(language, 'Please fill in the organizer name.', 'กรุณากรอกชื่อผู้จอง', "予約者名を入力してください。", "請輸入預約人姓名。", "请输入预订人姓名。"));
      return;
    }

    if (!employeeId.trim()) {
      setBookingError(uiText(language, 'Please fill in the employee ID.', 'กรุณากรอกรหัสพนักงาน', "社員番号を入力してください。", "請輸入員工編號。", "请输入员工编号。"));
      return;
    }

    if (!/^\d{7}$/.test(employeeId.trim())) {
      setBookingError(uiText(language, 'Employee ID must be exactly 7 digits', 'กรุณากรอกรหัสพนักงานเป็นตัวเลข 7 หลัก', "社員番号は7桁の数字で入力してください。", "員工編號須為 7 位數字。", "员工编号须为 7 位数字。"));
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setBookingError(uiText(language, 'Please enter a YAGEO email address.', 'กรุณากรอกอีเมล YAGEO', "YAGEOのメールアドレスを入力してください。", "請輸入 YAGEO 電子郵件地址。", "请输入 YAGEO 电子邮箱地址。"));
      return;
    }

    if (!/^[^\s@]+@yageo\.com$/i.test(normalizedEmail)) {
      setBookingError(uiText(language, 'Please use a valid @yageo.com email address.', 'กรุณาใช้อีเมล @yageo.com เท่านั้น', "有効な @yageo.com のメールアドレスを入力してください。", "請使用有效的 @yageo.com 電子郵件地址。", "请使用有效的 @yageo.com 电子邮箱地址。"));
      return;
    }

    const selectedMailbox = selectedEmailUser ? getMailboxEmail(selectedEmailUser) : '';
    if (selectedEmailUser && selectedMailbox !== normalizedEmail) {
      setBookingError(uiText(language, "The selected mailbox no longer matches the typed email. Please select the mailbox again.", "อีเมลที่เลือกไม่ตรงกับที่กรอก กรุณาเลือกอีเมลอีกครั้ง", "選択したメールボックスと入力したアドレスが一致しません。選択し直してください。", "所選信箱與輸入的電子郵件不符，請重新選擇。", "所选邮箱与输入的电子邮箱不符，请重新选择。"));
      return;
    }

    if (!department) {
      setBookingError(uiText(language, 'Please select a department.', 'กรุณาเลือกแผนกผู้ใช้สิทธิ์', "部署を選択してください。", "請選擇部門。", "请选择部门。"));
      return;
    }

    if (!deskNumber.trim()) {
      setBookingError(t.deskNumberRequired);
      return;
    }

    if (!/^\d{4}$/.test(deskNumber.trim())) {
      setBookingError(t.deskNumberFourDigits);
      return;
    }

    setBookingError(null);

    setIsSubmitting(true);
    let verifiedEmailUser: YageoMailboxUser;
    try {
      verifiedEmailUser = await validateExactYageoMailbox(normalizedEmail);
      setSelectedEmailUser(verifiedEmailUser);
    } catch (err: any) {
      setBookingError(err.message || uiText(language, "Error validating email", "ไม่สามารถตรวจสอบอีเมลได้", "メールアドレスを確認できませんでした。", "無法驗證電子郵件。", "无法验证电子邮箱。"));
      setIsSubmitting(false);
      return;
    }
    setIsSubmitting(false);

    const emailCard = (
      <div className="mt-3 flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 shadow-sm text-left">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#111827] text-sm font-black text-white shadow-sm">
          {getMailboxInitials(verifiedEmailUser)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-slate-900">
            {verifiedEmailUser.displayName || getMailboxEmail(verifiedEmailUser)}
          </div>
          <div className="truncate text-xs font-medium text-slate-500 mt-0.5">
            {getMailboxEmail(verifiedEmailUser)}
          </div>
          {getMailboxRoleLine(verifiedEmailUser) && (
            <div className="truncate text-xs font-bold tracking-wide text-indigo-600 mt-1">
              {getMailboxRoleLine(verifiedEmailUser)}
            </div>
          )}
        </div>
      </div>
    );

    setEmailConfirmModal({
      isOpen: true,
      timelineSelection: timelineRoom ? timelineSelection ?? undefined : undefined,
      title: isPortable
        ? uiText(language, 'Confirm your email address', 'ยืนยันที่อยู่อีเมลของคุณ', 'メールアドレスを確認', '確認您的電子郵件地址', '确认您的电子邮箱地址')
        : uiText(language, 'Verify Booker Email', 'ยืนยันอีเมลของคุณ', "予約者のメールアドレスを確認", "驗證預約人電子郵件", "验证预订人电子邮箱"),
      message: (
        <div className="space-y-4">
          <p className="text-sm text-slate-500 font-medium leading-relaxed">
            {isPortable
              ? uiText(language, 'Confirm that this is your email address for booking reminders.', 'โปรดยืนยันว่าที่อยู่อีเมลนี้เป็นของคุณเพื่อรับอีเมลเตือนการจอง', '予約のリマインダーを受け取るご自身のメールアドレスかご確認ください。', '請確認這是您用來接收預約提醒的電子郵件地址。', '请确认这是您用于接收预订提醒的电子邮箱地址。')
              : uiText(language, 'Please confirm if this is your email address (If it is not your email, you will not receive the verification link.)', 'กรุณายืนยันว่านี่คืออีเมลของคุณจริงหรือไม่ (หากไม่ใช่อีเมลของคุณ คุณจะไม่ได้รับอีเมลยืนยันการใช้ห้อง)', "ご自身のメールアドレスかご確認ください。別のアドレスでは確認リンクを受け取れません。", "請確認這是您本人的電子郵件。如果不是，您將無法收到驗證連結。", "请确认这是您本人的电子邮箱。如果不是，您将无法收到验证链接。")}
          </p>
          {emailCard}
        </div>
      ),
      onConfirm: () => {
        dismissEmailConfirmation();
        void executeSubmitBooking(normalizedEmail);
      }
    });
  };

  const handleReleaseAllBookings = async () => {
    if (!onConfirmBooking || !selectedRoom) return;
    if (window.confirm(uiText(language, `Are you sure you want to release all bookings for today?`, `คุณต้องการยกเลิกการจองทั้งหมดของวันนี้ใช่หรือไม่?`, "本日の予約をすべて解除しますか？", "確定要取消今天的所有預約嗎？", "确定要取消今天的所有预订吗？"))) {
      setIsSubmitting(true);
      try {
        await onConfirmBooking(selectedRoom, {
          title: '',
          organizer: '',
          department: '',
          employeeId: '',
          date: dateStr,
          selectedHours: []
        });
        setSelectedHours([]);
        setBookingError(null);
      } catch (err: any) {
        setBookingError(err.message || uiText(language, "Error releasing bookings", "ไม่สามารถคืนเวลาจองได้", "予約を解除できませんでした。", "無法釋出預約時段。", "无法释放预订时段。"));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const sortedRooms = useMemo(() => {
    return [...rooms].sort((a, b) => a.name.localeCompare(b.name, 'th'));
  }, [rooms]);

  const renderBookingForm = (isTimelineBooking: boolean) => {
    const floatingFieldClass = isTimelineBooking ? 'timeline-floating-field' : undefined;
    const fieldId = (field: string) => isTimelineBooking ? 'timeline-booking-' + field : undefined;
    const renderFieldLabel = (field: string, label: string) => (
      <label
        id={isTimelineBooking ? `${fieldId(field)}-label` : undefined}
        htmlFor={fieldId(field)}
        className={isTimelineBooking ? 'timeline-floating-label' : 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1'}
      >
        {label}
        {' '}<span aria-hidden={isTimelineBooking || undefined} className="shrink-0 text-rose-500">*</span>
      </label>
    );

    return <form
      id={isTimelineBooking ? 'timeline-booking-form' : undefined}
      onSubmit={handleInlineSubmit}
      noValidate
      className={isTimelineBooking ? 'flex flex-col gap-3 px-4 py-3' : 'flex flex-col space-y-4 p-6'}
    >
      {/* Selected Time Info */}
      {!isTimelineBooking && (
        <div className="order-1 p-3 bg-orange-50 border border-orange-200 rounded-xl flex items-start text-orange-900">
          <Clock className="w-4.5 h-4.5 text-orange-500 mr-2 flex-shrink-0 mt-0.5" />
          <div>
            <div className="text-[10px] font-bold text-orange-700 uppercase tracking-wider mb-0.5">
              {uiText(language, 'Date & Selected Times', 'วันและเวลาที่จอง', "予約日と時間帯", "日期與所選時段", "日期和所选时段")}
            </div>
            <div className="text-sm font-bold text-orange-950">
              {formatDate(selectedDateObj, language, { weekday: 'short', month: 'short', day: 'numeric' })} {getSelectedRangesStr(bookingHours)}
            </div>
          </div>
        </div>
      )}

      {/* Form Fields */}
      <div className={isTimelineBooking ? 'order-3 timeline-floating-field' : 'order-3'}>
        {renderFieldLabel('purpose', t.meetingTitle)}
        <input
          id={fieldId('purpose')}
          type="text"
          required
          value={title}
          data-filled={isTimelineBooking ? title !== '' : undefined}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={isTimelineBooking ? undefined : uiText(language, 'Meeting', 'ประชุม', "会議", "會議", "会议")}
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 font-medium text-slate-800"
        />
      </div>

      <div className="order-4 grid grid-cols-2 gap-3">
        <div className={floatingFieldClass}>
          {renderFieldLabel('organizer', t.organizerName)}
          <input
            id={fieldId('organizer')}
            type="text"
            required
            value={organizer}
            data-filled={isTimelineBooking ? organizer !== '' : undefined}
            onChange={(e) => setOrganizer(e.target.value)}
            placeholder={isTimelineBooking ? undefined : uiText(language, 'Name', 'Name', "氏名", "姓名", "姓名")}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 font-medium text-slate-800"
          />
        </div>
        <div className={isTimelineBooking ? 'timeline-floating-field timeline-department-field' : undefined}>
          {renderFieldLabel('department', t.department)}
          {isTimelineBooking ? (
            <BookingDepartmentDropdown
              id="timeline-booking-department"
              value={department}
              options={getDepartmentSelectOptions(DEPARTMENTS)}
              onChange={value => {
                setDepartment(value);
                setIsDepartmentManuallySelected(true);
              }}
            />
          ) : (
            <select
              required
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                setIsDepartmentManuallySelected(true);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 font-semibold text-slate-800"
            >
              <option value="">-- {t.selectDept} --</option>
              {getDepartmentSelectOptions(DEPARTMENTS).map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="order-5 grid grid-cols-2 gap-3">
        <div className={floatingFieldClass}>
          {renderFieldLabel('employee-id', uiText(language, 'Employee ID (7 digits)', 'รหัสพนักงาน (ตัวเลข 7 หลัก)', "社員番号（7桁）", "員工編號（7 位）", "员工编号（7 位）"))}
          <input
            id={fieldId('employee-id')}
            type="text"
            required
            maxLength={7}
            value={employeeId}
            data-filled={isTimelineBooking ? employeeId !== '' : undefined}
            onChange={(e) => setEmployeeId(e.target.value.replace(/\D/g, ''))}
            placeholder={isTimelineBooking ? undefined : '#######'}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 font-medium text-slate-800"
          />
        </div>
        <div className={floatingFieldClass}>
          {renderFieldLabel('desk-number', t.deskNumber)}
          <input
            id={fieldId('desk-number')}
            type="text"
            required
            maxLength={4}
            value={deskNumber}
            data-filled={isTimelineBooking ? deskNumber !== '' : undefined}
            onChange={(e) => setDeskNumber(e.target.value.replace(/\D/g, ''))}
            placeholder={isTimelineBooking ? undefined : '####'}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 font-medium text-slate-800"
          />
        </div>
      </div>

      <div className={isTimelineBooking ? 'relative order-2 timeline-floating-field' : 'relative order-2'}>
        {renderFieldLabel('email', uiText(language, 'YAGEO Email', 'อีเมล YAGEO', "YAGEOメールアドレス", "YAGEO 電子郵件", "YAGEO 电子邮箱"))}
        <input
          id={fieldId('email')}
          type="text"
          inputMode="email"
          required
          autoFocus={!isTimelineBooking}
          value={email}
          data-filled={isTimelineBooking ? email !== '' : undefined}
          onChange={(e) => {
            if (selectedEmailUser || email === rememberedBookingInfo?.email) {
              setOrganizer('');
              setEmployeeId('');
              setDeskNumber('');
            }
            setSelectedEmailUser(null);
            setDepartment('');
            setIsDepartmentManuallySelected(false);
            setEmail(e.target.value);
            setIsEmailSuggestionsOpen(e.target.value.trim().length >= 1);
          }}
          onFocus={() => setIsEmailSuggestionsOpen(!selectedEmailUser && email !== rememberedBookingInfo?.email && email.trim().length >= 1)}
          onBlur={() => window.setTimeout(() => setIsEmailSuggestionsOpen(false), 150)}
          placeholder={isTimelineBooking ? undefined : '@yageo.com'}
          role="combobox"
          aria-expanded={isEmailSuggestionsOpen}
          aria-controls="yageo-email-suggestions"
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 font-medium text-slate-800"
        />
        {selectedEmailUser && (
          <div className="mt-2 flex items-center gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/80 p-3 shadow-sm">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-sky-500 text-sm font-black text-white shadow-sm">
              {getMailboxInitials(selectedEmailUser)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-slate-950">
                {selectedEmailUser.displayName || getMailboxEmail(selectedEmailUser)}
              </div>
              <div className="truncate text-xs font-semibold text-slate-600">
                {getMailboxEmail(selectedEmailUser)}
              </div>
              {getMailboxRoleLine(selectedEmailUser) && (
                <div className="truncate text-xs font-bold tracking-wide text-indigo-900">
                  {getMailboxRoleLine(selectedEmailUser)}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedEmailUser(null);
                setEmail('');
                setEmailSuggestions([]);
                setIsEmailSuggestionsOpen(false);
              }}
              className="flex-shrink-0 rounded-full border border-rose-200 bg-white px-4 py-2 text-xs font-black text-rose-600 shadow-sm transition-colors hover:bg-rose-50"
            >
              {uiText(language, "Remove", "ลบ", "削除", "移除", "移除")}
            </button>
          </div>
        )}
        {isEmailSuggestionsOpen && (
          <div
            id="yageo-email-suggestions"
            role="listbox"
            className={`absolute top-full z-[80] mt-2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl ${isTimelineBooking
              ? 'inset-x-0 max-h-56'
              : 'left-1/2 right-auto max-h-[min(62vh,32rem)] w-[min(42rem,calc(100vw-3rem))] -translate-x-1/2'
            }`}
          >
            {isEmailLookupLoading ? (
              <div className="px-3 py-3 text-xs font-semibold text-slate-500">{uiText(language, "Searching YAGEO mailboxes...", "กำลังค้นหาอีเมล YAGEO...", "YAGEOのメールアドレスを検索中…", "正在搜尋 YAGEO 信箱…", "正在搜索 YAGEO 邮箱…")}</div>
            ) : emailSuggestions.length > 0 ? (
              emailSuggestions.map(user => {
                const mailboxEmail = getMailboxEmail(user);
                if (!mailboxEmail) return null;

                return (
                  <button
                    key={mailboxEmail}
                    type="button"
                    role="option"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelectEmailSuggestion(user);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none"
                  >
                    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-black text-white">
                      {getMailboxInitials(user)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black text-slate-950">
                        {user.displayName || mailboxEmail}
                      </span>
                      <span className="block truncate text-xs font-semibold text-slate-600">
                        {mailboxEmail}
                      </span>
                      {getMailboxRoleLine(user) && (
                        <span className="block truncate text-[11px] font-bold tracking-wide text-indigo-800">
                          {getMailboxRoleLine(user)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-3 text-xs font-semibold text-slate-500">{uiText(language, "No matching YAGEO mailbox found.", "ไม่พบอีเมล YAGEO ที่ตรงกัน", "一致するYAGEOのメールアドレスが見つかりません。", "找不到相符的 YAGEO 信箱。", "未找到匹配的 YAGEO 邮箱。")}</div>
            )}
          </div>
        )}
      </div>

      <div className="order-6 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs">
        <label className="inline-flex items-center gap-2 font-medium text-slate-700">
          <input
            type="checkbox"
            checked={rememberBookingInfo}
            disabled={isSubmitting}
            onChange={(event) => {
              const checked = event.target.checked;
              if (!checked) clearBookingInfo();
              setRememberBookingInfo(checked);
            }}
            className="h-4 w-4 shrink-0 accent-brand-500 focus-visible:outline-brand-500"
          />
          {t.rememberBookingInfo}
        </label>
        {rememberedBookingInfo && (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={forgetBookingInfo}
            className="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-600 disabled:opacity-50"
          >
            {t.clearRememberedBookingInfo}
          </button>
        )}
      </div>

      {/* Error feedback */}
      {bookingError && (
        <div className="order-6 p-3 bg-rose-50 border border-rose-250 rounded-lg flex items-start text-xs text-rose-700 font-bold">
          <AlertCircle className="w-4 h-4 mr-2.5 flex-shrink-0 text-rose-600 mt-0.5" />
          <span>{bookingError}</span>
        </div>
      )}

      {/* Actions */}
      {!isTimelineBooking && (
        <div className="order-7 flex space-x-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setIsDetailsModalOpen(false)}
            className="flex-1 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 font-semibold text-sm transition-colors"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold text-sm shadow transition-colors flex items-center justify-center space-x-1.5 disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent"></span>
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>{uiText(language, 'Confirm Booking', 'ยืนยันการจอง', "予約を確定", "確認預約", "确认预订")}</span>
          </button>
        </div>
      )}
    </form>;
  };

  const currentTimeIndicator = (
    <div className="flex shrink-0 select-none items-center space-x-1.5 whitespace-nowrap rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 shadow-xs">
      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
      <span>
        {uiText(language, 'Current Time:', 'เวลาปัจจุบัน:', "現在時刻：", "目前時間：", "当前时间：")} <span className="font-mono font-extrabold text-slate-800 text-xs tracking-wider">{new Date(dashboardNow).toLocaleTimeString(localeOf(language), { hour12: false, ...(isPortable && { timeZone: 'Asia/Bangkok' }) })}</span> {language === 'th' ? 'น.' : ''}
      </span>
    </div>
  );

  return (
    <div className={`space-y-6 animate-in fade-in duration-300 ${isAdaptiveTimeline ? 'dashboard-timeline-layout' : ''}`}>
      {selectedRoomId !== 'ALL' && (
        <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              id="back-to-all-rooms"
              onClick={() => setSelectedRoomId('ALL')}
              className="mr-2 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 hover:text-brand-600 rounded-lg shadow-sm active:scale-[0.98] transition-all flex items-center text-xs font-bold"
            >
              <ChevronLeft className="w-4 h-4 mr-1 text-slate-500" />
              <span>{uiText(language, 'Back to All Rooms', 'ย้อนกลับดูทุกห้อง', "会議室一覧に戻る", "返回所有會議室", "返回所有会议室")}</span>
            </button>
            <div>
              <select
                id="quick-room-switch"
                value={selectedRoomId}
                onChange={(e) => setSelectedRoomId(e.target.value)}
                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg text-xs font-bold text-brand-700 focus:outline-none focus:ring-1 focus:ring-brand-500 cursor-pointer transition-all"
              >
                {rooms.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <p className="text-slate-500 text-sm font-semibold">
                {t.detailedTimelineFor} {selectedRoom?.name || ''}.
              </p>
            </div>
          </div>
          {currentTimeIndicator}
        </div>
      )}

      {/* VIEW: ALL ROOMS MATRIX & EXTENSIONS */}
      {selectedRoomId === 'ALL' && (
        <div className={isAdaptiveTimeline ? 'dashboard-timeline-view space-y-4 lg:space-y-0' : 'space-y-4'}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-corporate-line pb-2 lg:pb-1">
            <div className="flex w-full space-x-1.5 rounded-xl border border-corporate-line bg-corporate-header p-1 sm:w-auto">
              <button
                type="button"
                onClick={() => setDashboardActiveView('status')}
                data-booking-focus-fallback={isPortable && dashboardActiveView === 'status' ? '' : undefined}
                disabled={!!timelineRoom && isSubmitting}
                className={`flex-1 sm:flex-initial px-3 py-2 sm:px-4 lg:py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center space-x-2 transition-all duration-200 active:scale-95 border ${dashboardActiveView === 'status'
                  ? 'border-brand-600 bg-brand-600 font-bold text-white shadow-sm'
                  : 'border-transparent text-corporate-muted hover:bg-white hover:text-corporate-ink'
                  }`}
              >
                <LayoutGrid className="w-4 h-4" />
                <span>{t.statusCards}</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardActiveView('timeline')}
                data-booking-focus-fallback={isPortable && dashboardActiveView === 'timeline' ? '' : undefined}
                className={`flex-1 sm:flex-initial px-3 py-2 sm:px-4 lg:py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center space-x-2 transition-all duration-200 active:scale-95 border ${dashboardActiveView === 'timeline'
                  ? 'border-brand-600 bg-brand-600 font-bold text-white shadow-sm'
                  : 'border-transparent text-corporate-muted hover:bg-white hover:text-corporate-ink'
                  }`}
              >
                <Clock className="w-4 h-4" />
                <span>{t.timelineGrid}</span>
              </button>
            </div>

            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
              {currentTimeIndicator}
              <div className="relative flex select-none items-center gap-2 rounded-xl border border-corporate-input bg-white px-3 py-1.5 shadow-sm">
                <span className="text-xs font-bold text-corporate-muted whitespace-nowrap shrink-0">
                  {uiText(language, 'Booking Date:', 'วันที่ต้องการจอง:', "予約日：", "預約日期：", "预订日期：")}
                </span>
                <div className="relative">
                  {/* Toggle Button */}
                  <button
                    type="button"
                    id="booking-date-btn"
                    disabled={!!timelineRoom && isSubmitting}
                    onClick={() => setIsCalendarOpen(!isCalendarOpen)}
                    className="flex items-center gap-2 pl-3 pr-3 py-1.5 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded-lg text-xs font-bold text-brand-700 transition-all cursor-pointer shadow-2xs"
                  >
                    <Calendar className="w-3.5 h-3.5 text-brand-600" />
                    <span>
                      {formatDate(selectedDateObj, language)}
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-brand-500 transition-transform duration-200 ${isCalendarOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {/* Backdrop to close calendar when clicking outside */}
                  {isCalendarOpen && (
                    <div
                      className="fixed inset-0 z-40 cursor-default"
                      onClick={() => setIsCalendarOpen(false)}
                    />
                  )}

                  {/* Custom Calendar Dropdown */}
                  {isCalendarOpen && (
                    <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-xl shadow-xl border border-slate-200 p-4 z-50 animate-in fade-in zoom-in-95 duration-150">
                      {/* Calendar Header */}
                      <div className="flex items-center justify-between mb-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (calendarMonth === 0) {
                              setCalendarMonth(11);
                              setCalendarYear(y => y - 1);
                            } else {
                              setCalendarMonth(m => m - 1);
                            }
                          }}
                          className="p-1 hover:bg-slate-100 rounded-lg text-slate-650 transition-colors"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="text-sm font-extrabold text-slate-800">
                          {language === 'th'
                            ? `${['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'][calendarMonth]} ${calendarYear + 543}`
                            : new Intl.DateTimeFormat(localeOf(language), { month: 'long', year: 'numeric' }).format(new Date(calendarYear, calendarMonth))
                          }
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (calendarMonth === 11) {
                              setCalendarMonth(0);
                              setCalendarYear(y => y + 1);
                            } else {
                              setCalendarMonth(m => m + 1);
                            }
                          }}
                          className="p-1 hover:bg-slate-100 rounded-lg text-slate-650 transition-colors"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Weekdays Grid */}
                      <div className="grid grid-cols-7 gap-1 text-center mb-1 text-[11px] font-bold text-slate-400">
                        {(language === 'th' ? ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'] : language === 'en' ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] : Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(language, { weekday: 'short' }).format(new Date(2024, 0, 7 + day)))).map((day, idx) => (
                          <div key={idx} className="py-1">
                            {day}
                          </div>
                        ))}
                      </div>

                      {/* Days Grid */}
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {calendarDays.map((day, idx) => {
                          if (!day) {
                            return <div key={`empty-${idx}`} />;
                          }

                          const isSelected =
                            day.getDate() === selectedDateObj.getDate() &&
                            day.getMonth() === selectedDateObj.getMonth() &&
                            day.getFullYear() === selectedDateObj.getFullYear();

                          const today = new Date();
                          const isTodayDay =
                            day.getDate() === today.getDate() &&
                            day.getMonth() === today.getMonth() &&
                            day.getFullYear() === today.getFullYear();

                          return (
                            <button
                              key={`${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const y = day.getFullYear();
                                const m = String(day.getMonth() + 1).padStart(2, '0');
                                const d = String(day.getDate()).padStart(2, '0');
                                setDateStr(`${y}-${m}-${d}`);
                                setIsCalendarOpen(false);
                              }}
                              className={`py-1 text-xs font-semibold rounded-lg transition-all active:scale-95 ${isSelected
                                ? 'bg-brand-600 text-white font-bold animate-in fade-in duration-100'
                                : isTodayDay
                                  ? 'bg-slate-100 text-brand-600 font-bold border border-brand-200'
                                  : 'hover:bg-slate-100 text-slate-700'
                                }`}
                            >
                              {day.getDate()}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {isPortable && !!portableAvailability.failed?.size && (
            <button type="button" onClick={portableAvailability.refresh} className="text-xs font-semibold text-amber-800 underline">
              {uiText(language, 'Retry availability', 'ลองโหลดเวลาว่างอีกครั้ง', '空き状況を再取得', '重新載入空檔', '重新加载空闲时段')}
            </button>
          )}

          {/* Subview 1: Status Cards */}
          {dashboardActiveView === 'status' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
              {sortedRooms.map(room => {
                const portableSchedule = roomTimeline.get(room.id);
                const roomStats = getRoomStateAtDateStr(
                  room, getAllBookingsForDate, isToday, portableSchedule ? new Date(portableSchedule.now) : liveTime,
                );
                const availability = isPortable ? (portableSchedule?.sample
                  ? getPortableStatusAvailability(portableSchedule.sample.data, portableSchedule.now)
                  : null)
                  : getRoomAvailability(
                  selectedDateObj,
                  liveTime,
                  bookings.filter(booking => booking.roomId === room.id),
                  hour => getMaintenanceAt(room, dateStr, hour).closed,
                );
                const availabilityLabel = availability
                  ? (availability.kind === 'availableUntil' ? t.statusAvailableUntil : t.statusNextAvailable)
                    .replace('{time}', isPortable ? formatPortableClock(+availability.time, language) : formatTimeString(availability.time.toTimeString().slice(0, 5), language))
                  : isPortable && !portableSchedule?.sample
                    ? (portableAvailability.failed?.has(room.id)
                      ? uiText(language, 'Availability unavailable', 'ไม่สามารถโหลดเวลาว่าง', '空き状況を取得できません', '無法取得空檔', '无法获取空闲时段')
                      : uiText(language, 'Loading availability…', 'กำลังโหลดเวลาว่าง…', '空き状況を読み込み中…', '正在載入空檔…', '正在加载空闲时段…'))
                    : t.statusNoAvailability;

                const isClosedAllDayCheck = isRoomClosedAllDay(room, dateStr, liveTime);
                const isClosedAllDay = isClosedAllDayCheck.closed;

                const closureCheckDay = getMaintenanceAt(room, dateStr);
                const hasDisabledPeriod = isClosedAllDay || closureCheckDay.closed;

                const currentClosureCheck = getMaintenanceAt(room, dateStr, liveTime.getHours());
                const isClosedBadge = isToday && (isClosedAllDay || currentClosureCheck.closed);
                const currentClosureReason = isClosedAllDay ? isClosedAllDayCheck.reason : closureCheckDay.reason;

                const maintStartTime = new Date(selectedDateObj);
                maintStartTime.setHours(room.closureStartTime !== undefined ? room.closureStartTime : BOOKING_START_HOUR, 0, 0, 0);
                const maintEndTime = new Date(selectedDateObj);
                maintEndTime.setHours(room.closureEndTime !== undefined ? room.closureEndTime : BOOKING_END_HOUR, 0, 0, 0);

                const sortedItineraryItems = [
                  ...roomStats.todaysBookings.map(b => ({ type: 'booking' as const, data: b, time: b.startTime.getTime() })),
                  ...(hasDisabledPeriod ? [{
                    type: 'maintenance' as const,
                    title: getDisabledReasonText(currentClosureReason || room.closureReason),
                    startTime: maintStartTime,
                    endTime: maintEndTime,
                    startHour: room.closureStartTime,
                    endHour: room.closureEndTime,
                    time: maintStartTime.getTime()
                  }] : [])
                ].sort((a, b) => a.time - b.time);

                return (
                  <div
                    key={room.id}
                    onClick={() => openRoomTimeline(room.id)}
                    className="group/room-card bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden hover:shadow-xl transition-all duration-300 flex flex-col min-h-[460px] h-auto text-slate-800 cursor-pointer hover:border-brand-300 hover:scale-[1.015] relative"
                  >
                    <div
                      className="relative h-32 overflow-hidden flex-shrink-0 z-0"
                    >
                      {room.imageUrl ? (
                        <>
                          <img
                            src={room.imageUrl}
                            alt={room.name}
                            className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 hover:scale-105 -z-20"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent -z-10"></div>
                        </>
                      ) : (
                        <div className="absolute inset-0 bg-gradient-to-r from-brand-500 to-brand-600 -z-10"></div>
                      )}

                      <div className="absolute top-3 left-3 flex items-center space-x-1.5 bg-black/40 backdrop-blur-md px-2 py-1 rounded text-[10px] text-white font-bold">
                        <Users className="w-3 h-3 text-white" />
                        <span>{room.capacity} {t.ppl}</span>
                      </div>

                      {isClosedBadge ? (
                        <div className="absolute top-3 right-3 bg-slate-500 text-white font-bold text-[9px] px-2 py-0.5 rounded-full shadow-md flex items-center z-10">
                          <span className="w-1.5 h-1.5 rounded-full bg-white mr-1"></span>
                          <span>{temporarilyDisabledLabel}</span>
                        </div>
                      ) : (
                        <div className={`absolute top-3 right-3 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider shadow-sm text-white ${!roomStats.isOccupied
                          ? 'bg-emerald-500'
                          : roomStats.isPending
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                          }`}>
                          {!roomStats.isOccupied
                            ? t.availableNow
                            : roomStats.isPending
                              ? t.pending
                              : t.occupiedNow}
                        </div>
                      )}

                      <div className="absolute bottom-3 left-3 right-3 text-white">
                        <h3 className="font-bold text-base leading-tight truncate">{room.name}</h3>
                        <p className="text-[10px] text-white/80 font-medium">{getRoomTypeLabel(room.type)}</p>
                      </div>
                    </div>

                    {/* Amenities & Dynamic Details */}
                    <div className="p-3.5 flex-1 flex flex-col justify-between overflow-hidden">
                      <div>
                        {/* Key-Value details */}
                        {room.amenities && room.amenities.length > 0 && (
                          <div className="flex flex-wrap gap-1 mb-3.5">
                            {translateAmenities(room.amenities, language).slice(0, 3).map((amenity, index) => (
                              <span
                                key={index}
                                className="bg-slate-50 border border-slate-100 px-2 py-0.5 rounded text-[10px] text-slate-500 font-bold"
                              >
                                {amenity}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mb-3 inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-100 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700">
                          <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                          <span>{availabilityLabel}</span>
                        </div>

                        {/* Daily Itinerary / Scrollable Timeline */}
                        <div className="space-y-2 relative">
                          <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                            <span>{t.scheduleToday}</span>
                            {sortedItineraryItems.length > 2 && (
                              <span className="text-[9px] font-bold text-brand-700 bg-brand-50 border border-brand-200/60 px-1.5 py-0.2 rounded-full transition-colors group-hover/room-card:bg-brand-600 group-hover/room-card:text-white group-hover/room-card:border-brand-600">
                                {sortedItineraryItems.length} {uiText(language, 'bookings', 'รายการ', "件の予約", "筆預約", "条预订")}
                              </span>
                            )}
                          </div>

                          {sortedItineraryItems.length === 0 ? (
                            <div className="py-4 text-center text-[11px] text-slate-400 italic font-medium">
                              {t.noBookingsToday}
                            </div>
                          ) : (
                            <div className="relative">
                              <div className={`space-y-1.5 transition-all duration-300 ease-out ${
                                sortedItineraryItems.length > 2
                                  ? 'max-h-[140px] group-hover/room-card:max-h-[520px] overflow-y-auto pr-1'
                                  : 'max-h-none'
                              }`}>
                                {sortedItineraryItems.map(item => {
                                  if (item.type === 'maintenance') {
                                    return (
                                      <div key="maint" className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-start">
                                        <div className="flex justify-between items-start mb-0.5">
                                          <div className="font-bold text-slate-700 text-[11px] truncate flex items-center">
                                            <span className="w-1.5 h-1.5 rounded-full bg-slate-500 mr-1.5"></span>
                                            {temporarilyDisabledLabel}
                                          </div>
                                          <span className="text-[9px] font-mono text-slate-500 font-bold whitespace-nowrap">
                                            {getDisabledTimePeriod(item.startHour, item.endHour)}
                                          </span>
                                        </div>
                                        <div className="text-[10px] text-slate-600 font-semibold italic truncate" title={item.title}>
                                          {item.title}
                                        </div>
                                      </div>
                                    );
                                  }
                                  return renderBookingCard(item.data, { showTime: true });
                                })}
                              </div>
                              {sortedItineraryItems.length > 2 && (
                                <div className="pt-1.5 text-center group-hover/room-card:hidden transition-all duration-200">
                                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-brand-600 bg-brand-50/90 border border-brand-200/60 px-2 py-0.5 rounded-full shadow-2xs animate-pulse">
                                    <span>+{sortedItineraryItems.length - 2} {uiText(language, 'more (hover to view)', 'รายการ (วางเมาส์เพื่อดู)', "件（カーソルを合わせて表示）", "筆（懸停查看）", "条（悬停查看）")}</span>
                                    <span className="text-[9px]">▾</span>
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Booking Action Footer */}
                      <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center flex-shrink-0 mt-3.5 -mx-3.5 -mb-3.5">
                        <button
                          type="button"
                          disabled={isClosedAllDay}
                          onClick={(e) => {
                            e.stopPropagation();
                            openRoomTimeline(room.id);
                          }}
                          className={`flex-1 py-1.5 font-bold text-[11px] rounded-lg flex items-center justify-center space-x-1 transition-all ${isClosedAllDay
                            ? 'bg-slate-150 border border-slate-200 text-slate-400 cursor-not-allowed'
                            : 'bg-brand-600 hover:bg-brand-700 text-white shadow-sm hover:shadow active:scale-[0.98]'
                            }`}
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>{t.bookRoom}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Subview 2: Timeline Grid Heatmap */}
          {dashboardActiveView === 'timeline' && (
            <div className={`timeline-workspace flex min-w-0 flex-col lg:flex-row ${isPortable ? 'timeline-workspace-portable' : ''}`}>
              <div
                ref={timelineGridScrollRef}
                className="timeline-grid-scroll min-w-0 w-full lg:flex-1 overflow-x-auto bg-white rounded-xl shadow-sm border border-corporate-line"
                onPointerMove={timelineDrag.moveDrag}
                onPointerUp={timelineDrag.finishDrag}
                onPointerCancel={timelineDrag.cancelPointerDrag}
                onLostPointerCapture={timelineDrag.cancelPointerDrag}
                onClickCapture={timelineDrag.handleClickCapture}
              >
                <table className="text-sm border-collapse timeline-grid-table" style={{ '--timeline-hours': hours.length } as React.CSSProperties}>
                  <thead className="timeline-grid-heading">
                    <tr className="bg-corporate-header border-b border-corporate-line">
                      <th scope="col" className="timeline-grid-room px-2 py-2.5 text-left text-xs font-bold text-corporate-ink sticky left-0 bg-corporate-header z-10 border-r border-corporate-line sm:px-3 lg:py-2">{t.room}</th>
                      {hours.map(h => {
                        const startStr = `${h.toString().padStart(2, '0')}:00`;
                        const endStr = `${(h + 1).toString().padStart(2, '0')}:00`;
                        return (
                          <th scope="col" key={h} data-timeline-hour={h} className="timeline-grid-slot whitespace-nowrap border-r border-corporate-line px-2 py-2.5 text-center text-xs font-bold tabular-nums text-corporate-ink last:border-r-0 lg:py-2">
                            {formatTimeRange(startStr, endStr, language)}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-corporate-line">
                    {sortedRooms.map(room => {
                      const isFocusedRoom = room.id === focusedTimelineRoomId;
                      const portableSchedule = roomTimeline.get(room.id);
                      const gridStart = bangkokHour(dateStr, hours[0]);
                      const gridEnd = bangkokHour(dateStr, hours[hours.length - 1] + 1);
                      const portableBookings = isPortable ? bookings.filter(booking => booking.roomId === room.id &&
                        booking.status !== BookingStatus.REJECTED && booking.status !== BookingStatus.NO_SHOW)
                        .map(booking => ({
                          booking,
                          start: Math.max(gridStart, +booking.startTime),
                          end: Math.min(gridEnd, +booking.endTime, booking.actualEndTime ? +booking.actualEndTime : Infinity),
                          ended: Boolean(booking.actualEndTime),
                        })).filter(interval => interval.start < interval.end)
                        .sort((left, right) => left.start - right.start) : [];
                      const row1Cells = isPortable ? [] : hours.map(hour => {
                        const { status, booking, isPast, closureCheck } = getTimelineSlot(room, hour);
                        const isClosedHour = closureCheck.closed;

                        return {
                          hour,
                          status,
                          booking,
                          isPast,
                          isClosedHour,
                          closureCheck
                        };
                      });

                      return (
                        <React.Fragment key={room.id}>
                          {/* ROW: Room Schedule */}
                          <tr data-room-id={room.id} aria-current={isFocusedRoom || undefined} className={isFocusedRoom ? 'bg-brand-50' : 'hover:bg-corporate-canvas'}>
                            {/* Room details cell */}
                            <td className={`sticky left-0 z-10 border-r border-corporate-line shadow-sm ${isFocusedRoom ? 'bg-brand-50' : 'bg-white'}`}>
                              <div className="timeline-room-photo absolute inset-0.5 overflow-hidden rounded-lg bg-gradient-to-r from-brand-500 to-brand-600">
                                {room.imageUrl && (
                                  <img src={room.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                                )}
                                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent" />
                                {isFocusedRoom && <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-inset ring-brand-500" />}
                                <div className="absolute inset-x-2 bottom-2 text-white sm:inset-x-3 sm:bottom-3">
                                  <div className="truncate text-sm font-bold leading-tight" title={room.name}>{room.name}</div>
                                  <div className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-white/90">
                                    <Users aria-hidden="true" className="h-3 w-3 shrink-0" />
                                    <span>{room.capacity} {t.ppl}</span>
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Hour Cells for Room */}
                            {isPortable ? hours.map(hour => {
                              const start = bangkokHour(dateStr, hour);
                              const end = start + HOUR_MS;
                              const now = portableSchedule?.now ?? +liveTime;
                              const occupied = portableBookings.filter(interval => interval.start < end && interval.end > start);
                              const cardBookings = occupied.filter(interval => interval.start >= start);
                              const fragments = portableSchedule?.fragments.filter(fragment => fragment.hour === hour) ?? [];
                              const selected = dragPreview?.roomId === room.id
                                ? resolveFragments(room.id, dragPreview.hours)
                                : !dragPreview && timelineRoom?.id === room.id ? timelineSelection?.fragments ?? [] : [];
                              return <React.Fragment key={hour}><PortableTimelineCell
                                roomName={room.name} slot={{ start, end }} language={language} disabled={isSubmitting}
                                fragments={fragments}
                                segments={getHourSegments({ start, end }, portableSchedule?.free ?? [], occupied, now)}
                                selected={selected}
                                occupied={occupied.length > 0}
                                cards={cardBookings.map(interval => {
                                  const firstHour = Math.floor((interval.start - gridStart) / HOUR_MS) + hours[0];
                                  const lastHour = Math.ceil((interval.end - gridStart) / HOUR_MS) + hours[0] - 1;
                                  const hasFreeLane = portableSchedule?.fragments.some(fragment =>
                                    fragment.hour >= firstHour && fragment.hour <= lastHour && needsPortableFragmentLane(fragment)) ?? false;
                                  return {
                                    id: interval.booking.id,
                                    interval,
                                    hasFreeLane,
                                    content: renderBookingCard(interval.booking, {
                                      condensed: occupied.length > 1 || fragments.length > 0,
                                      portableTimeline: true,
                                    }),
                                  };
                                })}
                                onPointerDown={(event, fragment) => timelineDrag.beginDrag(event, room.id, fragment.end)}
                                onToggle={(fragment, button, pressed) => {
                                  togglePortableSlot(room.id, fragment);
                                  timelineDrag.scrollToClickedSlot(pressed && portableSelectionIssue?.kind !== 'stale' ? null : button);
                                }}
                              /></React.Fragment>;
                            }) : (() => {
                              const renderedCells: React.ReactNode[] = [];

                              for (let index = 0; index < row1Cells.length;) {
                                const cell = row1Cells[index];
                                const { hour, status, booking, isPast, isClosedHour, closureCheck } = cell;

                                if (status === 'occupied' && booking) {
                                  let colSpan = 1;
                                  while (
                                    index + colSpan < row1Cells.length &&
                                    row1Cells[index + colSpan].status === 'occupied' &&
                                    row1Cells[index + colSpan].booking?.id === booking.id
                                  ) {
                                    colSpan += 1;
                                  }

                                  renderedCells.push(
                                    <td key={`${hour}-${booking.id}`} colSpan={colSpan} className="relative border-r border-corporate-line timeline-grid-slot">
                                      {renderBookingCard(booking)}
                                    </td>
                                  );
                                  index += colSpan;
                                  continue;
                                }

                                const isSelectable = !isPast && !isClosedHour;
                                const isSelected = isSelectable && renderedTimelineRoomId === room.id && renderedTimelineHours.includes(hour);
                                const slotTime = formatTimeRange(
                                  `${String(hour).padStart(2, '0')}:00`,
                                  `${String(hour + 1).padStart(2, '0')}:00`,
                                  language
                                );
                                renderedCells.push(
                                  <td key={hour} className="relative border-r border-corporate-line timeline-grid-slot">
                                    <button
                                      type="button"
                                      data-timeline-slot={hour}
                                      disabled={!isSelectable || isSubmitting}
                                      aria-label={`${room.name}, ${slotTime}`}
                                      aria-pressed={isSelectable ? isSelected : undefined}
                                      onPointerDown={isSelectable && !isSubmitting ? event => timelineDrag.beginDrag(event, room.id, hour) : undefined}
                                      onClick={event => {
                                        toggleTimelineSlot(room.id, hour);
                                        timelineDrag.scrollToClickedSlot(isSelected ? null : event.currentTarget);
                                      }}
                                      className={`w-full select-none rounded-md flex items-center justify-center text-xs transition-all border px-2.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2
                                        ${isClosedHour
                                        ? 'bg-slate-100 border-slate-300 text-slate-700 font-semibold'
                                        : isPast
                                          ? 'bg-slate-105 border-slate-200 text-slate-400 font-medium'
                                          : isSelected
                                            ? 'bg-brand-500 border-brand-700 text-corporate-ink hover:bg-brand-600 hover:text-white cursor-pointer shadow-sm focus-visible:outline-brand-700'
                                            : 'bg-availability-surface border-availability-border text-availability-ink hover:bg-availability-hover cursor-pointer focus-visible:outline-availability-ink'
                                      }
                                    `}
                                      title={isClosedHour
                                        ? `${temporarilyDisabledLabel}: ${getDisabledReasonText(closureCheck.reason)}`
                                        : isPast
                                          ? (uiText(language, 'Passed', 'หมดเวลาจอง', "終了", "已過期", "已过期"))
                                          : (uiText(language, 'Available', 'ห้องว่าง', "空き", "可預約", "可预订"))
                                      }
                                    >
                                      {isClosedHour ? (
                                        <span className="block w-full truncate text-center text-[11px] font-bold text-slate-700">
                                          {temporarilyDisabledLabel}
                                        </span>
                                      ) : isPast ? (
                                        <span className="block w-full truncate text-center text-[11px] font-bold text-corporate-muted">
                                          {uiText(language, 'Passed', 'หมดเวลา', "終了", "已過期", "已过期")}
                                        </span>
                                      ) : isSelected ? (
                                        <span className="flex items-center gap-1.5 text-xs">
                                          <Check className="w-3 h-3" aria-hidden="true" />
                                          {t.timelineSlotSelected}
                                        </span>
                                      ) : (
                                        <span className="text-xs">{uiText(language, 'Available', 'ว่าง', "空き", "可預約", "可预订")}</span>
                                      )}
                                    </button>
                                  </td>
                                );
                                index += 1;
                              }

                              return renderedCells;
                            })()}
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="timeline-booking-dock" data-open={!!timelineRoom} inert={!timelineRoom} aria-hidden={!timelineRoom}>
                <div className="timeline-booking-clip">
                  <aside aria-labelledby="timeline-booking-panel-title" className="timeline-booking-panel flex flex-col rounded-xl border border-corporate-line bg-white shadow-sm">
                    <header className="flex shrink-0 items-center gap-2.5 rounded-t-[11px] bg-brand-500 px-4 py-2.5 text-corporate-ink">
                      <Calendar className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <h3 id="timeline-booking-panel-title" className="text-base font-bold">{t.bookingPanel}</h3>
                    </header>
                    <div className="timeline-booking-body min-h-0 flex-1">
                      {displayedTimelinePanelDetails && (
                        <section aria-label={t.bookingSummary} className="timeline-booking-summary border-b border-corporate-line bg-corporate-canvas px-4 py-2.5">
                          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-sm text-slate-900">
                            <div>
                              <dt className="text-[11px] font-semibold text-slate-600">{t.room}</dt>
                              <dd className="mt-0.5 break-words font-bold leading-snug">{displayedTimelinePanelDetails.roomName}</dd>
                            </div>
                            <div className="text-right">
                              <dt className="text-[11px] font-semibold text-slate-600">{t.date}</dt>
                              <dd className="mt-0.5 whitespace-nowrap font-semibold leading-snug tabular-nums">
                                {formatDate(new Date(`${displayedTimelinePanelDetails.selection.date}T00:00:00`), language)}
                              </dd>
                            </div>
                          </dl>
                          <table className="mt-2 w-full border-t border-corporate-line text-xs tabular-nums text-corporate-ink">
                            <thead className="text-[11px] text-slate-600">
                              <tr>
                                <th scope="col" className="pb-1 pr-3 pt-2 text-left font-semibold">{t.timeSlot}</th>
                                <th scope="col" className="pb-1 pt-2 text-right font-semibold">{t.bookingDuration}</th>
                              </tr>
                            </thead>
                            <tbody className="font-semibold">
                              {timelineSummaryRanges.map(({ key, label, durationMinutes }) => (
                                <tr key={key}>
                                  <td className="py-0.5 pr-3">{label}</td>
                                  <td className="whitespace-nowrap py-0.5 text-right">{formatBookingDuration(durationMinutes)}</td>
                                </tr>
                              ))}
                            </tbody>
                            {timelineSummaryRanges.length > 1 && (
                              <tfoot className="border-t border-slate-200 font-bold">
                                <tr>
                                  <th scope="row" className="pr-3 pt-1.5 text-left">{t.totalBookingDuration}</th>
                                  <td className="whitespace-nowrap pt-1.5 text-right">
                                    {formatBookingDuration(timelineSummaryRanges.reduce((total, { durationMinutes }) => total + durationMinutes, 0))}
                                  </td>
                                </tr>
                              </tfoot>
                            )}
                          </table>
                          <p role="status" className="mt-2 text-xs font-semibold text-rose-700 empty:hidden">
                            {timelineRoom && !dragPreview && !isTimelineSelectionAvailable &&
                              (isPortable ? portableSelectionText : t.timelineSelectionUnavailable)}
                          </p>
                        </section>
                      )}
                      {isTimelineEmailConfirmation ? (
                        <section className="space-y-3 px-5 py-4">
                          <h4 className="text-sm font-bold text-slate-900">{emailConfirmModal.title}</h4>
                          {emailConfirmModal.message}
                          <button type="button" onClick={dismissEmailConfirmation} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                            {cancelEmailText}
                          </button>
                        </section>
                      ) : renderBookingForm(true)}
                    </div>
                    <footer className="grid shrink-0 grid-cols-2 gap-2 border-t border-corporate-line bg-corporate-canvas px-4 py-2.5">
                      <button
                        type="button"
                        disabled={isSubmitting || !!dragPreview}
                        onClick={clearTimelineSelection}
                        className="rounded-lg border border-corporate-input bg-white px-2 py-2.5 text-xs font-bold text-corporate-ink hover:bg-corporate-header disabled:opacity-50 transition-colors"
                      >
                        {t.clearSelection}
                      </button>
                      <button
                        type={isTimelineEmailConfirmation ? 'button' : 'submit'}
                        form={isTimelineEmailConfirmation ? undefined : 'timeline-booking-form'}
                        disabled={isSubmitting || !!dragPreview || !isTimelineSelectionAvailable}
                        onClick={isTimelineEmailConfirmation ? emailConfirmModal.onConfirm : undefined}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-xs font-bold text-white disabled:opacity-50 transition-colors ${isTimelineEmailConfirmation
                          ? 'bg-slate-700 hover:bg-slate-800'
                          : 'bg-brand-600 hover:bg-brand-700'
                        }`}
                      >
                        {isSubmitting ? (
                          <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
                        ) : (
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {isTimelineEmailConfirmation ? confirmEmailText : t.proceedToBook}
                      </button>
                    </footer>
                  </aside>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW: SINGLE ROOM DETAIL */}
      {selectedRoomId !== 'ALL' && selectedRoom && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(430px,1fr)_minmax(440px,540px)] xl:grid-cols-[minmax(470px,1fr)_minmax(500px,600px)] gap-5 xl:gap-8 lg:items-start lg:h-[calc(100vh-9rem)] lg:overflow-hidden animate-in fade-in slide-in-from-right-4 duration-300">

          {/* Left Col: Timeline Visual */}
          <div className="bg-white rounded-xl shadow-sm border border-cyan-100 p-4 overflow-x-auto text-slate-800 lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100vh-9rem)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-2.5 gap-y-2">
              <h3 className="font-bold text-slate-850 flex items-center">
                <Clock className="w-5 h-5 mr-2 text-cyan-500" />
                {t.timelineGrid} ({formatDate(selectedDateObj, language, { weekday: 'short', month: 'short', day: 'numeric' })})
              </h3>
            </div>

            <div className="space-y-1">
              {hours.map(hour => {
                const { status, booking } = getSingleRoomSlotStatus(hour);
                const closureCheck = getMaintenanceAt(selectedRoom, dateStr, hour);
                const isClosedHour = closureCheck.closed;

                // Calculate specific slot end time for past/future logic
                const slotEnd = new Date(selectedDateObj);
                slotEnd.setHours(hour + 1, 0, 0, 0);

                const isPastDay = new Date(selectedDateObj).setHours(0, 0, 0, 0) < new Date(liveTime).setHours(0, 0, 0, 0);
                const isTodayDate = new Date(selectedDateObj).toDateString() === liveTime.toDateString();
                const isPast = isPastDay || (isTodayDate && (hour < liveTime.getHours() || (!isPortable && hour === liveTime.getHours() && liveTime.getMinutes() >= 15)));
                const isCurrentHour = isToday && hour === liveTime.getHours();
                const isPending = booking?.status === BookingStatus.PENDING;
                const isNoCheckInStatus = booking ? isNoCheckIn(booking) : false;
                const isSelected = selectedHours.includes(hour);

                return (
                  <div key={hour} className="flex items-stretch group">
                    <div className="w-28 sm:w-32 text-right text-[10px] font-mono text-slate-400 pr-2 py-1.5 font-bold flex-shrink-0 flex items-center justify-end whitespace-nowrap">
                      {formatTimeRange(`${hour.toString().padStart(2, '0')}:00`, `${(hour + 1).toString().padStart(2, '0')}:00`, language)}
                    </div>
                    <div className="flex-grow relative min-h-[44px]">
                      <div
                        onClick={() => {
                          if (!isPast && !isClosedHour && status !== 'occupied') {
                            setSelectedHours(prev => {
                              if (prev.includes(hour)) {
                                return prev.filter(h => h !== hour).sort((a, b) => a - b);
                              } else {
                                return [...prev, hour].sort((a, b) => a - b);
                              }
                            });
                          }
                        }}
                        className={`absolute inset-0 rounded-md border flex items-center px-2.5 py-1 transition-all duration-200 ${status === 'occupied' && booking ? getBookingDepartmentClassForState(getBookingDisplayState(booking), booking.department) : ''}
                          ${status === 'occupied'
                            ? isNoCheckInStatus
                              ? 'bg-rose-50 border-rose-300 text-rose-700 font-semibold cursor-not-allowed'
                              : isPending
                                ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold cursor-not-allowed'
                                : 'bg-orange-100 border-orange-300 text-orange-950 font-bold cursor-not-allowed'
                            : isClosedHour
                              ? 'bg-slate-100 border-slate-300 text-slate-700 font-semibold cursor-not-allowed'
                              : isSelected
                                ? 'bg-brand-600 border-brand-600 text-white font-bold cursor-pointer hover:bg-brand-700 hover:scale-[1.01] shadow-sm active:scale-[0.99] transition-all'
                                : isPast
                                  ? 'bg-slate-100 border-slate-205 text-slate-400 opacity-70 font-medium cursor-not-allowed'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-300 hover:text-emerald-950 font-bold cursor-pointer hover:scale-[1.01] active:scale-[0.99] transition-all shadow-sm'
                          }`}
                        title={status === 'occupied'
                          ? (uiText(language, "Already booked (contact Admin to cancel)", "ช่วงเวลานี้ถูกจองแล้ว (ติดต่อ Admin เพื่อยกเลิก)", "予約済み（取り消しは管理者へ）", "已預約（取消請洽管理員）", "已预订（取消请联系管理员）"))
                          : isClosedHour
                            ? `${temporarilyDisabledLabel}: ${getDisabledReasonText(closureCheck.reason)}`
                            : isPast
                              ? (uiText(language, "Passed time", "ชั่วโมงนี้ผ่านมาแล้ว", "経過した時間帯", "已過時段", "已过时段"))
                              : isSelected
                                ? (uiText(language, "Selected, click again to remove", "เลือกแล้ว คลิกซ้ำเพื่อยกเลิก", "選択済み。再クリックで解除", "已選取，再點一次即可取消", "已选中，再点一次即可取消"))
                                : (uiText(language, "Available, click to select", "คลิกเพื่อจองชั่วโมงนี้", "空き。クリックして選択", "可預約，點選以選取", "可预订，点击以选中"))
                        }
                      >
                        {status === 'occupied' ? (
                          <div className="flex items-center justify-between gap-2 w-full min-w-0">
                            <span className="text-xs font-bold leading-snug flex-1 min-w-0 truncate">
                              {booking?.organizer || '-'}
                            </span>
                            {booking && (
                              <span className={`text-[8.5px] px-1.5 py-0.5 rounded font-bold border shrink-0 ${getBookingStatusBadgeClass(getBookingDisplayState(booking))}`}>
                                {getBookingDisplayLabel(booking)}
                              </span>
                            )}
                          </div>
                        ) : isClosedHour ? (
                          <span className="text-[11px] font-bold text-slate-700 flex items-center min-w-0 truncate">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-500 mr-2 flex-shrink-0"></span>
                            {temporarilyDisabledLabel}: {getDisabledReasonText(closureCheck.reason)}
                          </span>
                        ) : isSelected ? (
                          <div className="flex justify-between w-full items-center">
                            <span className="text-[11px] font-bold flex items-center min-w-0 truncate">
                              <CheckCircle className="w-3.5 h-3.5 mr-1.5 text-white flex-shrink-0" />
                              {title ? title : (uiText(language, 'Selected Selection', 'กำลังทำจองชั่วโมงนี้', "選択した時間帯", "已選時段", "已选时段"))}
                            </span>
                            <span className="text-[9px] uppercase font-mono bg-white/20 px-1.5 py-0.5 rounded text-white font-bold">
                              {uiText(language, 'Selected', 'เลือกแล้ว', "選択済み", "已選取", "已选中")}
                            </span>
                          </div>
                        ) : isPast ? (
                          <span className="text-[11px] font-semibold text-slate-400 italic">{uiText(language, 'Past booking time', 'หมดเวลาจอง', "予約受付終了", "已過預約時段", "已过预订时段")}</span>
                        ) : (
                          <span className="text-[11px] font-bold flex items-center text-emerald-800">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 mr-2"></span>
                            {t.available}
                          </span>
                        )}

                        {/* Current Time Indicator */}
                        {isCurrentHour && (
                          <div className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-fuchsia-500 rounded-full border-2 border-white shadow-[0_0_12px_rgba(217,70,239,0.7)] z-10" title={uiText(language, "Current Hour", "ชั่วโมงปัจจุบัน", "現在の時間枠", "目前時段", "当前时段")}></div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Col: Room Info & Inlined Booking Form */}
          <div className="space-y-5 lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-2 custom-scrollbar">
            {/* Room Summary Card with Inlined Booking Form */}
            {selectedRoom && (
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden text-slate-805">
                {/* Image Header with Overlay */}
                <div className="relative h-44 overflow-hidden flex-shrink-0 z-0">
                  {selectedRoom.imageUrl ? (
                    <>
                      <img
                        src={selectedRoom.imageUrl}
                        alt={selectedRoom.name}
                        className="absolute inset-0 w-full h-full object-cover -z-25"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/45 to-transparent -z-10"></div>
                    </>
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-r from-brand-600 to-brand-850 -z-10"></div>
                  )}

                  <div className="absolute bottom-4 left-4 right-4 text-white">
                    <h3 className="font-bold text-lg leading-tight mb-0.5 drop-shadow-sm">{selectedRoom.name}</h3>
                    <p className="text-xs text-slate-200 font-semibold drop-shadow-sm">{getRoomTypeLabel(selectedRoom.type)} • {selectedRoom.capacity} {t.people}</p>
                    <div className="mt-2 flex items-center text-xs text-slate-300 font-medium drop-shadow-sm">
                      <CheckCircle className="w-3.5 h-3.5 mr-1 text-emerald-400 flex-shrink-0 animate-pulse" />
                      <span className="truncate">{translateAmenities(selectedRoom?.amenities, language).join(', ')}</span>
                    </div>
                  </div>
                </div>

                {/* Unified Booking Info (No inputs here) */}
                <div className="p-3.5 space-y-3">
                  {getMaintenanceAt(selectedRoom, dateStr).closed && (
                    <div className="rounded-xl border border-slate-300 bg-slate-100 p-3 text-xs font-semibold text-slate-700">
                      <div className="font-bold">{temporarilyDisabledLabel}</div>
                      <div>{getDisabledTimePeriod(selectedRoom.closureStartTime, selectedRoom.closureEndTime)}</div>
                      <div className="truncate">{getDisabledReasonText(getMaintenanceAt(selectedRoom, dateStr).reason)}</div>
                    </div>
                  )}

                  {/* Selected Booking Times Box */}
                  <div className={`p-3 rounded-xl border transition-all ${selectedHours.length > 0
                    ? 'bg-orange-50 border-orange-200 text-orange-900'
                    : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}>
                    <div className="flex items-center space-x-2 mb-1">
                      <Clock className={`w-4 h-4 ${selectedHours.length > 0 ? 'text-orange-500 animate-pulse' : 'text-slate-400'}`} />
                      <span className="text-[10px] font-bold uppercase tracking-wider">
                        {uiText(language, 'SELECTED BOOKING TIMES', 'ช่วงเวลาที่ลงทะเบียน', "選択した予約時間", "所選預約時段", "所选预订时段")}
                      </span>
                    </div>

                    {selectedHours.length > 0 ? (
                      <div className="space-y-1.5 mt-2">
                        <div className="text-sm font-bold text-orange-950 bg-orange-100 py-1 px-2.5 rounded-lg border border-orange-200 inline-block font-mono">
                          {getSelectedRangesStr(selectedHours)}
                        </div>
                        <p className="text-[11px] text-orange-700 font-semibold">
                          {uiText(language, `💡 Tick or untick slots on the left timeline grid to adjust booking blocks`, `💡 สามารถคลิกเลือก/สลับช่องชั่วโมงในตารางด้านซ้ายเพื่อกรองเวลา`, "💡 左のタイムラインで時間枠を選択または解除できます。", "💡 可在左側時段表選取或取消選取時段。", "💡 可在左侧时段表中选中或取消选中时段。")}
                        </p>
                      </div>
                    ) : (
                      <p className="text-[11px] font-semibold mt-1">
                        {uiText(language, 'Please click to select your desired hours on the left timeline', 'กรุณาคลิกเลือกช่วงเวลาต้องการจองบนตารางเวลา', "左のタイムラインで希望する時間を選択してください。", "請在左側時段表選取想要的時段。", "请在左侧时段表中选择所需时段。")}
                      </p>
                    )}
                  </div>

                  {/* Admin cancellation instruction banner */}
                  <div className="p-3 bg-rose-50 border border-rose-100 rounded-xl text-[11.5px] text-rose-700 flex items-start font-bold">
                    <AlertCircle className="w-4 h-4 mr-2 text-rose-500 flex-shrink-0 mt-0.5 animate-pulse" />
                    <span>
                      {uiText(language, '💡 To cancel or edit a booking, please call Information at extension 9.', '💡 หากต้องการยกเลิกหรือเเก้ไขการจอง กรุณาติดต่อหมายเลข 9', "💡 予約の変更・取り消しは、案内窓口（内線9）までご連絡ください。", "💡 如需取消或修改預約，請撥分機 9 聯絡服務台。", "💡 如需取消或修改预订，请拨分机 9 联系服务台。")}
                    </span>
                  </div>

                  {/* Action Button */}
                  {isRoomClosedAllDay(selectedRoom, dateStr, liveTime).closed ? (
                    <div className="p-3 bg-slate-100 border border-slate-300 text-slate-700 text-center rounded-lg text-xs font-bold">
                      {temporarilyDisabledLabel}: {getDisabledReasonText(getMaintenanceAt(selectedRoom, dateStr).reason)}
                    </div>
                  ) : selectedHours.length > 0 ? (
                    <div className="flex flex-col space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBookingError(null);
                          setIsDetailsModalOpen(true);
                        }}
                        className="w-full py-2 rounded-xl text-sm font-bold bg-brand-600 hover:bg-brand-700 text-white shadow active:scale-[0.98] transition-all flex items-center justify-center space-x-1.5"
                      >
                        <Calendar className="w-4 h-4 mr-1" />
                        <span>{uiText(language, 'Proceed to Book', 'ดำเนินการจองห้อง', "予約手続きへ", "繼續預約", "继续预订")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedHours([]);
                          setBookingError(null);
                        }}
                        className="w-full py-1.5 rounded-xl text-xs font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-all flex items-center justify-center"
                      >
                        {uiText(language, 'Clear Selection', 'ยกเลิการเลือก', "選択を解除", "清除選取", "清除选择")}
                      </button>
                    </div>
                  ) : singleRoomBookings.length > 0 ? (
                    <div className="p-3 bg-amber-50 border border-amber-200 text-amber-700 text-center rounded-xl text-xs font-bold leading-relaxed flex items-center justify-center space-x-2">
                      <ShieldAlert className="w-4 h-4 text-amber-500 flex-shrink-0" />
                      <span>{uiText(language, 'Use the Cancel button in the booking list below.', 'กดปุ่มยกเลิกในการจองด้านล่างเพื่อคืนเวลาห้อง', "下の予約一覧のキャンセルボタンを使用してください。", "請使用下方預約清單的取消按鈕。", "请使用下方预订列表中的取消按钮。")}</span>
                    </div>
                  ) : (
                    <div className="p-3 bg-slate-50 border border-slate-200 text-slate-500 text-center rounded-xl text-xs font-bold leading-relaxed">
                      {uiText(language, '👉 Click hour blocks on the left timeline to start booking', '👉 กรุณาคลิกเลือกเวลาก่อนเริ่มทำการจอง', "👉 左のタイムラインで時間枠を選択して予約を始めてください。", "👉 點選左側時段表的時段以開始預約。", "👉 点击左侧时段表中的时段开始预订。")}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Booking List */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 text-slate-800">
              <h3 className="font-bold text-slate-850 text-sm uppercase tracking-wider mb-4 flex items-center">
                <Calendar className="w-4 h-4 mr-2 text-brand-500" />
                {t.bookingsFor} {formatDate(selectedDateObj, language, { month: 'short', day: 'numeric' })}
              </h3>
              {singleRoomBookings.length === 0 ? (
                <div className="text-center py-6 text-slate-400">
                  <CheckCircle className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm font-bold">{t.noBookingsDate}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {singleRoomBookings.map(b => {
                    const noCheckIn = isNoCheckIn(b);
                    const displayState = getBookingDisplayState(b);
                    const leaderboardRank = getBookingLeaderboardRank(b);
                    const honor = getLeaderboardHonorInfo(leaderboardRank, language);
                    return (
                      <div key={b.id} className={`rounded-lg border p-3.5 shadow-sm transition-all relative ${
                        getBookingDepartmentClassForState(getBookingDisplayState(b), b.department)
                      } ${honor ? honor.frameClass : ''} ${noCheckIn ? 'bg-rose-50 border-rose-200' : 'bg-white border-slate-200 hover:border-orange-300 hover:bg-orange-50/60 hover:shadow-md'}`}>
                        <div className="space-y-2 text-sm font-semibold text-slate-800">
                          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-2">
                            <span className="font-mono text-xs font-extrabold tracking-wide text-slate-700 whitespace-nowrap">
                              {formatTimeLocal(b.startTime, language)} - {formatTimeLocal(b.endTime, language)}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {getAssignedMascot(b) && (
                                <AssignedMascot mascotId={getAssignedMascot(b)!} isUsed={displayState === 'used'} language={language} />
                              )}
                              <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold border shadow-xs ${getBookingStatusBadgeClass(displayState)}`}>
                                {getBookingDisplayLabel(b)}
                              </span>
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                            <div className="grid grid-cols-[minmax(0,1fr)_minmax(118px,0.72fr)] items-center gap-x-4 gap-y-1.5">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/80 text-slate-400 ring-1 ring-slate-200/70">
                                  <User className="h-3.5 w-3.5 opacity-55" />
                                </span>
                                <span className="truncate text-[14px] font-extrabold text-slate-950 flex items-center gap-1">
                                  {honor && <span title={`${honor.shortTitle} #${leaderboardRank}`}>{honor.icon}</span>}
                                  <span className="truncate">{b.organizer || '-'}</span>
                                </span>
                              </div>
                              <div className="flex min-w-0 items-center gap-2 pl-1">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/80 text-slate-400 ring-1 ring-slate-200/70">
                                  <IdCard className="h-3.5 w-3.5 opacity-55" />
                                </span>
                                <span className="truncate font-mono text-xs font-extrabold text-slate-700">{b.deskNumber || b.employeeId || '-'}</span>
                              </div>
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/70 text-slate-400 ring-1 ring-slate-200/60">
                                  <Building2 className="h-3.5 w-3.5 opacity-50" />
                                </span>
                                <span className="truncate text-[13px] font-bold text-slate-700">{formatDepartment(b.department) || '-'}</span>
                              </div>
                              <div className="flex min-w-0 items-center gap-2 pl-1">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/70 text-slate-400 ring-1 ring-slate-200/60">
                                  <FileText className="h-3.5 w-3.5 opacity-50" />
                                </span>
                                <span className="truncate text-[13px] font-bold text-slate-700" title={b.title || '-'}>{b.title || '-'}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex justify-end">{renderOwnerAction(b)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {checkInBooking && (
        <CheckInValidationModal
          booking={checkInBooking}
          language={language}
          onClose={() => setCheckInBooking(null)}
          onCheckIn={handleCheckIn}
        />
      )}

      {/* Detail Booking Modal Popup */}
      {isDetailsModalOpen && selectedRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-visible border border-slate-100 flex flex-col animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-brand-600 to-brand-800 p-5 text-white flex justify-between items-center rounded-t-2xl">
              <div>
                <h3 className="font-bold text-lg leading-tight">
                  {uiText(language, `Enter Booking Details`, `ระบุรายละเอียดการจอง`, "予約内容を入力", "輸入預約詳細資料", "填写预订详情")}
                </h3>
                <p className="text-xs text-white/90 font-medium">
                  {selectedRoom.name} • {getRoomTypeLabel(selectedRoom.type)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDetailsModalOpen(false)}
                className="text-white/80 hover:text-white transition-colors p-1.5 hover:bg-white/10 rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            {renderBookingForm(false)}
          </div>
        </div>
      )}
      {emailConfirmModal.isOpen && !emailConfirmModal.timelineSelection && (
        <ConfirmationModal
          isOpen={emailConfirmModal.isOpen}
          title={emailConfirmModal.title}
          message={emailConfirmModal.message}
          confirmText={confirmEmailText}
          cancelText={cancelEmailText}
          onConfirm={emailConfirmModal.onConfirm}
          onCancel={dismissEmailConfirmation}
        />
      )}
    </div>
  );
};

export default Dashboard;

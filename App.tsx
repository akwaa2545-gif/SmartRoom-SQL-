import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  AVAILABLE_ROOMS,
  INITIAL_BOOKINGS_MOCK,
  BOOKING_START_HOUR,
  BOOKING_END_HOUR,
  APP_BASE_URL,
} from "./constants";
import {
  Room,
  Booking,
  RoomType,
  BookingStatus,
  AdminUser,
  AdminRole,
  RoomMaintenanceRecord,
} from "./types";
import RoomCard from "./components/RoomCard";
import BookingModal from "./components/BookingModal";
import Dashboard, { type DashboardMainView } from "./components/Dashboard";
import LanguageSelect from "./components/LanguageSelect";
import LeaderboardPage from "./components/LeaderboardPage";
import AnnouncementModal from "./components/AnnouncementModal";
import { DashboardSkeleton } from "./components/SkeletonLoader";
const AdminPanel = React.lazy(() => import("./components/AdminPanel"));
import ConfirmationModal from "./components/ConfirmationModal";
import BookingOwnerActionDialog, { type BookingOwnerActionResult } from "./components/BookingOwnerActionDialog";
import VerifyBookingPage from "./components/VerifyBookingPage";
import CancelBookingPage from "./components/CancelBookingPage";
import { LocalNetworkAccessGuide } from "./components/LocalNetworkAccessGuide";
import {
  TRANSLATIONS,
  getEffectiveRoomStatus,
  isRoomClosureExpired,
  isRoomClosedAt,
  isRoomCurrentlyClosed,
  formatDate,
  isLanguage,
  localeOf,
  uiText,
  type Language,
} from "./translations";
import {
  LayoutGrid,
  Calendar,
  BarChart3,
  ShieldCheck,
  Check,
  XCircle,
  AlertCircle,
  BookOpen,
  Armchair,
  GraduationCap,
  Layers,
  Menu,
  ChevronLeft,
  Presentation,
  Trophy,
  X,
} from "lucide-react";
import { TermsModal, AccessDeniedOverlay } from "./components/TermsModal";
import { UserGuideModal } from "./components/UserGuideModal";
import {
  collection,
  onSnapshot,
  setDoc,
  doc,
  deleteDoc,
  updateDoc,
  serverTimestamp,
  query,
  where,
  deleteField,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  db,
  auth,
  functions,
  handleFirestoreError,
  OperationType,
  ensureFirebaseUser,
} from "./firebase";
import { isBookingNoCheckIn, isBookingRoomInUse } from "./utils/bookingStatus";
import type { BookingTimeRange } from "./utils/bookingRanges";
import { bangkokBookingDate, bangkokHour } from "./utils/portableTimeline";
import { getPortableBookingConfirmation } from "./utils/portableBookingPresentation";
import type { PortableBookingAction } from "./utils/portableBookingActions";
import { readDashboardPreferences, saveDashboardPreferences, type RoomFilter } from "./utils/dashboardPreferences";
import {
  createPortableBooking,
  createPortableBookingBatch,
  archivePortableExpiredBooking,
  deletePortableAdminBooking,
  getPortableBookings,
  getPortableAdminBookings,
  getPortableMaintenanceHistory,
  getPortableMascotAssignments,
  getPortableRooms,
  isPortableMailApiEnabled,
  lookupPortableMailbox,
  type PortableMailboxLookupResponse,
  type PortableMailboxUser,
  runPortableAdminTool,
  type PortableBooking,
  sendPortableBookingVerificationEmail,
} from "./utils/portableMailApi";
import {
  MascotAssignments,
  MascotId,
  normalizeMascotEmail,
} from "./utils/mascots";

type AppView = "grid" | "dashboard" | "leaderboard" | "admin";
type RouteMode = "app" | "verify" | "cancel";

const USER_DEFAULT_VIEW: AppView = "dashboard";
const TERMS_ACCEPTANCE_KEY = "smartroom_terms_accepted";
const VERIFICATION_WINDOW_BEFORE_MS = 15 * 60 * 1000;
const VERIFICATION_WINDOW_AFTER_MS = 15 * 60 * 1000;
const APP_VERSION = __SMARTROOM_VERSION__;

const markFirestoreCollectionSeen = (key: string) => {
  try {
    const seen = localStorage.getItem(key) === "true";
    localStorage.setItem(key, "true");
    return seen;
  } catch {
    return true;
  }
};

const toBookingDate = (value: unknown): Date | null => {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : value;
  if (value && typeof (value as { toDate?: unknown }).toDate === "function") {
    const date = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

const serializeBookingFields = (booking: Record<string, unknown>) => Object.fromEntries(
  Object.entries(booking).map(([field, value]) => [field, value instanceof Date ? value.toISOString() : value]),
);

const isFullBookingHour = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime()) &&
  value.getMinutes() === 0 && value.getSeconds() === 0 && value.getMilliseconds() === 0;

const isBookingConflictError = (error: unknown) => {
  if (error instanceof Error && error.message === "booking-conflict")
    return true;
  const callableError = error as { code?: unknown; message?: unknown };
  if (callableError?.code === "booking-conflict") return true;
  return (
    typeof callableError.code === "string" &&
    callableError.code.endsWith("/already-exists") &&
    typeof callableError.message === "string" &&
    callableError.message.includes("already booked")
  );
};

const parsePortableBooking = (booking: PortableBooking) => ({
  ...booking,
  employeeId: booking.employeeId ?? "",
  startTime: new Date(booking.startTime),
  endTime: new Date(booking.endTime),
  createdAt: booking.createdAt ? new Date(booking.createdAt) : undefined,
  actualStartTime: booking.actualStartTime ? new Date(booking.actualStartTime) : undefined,
  actualEndTime: booking.actualEndTime ? new Date(booking.actualEndTime) : undefined,
  verifiedAt: booking.verifiedAt ? new Date(booking.verifiedAt) : undefined,
  verificationEmailScheduledAt: booking.verificationEmailScheduledAt ? new Date(booking.verificationEmailScheduledAt) : undefined,
  verificationWindowOpenedAt: booking.verificationWindowOpenedAt ? new Date(booking.verificationWindowOpenedAt) : undefined,
  verificationWindowClosedAt: booking.verificationWindowClosedAt ? new Date(booking.verificationWindowClosedAt) : undefined,
  verificationEmailNextRetryAt: booking.verificationEmailNextRetryAt ? new Date(booking.verificationEmailNextRetryAt) : undefined,
  verificationEmailLastAttemptAt: booking.verificationEmailLastAttemptAt ? new Date(booking.verificationEmailLastAttemptAt) : undefined,
  verificationEmailFailedAt: booking.verificationEmailFailedAt ? new Date(booking.verificationEmailFailedAt) : undefined,
}) as Booking;

const isAdminRoutePath = (path?: string) => {
  const routePath =
    path ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  const normalizedPath = routePath.replace(/\/+$/, "") || "/";
  return normalizedPath === "/admin";
};

const getRouteMode = (path?: string): RouteMode => {
  const routePath =
    path ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  const normalizedPath = routePath.replace(/\/+$/, "") || "/";
  if (normalizedPath === "/verify") return "verify";
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    if (params.get("verify") === "booking") return "verify";
    if (params.get("cancelBooking")) return "cancel";
  }
  return "app";
};

const isYageoEmail = (email?: string) =>
  /^[^\s@]+@yageo\.com$/i.test((email || "").trim());

const formatBookingTime = (date: Date, language: Language) =>
  date.toLocaleTimeString(language === "en" ? "en-GB" : localeOf(language), {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

const isFutureBookingDate = (date: Date) => {
  const bookingDay = new Date(date);
  bookingDay.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return bookingDay.getTime() > today.getTime();
};

const getBookingConfirmationMessage = (
  startTime: Date,
  language: Language,
  _emailStatus?: "queued" | "sent",
) => {
  const now = new Date();
  const timeUntilStartMs = startTime.getTime() - now.getTime();
  const REMINDER_THRESHOLD_MS = 15 * 60 * 1000;
  const isEarlyBooking = timeUntilStartMs > REMINDER_THRESHOLD_MS;
  const reminderTime = new Date(startTime.getTime() - REMINDER_THRESHOLD_MS);
  const reminderTimeLabel = formatBookingTime(reminderTime, language);
  const includeDate = isFutureBookingDate(startTime);
  const dateLabel = formatDate(startTime, language);

  if (language !== "en" && language !== "th") {
    if (!isEarlyBooking) {
      return uiText(language, "", "",
        "会議室の予約が確定しました。予約した時間にそのままご利用いただけます。",
        "會議室預約已確認。請於預約時間直接使用會議室。",
        "会议室预订已确认。请在预订时间直接使用会议室。",
      );
    }
    const reminder = includeDate ? `${dateLabel} ${reminderTimeLabel}` : reminderTimeLabel;
    return uiText(language, "", "",
      `会議室の予約が確定しました。開始15分前の${reminder}にリマインダーメールを送信します。追加の確認は不要です。`,
      `會議室預約已確認。系統將於開始前 15 分鐘（${reminder}）寄送提醒郵件，無須再次確認。`,
      `会议室预订已确认。系统将在开始前 15 分钟（${reminder}）发送提醒邮件，无需再次确认。`,
    );
  }

  if (language === "th") {
    const bookingMessage = "บันทึกและยืนยันการจองห้องประชุมเรียบร้อยแล้ว!";
    if (isEarlyBooking) {
      const emailMessage = includeDate
        ? `ระบบจะส่งอีเมลแจ้งเตือนการประชุมให้ในวันที่ ${dateLabel} เวลา ${reminderTimeLabel} (ล่วงหน้า 15 นาทีก่อนเริ่มประชุม)`
        : `ระบบจะส่งอีเมลแจ้งเตือนการประชุมให้เวลา ${reminderTimeLabel} (ล่วงหน้า 15 นาทีก่อนเริ่มประชุม)`;
      return `${bookingMessage} ${emailMessage} สามารถเข้าใช้งานห้องได้ตามเวลาที่จองไว้โดยไม่ต้องกดยืนยันเพิ่มเติม`;
    }
    return `${bookingMessage} เนื่องจากเป็นการจองกระชั้นชิด คุณสามารถเข้าใช้งานห้องประชุมได้ทันทีตามเวลาที่เลือกไว้`;
  }

  const bookingMessage = "Your room booking has been confirmed successfully!";
  if (isEarlyBooking) {
    const emailMessage = includeDate
      ? `A meeting reminder email will be sent on ${dateLabel} at ${reminderTimeLabel} (15 minutes prior to start time).`
      : `A meeting reminder email will be sent at ${reminderTimeLabel} (15 minutes prior to start time).`;
    return `${bookingMessage} ${emailMessage} You can use the room directly at your scheduled time without needing additional verification.`;
  }
  return `${bookingMessage} As this is an immediate booking, you can proceed directly to use the room at your scheduled time.`;
};

interface BookingConfirmationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText: string;
  closeLabel: string;
  onClose: () => void;
}

const BookingConfirmationModal: React.FC<BookingConfirmationModalProps> = ({
  isOpen,
  title,
  message,
  confirmText,
  closeLabel,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-confirmation-title"
    >
      <div className="relative w-full max-w-lg rounded-xl border border-emerald-100 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          aria-label={closeLabel}
        >
          <X className="h-5 w-5" />
        </button>

        <div className="pr-10">
          <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Check className="h-6 w-6" />
          </div>
          <h2
            id="booking-confirmation-title"
            className="text-xl font-bold text-slate-950"
          >
            {title}
          </h2>
          <p className="mt-3 text-sm font-medium leading-6 text-slate-600">
            {message}
          </p>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-brand-100 transition-all hover:bg-brand-700 hover:shadow"
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};

const getStoredLanguage = (): Language => {
  try {
    const saved = localStorage.getItem("smartroom_lang");
    return isLanguage(saved) ? saved : "th";
  } catch (e) {
    return "th";
  }
};

const getStoredTermsAcceptance = (): true | null => {
  try {
    return localStorage.getItem(TERMS_ACCEPTANCE_KEY) === "true" ? true : null;
  } catch {
    return null;
  }
};

const parseFirestoreDate = (value: any): Date | undefined => {
  if (!value) return undefined;
  const date =
    typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const normalizeStoredAdminRole = (role?: string | null): AdminRole => {
  const normalized = String(role || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  return normalized === "SUPER_ADMIN" ? "SUPER_ADMIN" : "APPROVER";
};

const getStoredAdminUser = (): AdminUser | null => {
  try {
    const saved = localStorage.getItem("smartroom_admin_user");
    if (!saved) return null;

    const parsed = JSON.parse(saved) as Partial<AdminUser>;
    if (!parsed || !parsed.id || !parsed.username) return null;

    return {
      id: String(parsed.id),
      username: String(parsed.username),
      password: parsed.password ? String(parsed.password) : "",
      role: normalizeStoredAdminRole(parsed.role),
      name: parsed.name,
      employeeId: parsed.employeeId,
      department: parsed.department,
      phone: parsed.phone,
    };
  } catch (error) {
    console.warn("Could not restore saved Admin session:", error);
    return null;
  }
};

const getAdminAuthPayload = (user: AdminUser) => ({
  id: user.id,
  firestoreDocId: user.id,
  username: user.username,
  password: user.password || "",
  role: normalizeStoredAdminRole(user.role),
});
const getFirebaseErrorDetails = (error: unknown) => {
  const maybeError = error as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
  return {
    code: typeof maybeError?.code === "string" ? maybeError.code : "",
    message: error instanceof Error ? error.message : String(error),
    details: maybeError?.details,
  };
};

const SmartRoomApplication: React.FC = () => {
  // --- LANGUAGE STATE ---
  const [language, setLanguage] = useState<Language>(getStoredLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      localStorage.setItem("smartroom_lang", language);
    } catch (e) {
      console.error(e);
    }
  }, [language]);

  const t = TRANSLATIONS[language];
  const [dashboardPreferences, setDashboardPreferences] = useState(readDashboardPreferences);
  const { view: dashboardActiveView, sidebarCollapsed: isSidebarManuallyCollapsed, roomFilter: filterType } = dashboardPreferences;
  const setDashboardActiveView = (view: DashboardMainView) => {
    setDashboardPreferences(previous => ({ ...previous, view }));
  };
  const setFilterType = (roomFilter: RoomFilter) => {
    setDashboardPreferences(previous => ({ ...previous, roomFilter }));
  };

  useEffect(() => {
    saveDashboardPreferences(dashboardPreferences);
  }, [dashboardPreferences]);

  const [portableNetworkReady, setPortableNetworkReady] = useState(
    () => !isPortableMailApiEnabled(),
  );

  // --- DATABASE STATE (Real-time Firestore) ---
  const [rooms, setRooms] = useState<Room[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [portableAdminBookings, setPortableAdminBookings] = useState<Booking[]>([]);
  const portableAdminBookingScope = useRef(0);
  const [mascotAssignments, setMascotAssignments] = useState<MascotAssignments>(
    {},
  );
  const [maintenanceHistory, setMaintenanceHistory] = useState<
    RoomMaintenanceRecord[]
  >([]);
  // Ref to track IDs that admin deleted locally — prevents onSnapshot from restoring them (no stale closure)
  const deletedBookingIdsRef = useRef<Set<string>>(new Set());
  const pendingPortableBookingDeletes = useRef(new Set<string>());
  const expiredClosureCleanupKeysRef = useRef<Set<string>>(new Set());
  const noShowRequestIdsRef = useRef<Set<string>>(new Set());
  const bookingsRef = useRef<Booking[]>([]);
  const portableBookingMutationVersion = useRef(0);
  useEffect(() => {
    bookingsRef.current = bookings;
  }, [bookings]);
  const [roomStatusNow, setRoomStatusNow] = useState<Date>(() => new Date());

  const createFirestoreBookingWithConcurrency = async (
    booking: Record<string, unknown>,
  ) => {
    const bookingId = String(booking.id || "");
    const roomId = String(booking.roomId || "");
    const startTime = toBookingDate(booking.startTime);
    const endTime = toBookingDate(booking.endTime);
    if (
      !bookingId ||
      !roomId ||
      !startTime ||
      !endTime ||
      endTime <= startTime
    ) {
      throw new Error("invalid-booking");
    }

    await httpsCallable(
      functions,
      "saveBookingWithConcurrency",
    )({
      operation: "create",
      bookingId,
      booking: serializeBookingFields(booking),
    });
  };

  const updateFirestoreBookingWithConcurrency = async (
    id: string,
    updatedFields: Partial<Booking>,
  ) => {
    await httpsCallable(
      functions,
      "saveBookingWithConcurrency",
    )({
      operation: "update",
      bookingId: id,
      booking: serializeBookingFields(updatedFields),
    });
  };

  useEffect(() => {
    if (!isPortableMailApiEnabled()) return;
    let cancelled = false;
    const loadMascotAssignments = async () => {
      try {
        const assignments = await getPortableMascotAssignments();
        if (!cancelled) setMascotAssignments(assignments);
      } catch (error) {
        console.warn("Mascot assignments are unavailable:", error);
      }
    };
    void loadMascotAssignments();
    const timer = window.setInterval(
      () => void loadMascotAssignments(),
      60_000,
    );
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const saveMascotAssignment = async (
    email: string,
    mascotId: MascotId | null,
  ) => {
    const normalizedEmail = normalizeMascotEmail(email);
    if (!normalizedEmail) throw new Error(uiText(language, "Enter a valid YAGEO email address.", "กรุณากรอกอีเมล YAGEO ที่ถูกต้อง", "有効なYAGEOのメールアドレスを入力してください。", "請輸入有效的 YAGEO 電子郵件地址。", "请输入有效的 YAGEO 电子邮箱地址。"));
    if (!isPortableMailApiEnabled())
      throw new Error(uiText(language, "Mascot assignments require the portable API.", "การกำหนดมาสคอตต้องใช้ Portable API", "マスコットの割り当てにはPortable APIが必要です。", "指派吉祥物需要 Portable API。", "分配吉祥物需要 Portable API。"));
    await runPortableAdminTool("save_email_mascot_assignment", {
      email: normalizedEmail,
      mascotId,
    });
    setMascotAssignments(await getPortableMascotAssignments());
  };

  const getClosureCleanupKey = (room: Room) =>
    [
      room.id,
      room.closureStartDate || "",
      room.closureEndDate || "",
      room.closureStartTime ?? "",
      room.closureEndTime ?? "",
      room.closureReason || "",
    ].join("|");

  const clearExpiredClosureFields = (room: Room): Room => ({
    ...room,
    isClosed: false,
    closureReason: "",
    closureStartDate: "",
    closureEndDate: "",
    closureStartTime: undefined,
    closureEndTime: undefined,
  });

  useEffect(() => {
    const timer = setInterval(() => {
      setRoomStatusNow(new Date());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const effectiveRooms = useMemo(() => {
    return rooms.map((room) =>
      expiredClosureCleanupKeysRef.current.has(getClosureCleanupKey(room))
        ? clearExpiredClosureFields(room)
        : getEffectiveRoomStatus(room, roomStatusNow),
    );
  }, [rooms, roomStatusNow]);

  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const selectedRoomForModal = useMemo(() => {
    if (!selectedRoom) return null;
    return (
      effectiveRooms.find((room) => room.id === selectedRoom.id) ||
      getEffectiveRoomStatus(selectedRoom, roomStatusNow)
    );
  }, [selectedRoom, effectiveRooms, roomStatusNow]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentView, setCurrentView] = useState<AppView>(() => {
    if (isAdminRoutePath()) {
      return "admin";
    }

    try {
      const saved = localStorage.getItem("smartroom_view");
      return saved === "grid" ||
        saved === "dashboard" ||
        saved === "leaderboard"
        ? saved
        : USER_DEFAULT_VIEW;
    } catch (e) {
      return USER_DEFAULT_VIEW;
    }
  });

  const navigateToView = (view: AppView) => {
    try {
      const targetPath = view === "admin" ? "/admin" : "/";
      if (
        window.location.pathname !== targetPath ||
        window.history.state?.smartroomView !== view
      ) {
        window.history.pushState({ smartroomView: view }, "", targetPath);
      }
    } catch (e) {
      console.error(e);
    }
    setCurrentView(view);
  };
  const [roomsStatus, setRoomsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [bookingsStatus, setBookingsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [portableArchiveUnavailable, setPortableArchiveUnavailable] = useState(false);
  const [dashboardDataAttempt, setDashboardDataAttempt] = useState(0);
  const [portableBookingRefresh, setPortableBookingRefresh] = useState(0);
  const [ownerBookingAction, setOwnerBookingAction] = useState<{ booking: Booking; action: PortableBookingAction } | null>(null);
  const hasDashboardLoadError = roomsStatus === "error" || bookingsStatus === "error";
  const isInitialLoading = roomsStatus === "loading" || bookingsStatus === "loading";
  const retryDashboardLoad = React.useCallback(() => {
    setRoomsStatus("loading");
    setBookingsStatus("loading");
    setDashboardDataAttempt(attempt => attempt + 1);
  }, []);
  const handlePortableNetworkReady = React.useCallback((source: "startup" | "retry") => {
    setPortableNetworkReady(true);
    if (source === "retry") retryDashboardLoad();
  }, [retryDashboardLoad]);
  const [selectedRoomId, setSelectedRoomId] = useState<string>("ALL");
  const [preselectedDate, setPreselectedDate] = useState<string | undefined>(
    undefined,
  );
  const [preselectedHours, setPreselectedHours] = useState<
    number[] | undefined
  >(undefined);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(() => {
    try {
      const saved = localStorage.getItem("smartroom_admin_user");
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });

  useEffect(() => {
    if (!isPortableMailApiEnabled() || currentView !== "admin" || !adminUser) return;
    const controller = new AbortController();
    let inFlight = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const version = portableBookingMutationVersion.current;
        const { bookings } = await getPortableAdminBookings(controller.signal);
        if (controller.signal.aborted || version !== portableBookingMutationVersion.current) return;
        setPortableAdminBookings(bookings.filter(booking =>
          !deletedBookingIdsRef.current.has(booking.id) &&
          booking.status !== BookingStatus.NO_SHOW && booking.status !== "MISSED_CHECK_IN",
        ).map(parsePortableBooking));
      } catch (cause) {
        if (!controller.signal.aborted) {
          setPortableAdminBookings([]);
          if ((cause as { status?: number })?.status === 401) setAdminUser(null);
          else console.warn("Portable Admin booking load failed:", cause);
        }
      } finally {
        inFlight = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      portableAdminBookingScope.current += 1;
      setPortableAdminBookings([]);
    };
  }, [currentView, adminUser]);

  useEffect(() => {
    try {
      if (currentView === "admin") {
        localStorage.removeItem("smartroom_view");
      } else {
        localStorage.setItem("smartroom_view", currentView);
      }
    } catch (e) {
      console.error(e);
    }
  }, [currentView]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (isAdminRoutePath()) {
        setCurrentView("admin");
        return;
      }
      const savedView = event.state?.smartroomView;
      setCurrentView(
        savedView === "grid" ||
          savedView === "dashboard" ||
          savedView === "leaderboard"
          ? savedView
          : USER_DEFAULT_VIEW,
      );
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    try {
      if (adminUser) {
        localStorage.setItem("smartroom_admin_user", JSON.stringify(adminUser));
      } else {
        localStorage.removeItem("smartroom_admin_user");
      }
    } catch (e) {
      console.error(e);
    }
  }, [adminUser]);

  const [termsAccepted, setTermsAccepted] = useState<boolean | null>(getStoredTermsAcceptance);
  const [isUserGuideOpen, setIsUserGuideOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isTimelineBookingPanelOpen, setIsTimelineBookingPanelOpen] = useState(false);
  const [bookingSidebarOverride, setBookingSidebarOverride] = useState<boolean | null>(null);
  const handleTimelineBookingPanelChange = React.useCallback((isOpen: boolean) => {
    setIsTimelineBookingPanelOpen(isOpen);
    setBookingSidebarOverride(null);
  }, []);
  const [isAdminLoginModalOpen, setIsAdminLoginModalOpen] = useState(false);

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    isDanger?: boolean;
    confirmText?: string;
    cancelText?: string;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const [bookingConfirmationModal, setBookingConfirmationModal] = useState<{
    isOpen: boolean;
    message: string;
    title?: string;
  }>({
    isOpen: false,
    message: "",
  });

  const showBookingConfirmationModal = (
    startTime: Date,
    emailStatus?: "queued" | "sent",
    rangeCount = 1,
  ) => {
    setBookingConfirmationModal({
      isOpen: true,
      message: rangeCount === 1
        ? getBookingConfirmationMessage(startTime, language, emailStatus)
        : uiText(language,
          `All ${rangeCount} time ranges are confirmed. Reminder emails will be sent separately for eligible ranges.`,
          `ยืนยันการจองทั้ง ${rangeCount} ช่วงเวลาแล้ว ระบบจะส่งอีเมลแจ้งเตือนแยกตามช่วงเวลาที่เข้าเงื่อนไข`,
          `${rangeCount}件の時間枠の予約が確定しました。対象の時間枠ごとにリマインダーメールを送信します。`,
          `已確認全部 ${rangeCount} 個時段。符合條件的時段將分別收到提醒郵件。`,
          `已确认全部 ${rangeCount} 个时段。符合条件的时段将分别收到提醒邮件。`,
        ),
    });
  };

  const closeBookingConfirmationModal = () => {
    setBookingConfirmationModal((prev) => ({ ...prev, isOpen: false }));
  };

  // --- TOAST NOTIFICATION STATE ---
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error" | "info";
    isOpen: boolean;
  }>({
    message: "",
    type: "success",
    isOpen: false,
  });

  const showNotification = (
    message: string,
    type: "success" | "error" | "info" = "success",
  ) => {
    setToast({ message, type, isOpen: true });
    // Keep it open for 4 seconds
    const timer = setTimeout(() => {
      setToast((prev) => {
        if (prev.message === message) {
          return { ...prev, isOpen: false };
        }
        return prev;
      });
    }, 4000);
    return () => clearTimeout(timer);
  };

  // --- FIRESTORE SUBSCRIPTIONS & SEEDING ---

  // Bound the initial wait, including Firestore auth and network stalls.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setRoomsStatus(status => status === "loading" ? "error" : status);
      setBookingsStatus(status => status === "loading" ? "error" : status);
    }, 12_000);
    return () => window.clearTimeout(timeout);
  }, [dashboardDataAttempt]);

  useEffect(() => {
    if (!isPortableMailApiEnabled()) {
      // Firestore schedule reads are public. Start auth for actions in parallel.
      void ensureFirebaseUser().catch(error => {
        console.warn("Firebase anonymous sign-in unavailable:", error);
      });
    }
  }, [dashboardDataAttempt]);

  // 1. Subscribe to Rooms
  useEffect(() => {
    const handleError = (error: unknown) => {
      console.warn("Dashboard room load failed:", error);
      setRoomsStatus("error");
    };
    if (isPortableMailApiEnabled()) {
      const controller = new AbortController();
      let inFlight = false;
      const loadRooms = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          const { rooms: sqlRooms } = await getPortableRooms(controller.signal);
          if (!controller.signal.aborted) {
            setRooms(sqlRooms as Room[]);
            setRoomsStatus("ready");
          }
        } catch (cause) {
          if (!controller.signal.aborted) {
            console.warn("Portable room refresh failed:", cause);
            setRoomsStatus(status => status === "ready" ? status : "error");
          }
        } finally {
          inFlight = false;
        }
      };
      void loadRooms();
      const interval = window.setInterval(() => void loadRooms(), 60_000);
      return () => {
        controller.abort();
        window.clearInterval(interval);
      };
    }
    return onSnapshot(
      collection(db, "rooms"),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache) return;
        const hasSeeded = markFirestoreCollectionSeen("smartroom_rooms_seeded");
        if (snapshot.empty) {
          setRooms([]);
          if (!hasSeeded) {
            console.log("Rooms collection is empty, seeding defaults...");
            AVAILABLE_ROOMS.forEach(async (room) => {
              try {
                await setDoc(doc(db, "rooms", room.id), room);
              } catch (e) {
                console.error("Failed to seed room to Firestore", room.id, e);
              }
            });
          }
        } else {
          const loadedRooms: Room[] = [];
          snapshot.forEach((docSnap) => {
            loadedRooms.push(docSnap.data() as Room);
          });
          setRooms(loadedRooms);
        }
        setRoomsStatus("ready");
      },
      handleError,
    );
  }, [dashboardDataAttempt]);

  // 1.5 Subscribe to room maintenance history
  useEffect(() => {
    if (isPortableMailApiEnabled()) {
      let cancelled = false;
      const loadHistory = async () => {
        try {
          const { history } = await getPortableMaintenanceHistory();
          if (!cancelled)
            setMaintenanceHistory(
              history.map((record) => ({
                ...record,
                createdAt: record.createdAt
                  ? new Date(record.createdAt)
                  : undefined,
              })) as RoomMaintenanceRecord[],
            );
        } catch (cause) {
          console.error("SQL maintenance history load failed:", cause);
          if (!cancelled) setMaintenanceHistory([]);
        }
      };
      void loadHistory();
      const interval = window.setInterval(() => void loadHistory(), 60_000);
      return () => {
        cancelled = true;
        window.clearInterval(interval);
      };
    }
    const handleError = (error: unknown) => {
      console.warn("Firestore maintenance history subscription failed:", error);
      setMaintenanceHistory([]);
    };
    return onSnapshot(
      collection(db, "roomMaintenanceHistory"),
      (snapshot) => {
        const loadedRecords: RoomMaintenanceRecord[] = [];
        snapshot.forEach((docSnap) => {
          loadedRecords.push({
            ...docSnap.data(),
            id: docSnap.id,
          } as RoomMaintenanceRecord);
        });
        setMaintenanceHistory(loadedRecords);
      },
      handleError,
    );
  }, [dashboardDataAttempt]);

  // 2. Subscribe to Bookings (optimized to last 30 days to optimize client-side sync)
  useEffect(() => {
    const handleError = (error: unknown) => {
      console.warn("Dashboard booking load failed:", error);
      setBookingsStatus("error");
    };
    if (isPortableMailApiEnabled()) {
      const controller = new AbortController();
      let inFlight = false;
      const loadBookings = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          const version = portableBookingMutationVersion.current;
          const { bookings: sqlBookings } = await getPortableBookings(controller.signal);
          if (controller.signal.aborted || version !== portableBookingMutationVersion.current) return;
          const loadedBookings = sqlBookings
            .filter(
              (booking) =>
                !deletedBookingIdsRef.current.has(booking.id) &&
                booking.status !== BookingStatus.NO_SHOW &&
                booking.status !== "MISSED_CHECK_IN",
            )
            .map(parsePortableBooking);
          setBookings(loadedBookings);
          setBookingsStatus("ready");
        } catch (cause) {
          if (!controller.signal.aborted) {
            console.warn("Portable booking refresh failed:", cause);
            setBookingsStatus(status => status === "ready" ? status : "error");
          }
        } finally {
          inFlight = false;
        }
      };
      void loadBookings();
      const interval = window.setInterval(() => void loadBookings(), 30_000);
      return () => {
        controller.abort();
        window.clearInterval(interval);
      };
    }
    const bookingsQuery = collection(db, "bookings");

    return onSnapshot(
      bookingsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache) return;
        const hasSeeded = markFirestoreCollectionSeen("smartroom_bookings_seeded");
        if (snapshot.empty) {
          const isLocal =
            window.location.hostname === "localhost" ||
            window.location.hostname === "127.0.0.1";
          if (!hasSeeded && isLocal) {
            console.log("Bookings collection is empty, seeding defaults...");
            INITIAL_BOOKINGS_MOCK.forEach(async (b) => {
              try {
                const start = b.startTime ? new Date(b.startTime) : new Date();
                const end = b.endTime ? new Date(b.endTime) : new Date();
                await setDoc(doc(db, "bookings", b.id), {
                  ...b,
                  startTime: start,
                  endTime: end,
                  createdAt: b.createdAt || new Date(),
                });
              } catch (e) {
                console.error("Failed to seed booking to Firestore", b.id, e);
              }
            });
          }
          setBookings([]);
        } else {
          const loadedBookings: Booking[] = [];
          snapshot.forEach((docSnap) => {
            // Skip any bookings that admin has locally deleted this session
            if (deletedBookingIdsRef.current.has(docSnap.id)) return;

            const data = docSnap.data();
            if (
              data.status === BookingStatus.NO_SHOW ||
              data.status === "MISSED_CHECK_IN"
            ) {
              if (
                data.status === BookingStatus.NO_SHOW &&
                !noShowRequestIdsRef.current.has(docSnap.id)
              ) {
                noShowRequestIdsRef.current.add(docSnap.id);
                void markBookingNoShow(docSnap.id).catch((e) => {
                  console.error(
                    "Failed to archive existing NO_SHOW booking:",
                    e,
                  );
                });
              }
              return;
            }

            const start =
              data.startTime && typeof data.startTime.toDate === "function"
                ? data.startTime.toDate()
                : new Date(data.startTime);
            const end =
              data.endTime && typeof data.endTime.toDate === "function"
                ? data.endTime.toDate()
                : new Date(data.endTime);

            const actualStart = parseFirestoreDate(data.actualStartTime);
            const actualEnd = parseFirestoreDate(data.actualEndTime);
            const createdAt = parseFirestoreDate(data.createdAt);
            const verificationEmailScheduledAt = parseFirestoreDate(
              data.verificationEmailScheduledAt,
            );
            const verificationWindowOpenedAt = parseFirestoreDate(
              data.verificationWindowOpenedAt,
            );
            const verificationWindowClosedAt = parseFirestoreDate(
              data.verificationWindowClosedAt,
            );

            loadedBookings.push({
              ...data,
              id: docSnap.id,
              startTime: start,
              endTime: end,
              createdAt,
              actualStartTime: actualStart,
              actualEndTime: actualEnd,
              verificationEmailScheduledAt,
              verificationWindowOpenedAt,
              verificationWindowClosedAt,
            } as Booking);
          });
          setBookings(loadedBookings);
        }
        setBookingsStatus("ready");
      },
      handleError,
    );
  }, [dashboardDataAttempt, portableBookingRefresh]);

  useEffect(() => {
    if (!isPortableMailApiEnabled()) return;

    const controller = new AbortController();
    const retryAfter = new Map<string, number>();
    let inFlight = false;
    let unavailable = false;

    const archiveMissedCheckIn = async () => {
      if (inFlight || unavailable) return;
      const now = Date.now();
      for (const [id, deadline] of retryAfter) {
        if (deadline <= now) retryAfter.delete(id);
      }
      const booking = bookingsRef.current.find(item =>
        (item.status === BookingStatus.PENDING || item.status === BookingStatus.CONFIRMED) &&
        !item.hasCheckedIn && !item.actualStartTime && !item.actualEndTime &&
        now > item.startTime.getTime() + VERIFICATION_WINDOW_AFTER_MS &&
        !retryAfter.has(item.id),
      );
      if (!booking) return;

      inFlight = true;
      retryAfter.set(booking.id, now + 60_000);
      try {
        const result = await archivePortableExpiredBooking(booking.id, controller.signal);
        if (controller.signal.aborted || result?.archived !== true || result.bookingId !== booking.id) return;

        portableBookingMutationVersion.current += 1;
        setBookings(current => current.filter(item => item.id !== booking.id));
      } catch (error) {
        if (controller.signal.aborted) return;
        const status = (error as { status?: number } | null)?.status;
        if (status === 404 || status === 405 || status === 501) {
          unavailable = true;
          setPortableArchiveUnavailable(true);
        }
        console.warn("Portable booking archive failed:", error);
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(() => void archiveMissedCheckIn(), 15_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  // 3. Archive and remove Firestore bookings that are not checked in within 15 minutes of scheduled start time.
  useEffect(() => {
    if (isPortableMailApiEnabled()) return;
    // FIX: archive ONE booking per tick to avoid Cloud Function rate limits.
    // bookingsRef.current stays fresh via a separate sync effect, no dependency needed here.
    const checkAutoCancellation = async () => {
      const nowTime = new Date();
      const bookingToCancel = bookingsRef.current.find((b) => {
        if (
          b.status === BookingStatus.REJECTED ||
          b.status === BookingStatus.NO_SHOW
        )
          return false;
        if (noShowRequestIdsRef.current.has(b.id)) return false;
        if (b.actualStartTime) return false; // Already checked in
        const cutoffTime = new Date(b.startTime.getTime() + 15 * 60 * 1000);
        return nowTime > cutoffTime;
      });

      if (!bookingToCancel) return;

      noShowRequestIdsRef.current.add(bookingToCancel.id);
      console.log(
        `Archiving missed check-in booking ${bookingToCancel.id} (${bookingToCancel.title}) after the allowed check-in window.`,
      );
      try {
        await markBookingNoShow(bookingToCancel.id);
        deletedBookingIdsRef.current.add(bookingToCancel.id);
        setBookings((prev) => prev.filter((b) => b.id !== bookingToCancel.id));
      } catch (e) {
        console.error("Failed to archive missed check-in booking:", e);
        noShowRequestIdsRef.current.delete(bookingToCancel.id);
      }
    };

    checkAutoCancellation();
    const interval = setInterval(checkAutoCancellation, 15000); // Check every 15 seconds
    return () => clearInterval(interval);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 3.5 Preserve past usage history by closing incomplete checked-in bookings at their scheduled end time
  useEffect(() => {
    // SQL-backed bookings are finalized by the Portable API's SQL maintenance job.
    // Do not try to write their records into the legacy Firestore collection.
    if (isPortableMailApiEnabled()) return;

    const finalizePastIncomplete = async () => {
      if (bookings.length === 0) return;
      const nowTime = new Date();
      const todayStart = new Date(
        nowTime.getFullYear(),
        nowTime.getMonth(),
        nowTime.getDate(),
      );

      const pastIncomplete = bookings.filter((b) => {
        const isBeforeToday = b.startTime < todayStart;
        if (!isBeforeToday) return false;

        if (b.status === BookingStatus.NO_SHOW) return false;
        if (!b.actualStartTime) return false;
        return !b.actualEndTime;
      });

      for (const b of pastIncomplete) {
        console.log(`Finalizing past incomplete booking ${b.id}`);
        try {
          await updateDoc(doc(db, "bookings", b.id), {
            actualEndTime: b.endTime,
          });
        } catch (e) {
          console.error("Failed to finalize past incomplete booking:", e);
        }
      }
    };

    finalizePastIncomplete();
  }, [bookings]);

  // 4. Clean up orphaned bookings (bookings where the room has been deleted)
  useEffect(() => {
    // Portable room deletion owns booking cleanup in the same SQL transaction.
    if (isPortableMailApiEnabled()) return;
    if (rooms.length > 0 && bookings.length > 0) {
      bookings.forEach(async (booking) => {
        const roomExists = rooms.some((r) => r.id === booking.roomId);
        if (!roomExists) {
          console.log(
            `Cleaning up orphaned booking ${booking.id} for non-existent room ${booking.roomId}`,
          );
          try {
            await deleteDoc(doc(db, "bookings", booking.id));
          } catch (e) {
            console.error("Failed to clean up orphaned booking:", e);
          }
        }
      });
    }
  }, [rooms, bookings]);

  // 5. Automatically reopen rooms after their temporary closure window ends.
  useEffect(() => {
    // Portable availability uses the closure window returned by SQL.
    if (isPortableMailApiEnabled()) return;
    rooms.forEach(async (room) => {
      if (!isRoomClosureExpired(room, roomStatusNow)) return;

      const cleanupKey = getClosureCleanupKey(room);

      if (expiredClosureCleanupKeysRef.current.has(cleanupKey)) return;
      expiredClosureCleanupKeysRef.current.add(cleanupKey);

      try {
        await updateDoc(doc(db, "rooms", room.id), {
          isClosed: false,
          closureReason: "",
          closureStartDate: "",
          closureEndDate: "",
          closureStartTime: BOOKING_START_HOUR,
          closureEndTime: 24,
        });
      } catch (e) {
        console.warn(
          "Failed to clear expired room closure; UI will still treat it as open:",
          e,
        );
      }
    });
  }, [rooms, roomStatusNow]);

  const handleBookRoom = (room: Room, dateStr?: string, hours?: number[]) => {
    setSelectedRoom(getEffectiveRoomStatus(room, roomStatusNow));
    setPreselectedDate(dateStr);
    setPreselectedHours(hours);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedRoom(null);
    setPreselectedDate(undefined);
    setPreselectedHours(undefined);
  };

  const handleAcceptTerms = () => {
    try {
      localStorage.setItem(TERMS_ACCEPTANCE_KEY, "true");
    } catch (e) {
      console.error(e);
    }
    setTermsAccepted(true);
  };

  const handleDeclineTerms = () => {
    setTermsAccepted(false);
  };

  const handleAdminLogoutToUserEntry = () => {
    setAdminUser(null);
    setTermsAccepted(getStoredTermsAcceptance());
    setIsAdminLoginModalOpen(false);
    try {
      localStorage.removeItem("smartroom_admin_user");
    } catch (e) {
      console.error(e);
    }
    navigateToView(USER_DEFAULT_VIEW);
  };

  const handleAdminLoginSuccessFromUser = () => {
    setIsAdminLoginModalOpen(false);
    setIsMobileDrawerOpen(false);
    navigateToView("admin");
  };

  const isMissedCheckInBooking = (booking: Booking, now: Date) =>
    isBookingNoCheckIn(booking, now);

  const activeBookings = useMemo(
    () =>
      bookings.filter(
        (booking) => !isMissedCheckInBooking(booking, roomStatusNow),
      ),
    [bookings, roomStatusNow],
  );

  const handleRequestBookingCancellation = (booking: Booking, action: PortableBookingAction) => {
    if (!booking.canCancel || !booking.bookingVersion) return;
    setOwnerBookingAction({ booking, action });
  };

  const refreshPortableAvailability = () => setPortableBookingRefresh(attempt => attempt + 1);

  const finishBookingOwnerAction = (result: BookingOwnerActionResult) => {
    portableBookingMutationVersion.current += 1;
    setBookings(previous => previous.map(current => {
      if (current.id !== result.bookingId || (current.bookingVersion && current.bookingVersion > result.bookingVersion)) return current;
      return {
        ...current,
        status: result.status as BookingStatus,
        endTime: new Date(result.endTime),
        actualEndTime: result.actualEndTime ? new Date(result.actualEndTime) : undefined,
        bookingVersion: result.bookingVersion,
      };
    }));
    refreshPortableAvailability();
    setOwnerBookingAction(null);
    showNotification(result.action === "ended-early"
      ? uiText(language, "Booking ended early and the remaining room time was released.", "สิ้นสุดการจองและคืนเวลาที่เหลือแล้ว", "予約を早めに終了し、残りの時間枠を解放しました。", "已提前結束預約並釋出剩餘時段。", "已提前结束预订并释放剩余时段。")
      : uiText(language, "Booking cancelled and the room time was released.", "ยกเลิกการจองและคืนเวลาจองแล้ว", "予約をキャンセルし、時間枠を解放しました。", "已取消預約並釋出時段。", "已取消预订并释放时段。"), "success");
  };


  const handleDeleteBooking = async (id: string) => {
    const isPortable = isPortableMailApiEnabled();
    if (isPortable && (pendingPortableBookingDeletes.current.has(id) || deletedBookingIdsRef.current.has(id))) return;
    let confirmed = false;
    setConfirmModal({
      isOpen: true,
      title: uiText(language, "Confirm Delete Booking", "ยืนยันการลบการจอง", "予約の削除を確認", "確認刪除預約", "确认删除预订"),
      message: t.confirmDeleteBooking,
      isDanger: true,
      confirmText: uiText(language, "Delete", "ลบ", "削除", "刪除", "删除"),
      cancelText: "Cancel",
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        if (isPortable) {
          if (confirmed || pendingPortableBookingDeletes.current.has(id) || deletedBookingIdsRef.current.has(id)) return;
          confirmed = true;
          pendingPortableBookingDeletes.current.add(id);
          try {
            const result = await deletePortableAdminBooking(id);
            if (result?.deleted !== true || result.bookingId !== id) {
              throw new Error(uiText(language, "The Portable API did not confirm deletion.", "Portable API ไม่ได้ยืนยันการลบ", "Portable APIから削除の確認がありませんでした。", "Portable API 未確認刪除。", "Portable API 未确认删除。"));
            }
            portableBookingMutationVersion.current += 1;
            deletedBookingIdsRef.current.add(id);
            setBookings(previous => previous.filter(booking => booking.id !== id));
            setPortableAdminBookings(previous => previous.filter(booking => booking.id !== id));
            showNotification(uiText(language, "Booking successfully deleted", "ลบการจองเรียบร้อย", "予約を削除しました", "已刪除預約", "已删除预订"), "success");
          } catch (error) {
            const details = error instanceof Error ? error.message : String(error);
            showNotification(`${uiText(language, "Booking deletion failed", "ลบการจองไม่สำเร็จ", "予約を削除できませんでした", "無法刪除預約", "无法删除预订")}. ${details}`, "error");
          } finally {
            pendingPortableBookingDeletes.current.delete(id);
          }
          return;
        }

        try {
          if (adminUser) {
            const deleteBookingAsAdmin = httpsCallable(
              functions,
              "deleteBookingAsAdmin",
            );
            await deleteBookingAsAdmin({
              bookingId: id,
              admin: getAdminAuthPayload(adminUser),
            });
          } else {
            await deleteDoc(doc(db, "bookings", id));
          }
          deletedBookingIdsRef.current.add(id);
          setBookings((prev) => prev.filter((b) => b.id !== id));
          showNotification(uiText(language, "Booking successfully deleted", "ลบการจองเรียบร้อย", "予約を削除しました", "已刪除預約", "已删除预订"), "success");
        } catch (e) {
          const err = getFirebaseErrorDetails(e);
          if (
            err.code === "not-found" ||
            (err.message && err.message.toLowerCase().includes("not found"))
          ) {
            deletedBookingIdsRef.current.add(id);
            setBookings((prev) => prev.filter((b) => b.id !== id));
            showNotification(uiText(language, "Booking successfully deleted", "ลบการจองเรียบร้อย", "予約を削除しました", "已刪除預約", "已删除预订"), "success");
            return;
          }
          console.error("Delete failed", {
            itemType: "booking",
            collection: "bookings",
            documentId: id,
            code: err.code,
            message: err.message,
            details: err.details,
          });
          showNotification(`${uiText(language, "Booking delete failed: ", "ลบการจองไม่สำเร็จ: ", "予約を削除できませんでした：", "刪除預約失敗：", "删除预订失败：")}${err.message}`, "error");
          try {
            handleFirestoreError(e, OperationType.DELETE, `bookings/${id}`);
          } catch (loggingError) {}
        }
      },
    });
  };
  const mutatePortableAdminBooking = async (
    operation: "edit_booking" | "approve_booking" | "reject_booking",
    bookingId: string,
    fields?: Partial<Booking>,
    expectedBookingVersion?: string,
  ) => {
    const scope = portableAdminBookingScope.current;
    const { booking } = await runPortableAdminTool<{ booking: PortableBooking }>(operation, {
      bookingId,
      ...(fields && { fields: serializeBookingFields(fields) }),
      ...(expectedBookingVersion && { expectedBookingVersion }),
    });
    const updated = parsePortableBooking(booking);
    portableBookingMutationVersion.current += 1;
    if (scope === portableAdminBookingScope.current) {
      setPortableAdminBookings(current => current.map(previous => previous.id === updated.id ? updated : previous));
    }
    refreshPortableAvailability();
  };

  const handleUpdateBooking = async (
    id: string,
    updatedFields: Partial<Booking>,
    expectedBookingVersion?: string,
  ) => {
    try {
      if (isPortableMailApiEnabled()) {
        await mutatePortableAdminBooking("edit_booking", id, updatedFields, expectedBookingVersion);
      } else {
        await updateFirestoreBookingWithConcurrency(id, updatedFields);
        setBookings((current) =>
          current.map((booking) =>
            booking.id === id ? { ...booking, ...updatedFields } : booking,
          ),
        );
      }
      showNotification(
        uiText(language, "Booking successfully updated", "แก้ไขข้อมูลการจองสำเร็จแล้ว", "予約を更新しました", "已更新預約", "已更新预订"),
        "success",
      );
      return true;
    } catch (e) {
      console.error("Failed to update booking:", e);
      if (isBookingConflictError(e)) {
        showNotification(
          uiText(language, "This room is already booked for the selected time.", "ช่วงเวลานี้มีการจองห้องแล้ว", "選択した時間はすでに予約されています。", "此會議室在所選時段已有預約。", "此会议室在所选时段已有预订。"),
          "error",
        );
        return false;
      }
      showNotification(
        uiText(language, `Update failed: ${e instanceof Error ? e.message : String(e)}`, `แก้ไขข้อมูลไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`, `更新できませんでした：${e instanceof Error ? e.message : String(e)}`, `更新失敗：${e instanceof Error ? e.message : String(e)}`, `更新失败：${e instanceof Error ? e.message : String(e)}`),
        "error",
      );
      try {
        handleFirestoreError(e, OperationType.UPDATE, `bookings/${id}`);
      } catch (loggingError) {}
      return false;
    }
  };

  const handleApproveBooking = async (id: string) => {
    try {
      if (isPortableMailApiEnabled()) {
        await mutatePortableAdminBooking("approve_booking", id);
      } else {
        await updateDoc(doc(db, "bookings", id), {
          status: BookingStatus.CONFIRMED,
        });
      }
      showNotification(
        uiText(language, "Booking approved successfully", "อนุมัติการจองเรียบร้อยแล้ว", "予約を承認しました", "已核准預約", "已批准预订"),
        "success",
      );
    } catch (e) {
      console.error("Failed to approve booking:", e);
      showNotification(
        uiText(language, `Approval failed: ${e instanceof Error ? e.message : String(e)}`, `อนุมัติไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`, `承認できませんでした：${e instanceof Error ? e.message : String(e)}`, `核准失敗：${e instanceof Error ? e.message : String(e)}`, `批准失败：${e instanceof Error ? e.message : String(e)}`),
        "error",
      );
      try {
        handleFirestoreError(e, OperationType.UPDATE, `bookings/${id}`);
      } catch (loggingError) {}
    }
  };

  const handleVerifyBooking = async (id: string) => {
    const isPortable = isPortableMailApiEnabled();
    const scope = portableAdminBookingScope.current;
    try {
      if (isPortable) {
        await runPortableAdminTool("update_booking_verify_status", {
          bookingIds: [id],
          targetStatus: "VERIFIED",
        });
      } else {
        const adminPayload = adminUser ? getAdminAuthPayload(adminUser) : null;
        if (adminPayload) {
          const runTool = httpsCallable(functions, "runInternalAdminTool");
          await runTool({
            tool: "update_booking_verify_status",
            payload: {
              bookingIds: [id],
              targetStatus: "VERIFIED",
            },
            admin: adminPayload,
          });
        } else {
          await updateDoc(doc(db, "bookings", id), {
            status: BookingStatus.VERIFIED,
            verifiedAt: serverTimestamp(),
            actualStartTime: serverTimestamp(),
            actualEndTime: deleteField(),
            verificationMethod: "admin",
          });
        }
      }
      const updateVerified = (prev: Booking[]) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                status: BookingStatus.VERIFIED,
                verifiedAt: new Date(),
                actualStartTime: new Date(),
              }
            : b,
        );
      if (isPortable) {
        portableBookingMutationVersion.current += 1;
        if (scope === portableAdminBookingScope.current) setPortableAdminBookings(updateVerified);
        refreshPortableAvailability();
      } else setBookings(updateVerified);
      showNotification(
        isPortable
          ? uiText(language, "Booking marked as verified.", "ทำเครื่องหมายการจองว่ายืนยันแล้ว", "予約を確認済みにしました。", "已將預約標記為已確認。", "已将预订标记为已确认。")
          : uiText(language, "Booking verified successfully", "ยืนยันการใช้งานห้องเรียบร้อยแล้ว", "利用を確認しました", "已確認使用會議室", "已确认使用会议室"),
        "success",
      );
    } catch (e) {
      console.error("Failed to verify booking:", e);
      showNotification(
        uiText(language, `Verification failed: ${e instanceof Error ? e.message : String(e)}`, `ยืนยันไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`, `確認に失敗しました：${e instanceof Error ? e.message : String(e)}`, `確認失敗：${e instanceof Error ? e.message : String(e)}`, `确认失败：${e instanceof Error ? e.message : String(e)}`),
        "error",
      );
    }
  };

  const handleRejectBooking = async (id: string) => {
    setConfirmModal({
      isOpen: true,
      title: uiText(language, "Reject Booking Request", "ปฏิเสธคำขอการจอง", "予約申請を却下", "拒絕預約申請", "拒绝预订申请"),
      message: t.confirmRejectBooking,
      isDanger: true,
      confirmText: uiText(language, "Reject", "ปฏิเสธ", "却下", "拒絕", "拒绝"),
      cancelText: uiText(language, "Cancel", "ยกเลิก", "キャンセル", "取消", "取消"),
      onConfirm: async () => {
        try {
          if (isPortableMailApiEnabled()) {
            await mutatePortableAdminBooking("reject_booking", id);
          } else {
            const adminPayload = adminUser
              ? getAdminAuthPayload(adminUser)
              : null;
            if (adminPayload) {
              const runTool = httpsCallable(functions, "runInternalAdminTool");
              await runTool({
                tool: "update_booking_verify_status",
                payload: {
                  bookingIds: [id],
                  targetStatus: "REJECTED",
                },
                admin: adminPayload,
              });
            } else {
              await updateDoc(doc(db, "bookings", id), {
                status: BookingStatus.REJECTED,
              });
            }
          }
          if (!isPortableMailApiEnabled()) {
            setBookings((prev) =>
              prev.map((b) =>
                b.id === id ? { ...b, status: BookingStatus.REJECTED } : b,
              ),
            );
          }
          showNotification(
            uiText(language, "Booking rejected successfully", "ปฏิเสธการจองสำเร็จ", "予約を却下しました", "已拒絕預約", "已拒绝预订"),
            "success",
          );
        } catch (e) {
          console.error("Failed to reject booking:", e);
          showNotification(
            uiText(language, `Rejection failed: ${e instanceof Error ? e.message : String(e)}`, `การปฏิเสธไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`, `却下できませんでした：${e instanceof Error ? e.message : String(e)}`, `拒絕失敗：${e instanceof Error ? e.message : String(e)}`, `拒绝失败：${e instanceof Error ? e.message : String(e)}`),
            "error",
          );
          try {
            handleFirestoreError(e, OperationType.UPDATE, `bookings/${id}`);
          } catch (loggingError) {}
        }
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  // Room Management Handlers
  const getLocalDateString = (date: Date) => {
    const offset = date.getTimezoneOffset();
    const localDate = new Date(date.getTime() - offset * 60 * 1000);
    return localDate.toISOString().split("T")[0];
  };

  const getBookingHourSlots = (startTime: Date, endTime: Date) => {
    const slots: number[] = [];
    for (let hour = startTime.getHours(); hour < endTime.getHours(); hour++) {
      slots.push(hour);
    }
    return slots;
  };

  const hasClosedBookingSlot = (
    room: Room | undefined,
    startTime: Date,
    endTime: Date,
  ) => {
    if (!room) return false;
    const dateStr = getLocalDateString(startTime);
    return getBookingHourSlots(startTime, endTime).some(
      (hour) => isRoomClosedAt(room, dateStr, hour, roomStatusNow).closed,
    );
  };

  const buildMaintenanceHistoryRecord = (
    room: Room,
  ): RoomMaintenanceRecord | null => {
    if (!room.isClosed) return null;

    const today = getLocalDateString(new Date());
    const startDate = room.closureStartDate || today;
    const endDate = room.closureEndDate || startDate;
    const startTime =
      room.closureStartTime !== undefined
        ? room.closureStartTime
        : BOOKING_START_HOUR;
    const endTime =
      room.closureEndTime !== undefined
        ? room.closureEndTime
        : BOOKING_END_HOUR;
    const reason = room.closureReason || "Maintenance";
    const historyId = [room.id, startDate, endDate, startTime, endTime, reason]
      .join("_")
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .slice(0, 180);

    return {
      id: historyId,
      roomId: room.id,
      roomName: room.name,
      reason,
      startDate,
      endDate,
      startTime,
      endTime,
      createdAt: new Date(),
    };
  };

  const upsertMaintenanceHistoryRecord = (record: RoomMaintenanceRecord) => {
    setMaintenanceHistory((prev) => {
      const withoutExisting = prev.filter((item) => item.id !== record.id);
      return [...withoutExisting, record];
    });
  };

  const withRoomMaintenanceHistory = (
    room: Room,
    record: RoomMaintenanceRecord | null,
  ): Room => {
    if (!record) return room;
    const existingHistory = Array.isArray(room.maintenanceHistory)
      ? room.maintenanceHistory
      : [];
    return {
      ...room,
      maintenanceHistory: [
        ...existingHistory.filter((item) => item.id !== record.id),
        record,
      ],
    };
  };

  const getAdminSessionPayload = () => {
    if (!adminUser) {
      throw new Error(
        uiText(language, "Please sign in as Admin again.", "กรุณาเข้าสู่ระบบแอดมินอีกครั้ง", "管理者として再度ログインしてください。", "請重新登入管理員帳號。", "请重新登录管理员账号。"),
      );
    }

    return {
      id: adminUser.id,
      firestoreDocId: (adminUser as any).firestoreDocId || adminUser.id,
      username: adminUser.username,
      password: adminUser.password || "",
      role: adminUser.role,
    };
  };

  const serializeMaintenanceRecord = (record: RoomMaintenanceRecord | null) => {
    if (!record) return null;
    return {
      id: record.id,
      roomId: record.roomId,
      roomName: record.roomName,
      reason: record.reason,
      startDate: record.startDate,
      endDate: record.endDate,
      startTime: record.startTime,
      endTime: record.endTime,
    };
  };

  const saveRoomAsAdmin = async (
    room: Room,
    maintenanceRecord: RoomMaintenanceRecord | null,
  ) => {
    const saveRoom = httpsCallable(functions, "saveRoomAsAdmin");
    await saveRoom({
      admin: getAdminSessionPayload(),
      room: {
        id: room.id,
        name: room.name,
        type: room.type,
        capacity: room.capacity,
        amenities: room.amenities,
        imageUrl: room.imageUrl,
        isClosed: room.isClosed || false,
        closureReason: room.closureReason || "",
        closureStartDate: room.closureStartDate || "",
        closureEndDate: room.closureEndDate || "",
        closureStartTime: room.closureStartTime ?? BOOKING_START_HOUR,
        closureEndTime: room.closureEndTime ?? BOOKING_END_HOUR,
      },
      maintenanceRecord: serializeMaintenanceRecord(maintenanceRecord),
    });
  };

  const handleAddRoom = async (newRoom: Room) => {
    const historyRecord = buildMaintenanceHistoryRecord(newRoom);
    const roomToSave = withRoomMaintenanceHistory(newRoom, historyRecord);
    try {
      await saveRoomAsAdmin(roomToSave, historyRecord);
      if (historyRecord) {
        upsertMaintenanceHistoryRecord(historyRecord);
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, `rooms/${roomToSave.id}`);
    }
  };

  const handleUpdateRoom = async (updatedRoom: Room) => {
    const previousRoom = rooms.find((room) => room.id === updatedRoom.id);
    const closingRecord = updatedRoom.isClosed
      ? buildMaintenanceHistoryRecord(updatedRoom)
      : previousRoom?.isClosed
        ? buildMaintenanceHistoryRecord({
            ...previousRoom,
            closureEndDate:
              previousRoom.closureEndDate || getLocalDateString(new Date()),
          })
        : null;
    const roomToSave = withRoomMaintenanceHistory(updatedRoom, closingRecord);
    try {
      await saveRoomAsAdmin(roomToSave, closingRecord);
      if (closingRecord) {
        upsertMaintenanceHistoryRecord(closingRecord);
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `rooms/${roomToSave.id}`);
    }
  };

  const handleDeleteRoom = async (id: string) => {
    setConfirmModal({
      isOpen: true,
      title: uiText(language, "Confirm Delete Room", "ยืนยันการลบห้อง", "会議室の削除を確認", "確認刪除會議室", "确认删除会议室"),
      message: t.confirmDeleteRoom,
      isDanger: true,
      confirmText: uiText(language, "Delete Room", "ลบห้อง", "会議室を削除", "刪除會議室", "删除会议室"),
      cancelText: "Cancel",
      onConfirm: async () => {
        const room = rooms.find((item) => item.id === id);
        try {
          const deleteRoomAsAdmin = httpsCallable(
            functions,
            "deleteRoomAsAdmin",
          );
          await deleteRoomAsAdmin({ roomId: id });
          setRooms((prev) => prev.filter((item) => item.id !== id));
          setBookings((prev) =>
            prev.filter((booking) => booking.roomId !== id),
          );
          showNotification(
            uiText(language, `Room ${room?.name || id} deleted successfully`, `ลบห้อง ${room?.name || id} เรียบร้อย`, `会議室「${room?.name || id}」を削除しました`, `已刪除會議室「${room?.name || id}」`, `已删除会议室“${room?.name || id}”`),
            "success",
          );
        } catch (e) {
          const err = getFirebaseErrorDetails(e);
          console.error("Delete failed", {
            itemType: "room",
            collection: "rooms",
            documentId: id,
            roomName: room?.name,
            code: err.code,
            message: err.message,
            details: err.details,
          });
          showNotification(`${uiText(language, "Room delete failed: ", "ลบห้องไม่สำเร็จ: ", "会議室を削除できませんでした：", "刪除會議室失敗：", "删除会议室失败：")}${err.message}`, "error");
          try {
            handleFirestoreError(e, OperationType.DELETE, `rooms/${id}`);
          } catch (loggingError) {}
        }
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };
  const sendVerificationEmail = async (bookingId: string, email?: string) => {
    if (!isYageoEmail(email)) {
      return null;
    }

    if (isPortableMailApiEnabled()) {
      return sendPortableBookingVerificationEmail(
        bookingId,
        email!.trim().toLowerCase(),
      );
    }

    const sendEmail = httpsCallable(functions, "sendBookingVerificationEmail");
    const response = await sendEmail({
      bookingId,
      email: email!.trim().toLowerCase(),
      appUrl: APP_BASE_URL,
    });
    return response.data as {
      bookingId?: string;
      scheduledAt?: string;
      windowStart?: string;
      windowEnd?: string;
      sentAt?: string;
      verifyUrl?: string;
      status?: "queued" | "sent";
    };
  };

  const verifyYageoMailbox = async (email: string): Promise<PortableMailboxUser | undefined> => {
    const data = isPortableMailApiEnabled()
      ? await lookupPortableMailbox(email)
      : ((await httpsCallable(functions, "lookupYageoMailbox")({ email }))
          .data as PortableMailboxLookupResponse);

    if (!data.exists) {
      throw new Error(uiText(language, "No active YAGEO mailbox matched this email address.", "ไม่พบอีเมล YAGEO ที่เปิดใช้งานตรงกับที่อยู่นี้", "一致する有効なYAGEOメールボックスがありません。", "找不到符合此位址的有效 YAGEO 信箱。", "找不到与此地址匹配的有效 YAGEO 邮箱。"));
    }
    return data.user;
  };

  const markBookingNoShow = async (bookingId: string) => {
    const markNoShow = httpsCallable(functions, "markBookingNoShow");
    await markNoShow({ bookingId });
  };

  const handleConfirmBooking = async (
    roomOrBookingData: any,
    optionalData?: {
      title: string;
      organizer: string;
      department: string;
      employeeId: string;
      date: string;
      selectedHours: number[];
    },
  ): Promise<boolean> => {
    const isPortable = isPortableMailApiEnabled();
    if (isPortable && optionalData !== undefined) {
      showNotification(
        uiText(language, "Use the Timeline Grid to book in Portable mode. The legacy room form is unavailable.", "กรุณาจองผ่านตารางเวลาในโหมด Portable แบบฟอร์มเดิมไม่พร้อมใช้งาน", "Portableモードではタイムライングリッドから予約してください。旧予約フォームは利用できません。", "請在 Portable 模式透過時段表預約。舊版預約表單無法使用。", "请在 Portable 模式下通过时段表预订。旧版预订表单不可用。"),
        "error",
      );
      return false;
    }

    try {
      if (isPortable && !portableNetworkReady) {
        showNotification(
          uiText(language, "The system is not configured. Please allow local network access before booking a room.", "ระบบยังไม่ถูกตั้งค่า คุณจะไม่สามารถจองห้องได้ กรุณาอนุญาตการเข้าถึงเครือข่ายภายในก่อน", "予約するにはローカルネットワークへのアクセスを許可してください。", "請先允許存取區域網路，再預約會議室。", "请先允许访问本地网络，再预订会议室。"),
          "error",
        );
        return false;
      }
      if (optionalData === undefined) {
        // Direct booking data passed from Dashboard inline booking form
        const bookingData = roomOrBookingData;
        const ranges: BookingTimeRange[] = Array.isArray(bookingData.ranges)
          ? [...bookingData.ranges]
          : [{ startTime: bookingData.startTime, endTime: bookingData.endTime }];
        const hasValidBookingTimes = ranges.length > 0 &&
          ranges.length <= BOOKING_END_HOUR - BOOKING_START_HOUR &&
          ranges.every(range => range && (isPortable
            ? range.startTime instanceof Date && Number.isFinite(+range.startTime) &&
              range.endTime instanceof Date && Number.isFinite(+range.endTime)
            : isFullBookingHour(range.startTime) && isFullBookingHour(range.endTime)));

        if (!hasValidBookingTimes) {
          showNotification(
            uiText(language, "Please choose full-hour booking times within 07:00 and 19:00.", "กรุณาเลือกเวลาเป็นรายชั่วโมงเต็มภายในช่วง 07:00 - 19:00", "07:00～19:00の範囲で、1時間単位の枠を選択してください。", "請在 07:00 至 19:00 間選擇整點時段。", "请在 07:00 至 19:00 之间选择整点时段。"),
            "error",
          );
          return false;
        }

        ranges.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
        const bookingDayStart = new Date(ranges[0].startTime);
        bookingDayStart.setHours(BOOKING_START_HOUR, 0, 0, 0);
        const bookingDayEnd = new Date(ranges[0].startTime);
        bookingDayEnd.setHours(BOOKING_END_HOUR, 0, 0, 0);
        if (isPortable) {
          const date = bangkokBookingDate(+ranges[0].startTime);
          bookingDayStart.setTime(bangkokHour(date, BOOKING_START_HOUR));
          bookingDayEnd.setTime(bangkokHour(date, BOOKING_END_HOUR));
        }

        if (
          ranges.some(({ startTime, endTime }, index) =>
            startTime < bookingDayStart || endTime > bookingDayEnd || endTime <= startTime ||
            (index > 0 && startTime < ranges[index - 1].endTime)
          )
        ) {
          showNotification(
            uiText(language, "Rooms can only be booked between 07:00 and 19:00.", "สามารถจองห้องได้เฉพาะเวลา 07:00 - 19:00 เท่านั้น", "予約できる時間は07:00～19:00です。", "僅能預約 07:00 至 19:00 的時段。", "仅可预订 07:00 至 19:00 的时段。"),
            "error",
          );
          return false;
        }

        const roomForBooking =
          effectiveRooms.find((room) => room.id === bookingData.roomId) ||
          rooms.find((room) => room.id === bookingData.roomId);
        if (
          !isPortable && ranges.some(({ startTime, endTime }) => hasClosedBookingSlot(roomForBooking, startTime, endTime))
        ) {
          showNotification(
            uiText(language, "Cannot book during a temporary disabled period.", "ไม่สามารถจองช่วงเวลาที่ห้องปิดใช้งานชั่วคราวได้", "利用停止中の時間帯は予約できません。", "暫停使用期間無法預約。", "暂停使用期间无法预订。"),
            "error",
          );
          return false;
        }

        // Check for double-bookings
        const isOverlapping = activeBookings.some(b =>
          b.roomId === bookingData.roomId &&
          b.status !== BookingStatus.REJECTED &&
          ranges.some(({ startTime, endTime }) => b.startTime < endTime && b.endTime > startTime),
        );

        if (!isPortable && isOverlapping) {
          return false;
        }

        const normalizedBookingEmail = isYageoEmail(bookingData.email)
          ? bookingData.email.trim().toLowerCase()
          : "";
        if (!normalizedBookingEmail) {
          showNotification(
            uiText(language, "Please enter a valid @yageo.com email address.", "กรุณากรอกอีเมล @yageo.com ที่ถูกต้อง", "有効な @yageo.com のメールアドレスを入力してください。", "請輸入有效的 @yageo.com 電子郵件地址。", "请输入有效的 @yageo.com 电子邮箱地址。"),
            "error",
          );
          return false;
        }

        let verifiedMailbox: PortableMailboxUser | undefined;
        try {
          verifiedMailbox = await verifyYageoMailbox(normalizedBookingEmail);
        } catch (lookupError) {
          console.error("YAGEO mailbox lookup failed:", lookupError);
          showNotification(
            uiText(language, "Cannot verify this YAGEO mailbox. Please check the email address.", "ไม่สามารถยืนยันอีเมล YAGEO นี้ กรุณาตรวจสอบที่อยู่อีเมล", "このYAGEOメールボックスを確認できません。アドレスを確認してください。", "無法驗證此 YAGEO 信箱，請確認電子郵件地址。", "无法验证此 YAGEO 邮箱，请确认电子邮箱地址。"),
            "error",
          );
          return false;
        }

        const createdAt = new Date();
        const bookingFields = {
          roomId: bookingData.roomId,
          title: bookingData.title,
          organizer: bookingData.organizer,
          department: bookingData.department,
          employeeId: bookingData.employeeId,
          deskNumber: bookingData.deskNumber || "",
          emailDisplayName: bookingData.emailDisplayName || "",
          emailJobTitle: verifiedMailbox?.jobTitle?.trim() || bookingData.emailJobTitle || "",
          emailDepartment: bookingData.emailDepartment || "",
          createdByUid: auth.currentUser?.uid || "",
          email: normalizedBookingEmail,
          status: BookingStatus.CONFIRMED,
          createdAt,
        };
        const newBookings = ranges.map(({ startTime, endTime }) => {
          const reminderTime = new Date(startTime.getTime() - VERIFICATION_WINDOW_BEFORE_MS);
          const scheduledAt = reminderTime > createdAt ? reminderTime : null;
          return {
            ...bookingFields,
            id: Math.random().toString(36).slice(2, 11),
            startTime,
            endTime,
            verificationEmailStatus: scheduledAt ? "queued" : "skipped",
            verificationEmailScheduledAt: scheduledAt,
            verificationWindowOpenedAt: scheduledAt,
            verificationWindowClosedAt: endTime,
          };
        });
        const [firstBooking] = newBookings;

        if (isPortable) {
          const serialized = newBookings.map((booking, index) => {
            const { mode, latestStartTime } = ranges[index];
            return { ...serializeBookingFields({ ...booking, mode, latestStartTime }), notificationLanguage: language };
          });
          const saved = serialized.length === 1
            ? [(await createPortableBooking(serialized[0])).booking]
            : (await createPortableBookingBatch(serialized)).bookings;
          const portableBookings = saved.map(parsePortableBooking);
          const savedIds = new Set(portableBookings.map(booking => booking.id));
          portableBookingMutationVersion.current += 1;
          setBookings(previous => [
            ...previous.filter(booking => !savedIds.has(booking.id)),
            ...portableBookings,
          ]);
          if (bookingData.showSuccessDialog !== false) {
            setBookingConfirmationModal({ isOpen: true, ...getPortableBookingConfirmation(portableBookings, language) });
          }
          return true;
        }
        if (newBookings.length === 1) {
          await createFirestoreBookingWithConcurrency(firstBooking);
        } else {
          await httpsCallable(functions, "saveBookingWithConcurrency")({
            operation: "createBatch",
            bookings: newBookings.map(serializeBookingFields),
          });
        }

        if (bookingData.showSuccessDialog !== false) {
          showBookingConfirmationModal(
            firstBooking.startTime,
            firstBooking.verificationEmailScheduledAt ? "queued" : undefined,
            newBookings.length,
          );
        }
        return true;
      } else {
        // The two-argument legacy form runs only in non-Portable mode.
        const room = roomOrBookingData as Room;
        const data = optionalData;
        const [y, m, d] = data.date.split("-").map(Number);
        const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0);
        const dayEnd = new Date(y, m - 1, d, 23, 59, 59, 999);

        if (
          data.selectedHours.some(
            (hour) =>
              !Number.isInteger(hour) ||
              hour < BOOKING_START_HOUR ||
              hour >= BOOKING_END_HOUR,
          )
        ) {
          showNotification(
            uiText(language, "Rooms can only be booked between 07:00 and 19:00.", "สามารถจองห้องได้เฉพาะเวลา 07:00 - 19:00 เท่านั้น", "予約できる時間は07:00～19:00です。", "僅能預約 07:00 至 19:00 的時段。", "仅可预订 07:00 至 19:00 的时段。"),
            "error",
          );
          return false;
        }

        if (
          data.selectedHours.some(
            (hour) =>
              isRoomClosedAt(room, data.date, hour, roomStatusNow).closed,
          )
        ) {
          showNotification(
            uiText(language, "Cannot book during a temporary disabled period.", "ไม่สามารถจองช่วงเวลาที่ห้องปิดใช้งานชั่วคราวได้", "利用停止中の時間帯は予約できません。", "暫停使用期間無法預約。", "暂停使用期间无法预订。"),
            "error",
          );
          return false;
        }

        // Find all existing non-rejected bookings for this room on this date that haven't been checked in
        const existingDateRoomBookings = activeBookings.filter(
          (b) =>
            b.roomId === room.id &&
            b.status !== BookingStatus.REJECTED &&
            b.startTime < dayEnd &&
            b.endTime > dayStart &&
            !b.actualStartTime,
        );

        // Delete them all to update or release
        for (const b of existingDateRoomBookings) {
          await deleteDoc(doc(db, "bookings", b.id));
        }

        if (data.selectedHours.length === 0) {
          setIsModalOpen(false);
          setSelectedRoom(null);
          showNotification(
            uiText(language, "Booking released successfully", "ยกเลิกการเข้าร่วมและคืนเวลาจองห้องเรียบร้อย", "予約を解除しました", "已釋出預約時段", "已释放预订时段"),
            "success",
          );
          return true;
        }

        // Group selected hours into contiguous segments to create minimal bookings
        const sorted = [...data.selectedHours].sort((a, b) => a - b);
        const segments: { startHour: number; endHour: number }[] = [];

        let currentStart = sorted[0];
        let currentEnd = sorted[0] + 1;

        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i] === currentEnd) {
            currentEnd = sorted[i] + 1;
          } else {
            segments.push({ startHour: currentStart, endHour: currentEnd });
            currentStart = sorted[i];
            currentEnd = sorted[i] + 1;
          }
        }
        segments.push({ startHour: currentStart, endHour: currentEnd });

        for (const seg of segments) {
          const start = new Date(y, m - 1, d, seg.startHour, 0);
          const end = new Date(y, m - 1, d, seg.endHour, 0);
          const newBookingId = Math.random().toString(36).substr(2, 9);

          const newBooking = {
            id: newBookingId,
            roomId: room.id,
            title: data.title,
            organizer: data.organizer,
            department: data.department,
            employeeId: data.employeeId,
            deskNumber: (data as any).deskNumber || "",
            startTime: start,
            endTime: end,
            status: BookingStatus.CONFIRMED, // Automatically confirm new bookings
            createdAt: new Date(),
          };

          await createFirestoreBookingWithConcurrency(newBooking);
        }
        setIsModalOpen(false);
        setSelectedRoom(null);
        const firstSegmentStart = new Date(y, m - 1, d, sorted[0], 0);
        showBookingConfirmationModal(firstSegmentStart);
        return true;
      }
    } catch (e) {
      if (isBookingConflictError(e)) {
        showNotification(
          uiText(language, "This room was just booked by someone else. Please choose another time.", "ช่วงเวลานี้มีการจองห้องแล้ว กรุณาเลือกเวลาอื่น", "この時間は先に予約されました。別の時間を選択してください。", "此時段剛被他人預約，請選擇其他時段。", "此时段刚被他人预订，请选择其他时段。"),
          "error",
        );
        return false;
      }
      if (isPortable) {
        const code = (e as { code?: string } | null)?.code;
        const message = code === "insufficient-booking-duration"
          ? uiText(language, "The selected range is too short. Select more time or choose another range.", "ช่วงเวลาที่เลือกสั้นเกินไป โปรดเลือกเวลาเพิ่มหรือเลือกช่วงเวลาอื่น", "選択した時間が短すぎます。時間を延ばすか、別の時間帯を選択してください。", "選取的時段太短。請增加時間或選擇其他時段。", "所选时段太短。请增加时间或选择其他时段。")
          : code === "stale-booking-time" || code === "booking-room-closed" || code === "outside-booking-hours"
            ? uiText(language, "This time is no longer bookable. Check the schedule and select another time.", "ไม่สามารถจองช่วงเวลานี้ได้แล้ว โปรดตรวจสอบตารางและเลือกเวลาใหม่", "この時間帯は予約できません。予定を確認し、別の時間帯を選択してください。", "此時段已無法預約。請查看行程並選擇其他時段。", "此时段已无法预订。请查看日程并选择其他时段。")
            : uiText(language, "The booking could not be saved. Please try again.", "บันทึกการจองไม่สำเร็จ โปรดลองอีกครั้ง", "予約を保存できませんでした。もう一度お試しください。", "無法儲存預約。請再試一次。", "无法保存预订。请重试。");
        refreshPortableAvailability();
        showNotification(message, "error");
        return false;
      }
      handleFirestoreError(e, OperationType.CREATE, "bookings");
      return false;
    }
  };

  const filteredRooms =
    filterType === "All"
      ? effectiveRooms
      : effectiveRooms.filter((room) => room.type === filterType);

  const currentActiveFilterType = useMemo(() => {
    if (selectedRoomId === "ALL") {
      return filterType;
    }
    const selRoom = effectiveRooms.find((r) => r.id === selectedRoomId);
    return selRoom ? selRoom.type : filterType;
  }, [selectedRoomId, filterType, effectiveRooms]);

  const stats = {
    total: effectiveRooms.length,
    available: effectiveRooms.filter((r) => {
      if (isRoomCurrentlyClosed(r, roomStatusNow)) return false;
      return !activeBookings.some(
        (b) => b.roomId === r.id && !(isPortableMailApiEnabled() && b.actualEndTime) && isBookingRoomInUse(b, roomStatusNow),
      );
    }).length,
  };

  // Get bookings only for the currently selected room to pass to the modal (Exclude Rejected)
  const selectedRoomBookings = selectedRoomForModal
    ? activeBookings.filter(
        (b) =>
          b.roomId === selectedRoomForModal.id &&
          b.status !== BookingStatus.REJECTED,
      )
    : [];

  if (currentView === "admin") {
    return (
      <div className="min-h-screen bg-slate-50 p-6 md:p-8 overflow-y-auto">
        <React.Suspense
          fallback={
            <div className="flex flex-col items-center justify-center min-h-[400px] text-slate-500 font-bold p-8 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin mb-4"></div>
              <span>{uiText(language, "Loading Admin Panel...", "กำลังโหลดระบบแอดมิน...", "管理パネルを読み込み中…", "正在載入管理面板…", "正在加载管理面板…")}</span>
            </div>
          }
        >
          <AdminPanel
            rooms={effectiveRooms}
            bookings={isPortableMailApiEnabled()
              ? portableAdminBookings.filter(booking => !isMissedCheckInBooking(booking, roomStatusNow))
              : activeBookings}
            onDeleteBooking={handleDeleteBooking}
            onUpdateBooking={handleUpdateBooking}
            onApproveBooking={handleApproveBooking}
            onRejectBooking={handleRejectBooking}
            onVerifyBooking={handleVerifyBooking}
            onAddRoom={handleAddRoom}
            onUpdateRoom={handleUpdateRoom}
            onDeleteRoom={handleDeleteRoom}
            language={language}
            setLanguage={setLanguage}
            showNotification={showNotification}
            currentUser={adminUser}
            setCurrentUser={setAdminUser}
            onBackToUser={handleAdminLogoutToUserEntry}
          />
        </React.Suspense>
        {/* Toast message overlay for admin */}
        {toast.isOpen && (
          <div className="fixed bottom-6 right-6 z-[9999] animate-in fade-in slide-in-from-bottom-5 duration-300">
            <div
              className={`p-4 rounded-xl shadow-lg border flex items-center space-x-3 text-sm font-semibold max-w-sm ${
                toast.type === "success"
                  ? "bg-emerald-50 text-emerald-800 border-emerald-100"
                  : toast.type === "error"
                    ? "bg-rose-50 text-rose-800 border-rose-100"
                    : "bg-slate-50 text-slate-800 border-slate-100"
              }`}
            >
              {toast.type === "success" ? (
                <Check className="w-5 h-5 text-emerald-500 flex-shrink-0" />
              ) : toast.type === "error" ? (
                <XCircle className="w-5 h-5 text-rose-500 flex-shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-slate-500 flex-shrink-0" />
              )}
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast((prev) => ({ ...prev, isOpen: false }))}
                className="text-slate-400 hover:text-slate-600 font-bold px-1 text-md leading-none"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* ConfirmationModal must be here too — admin view is a separate early-return block */}
        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          title={confirmModal.title}
          message={confirmModal.message}
          confirmText={confirmModal.confirmText}
          cancelText={confirmModal.cancelText}
          isDanger={confirmModal.isDanger}
          onConfirm={confirmModal.onConfirm}
          onCancel={() =>
            setConfirmModal((prev) => ({ ...prev, isOpen: false }))
          }
        />

        <BookingConfirmationModal
          isOpen={bookingConfirmationModal.isOpen}
          title={bookingConfirmationModal.title ?? uiText(language, "Booking confirmed", "ยืนยันการจองสำเร็จ", "予約が確定しました", "預約已確認", "预订已确认")}
          message={bookingConfirmationModal.message}
          confirmText={uiText(language, "Confirm", "ยืนยัน", "確認", "確認", "确认")}
          closeLabel={
            uiText(language, "Close booking confirmation", "ปิดข้อความยืนยันการจอง", "予約確認を閉じる", "關閉預約確認", "关闭预订确认")
          }
          onClose={closeBookingConfirmationModal}
        />
      </div>
    );
  }

  if (termsAccepted === false) {
    return (
      <AccessDeniedOverlay
        language={language}
        onReview={() => setTermsAccepted(null)}
      />
    );
  }

  const announcementPage =
    currentView === "grid"
      ? "grid"
      : dashboardActiveView === "timeline"
        ? "timeline"
        : "status";
  const announcementAudience = adminUser ? "logged_in" : "guests";
  const isTimelineSidebarActive = currentView === "dashboard" && dashboardActiveView === "timeline" &&
    selectedRoomId === "ALL" && isTimelineBookingPanelOpen;
  const isSidebarCollapsed = isTimelineSidebarActive ? bookingSidebarOverride ?? true : isSidebarManuallyCollapsed;
  const sidebarToggleLabel = isSidebarCollapsed
    ? (uiText(language, "Expand sidebar", "ขยายแถบด้านข้าง", "サイドバーを展開", "展開側邊欄", "展开侧边栏"))
    : (uiText(language, "Collapse sidebar", "ย่อแถบด้านข้าง", "サイドバーを折りたたむ", "收合側邊欄", "收起侧边栏"));
  const dashboardLabel = uiText(language, "Dashboard", "แดชบอร์ด", "ダッシュボード", "儀表板", "仪表板");
  const leaderboardLabel = uiText(language, "Leaderboard", "อันดับการใช้ห้อง", "利用ランキング", "使用排行榜", "使用排行榜");

  const toggleSidebar = () => {
    if (isTimelineSidebarActive) setBookingSidebarOverride(!isSidebarCollapsed);
    else setDashboardPreferences(previous => ({ ...previous, sidebarCollapsed: !previous.sidebarCollapsed }));
  };

  return (
    <div className="min-h-screen bg-corporate-canvas flex flex-col md:flex-row">
      {termsAccepted === true && isPortableMailApiEnabled() && (
        <LocalNetworkAccessGuide
          language={language}
          onAccessGranted={handlePortableNetworkReady}
        />
      )}
      <AnnouncementModal
        page={announcementPage}
        audience={announcementAudience}
        language={language}
      />

      <button
        type="button"
        onClick={() => setIsMobileDrawerOpen(true)}
        className="fixed left-4 top-4 z-30 md:hidden inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white text-slate-700 shadow-lg border border-slate-200"
        aria-label={uiText(language, "Open menu", "เปิดเมนู", "メニューを開く", "開啟選單", "打开菜单")}
      >
        <Menu className="h-6 w-6" />
      </button>

      {isMobileDrawerOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-slate-900/40 md:hidden"
          onClick={() => setIsMobileDrawerOpen(false)}
          aria-label={uiText(language, "Close menu", "ปิดเมนู", "メニューを閉じる", "關閉選單", "关闭菜单")}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        id="smartroom-sidebar"
        data-collapsed={isSidebarCollapsed}
        className={`fixed inset-y-0 left-0 z-50 w-80 max-w-[85vw] bg-white border-r border-slate-200 flex-shrink-0 flex flex-col transform transition-[transform,width] duration-300 ease-out motion-reduce:transition-none md:sticky md:top-0 md:z-10 md:h-screen md:max-w-none md:translate-x-0 ${isSidebarCollapsed ? "md:w-[4.5rem]" : "md:w-64"} ${isMobileDrawerOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"}`}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
          <div className="sidebar-section shrink-0 p-6">
            <div className="mb-4 flex justify-end md:hidden">
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                aria-label={uiText(language, "Close menu", "ปิดเมนู", "メニューを閉じる", "關閉選單", "关闭菜单")}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mb-6 flex min-h-[2.5rem] items-center">
              <button
                type="button"
                onClick={() => {
                  navigateToView("dashboard");
                  setDashboardActiveView("status");
                  setSelectedRoomId("ALL");
                  setFilterType("All");
                  setIsMobileDrawerOpen(false);
                }}
                className="sidebar-expanded-content flex items-center gap-3 text-left text-brand-500 transition-all cursor-pointer hover:opacity-85 active:scale-[0.99]"
              >
                <img
                  src="/favicon.png"
                  alt={uiText(language, "TOKIN Smart Room Logo", "โลโก้ TOKIN Smart Room", "TOKIN Smart Roomのロゴ", "TOKIN Smart Room 標誌", "TOKIN Smart Room 标志")}
                  className="w-9 h-9 shrink-0 object-contain"
                />
                <span className="flex flex-col">
                  <span className="text-xl font-extrabold tracking-tight leading-none text-brand-500">
                    TOKIN
                  </span>
                  <span className="text-xs font-bold tracking-wider text-slate-400 mt-1">
                    Smart Room
                  </span>
                </span>
              </button>
            </div>

            {/* Language Switcher */}
            <div className="mb-6">
              <LanguageSelect language={language} onChange={setLanguage} collapsed={isSidebarCollapsed} />
            </div>

            <div className="space-y-6">
              <div>
                <h3 className="sidebar-expanded-content text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  {t.menu}
                </h3>
                <div className="space-y-1">
                  <button
                    onClick={() => {
                      navigateToView("dashboard");
                      setDashboardActiveView("status");
                      setSelectedRoomId("ALL");
                      setIsMobileDrawerOpen(false);
                    }}
                    aria-label={dashboardLabel}
                    title={isSidebarCollapsed ? dashboardLabel : undefined}
                    className={`sidebar-link w-full text-left px-4 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-3 ${currentView === "dashboard" ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"} cursor-pointer`}
                  >
                    <LayoutGrid className="w-5 h-5" />
                    <span className="sidebar-expanded-content">{dashboardLabel}</span>
                  </button>

                  <button
                    onClick={() => {
                      navigateToView("leaderboard");
                      setIsMobileDrawerOpen(false);
                    }}
                    aria-label={leaderboardLabel}
                    title={isSidebarCollapsed ? leaderboardLabel : undefined}
                    className={`sidebar-link w-full text-left px-4 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-3 ${currentView === "leaderboard" ? "bg-amber-50 text-amber-800" : "text-slate-600 hover:bg-slate-50"} cursor-pointer`}
                  >
                    <Trophy className="w-5 h-5" />
                    <span className="sidebar-expanded-content">{leaderboardLabel}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsUserGuideOpen(true);
                      setIsMobileDrawerOpen(false);
                    }}
                    aria-label={t.userGuideBtn}
                    title={isSidebarCollapsed ? t.userGuideBtn : undefined}
                    className="sidebar-link w-full text-left px-4 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-3 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <BookOpen className="w-5 h-5" />
                    <span className="sidebar-expanded-content">{t.userGuideBtn}</span>
                  </button>
                </div>
              </div>

              {currentView === "dashboard" && (
                <div className="animate-in fade-in slide-in-from-left-2 duration-300">
                  <h3 className="sidebar-expanded-content text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                    {t.filterRooms}
                  </h3>
                  <div className="space-y-1">
                    <button
                      onClick={() => {
                        setFilterType("All");
                        setSelectedRoomId("ALL");
                        setIsMobileDrawerOpen(false);
                      }}
                      aria-label={t.allRoomsSelector}
                      title={isSidebarCollapsed ? t.allRoomsSelector : undefined}
                      className={`sidebar-link w-full text-left px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-between ${selectedRoomId === "ALL" && filterType === "All" ? "text-slate-900 bg-slate-100" : "text-slate-500 hover:text-slate-900"}`}
                    >
                      <Layers className="sidebar-compact-content hidden h-5 w-5" aria-hidden="true" />
                      <span className="sidebar-expanded-content">{t.allRoomsSelector}</span>
                      <span className="sidebar-expanded-content bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded text-[10px]">
                        {effectiveRooms.length}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setFilterType(RoomType.MEETING);
                        if (selectedRoomId !== "ALL") {
                          const firstRoom = effectiveRooms.find(
                            (r) => r.type === RoomType.MEETING,
                          );
                          if (firstRoom) setSelectedRoomId(firstRoom.id);
                        }
                        setIsMobileDrawerOpen(false);
                      }}
                      aria-label={t.meetingRoom}
                      title={isSidebarCollapsed ? t.meetingRoom : undefined}
                      className={`sidebar-link w-full text-left px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-between ${currentActiveFilterType === RoomType.MEETING ? "text-slate-900 bg-slate-100" : "text-slate-500 hover:text-slate-900"}`}
                    >
                      <Presentation className="sidebar-compact-content hidden h-5 w-5" aria-hidden="true" />
                      <span className="sidebar-expanded-content">{t.meetingRoom}</span>
                      <span className="sidebar-expanded-content bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded text-[10px]">
                        {
                          effectiveRooms.filter(
                            (r) => r.type === RoomType.MEETING,
                          ).length
                        }
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setFilterType(RoomType.RECEPTION);
                        if (selectedRoomId !== "ALL") {
                          const firstRoom = effectiveRooms.find(
                            (r) => r.type === RoomType.RECEPTION,
                          );
                          if (firstRoom) setSelectedRoomId(firstRoom.id);
                        }
                        setIsMobileDrawerOpen(false);
                      }}
                      aria-label={t.receptionArea}
                      title={isSidebarCollapsed ? t.receptionArea : undefined}
                      className={`sidebar-link w-full text-left px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-between ${currentActiveFilterType === RoomType.RECEPTION ? "text-slate-900 bg-slate-100" : "text-slate-500 hover:text-slate-900"}`}
                    >
                      <Armchair className="sidebar-compact-content hidden h-5 w-5" aria-hidden="true" />
                      <span className="sidebar-expanded-content">{t.receptionArea}</span>
                      <span className="sidebar-expanded-content bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded text-[10px]">
                        {
                          effectiveRooms.filter(
                            (r) => r.type === RoomType.RECEPTION,
                          ).length
                        }
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setFilterType(RoomType.TRAINING);
                        if (selectedRoomId !== "ALL") {
                          const firstRoom = effectiveRooms.find(
                            (r) => r.type === RoomType.TRAINING,
                          );
                          if (firstRoom) setSelectedRoomId(firstRoom.id);
                        }
                        setIsMobileDrawerOpen(false);
                      }}
                      aria-label={t.trainingRoom}
                      title={isSidebarCollapsed ? t.trainingRoom : undefined}
                      className={`sidebar-link w-full text-left px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-between ${currentActiveFilterType === RoomType.TRAINING ? "text-slate-900 bg-slate-100" : "text-slate-500 hover:text-slate-900"}`}
                    >
                      <GraduationCap className="sidebar-compact-content hidden h-5 w-5" aria-hidden="true" />
                      <span className="sidebar-expanded-content">{t.trainingRoom}</span>
                      <span className="sidebar-expanded-content bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded text-[10px]">
                        {
                          effectiveRooms.filter(
                            (r) => r.type === RoomType.TRAINING,
                          ).length
                        }
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="sidebar-expanded-content shrink-0 px-6 py-6 border-t border-slate-100 hidden md:block">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-4">
              {t.liveStatus}
            </h3>
            <div className="space-y-3">
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600">{t.totalRooms}</span>
                <span className="font-semibold text-slate-900">
                  {stats.total}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600">{t.availableNow}</span>
                <span className="font-semibold text-green-600">
                  {stats.available}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600">{t.occupied}</span>
                <span className="font-semibold text-red-600">
                  {stats.total - stats.available}
                </span>
              </div>
            </div>
          </div>
          <div className="sidebar-section shrink-0 p-6 mt-auto border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                if (adminUser) {
                  navigateToView("admin");
                } else {
                  setIsAdminLoginModalOpen(true);
                }
                setIsMobileDrawerOpen(false);
              }}
              aria-label={t.adminPanel}
              title={isSidebarCollapsed ? t.adminPanel : undefined}
              className={`sidebar-link flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${currentView === "admin" ? "border-brand-200 bg-brand-50 text-brand-700" : "border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"}`}
            >
              <ShieldCheck aria-hidden="true" className="h-5 w-5 shrink-0" />
              <span className="sidebar-expanded-content">{t.adminPanel}</span>
            </button>
            <div
              className="sidebar-expanded-content mt-3 text-center text-[10px] font-semibold tracking-wide text-slate-400"
              title={uiText(language, "TOKIN Smart Room web release", "รุ่นเว็บ TOKIN Smart Room", "TOKIN Smart Room ウェブ版", "TOKIN Smart Room 網頁版本", "TOKIN Smart Room 网页版本")}
            >
              {APP_VERSION}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarToggleLabel}
          aria-controls="smartroom-sidebar"
          aria-expanded={!isSidebarCollapsed}
          title={sidebarToggleLabel}
          className="absolute right-[23px] top-8 hidden h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors hover:bg-slate-100 hover:text-slate-700 motion-reduce:transition-none md:inline-flex"
        >
          <ChevronLeft aria-hidden="true" className={`h-4 w-4 transition-transform duration-300 ease-out motion-reduce:transition-none ${isSidebarCollapsed ? "rotate-180" : ""}`} />
        </button>
      </aside>

      {/* Main Content */}
      <main className={`flex-1 min-w-0 p-6 pt-20 md:p-8 overflow-y-auto ${currentView === "dashboard" && selectedRoomId === "ALL" ? "dashboard-overview-main" : ""}`}>
        {currentView === "dashboard" && portableArchiveUnavailable && (
          <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
            {uiText(language, "The Portable API does not support automatic no-show archiving. Unarchived bookings stay on the schedule.", "Portable API ไม่รองรับการจัดเก็บรายการที่ไม่ได้เช็กอินโดยอัตโนมัติ รายการที่ยังไม่ได้จัดเก็บจะยังแสดงในตาราง", "Portable APIは未チェックインの予約の自動アーカイブに対応していません。未処理の予約は予定表に残ります。", "Portable API 不支援自動封存未簽到的預約。尚未封存的預約會保留在行程表上。", "Portable API 不支持自动归档未签到的预订。尚未归档的预订会保留在日程表上。")}
          </p>
        )}
        {currentView === "dashboard" &&
          (hasDashboardLoadError ? (
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <AlertCircle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
              <div>
                <p role="alert" className="text-sm font-medium text-slate-700">
                  {uiText(language, "The room schedule could not be loaded. Check your connection and try again.", "ไม่สามารถโหลดตารางการจองห้องได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง", "会議室の予定を読み込めませんでした。接続を確認して、もう一度お試しください。", "無法載入會議室時程。請檢查連線後再試一次。", "无法加载会议室日程。请检查连接后重试。")}
                </p>
                <button
                  type="button"
                  onClick={retryDashboardLoad}
                  className="mt-3 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  {uiText(language, "Try again", "ลองอีกครั้ง", "再試行", "再試一次", "重试")}
                </button>
              </div>
            </div>
          ) : isInitialLoading ? (
            <DashboardSkeleton />
          ) : (
            <Dashboard
              rooms={filteredRooms}
              bookings={activeBookings}
              maintenanceHistory={maintenanceHistory}
              language={language}
              onDeleteBooking={handleDeleteBooking}
              onCancelBooking={isPortableMailApiEnabled() ? handleRequestBookingCancellation : undefined}
              onConfirmBooking={handleConfirmBooking}
              selectedRoomId={selectedRoomId}
              setSelectedRoomId={setSelectedRoomId}
              activeView={dashboardActiveView}
              onActiveViewChange={setDashboardActiveView}
              onTimelineBookingPanelChange={handleTimelineBookingPanelChange}
              mascotAssignments={mascotAssignments}
              portableAvailabilityRevision={portableBookingRefresh}
            />
          ))}

        {currentView === "leaderboard" && (
          <LeaderboardPage
            language={language}
            bookings={bookings}
            rooms={rooms}
            mascotAssignments={mascotAssignments}
            onNavigateBack={() => navigateToView("dashboard")}
          />
        )}

        {currentView === "admin" && (
          <React.Suspense
            fallback={
              <div className="w-full h-96 flex flex-col items-center justify-center">
                <div className="w-8 h-8 border-3 border-brand-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                <span className="text-slate-500 font-bold text-sm">
                  {uiText(language, "Loading Admin Panel...", "กำลังโหลดระบบแอดมิน...", "管理パネルを読み込み中…", "正在載入管理面板…", "正在加载管理面板…")}
                </span>
              </div>
            }
          >
            <AdminPanel
              rooms={effectiveRooms}
              bookings={activeBookings}
              onDeleteBooking={handleDeleteBooking}
              onUpdateBooking={handleUpdateBooking}
              onApproveBooking={handleApproveBooking}
              onRejectBooking={handleRejectBooking}
              onVerifyBooking={handleVerifyBooking}
              onAddRoom={handleAddRoom}
              onUpdateRoom={handleUpdateRoom}
              onDeleteRoom={handleDeleteRoom}
              language={language}
              setLanguage={setLanguage}
              showNotification={showNotification}
              currentUser={adminUser}
              setCurrentUser={setAdminUser}
              mascotAssignments={mascotAssignments}
              onSaveMascotAssignment={saveMascotAssignment}
              onNavigateToDashboard={() => navigateToView("dashboard")}
            />
          </React.Suspense>
        )}
      </main>

      {ownerBookingAction && (
        <BookingOwnerActionDialog
          {...ownerBookingAction}
          language={language}
          onClose={() => setOwnerBookingAction(null)}
          onRefresh={refreshPortableAvailability}
          onSuccess={finishBookingOwnerAction}
        />
      )}

      {/* Confirmation Modal */}
      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        cancelText={confirmModal.cancelText}
        isDanger={confirmModal.isDanger}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />

      <BookingConfirmationModal
        isOpen={bookingConfirmationModal.isOpen}
        title={bookingConfirmationModal.title ?? uiText(language, "Booking confirmed", "ยืนยันการจองสำเร็จ", "予約が確定しました", "預約已確認", "预订已确认")}
        message={bookingConfirmationModal.message}
        confirmText={uiText(language, "Confirm", "ยืนยัน", "確認", "確認", "确认")}
        closeLabel={
          uiText(language, "Close booking confirmation", "ปิดข้อความยืนยันการจอง", "予約確認を閉じる", "關閉預約確認", "关闭预订确认")
        }
        onClose={closeBookingConfirmationModal}
      />

      {/* Booking Modal */}
      <BookingModal
        room={selectedRoomForModal}
        existingBookings={selectedRoomBookings}
        isOpen={!isPortableMailApiEnabled() && isModalOpen}
        onClose={handleCloseModal}
        onConfirm={(data) => handleConfirmBooking(selectedRoomForModal!, data)}
        language={language}
        initialDate={preselectedDate}
        initialHours={preselectedHours}
      />

      {isAdminLoginModalOpen && (
        <div
          className="fixed inset-0 z-[9998] flex items-center justify-center bg-slate-900/50 p-4 animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          onClick={() => setIsAdminLoginModalOpen(false)}
        >
          <div
            className="w-full max-w-sm animate-in zoom-in-95 slide-in-from-bottom-2 duration-200"
            onClick={(event) => event.stopPropagation()}
          >
            <React.Suspense
              fallback={
                <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl p-8 flex flex-col items-center justify-center min-h-[300px]">
                  <div className="w-8 h-8 border-3 border-brand-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                  <span className="text-slate-500 font-bold text-sm">
                    {uiText(language, "Loading Login...", "กำลังโหลดหน้าเข้าสู่ระบบ...", "ログイン画面を読み込み中…", "正在載入登入畫面…", "正在加载登录界面…")}
                  </span>
                </div>
              }
            >
              <AdminPanel
                rooms={effectiveRooms}
                bookings={activeBookings}
                onDeleteBooking={handleDeleteBooking}
                onUpdateBooking={handleUpdateBooking}
                onApproveBooking={handleApproveBooking}
                onRejectBooking={handleRejectBooking}
                onVerifyBooking={handleVerifyBooking}
                onAddRoom={handleAddRoom}
                onUpdateRoom={handleUpdateRoom}
                onDeleteRoom={handleDeleteRoom}
                language={language}
                setLanguage={setLanguage}
                showNotification={showNotification}
                currentUser={null}
                setCurrentUser={setAdminUser}
                loginPresentation="modal"
                onCancelLogin={() => setIsAdminLoginModalOpen(false)}
                onLoginSuccess={handleAdminLoginSuccessFromUser}
              />
            </React.Suspense>
          </div>
        </div>
      )}

      {/* Modern custom safe Toast message overlay */}
      {toast.isOpen && (
        <div className="fixed bottom-6 right-6 z-[9999] animate-in fade-in slide-in-from-bottom-5 duration-300">
          <div
            className={`p-4 rounded-xl shadow-lg border flex items-center space-x-3 text-sm font-semibold max-w-sm ${
              toast.type === "success"
                ? "bg-emerald-50 text-emerald-800 border-emerald-100"
                : toast.type === "error"
                  ? "bg-rose-50 text-rose-800 border-rose-100"
                  : "bg-slate-50 text-slate-800 border-slate-100"
            }`}
          >
            {toast.type === "success" ? (
              <Check className="w-5 h-5 text-emerald-500 flex-shrink-0" />
            ) : toast.type === "error" ? (
              <XCircle className="w-5 h-5 text-rose-500 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-slate-500 flex-shrink-0" />
            )}
            <span className="flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast((prev) => ({ ...prev, isOpen: false }))}
              className="text-slate-400 hover:text-slate-600 font-bold px-1 text-md leading-none"
            >
              ×
            </button>
          </div>
        </div>
      )}
      {/* Terms Agreement Overlay */}
      {termsAccepted === null && (
        <TermsModal
          language={language}
          isPortable={isPortableMailApiEnabled()}
          setLanguage={setLanguage}
          rooms={effectiveRooms}
          onAccept={handleAcceptTerms}
          onDecline={handleDeclineTerms}
        />
      )}

      {/* User Guide Manual Overlay */}
      {isUserGuideOpen && (
        <UserGuideModal
          language={language}
          rooms={effectiveRooms}
          onClose={() => setIsUserGuideOpen(false)}
        />
      )}
    </div>
  );
};

const App: React.FC = () => {
  const [routeMode, setRouteMode] = useState<RouteMode>(() => getRouteMode());
  const language = getStoredLanguage();

  useEffect(() => {
    if (routeMode !== "app") document.documentElement.lang = language;
  }, [routeMode, language]);

  useEffect(() => {
    const handlePopState = () => setRouteMode(getRouteMode());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  if (routeMode === "cancel") return <CancelBookingPage language={language} />;

  if (routeMode === "verify") {
    return <VerifyBookingPage language={language} />;
  }

  return <SmartRoomApplication />;
};

export default App;

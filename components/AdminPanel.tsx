import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Announcement, AnnouncementAudience, AnnouncementCategory, Booking, Room, RoomType, BookingStatus, AdminUser, AdminRole, EmailSentHistoryRecord, EmailSentStatus } from '../types';
import { INITIAL_ADMIN_USERS, DEPARTMENTS, BOOKING_START_HOUR, BOOKING_END_HOUR } from '../constants';
import { Lock, Trash2, Search, Calendar, User, Clock, LayoutGrid, Edit, Plus, X, Save, Building2, IdCard, Check, XCircle, Shield, ShieldCheck, UserCog, LogIn, Upload, FileText, Flame, Sparkles, TrendingUp, Users, AlertCircle, BarChart2, Mail, RefreshCw, Download, BookOpen, Wrench, Send, Megaphone, Eye, Info, AlertTriangle, CheckCircle2, Bell, Activity, Monitor, Wifi } from 'lucide-react';
import { TRANSLATIONS, formatDate, formatTimeRange, formatTimeString, translateText, translateAmenities, formatTimeValue, isRoomCurrentlyClosed, formatDepartment, getDepartmentSelectOptions, Language, localeOf, uiText } from '../translations';
import ConfirmationModal from './ConfirmationModal';
import { collection, onSnapshot, setDoc, doc, deleteDoc } from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { createPortableAdminUser, deletePortableAdminUser, getPortableAdminEmailHistory, getPortableAdminMascotAssignments, getPortableAdminSessions, heartbeatPortableAdminSession, isPortableMailApiEnabled, listPortableAdminUsers, loginPortableAdmin, logoutPortableAdmin, PortableAdminMascotAssignment, PortableAdminSessionsResponse, PortableAdminUser, PortableMailboxUser, runPortableAdminTool, searchPortableMailboxes } from '../utils/portableMailApi';
import { db, auth, functions, handleFirestoreError, OperationType } from '../firebase';
import { AdminGuideModal } from './admin/AdminGuideModal';
import { EditBookingModal } from './admin/EditBookingModal';
import { getBookingDepartmentBadgeClass, getBookingDepartmentClassForState, getBookingDepartmentDotClass } from '../bookingVisualStyles';
import { MASCOT_OPTIONS, MascotAssignments, MascotId, getMascotOption, normalizeMascotEmail } from '../utils/mascots';
import MascotIcon from './MascotIcon';
import LanguageSelect from './LanguageSelect';
import { getPortableBookingStatusLabel, hasPortableBookingEndedEarly } from '../utils/portableBookingPresentation';

export const CLOSURE_REASONS = [
  { key: 'Renovation', labelEn: 'Renovation', labelTh: 'ปิดปรับปรุงชั่วคราว' },
  { key: 'Electrical Maintenance', labelEn: 'Electrical Maintenance', labelTh: 'ซ่อมบำรุงระบบไฟฟ้า' },
  { key: 'AC Maintenance', labelEn: 'AC Maintenance', labelTh: 'ซ่อมบำรุงเครื่องปรับอากาศ' },
  { key: 'Cleaning', labelEn: 'Cleaning', labelTh: 'ทำความสะอาดใหญ่' },
  { key: 'Private Event', labelEn: 'Private Event', labelTh: 'กิจกรรมพิเศษ/ประชุมส่วนตัว' },
  { key: 'Equipment Repair', labelEn: 'Equipment Repair', labelTh: 'ซ่อมแซมอุปกรณ์ชำรุด' },
  { key: 'System Maintenance', labelEn: 'System Maintenance', labelTh: 'ซ่อมบำรุงระบบเครือข่ายและไอที' },
  { key: 'Other', labelEn: 'Other (Custom)', labelTh: 'อื่นๆ (ระบุเอง)' }
];

const MASCOT_LABELS = {
  "king-cat": ["王様ネコ", "貓國王", "猫国王"],
  "penguin": ["よちよちペンギン", "搖擺企鵝", "摇摆企鹅"],
  "bunny": ["ぴょんぴょんウサギ", "蹦跳兔子", "蹦跳兔子"],
  "pig": ["おちゃめなブタ", "頑皮小豬", "顽皮小猪"],
  "fox": ["かしこいキツネ", "聰明狐狸", "聪明狐狸"],
  "panda": ["にこにこパンダ", "開心貓熊", "开心熊猫"],
  "shiba": ["柴犬スター", "明星柴犬", "明星柴犬"],
  "hamster": ["ダッシュハムスター", "衝刺倉鼠", "冲刺仓鼠"],
  "otter": ["手を振るカワウソ", "揮手水獺", "挥手水獭"],
  "unicorn": ["きらきらユニコーン", "閃亮獨角獸", "闪亮独角兽"],
  "minion": ["ミニオン", "小小兵", "小黄人"],
} as const;

const MONTHS_TH = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];
const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];



export const hashPassword = async (password: string): Promise<string> => {
  if (window.crypto && window.crypto.subtle) {
    const msgUint8 = new TextEncoder().encode(password);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
  }

  // Fallback for non-secure contexts (HTTP with local IP address)
  const rotateRight = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const choice = (x: number, y: number, z: number) => (x & y) ^ (~x & z);
  const majority = (x: number, y: number, z: number) => (x & y) ^ (x & z) ^ (y & z);

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
    h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  const utf8 = [];
  for (let i = 0; i < password.length; i++) {
    let charcode = password.charCodeAt(i);
    if (charcode < 0x80) utf8.push(charcode);
    else if (charcode < 0x800) {
      utf8.push(0xc0 | (charcode >> 6), 0x80 | (charcode & 0x3f));
    } else {
      utf8.push(0xe0 | (charcode >> 12), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f));
    }
  }

  const msgLenBits = utf8.length * 8;
  utf8.push(0x80);
  while ((utf8.length + 8) % 64 !== 0) {
    utf8.push(0x00);
  }
  const lenBuffer = new ArrayBuffer(8);
  const view = new DataView(lenBuffer);
  view.setUint32(4, msgLenBits);
  const lenArray = Array.from(new Uint8Array(lenBuffer));
  utf8.push(...lenArray);

  for (let i = 0; i < utf8.length; i += 64) {
    const w = new Array(64);
    for (let j = 0; j < 16; j++) {
      w[j] = (utf8[i + j * 4] << 24) | (utf8[i + j * 4 + 1] << 16) | (utf8[i + j * 4 + 2] << 8) | (utf8[i + j * 4 + 3]);
    }
    for (let j = 16; j < 64; j++) {
      const s0 = rotateRight(7, w[j - 15]) ^ rotateRight(18, w[j - 15]) ^ (w[j - 15] >>> 3);
      const s1 = rotateRight(17, w[j - 2]) ^ rotateRight(19, w[j - 2]) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;

    for (let j = 0; j < 64; j++) {
      const S1 = rotateRight(6, e) ^ rotateRight(11, e) ^ rotateRight(25, e);
      const ch = choice(e, f, g);
      const temp1 = (h + S1 + ch + K[j] + w[j]) | 0;
      const S0 = rotateRight(2, a) ^ rotateRight(13, a) ^ rotateRight(22, a);
      const maj = majority(a, b, c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  const toHex = (n: number) => {
    let s = (n >>> 0).toString(16);
    return s.padStart(8, '0');
  };

  return toHex(h0) + toHex(h1) + toHex(h2) + toHex(h3) + toHex(h4) + toHex(h5) + toHex(h6) + toHex(h7);
};

interface AdminPanelProps {
  rooms: Room[];
  bookings: Booking[];
  onDeleteBooking: (id: string) => void;
  onUpdateBooking?: (id: string, updatedFields: Partial<Booking>, expectedBookingVersion?: string) => Promise<boolean>;
  onApproveBooking: (id: string) => void;
  onRejectBooking: (id: string) => void;
  onAddRoom: (room: Room) => void;
  onUpdateRoom: (room: Room) => void;
  onDeleteRoom: (id: string) => void;
  language: Language;
  setLanguage?: (lang: Language) => void;
  showNotification: (message: string, type?: 'success' | 'error' | 'info') => void;
  currentUser?: AdminUser | null;
  setCurrentUser?: (user: AdminUser | null) => void;
  onBackToUser?: () => void;
  loginPresentation?: 'page' | 'modal';
  onCancelLogin?: () => void;
  onLoginSuccess?: () => void;
  onVerifyBooking?: (id: string) => void;
  mascotAssignments?: MascotAssignments;
  onSaveMascotAssignment?: (email: string, mascotId: MascotId | null) => Promise<void>;
}

type AdminBookingDisplayState = 'pending' | 'waitForVerify' | 'verified' | 'roomInUse' | 'used' | 'confirmed' | 'rejected' | 'cancelled' | 'noCheckIn';
type EmailHistoryVerificationStatus = 'pendingSend' | 'waitForVerify' | 'notVerified' | 'verified' | 'na';
type AdminTab = 'bookings' | 'rooms' | 'users' | 'sessions' | 'analytics' | 'emails' | 'tools' | 'announcements' | 'mascots';
type TransactionStatusFilter = 'all' | 'upcoming' | 'used' | 'cancelled' | 'rejected';
type InternalBookingTarget = 'single' | 'all';
type InternalBookingStatus = BookingStatus.CONFIRMED | BookingStatus.VERIFIED | BookingStatus.NO_SHOW;
type InternalAdminToolName = 'send_test_email' | 'update_booking_verify_status' | 'force_send_booking_email' | 'scan_booking_data_repair' | 'apply_booking_data_repair';
type AnnouncementFormState = {
  id: string;
  title: string;
  message: string;
  category: AnnouncementCategory;
  imageUrl: string;
  buttonText: string;
  buttonUrl: string;
  startAt: string;
  endAt: string;
  isActive: boolean;
  showOnce: boolean;
  targetPages: string[];
  audience: AnnouncementAudience;
  priority: string;
};
type AnnouncementFormErrors = Partial<Record<keyof AnnouncementFormState, string>>;
type BookingRepairIssue = {
  bookingId: string;
  title: string;
  roomId: string;
  status: string;
  issueType: string;
  detail: string;
  safeRepair: boolean;
};
type BookingRepairResult = {
  checkedCount?: number;
  repairedCount?: number;
  repairableCount?: number;
  issues?: BookingRepairIssue[];
  summary?: Record<string, number>;
  scan?: BookingRepairResult;
};

const ANNOUNCEMENT_TARGET_OPTIONS = [
  { value: 'all', label: 'All pages', localized: ['すべてのページ', '所有頁面', '所有页面'] as const },
  { value: 'dashboard', label: 'Dashboard', localized: ['ダッシュボード', '儀表板', '仪表板'] as const },
  { value: 'status', label: 'Status cards', localized: ['ステータスカード', '狀態卡片', '状态卡片'] as const },
  { value: 'timeline', label: 'Timeline grid', localized: ['タイムライン', '時間軸', '时间轴'] as const },
  { value: 'grid', label: 'Room grid', localized: ['会議室一覧', '會議室網格', '会议室网格'] as const },
];

const ANNOUNCEMENT_AUDIENCE_OPTIONS: Array<{ value: AnnouncementAudience; label: string; localized: readonly [string, string, string] }> = [
  { value: 'all', label: 'All users', localized: ['すべてのユーザー', '所有使用者', '所有用户'] as const },
  { value: 'guests', label: 'Guests', localized: ['ゲスト', '訪客', '访客'] as const },
  { value: 'logged_in', label: 'Logged-in users', localized: ['ログイン済みのユーザー', '已登入的使用者', '已登录的用户'] as const },
];

const ANNOUNCEMENT_CATEGORY_OPTIONS: Array<{
  value: AnnouncementCategory;
  label: string;
  helper: string;
  localized: readonly [string, string, string];
  localizedHelper: readonly [string, string, string];
  Icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
  iconClass: string;
  ctaClass: string;
}> = [
  { value: 'info', label: 'Info', localized: ['情報', '資訊', '信息'] as const, helper: 'General update', localizedHelper: ['一般的なお知らせ', '一般更新', '一般更新'] as const, Icon: Info, badgeClass: 'bg-sky-50 text-sky-700 border-sky-200', iconClass: 'bg-sky-500 text-white', ctaClass: 'bg-sky-600' },
  { value: 'alert', label: 'Alert', localized: ['重要', '重要', '重要'] as const, helper: 'Important notice', localizedHelper: ['重要なお知らせ', '重要通知', '重要通知'] as const, Icon: AlertCircle, badgeClass: 'bg-rose-50 text-rose-700 border-rose-200', iconClass: 'bg-rose-500 text-white', ctaClass: 'bg-rose-600' },
  { value: 'warning', label: 'Warning', localized: ['警告', '警告', '警告'] as const, helper: 'Requires attention', localizedHelper: ['要確認', '需要留意', '需要留意'] as const, Icon: AlertTriangle, badgeClass: 'bg-amber-50 text-amber-800 border-amber-200', iconClass: 'bg-amber-500 text-white', ctaClass: 'bg-amber-500' },
  { value: 'success', label: 'Success', localized: ['成功', '成功', '成功'] as const, helper: 'Good news', localizedHelper: ['良いお知らせ', '好消息', '好消息'] as const, Icon: CheckCircle2, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200', iconClass: 'bg-emerald-500 text-white', ctaClass: 'bg-emerald-600' },
  { value: 'maintenance', label: 'Maintenance', localized: ['メンテナンス', '維護', '维护'] as const, helper: 'Service work', localizedHelper: ['サービスメンテナンス', '服務維護', '服务维护'] as const, Icon: Wrench, badgeClass: 'bg-violet-50 text-violet-700 border-violet-200', iconClass: 'bg-violet-500 text-white', ctaClass: 'bg-violet-600' },
  { value: 'event', label: 'Event', localized: ['イベント', '活動', '活动'] as const, helper: 'Activity or campaign', localizedHelper: ['イベントやキャンペーン', '活動或宣傳', '活动或宣传'] as const, Icon: Bell, badgeClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200', iconClass: 'bg-fuchsia-500 text-white', ctaClass: 'bg-fuchsia-600' },
];

const getAnnouncementCategoryMeta = (category?: AnnouncementCategory) => (
  ANNOUNCEMENT_CATEGORY_OPTIONS.find(option => option.value === category) || ANNOUNCEMENT_CATEGORY_OPTIONS[0]
);

const createDefaultAnnouncementForm = (): AnnouncementFormState => {
  const startAt = new Date();
  startAt.setMinutes(startAt.getMinutes() - startAt.getTimezoneOffset());
  startAt.setSeconds(0, 0);
  const endAt = new Date(startAt);
  endAt.setDate(endAt.getDate() + 7);

  return {
    id: '',
    title: '',
    message: '',
    category: 'info',
    imageUrl: '',
    buttonText: '',
    buttonUrl: '',
    startAt: startAt.toISOString().slice(0, 16),
    endAt: endAt.toISOString().slice(0, 16),
    isActive: false,
    showOnce: true,
    targetPages: ['all'],
    audience: 'all',
    priority: '0',
  };
};

const toDateTimeInputValue = (value?: Date | string | null) => {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const localDate = new Date(date);
  localDate.setMinutes(localDate.getMinutes() - localDate.getTimezoneOffset());
  return localDate.toISOString().slice(0, 16);
};

const normalizeAnnouncementRecord = (raw: any): Announcement => ({
  id: String(raw?.id || ''),
  title: String(raw?.title || ''),
  message: String(raw?.message || ''),
  category: ANNOUNCEMENT_CATEGORY_OPTIONS.some(option => option.value === raw?.category) ? raw.category : 'info',
  imageUrl: String(raw?.imageUrl || ''),
  buttonText: String(raw?.buttonText || ''),
  buttonUrl: String(raw?.buttonUrl || ''),
  startAt: raw?.startAt ? new Date(raw.startAt) : new Date(),
  endAt: raw?.endAt ? new Date(raw.endAt) : new Date(),
  isActive: raw?.isActive === true,
  showOnce: raw?.showOnce !== false,
  targetPages: Array.isArray(raw?.targetPages) ? raw.targetPages.map(String) : ['all'],
  audience: raw?.audience === 'guests' || raw?.audience === 'logged_in' ? raw.audience : 'all',
  priority: Number.isInteger(raw?.priority) ? raw.priority : Number(raw?.priority || 0),
  createdAt: raw?.createdAt,
  updatedAt: raw?.updatedAt,
  publishedAt: raw?.publishedAt,
  disabledAt: raw?.disabledAt,
});

const announcementToForm = (announcement: Announcement): AnnouncementFormState => ({
  id: announcement.id,
  title: announcement.title,
  message: announcement.message,
  category: announcement.category || 'info',
  imageUrl: announcement.imageUrl || '',
  buttonText: announcement.buttonText || '',
  buttonUrl: announcement.buttonUrl || '',
  startAt: toDateTimeInputValue(announcement.startAt),
  endAt: toDateTimeInputValue(announcement.endAt),
  isActive: announcement.isActive,
  showOnce: announcement.showOnce,
  targetPages: announcement.targetPages.length > 0 ? announcement.targetPages : ['all'],
  audience: announcement.audience,
  priority: String(announcement.priority || 0),
});

const STATUS_LABEL_FALLBACKS = {
  en: {
    emailStatusSuccessful: 'Successful',
    emailStatusFailed: 'Failed',
    emailStatusQueued: 'Waiting to send',
    verifiedYes: 'Verified',
    verifiedNo: 'Not verified',
    verifiedWait: 'Wait for Verify',
    verifiedPendingSend: 'Waiting to send',
    verifiedNA: '-'
  },
  th: {
    emailStatusSuccessful: 'ส่งสำเร็จ',
    emailStatusFailed: 'ส่งไม่สำเร็จ',
    emailStatusQueued: 'รอส่ง',
    verifiedYes: 'ยืนยันแล้ว',
    verifiedNo: 'ไม่ยืนยัน',
    verifiedWait: 'รอผู้ใช้งานยืนยัน',
    verifiedPendingSend: 'รอส่ง',
    verifiedNA: '-'
  }
} as const;


const AdminPanel: React.FC<AdminPanelProps> = ({
  rooms,
  bookings,
  onDeleteBooking,
  onUpdateBooking,
  onApproveBooking,
  onRejectBooking,
  onVerifyBooking,
  onAddRoom,
  onUpdateRoom,
  onDeleteRoom,
  language,
  setLanguage,
  showNotification,
  currentUser: controlledCurrentUser,
  setCurrentUser: setControlledCurrentUser,
  onBackToUser,
  loginPresentation = 'page',
  onCancelLogin,
  onLoginSuccess,
  mascotAssignments = {},
  onSaveMascotAssignment
}) => {
  const t = TRANSLATIONS[language];
  const isLegacyLocale = language === 'en' || language === 'th';
  const formatOption = (label: string, localized: readonly [string, string, string]) =>
    uiText(language, label, label, ...localized);
  const getAnnouncementAudienceLabel = (value: AnnouncementAudience) => {
    const option = ANNOUNCEMENT_AUDIENCE_OPTIONS.find(option => option.value === value);
    return option ? formatOption(option.label, option.localized) : value;
  };
  const getAnnouncementTargetLabel = (value: string) => {
    const option = ANNOUNCEMENT_TARGET_OPTIONS.find(option => option.value === value);
    return option ? formatOption(option.label, option.localized) : value;
  };
  const getMascotLabel = (mascot: typeof MASCOT_OPTIONS[number]) =>
    formatOption(mascot.label, MASCOT_LABELS[mascot.id]);
  const months = language === 'th' ? MONTHS_TH : language === 'en' ? MONTHS_EN :
    MONTHS_EN.map((_, index) => new Intl.DateTimeFormat(localeOf(language), { month: 'long', timeZone: 'UTC' })
      .format(new Date(Date.UTC(2000, index, 1))));
  const statusLabelFallback = STATUS_LABEL_FALLBACKS[language === 'th' ? 'th' : 'en'];
  const getStatusLabel = (key: keyof typeof STATUS_LABEL_FALLBACKS.en) => t[key] || statusLabelFallback[key];
  const getEmailSentStatusLabel = (status: EmailSentStatus) => {
    if (status === 'queued') return getStatusLabel('emailStatusQueued');
    if (status === 'successful') return getStatusLabel('emailStatusSuccessful');
    return getStatusLabel('emailStatusFailed');
  };
  const getEmailHistoryVerificationStatusLabel = (status: EmailHistoryVerificationStatus) => {
    if (status === 'verified') return getStatusLabel('verifiedYes');
    if (status === 'pendingSend') return getStatusLabel('verifiedPendingSend');
    if (status === 'waitForVerify') return getStatusLabel('verifiedWait');
    if (status === 'notVerified') return getStatusLabel('verifiedNo');
    return getStatusLabel('verifiedNA');
  };

  // Periodic Clock state to refresh time-dependent displays in real-time
  const [liveTime, setLiveTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTime(new Date());
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  // Auth State
  const [localCurrentUser, setLocalCurrentUser] = useState<AdminUser | null>(null);
  const currentUser = controlledCurrentUser !== undefined ? controlledCurrentUser : localCurrentUser;
  const updateCurrentUser = (user: AdminUser | null) => {
    setLocalCurrentUser(user);
    setControlledCurrentUser?.(user);
  };
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginErrorKey, setLoginErrorKey] = useState<'' | 'invalidUserPass'>('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Data State with Firebase Persistence
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const isPortable = isPortableMailApiEnabled();
  const portableReminderLabel = uiText(language, 'Booking reminder', 'อีเมลเตือนการจอง', '予約リマインダー', '預約提醒', '预订提醒');
  const portableMarkVerifiedLabel = uiText(language, 'Mark as verified', 'ทำเครื่องหมายว่ายืนยันแล้ว', '確認済みにする', '標記為已確認', '标记为已确认');
  const [portableAdminUsers, setPortableAdminUsers] = useState<PortableAdminUser[]>([]);
  const [adminUsersLoad, setAdminUsersLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [adminUsersLoadAttempt, setAdminUsersLoadAttempt] = useState(0);
  const [isSavingAdminUser, setIsSavingAdminUser] = useState(false);
  const directoryRevision = useRef(0);
  const visibleAdminUsers: (PortableAdminUser & { password?: string })[] = isPortable ? portableAdminUsers : adminUsers;
  const [adminSessionsData, setAdminSessionsData] = useState<PortableAdminSessionsResponse | null>(null);
  const [isAdminSessionsLoading, setIsAdminSessionsLoading] = useState(false);
  const [adminSessionsError, setAdminSessionsError] = useState('');
  const [adminMascotAssignments, setAdminMascotAssignments] = useState<PortableAdminMascotAssignment[]>([]);
  const [isAdminMascotAssignmentsLoading, setIsAdminMascotAssignmentsLoading] = useState(false);
  const [adminMascotAssignmentsError, setAdminMascotAssignmentsError] = useState('');
  const [emailHistory, setEmailHistory] = useState<EmailSentHistoryRecord[]>([]);
  const [isEmailHistoryLoading, setIsEmailHistoryLoading] = useState(false);
  const [emailHistoryError, setEmailHistoryError] = useState('');
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementForm, setAnnouncementForm] = useState<AnnouncementFormState>(() => createDefaultAnnouncementForm());
  const [announcementFormErrors, setAnnouncementFormErrors] = useState<AnnouncementFormErrors>({});
  const [isAnnouncementLoading, setIsAnnouncementLoading] = useState(false);
  const [isSavingAnnouncement, setIsSavingAnnouncement] = useState(false);
  const [announcementPreview, setAnnouncementPreview] = useState<AnnouncementFormState | null>(null);

  // Real-time admins listener and seeding on Firestore
  useEffect(() => {
    if (isPortable) return;
    if (!currentUser) {
      setAdminUsers(INITIAL_ADMIN_USERS);
      return;
    }
    const unsubscribe = onSnapshot(collection(db, 'admins'), (snapshot) => {
      if (snapshot.empty) {
        console.log("Admins collection is empty, seeding defaults...");
        INITIAL_ADMIN_USERS.forEach(async (u) => {
          try {
            await setDoc(doc(db, 'admins', u.id), u);
          } catch (e) {
            console.error("Failed to seed admin", u.id, e);
          }
        });
      } else {
        const loadedAdmins: AdminUser[] = [];
        snapshot.forEach((snap) => {
          const u = snap.data() as AdminUser;
          loadedAdmins.push(u);
          if (u.password && !/^[a-f0-9]{64}$/i.test(u.password)) {
            (async () => {
              try {
                const hashed = await hashPassword(u.password);
                await setDoc(doc(db, 'admins', u.id), { ...u, password: hashed });
                console.log(`Successfully migrated admin ${u.username} password to hash.`);
              } catch (migrateErr) {
                console.error(`Failed to migrate password for admin ${u.username}:`, migrateErr);
              }
            })();
          }
        });
        setAdminUsers(loadedAdmins);
      }
    }, (error) => {
      console.warn("Could not list admins from Firestore (likely unauthenticated). Using local fallbacks:", error);
      setAdminUsers(INITIAL_ADMIN_USERS);
    });

    return () => unsubscribe();
  }, [currentUser, isPortable]);

  useEffect(() => {
    if (!isPortable || currentUser?.role !== 'SUPER_ADMIN' || activeTab !== 'users') return;
    let active = true;
    const revision = directoryRevision.current;
    setAdminUsersLoad('loading');
    void listPortableAdminUsers().then(({ users }) => {
      if (!active) return;
      if (revision === directoryRevision.current) setPortableAdminUsers(users);
      setAdminUsersLoad('ready');
    }).catch(() => {
      if (active) setAdminUsersLoad('error');
    });
    return () => { active = false; };
  }, [isPortable, currentUser?.id, currentUser?.role, activeTab, adminUsersLoadAttempt]);

  const loadAdminSessions = async () => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN' || !isPortableMailApiEnabled()) return;
    setIsAdminSessionsLoading(true);
    setAdminSessionsError('');
    try {
      const data = await getPortableAdminSessions();
      setAdminSessionsData(data);
    } catch (error) {
      setAdminSessionsError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAdminSessionsLoading(false);
    }
  };

  const loadAdminMascotAssignments = async () => {
    if (!currentUser || currentUser.role !== 'SUPER_ADMIN' || !isPortableMailApiEnabled()) return;
    setIsAdminMascotAssignmentsLoading(true);
    setAdminMascotAssignmentsError('');
    try {
      const data = await getPortableAdminMascotAssignments();
      setAdminMascotAssignments(Array.isArray(data.assignments) ? data.assignments : []);
    } catch (error) {
      setAdminMascotAssignmentsError(error instanceof Error ? error.message : String(error));
      const fallbackAssignments = Object.entries(mascotAssignments).map(([email, mascotId]) => ({ email, mascotId }));
      setAdminMascotAssignments(fallbackAssignments);
    } finally {
      setIsAdminMascotAssignmentsLoading(false);
    }
  };

  // Keep the current SQL-backed admin session visible as active while the page is open.
  useEffect(() => {
    if (!currentUser || !isPortableMailApiEnabled()) return;
    const sendHeartbeat = () => {
      void heartbeatPortableAdminSession().catch((error) => {
        console.warn('Admin session heartbeat failed:', error);
      });
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 60_000);
    return () => window.clearInterval(timer);
  }, [currentUser?.id, currentUser?.role]);

  // UI State

  // Super Admins get a periodically refreshed view of active admin sessions.
  useEffect(() => {
    if (
      !currentUser ||
      currentUser.role !== 'SUPER_ADMIN' ||
      activeTab !== 'sessions' ||
      !isPortableMailApiEnabled()
    ) return;
    void loadAdminSessions();
    const timer = window.setInterval(() => {
      void loadAdminSessions();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [activeTab, currentUser?.id, currentUser?.role]);

  useEffect(() => {
    if (
      !currentUser ||
      currentUser.role !== 'SUPER_ADMIN' ||
      activeTab !== 'mascots' ||
      !isPortableMailApiEnabled()
    ) return;
    void loadAdminMascotAssignments();
  }, [activeTab, currentUser?.id, currentUser?.role]);

  const [internalTestEmail, setInternalTestEmail] = useState('');
  const [internalTestEmailSuggestions, setInternalTestEmailSuggestions] = useState<PortableMailboxUser[]>([]);
  const [selectedInternalTestMailbox, setSelectedInternalTestMailbox] = useState<PortableMailboxUser | null>(null);
  const [isInternalTestEmailLookupLoading, setIsInternalTestEmailLookupLoading] = useState(false);
  const [isInternalTestEmailSuggestionsOpen, setIsInternalTestEmailSuggestionsOpen] = useState(false);
  const internalTestEmailLookupRequestIdRef = useRef(0);
  const [isSendingInternalTestEmail, setIsSendingInternalTestEmail] = useState(false);
  const [internalBookingTarget, setInternalBookingTarget] = useState<InternalBookingTarget>('single');
  const [internalBookingId, setInternalBookingId] = useState('');
  const [forceEmailBookingId, setForceEmailBookingId] = useState('');
  const [internalBookingStatus, setInternalBookingStatus] = useState<InternalBookingStatus>(BookingStatus.VERIFIED);
  const [isUpdatingInternalBookings, setIsUpdatingInternalBookings] = useState(false);
  const [isForceSendingBookingEmail, setIsForceSendingBookingEmail] = useState(false);
  const [bookingRepairResult, setBookingRepairResult] = useState<BookingRepairResult | null>(null);
  const [isScanningBookingRepair, setIsScanningBookingRepair] = useState(false);
  const [isRepairingBookingData, setIsRepairingBookingData] = useState(false);
  const [mascotEmail, setMascotEmail] = useState('');
  const [mascotEmailSuggestions, setMascotEmailSuggestions] = useState<PortableMailboxUser[]>([]);
  const [selectedMascotMailbox, setSelectedMascotMailbox] = useState<PortableMailboxUser | null>(null);
  const [isMascotEmailLookupLoading, setIsMascotEmailLookupLoading] = useState(false);
  const [isMascotEmailSuggestionsOpen, setIsMascotEmailSuggestionsOpen] = useState(false);
  const mascotEmailLookupRequestIdRef = useRef(0);

  useEffect(() => {
    const query = internalTestEmail.trim();
    const requestId = internalTestEmailLookupRequestIdRef.current + 1;
    internalTestEmailLookupRequestIdRef.current = requestId;
    const selectedMailbox = (selectedInternalTestMailbox?.mail || selectedInternalTestMailbox?.userPrincipalName || '').trim().toLowerCase();

    if (selectedMailbox && selectedMailbox === query.toLowerCase()) {
      setInternalTestEmailSuggestions([]);
      setIsInternalTestEmailLookupLoading(false);
      setIsInternalTestEmailSuggestionsOpen(false);
      return;
    }

    if (query.length < 2) {
      setInternalTestEmailSuggestions([]);
      setIsInternalTestEmailLookupLoading(false);
      setIsInternalTestEmailSuggestionsOpen(false);
      return;
    }

    const timeout = window.setTimeout(async () => {
      setIsInternalTestEmailLookupLoading(true);
      try {
        const response = isPortableMailApiEnabled()
          ? { data: await searchPortableMailboxes(query) }
          : await httpsCallable(functions, 'searchYageoMailboxes')({ query });
        if (internalTestEmailLookupRequestIdRef.current !== requestId) return;

        const data = response.data as { users?: PortableMailboxUser[] };
        setInternalTestEmailSuggestions(Array.isArray(data.users) ? data.users : []);
        setIsInternalTestEmailSuggestionsOpen(true);
      } catch (error) {
        if (internalTestEmailLookupRequestIdRef.current !== requestId) return;
        console.error('Admin test-email mailbox search failed:', error);
        setInternalTestEmailSuggestions([]);
        setIsInternalTestEmailSuggestionsOpen(true);
      } finally {
        if (internalTestEmailLookupRequestIdRef.current === requestId) {
          setIsInternalTestEmailLookupLoading(false);
        }
      }
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [internalTestEmail, selectedInternalTestMailbox]);

  useEffect(() => {
    const query = mascotEmail.trim();
    const requestId = mascotEmailLookupRequestIdRef.current + 1;
    mascotEmailLookupRequestIdRef.current = requestId;
    const selectedMailbox = (selectedMascotMailbox?.mail || selectedMascotMailbox?.userPrincipalName || '').trim().toLowerCase();

    if (selectedMailbox && selectedMailbox === query.toLowerCase()) {
      setMascotEmailSuggestions([]);
      setIsMascotEmailLookupLoading(false);
      setIsMascotEmailSuggestionsOpen(false);
      return;
    }

    if (query.length < 2) {
      setMascotEmailSuggestions([]);
      setIsMascotEmailLookupLoading(false);
      setIsMascotEmailSuggestionsOpen(false);
      return;
    }

    const timeout = window.setTimeout(async () => {
      setIsMascotEmailLookupLoading(true);
      try {
        const response = isPortableMailApiEnabled()
          ? { data: await searchPortableMailboxes(query) }
          : await httpsCallable(functions, 'searchYageoMailboxes')({ query });
        if (mascotEmailLookupRequestIdRef.current !== requestId) return;

        const data = response.data as { users?: PortableMailboxUser[] };
        setMascotEmailSuggestions(Array.isArray(data.users) ? data.users : []);
        setIsMascotEmailSuggestionsOpen(true);
      } catch (error) {
        if (mascotEmailLookupRequestIdRef.current !== requestId) return;
        console.error('Admin mascot mailbox search failed:', error);
        setMascotEmailSuggestions([]);
        setIsMascotEmailSuggestionsOpen(true);
      } finally {
        if (mascotEmailLookupRequestIdRef.current === requestId) {
          setIsMascotEmailLookupLoading(false);
        }
      }
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [mascotEmail, selectedMascotMailbox]);

  const sortedRooms = useMemo(() => {
    const order: Record<string, number> = {
      [RoomType.MEETING]: 1,
      [RoomType.RECEPTION]: 2,
      [RoomType.TRAINING]: 3,
    };
    return [...rooms].sort((a, b) => {
      const scoreA = order[a.type] || 99;
      const scoreB = order[b.type] || 99;
      if (scoreA !== scoreB) return scoreA - scoreB;
      return a.name.localeCompare(b.name, language);
    });
  }, [rooms, language]);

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
    title: '',
    message: '',
    onConfirm: () => { },
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [mascotId, setMascotId] = useState<MascotId>('king-cat');
  const [isSavingMascot, setIsSavingMascot] = useState(false);
  const [transactionStatusFilter, setTransactionStatusFilter] = useState<TransactionStatusFilter>('all');
  const [transactionDateFilter, setTransactionDateFilter] = useState('');
  const [transactionRoomFilter, setTransactionRoomFilter] = useState('all');
  const [emailSearchTerm, setEmailSearchTerm] = useState('');
  const [emailDateFilter, setEmailDateFilter] = useState('');
  const [emailVerificationFilter, setEmailVerificationFilter] = useState<'all' | 'unverified' | 'waitForVerify' | 'verified' | 'notVerified' | 'failed'>('all');
  const [historyFilterYear, setHistoryFilterYear] = useState<string>('all');
  const [historyFilterMonth, setHistoryFilterMonth] = useState<string>('all');
  const [historyFilterDay, setHistoryFilterDay] = useState<string>('');
  const [historyFilterRoom, setHistoryFilterRoom] = useState<string>('all');
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);

  // Modals
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);

  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isAdminGuideOpen, setIsAdminGuideOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    password: '',
    employeeId: '',
    phone: '',
    department: 'HR',
    role: 'APPROVER' as AdminRole
  });
  const [newUserFormErrors, setNewUserFormErrors] = useState({
    password: '',
    employeeId: '',
    phone: ''
  });
  const passwordErrorMessage = isPortable
    ? uiText(language, 'Use 12–256 characters with an uppercase letter, a lowercase letter, and a number.', 'ใช้ 12–256 อักขระ โดยมีตัวพิมพ์ใหญ่ ตัวพิมพ์เล็ก และตัวเลข', '12～256文字で、大文字・小文字・数字を含めてください。', '請使用 12–256 個字元，並包含大寫字母、小寫字母及數字。', '请使用 12–256 个字符，并包含大写字母、小写字母和数字。')
    : t.adminPasswordRequirement;
  const loginErrorMessage = loginErrorKey ? t[loginErrorKey] : '';
  const validatePassword = (password: string) => (
    password.length >= (isPortable ? 12 : 8) &&
    (!isPortable || password.length <= 256) &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password)
  );

  const completeLogin = (user: AdminUser) => {
    updateCurrentUser(user);
    setLoginErrorKey('');
    if (user.role === 'APPROVER') {
      setActiveTab('analytics');
    }
    onLoginSuccess?.();
  };

  useEffect(() => {
    setNewUserFormErrors(prev => ({
      password: prev.password ? t.adminPasswordRequirement : '',
      employeeId: prev.employeeId ? t.employeeIdSevenDigits : '',
      phone: prev.phone ? t.deskNumberFourDigits : ''
    }));
  }, [language, t.adminPasswordRequirement, t.employeeIdSevenDigits, t.deskNumberFourDigits]);

  // Room Form State
  const [roomForm, setRoomForm] = useState<Partial<Room>>({
    name: '',
    type: RoomType.MEETING,
    capacity: 1,
    amenities: [],
    imageUrl: ''
  });
  const [amenitiesString, setAmenitiesString] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPortableMailApiEnabled()) {
      try {
        const user = await loginPortableAdmin(loginUsername, loginPassword);
        completeLogin({ ...user, password: '' });
        setLoginPassword('');
      } catch {
        setLoginErrorKey('invalidUserPass');
      }
      return;
    }
    const hashed = await hashPassword(loginPassword);

    try {
      let currentFirebaseUser = auth.currentUser;
      if (!currentFirebaseUser) {
        currentFirebaseUser = (await signInAnonymously(auth)).user;
      }

      const setAdminCustomClaimsFn = httpsCallable(functions, 'setAdminCustomClaims');
      const res = await setAdminCustomClaimsFn({
        username: loginUsername,
        password: hashed
      });

      const resData = res.data as { success: boolean; user: AdminUser };
      if (resData.success && resData.user) {
        if (auth.currentUser) {
          await auth.currentUser.getIdToken(true);
        }
        completeLogin({
          ...resData.user,
          password: hashed,
        });
      } else {
        setLoginErrorKey('invalidUserPass');
      }
    } catch (err) {
      console.warn("Cloud function login failed, falling back to local list matching:", err);
      const user = adminUsers.find(u => u.username === loginUsername && (u.password === hashed || u.password === loginPassword));
      if (user) {
        completeLogin({ ...user, password: hashed });
      } else {
        setLoginErrorKey('invalidUserPass');
      }
    }
  };


  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser?.role !== 'SUPER_ADMIN') {
      showNotification(t.onlySuperAdminsCanCreate, 'error');
      return;
    }

    const password = isPortable ? newUserForm.password : newUserForm.password.trim();
    const employeeId = newUserForm.employeeId.trim();
    const phone = newUserForm.phone.trim();
    const passwordError = validatePassword(password) ? '' : passwordErrorMessage;
    const employeeIdError = isPortable || /^\d{7}$/.test(employeeId)
      ? ''
      : t.employeeIdSevenDigits;
    const phoneError = isPortable || /^\d{4}$/.test(phone)
      ? ''
      : t.deskNumberFourDigits;

    if (passwordError || employeeIdError || phoneError) {
      setNewUserFormErrors({ password: passwordError, employeeId: employeeIdError, phone: phoneError });
      showNotification(passwordError || employeeIdError || phoneError, 'error');
      return;
    }
    setNewUserFormErrors({ password: '', employeeId: '', phone: '' });

    if (isPortable) {
      if (isSavingAdminUser) return;
      setIsSavingAdminUser(true);
      try {
        const { user } = await createPortableAdminUser({
          username: newUserForm.username.trim(), role: newUserForm.role, password,
        });
        directoryRevision.current += 1;
        setPortableAdminUsers(users => [...users.filter(existing => existing.id !== user.id), user]
          .sort((a, b) => a.username.localeCompare(b.username)));
        setIsUserModalOpen(false);
        setNewUserForm({ username: '', password: '', employeeId: '', phone: '', department: 'HR', role: 'APPROVER' });
        showNotification(t.adminCreatedSuccess, 'success');
      } catch (error) {
        showNotification((error as { code?: string })?.code === 'admin-username-exists'
          ? t.usernameExists
          : error instanceof Error ? error.message : uiText(language, 'Admin creation failed.', 'สร้างผู้ดูแลไม่สำเร็จ', '管理者を作成できませんでした。', '無法新增管理員。', '无法创建管理员。'), 'error');
      } finally {
        setIsSavingAdminUser(false);
      }
      return;
    }

    if (adminUsers.some(u => u.username === newUserForm.username)) {
      showNotification(t.usernameExists, 'error');
      return;
    }

    const hashedPassword = await hashPassword(password);
    const newUserId = Math.random().toString(36).substr(2, 9);
    const newUser: AdminUser = {
      id: newUserId,
      username: newUserForm.username,
      password: hashedPassword,
      role: newUserForm.role,
      employeeId,
      department: newUserForm.department,
      phone
    };

    try {
      await setDoc(doc(db, 'admins', newUserId), newUser);
      setIsUserModalOpen(false);
      setNewUserForm({ username: '', password: '', employeeId: '', phone: '', department: 'HR', role: 'APPROVER' });
      setNewUserFormErrors({ password: '', employeeId: '', phone: '' });
      showNotification(t.adminCreatedSuccess, 'success');
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, `admins/${newUserId}`);
    }
  };

  const handleDeleteUser = async (id: string) => {
    if (id === currentUser?.id) {
      setConfirmModal({
        isOpen: true,
        title: t.actionRestricted,
        message: t.cannotDeleteSelf,
        isDanger: false,
        confirmText: t.ok,
        cancelText: t.close,
        onConfirm: () => {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        }
      });
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: t.deleteAdminTitle,
      message: t.confirmDeleteUser,
      isDanger: true,
      confirmText: t.deleteButton,
      cancelText: t.cancel,
      onConfirm: async () => {
        if (isPortable) {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          try {
            await deletePortableAdminUser(id);
            directoryRevision.current += 1;
            setPortableAdminUsers(users => users.filter(user => user.id !== id));
            showNotification(uiText(language, 'Admin deleted successfully.', 'ลบผู้ดูแลเรียบร้อยแล้ว', '管理者を削除しました。', '已刪除管理員。', '已删除管理员。'), 'success');
          } catch (error) {
            showNotification(error instanceof Error ? error.message
              : uiText(language, 'Admin deletion failed.', 'ลบผู้ดูแลไม่สำเร็จ', '管理者を削除できませんでした。', '無法刪除管理員。', '无法删除管理员。'), 'error');
          }
          return;
        }
        try {
          const deleteAdminAccount = httpsCallable(functions, 'deleteAdminAccount');
          await deleteAdminAccount({ targetAdminDocId: id });
          showNotification(uiText(language, 'Admin deleted successfully.', 'Admin deleted successfully.', '管理者を削除しました。', '已刪除管理員。', '已删除管理员。'), 'success');
        } catch (e) {
          const err = e as { code?: string; message?: string; details?: unknown };
          const message = err?.message || String(e);
          console.error(uiText(language, 'Delete failed', 'Delete failed', '削除に失敗しました', '刪除失敗', '删除失败'), {
            itemType: 'adminAccount',
            collection: 'admins',
            documentId: id,
            code: err?.code || '',
            message,
            details: err?.details,
          });
          showNotification(uiText(language, `Admin delete failed: ${message}`, `Admin delete failed: ${message}`, `管理者を削除できませんでした：${message}`, `無法刪除管理員：${message}`, `无法删除管理员：${message}`), 'error');
          try {
            handleFirestoreError(e, OperationType.DELETE, `admins/${id}`);
          } catch (loggingError) { }
        }
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
      }
    });
  };
  const getRoomName = (roomId: string) => {
    return rooms.find(r => r.id === roomId)?.name || t.unknownRoom;
  };

  const openAddRoomModal = () => {
    setEditingRoom(null);
    setRoomForm({
      name: '',
      type: RoomType.MEETING,
      capacity: 4,
      amenities: [],
      imageUrl: '',
      isClosed: false,
      closureReason: '',
      closureStartDate: '',
      closureEndDate: '',
      closureStartTime: BOOKING_START_HOUR,
      closureEndTime: 12
    });
    setAmenitiesString('');
    setIsRoomModalOpen(true);
  };

  const openEditRoomModal = (room: Room) => {
    setEditingRoom(room);
    const closureStartTime = room.closureStartTime !== undefined ? room.closureStartTime : BOOKING_START_HOUR;
    const rawClosureEndTime = room.closureEndTime !== undefined ? room.closureEndTime : 12;
    const closureEndTime = rawClosureEndTime > closureStartTime && rawClosureEndTime <= BOOKING_END_HOUR
      ? rawClosureEndTime
      : Math.min(Math.max(closureStartTime + 1, 12), BOOKING_END_HOUR);
    setRoomForm({
      ...room,
      isClosed: room.isClosed || false,
      closureReason: room.closureReason || '',
      closureStartDate: room.closureStartDate || '',
      closureEndDate: room.closureStartDate || room.closureEndDate || '',
      closureStartTime,
      closureEndTime
    });
    setAmenitiesString(room.amenities.join(', '));
    setIsRoomModalOpen(true);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const img = new Image();
        img.src = reader.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxDimension = 620; // Perfect standard size for preview
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > maxDimension) {
              height *= maxDimension / width;
              width = maxDimension;
            }
          } else {
            if (height > maxDimension) {
              width *= maxDimension / height;
              height = maxDimension;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            // Compress image to JPEG at 70% quality to ensure it is very small (~40-60KB) and stays well below limits
            const compressedBase64 = canvas.toDataURL('image/jpeg', 0.7);
            setRoomForm(prev => ({ ...prev, imageUrl: compressedBase64 }));
          } else {
            setRoomForm(prev => ({ ...prev, imageUrl: reader.result as string }));
          }
        };
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // The portable API authenticates with the current admin session instead of Firebase.
    if (!isPortableMailApiEnabled() && !auth.currentUser) {
      try {
        await signInAnonymously(auth);
      } catch (authErr) {
        console.warn("Firebase Anonymous Auth failed (continuing as guest/mock):", authErr);
      }
    }

    // Default premium workspace search pictures from Unsplash based on the selected RoomType
    let finalImageUrl = roomForm.imageUrl;
    if (!finalImageUrl) {
      if (roomForm.type === RoomType.MEETING) {
        finalImageUrl = 'https://images.unsplash.com/photo-1517502884422-41eaaced0168?auto=format&fit=crop&w=600&q=80';
      } else if (roomForm.type === RoomType.TRAINING) {
        finalImageUrl = 'https://images.unsplash.com/photo-1524178232363-1fb2b075b655?auto=format&fit=crop&w=600&q=80';
      } else {
        finalImageUrl = 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=600&q=80';
      }
    }

    const amenities = amenitiesString.split(',').map(s => s.trim()).filter(s => s !== '');

    const { id: _, ...restRoomForm } = roomForm;
    const closureDate = (roomForm.closureStartDate || '').trim();
    const closureStartTime = roomForm.closureStartTime !== undefined ? Number(roomForm.closureStartTime) : BOOKING_START_HOUR;
    const closureEndTime = roomForm.closureEndTime !== undefined ? Number(roomForm.closureEndTime) : 12;

    if (roomForm.isClosed) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(closureDate)) {
        showNotification(t.closureDateRequired, 'error');
        return;
      }

      if (
        !Number.isInteger(closureStartTime) ||
        !Number.isInteger(closureEndTime) ||
        closureStartTime < BOOKING_START_HOUR ||
        closureEndTime > BOOKING_END_HOUR ||
        closureEndTime <= closureStartTime
      ) {
        showNotification(t.closureTimeInvalid, 'error');
        return;
      }
    }

    const closureData = roomForm.isClosed ? {
      isClosed: true,
      closureReason: roomForm.closureReason || '',
      closureStartDate: closureDate,
      closureEndDate: closureDate,
      closureStartTime,
      closureEndTime
    } : {
      isClosed: false,
      closureReason: '',
      closureStartDate: '',
      closureEndDate: '',
      closureStartTime: BOOKING_START_HOUR,
      closureEndTime: BOOKING_END_HOUR
    };

    const roomToSave = {
      ...restRoomForm,
      ...closureData,
      id: editingRoom?.id || Math.random().toString(36).substr(2, 9),
      imageUrl: finalImageUrl,
      amenities
    } as Room;
    const maintenanceRecord = roomToSave.isClosed ? {
      id: [
        roomToSave.id,
        roomToSave.closureStartDate,
        roomToSave.closureEndDate,
        roomToSave.closureStartTime,
        roomToSave.closureEndTime,
        roomToSave.closureReason || 'Maintenance'
      ].join('_').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 180),
      roomId: roomToSave.id,
      roomName: roomToSave.name,
      reason: roomToSave.closureReason || 'Maintenance',
      startDate: roomToSave.closureStartDate || '',
      endDate: roomToSave.closureEndDate || '',
      startTime: roomToSave.closureStartTime ?? BOOKING_START_HOUR,
      endTime: roomToSave.closureEndTime ?? BOOKING_END_HOUR
    } : null;

    try {
      if (isPortableMailApiEnabled()) {
        await runPortableAdminTool('save_room', { room: roomToSave, maintenanceRecord });
        if (editingRoom) {
          onUpdateRoom({ ...editingRoom, ...roomToSave } as Room);
        } else {
          onAddRoom(roomToSave);
        }
        showNotification(editingRoom ? t.roomUpdatedSuccess : t.roomCreatedSuccess, 'success');
      } else if (editingRoom) {
        await onUpdateRoom({ ...editingRoom, ...roomToSave } as Room);
        showNotification(t.roomUpdatedSuccess, 'success');
      } else {
        await onAddRoom(roomToSave);
        showNotification(t.roomCreatedSuccess, 'success');
      }
      setIsRoomModalOpen(false);
    } catch (err: any) {
      console.error("Room Save Failure:", err);
      // Retrieve the clean error message if available
      let errorDesc = err.message || "";
      try {
        if (errorDesc.startsWith('{')) {
          const parsed = JSON.parse(errorDesc);
          errorDesc = parsed.error || errorDesc;
        }
      } catch (ex) { }

      showNotification(t.roomSaveFailed.replace('{reason}', errorDesc || t.roomSaveFallbackReason), 'error');
    }
  };

  const getDateInputValue = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const formatDateInputDisplay = (value?: string) => {
    if (!value) return '';
    const [year, month, day] = value.split('-');
    if (!year || !month || !day) return value;
    return isLegacyLocale ? `${month}/${day}/${year}` : uiText(language, value, value, `${year}年${Number(month)}月${Number(day)}日`, `${year}/${month}/${day}`, `${year}/${month}/${day}`);
  };

  const isSameDay = (date: Date, compareDate: Date) => (
    date.getDate() === compareDate.getDate() &&
    date.getMonth() === compareDate.getMonth() &&
    date.getFullYear() === compareDate.getFullYear()
  );

  const bookingMatchesSearch = (b: Booking) => {
    const normalizedSearchTerm = searchTerm.toLowerCase();
    const departmentDisplayName = formatDepartment(b.department || '').toLowerCase();

    return (
      (b.title || '').toLowerCase().includes(normalizedSearchTerm) ||
      (b.organizer || '').toLowerCase().includes(normalizedSearchTerm) ||
      (b.department && b.department.toLowerCase().includes(normalizedSearchTerm)) ||
      departmentDisplayName.includes(normalizedSearchTerm) ||
      (b.employeeId && b.employeeId.toLowerCase().includes(normalizedSearchTerm)) ||
      getRoomName(b.roomId).toLowerCase().includes(normalizedSearchTerm)
    );
  };

  const todayBookings = useMemo(() => {
    const today = new Date();
    return bookings
      .filter(b => isSameDay(b.startTime, today))
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  }, [bookings]);

  const analyticsBookingsForDate = useMemo(() => bookings, [bookings]);

  const analyticsData = useMemo(() => {
    const totalBookings = analyticsBookingsForDate.length;

    // Count unique days in the dataset
    const uniqueDays = new Set<string>();
    analyticsBookingsForDate.forEach(b => {
      if (b.startTime) {
        uniqueDays.add(new Date(b.startTime).toDateString());
      }
    });
    const daysCount = uniqueDays.size || 1;

    // Occupied hours per room (assume standard 10-hour workday segment: 08:00 - 18:00)
    const roomStats = sortedRooms.map(room => {
      const roomBookings = analyticsBookingsForDate.filter(b => b.roomId === room.id);
      let hoursBooked = 0;
      roomBookings.forEach(b => {
        const diffMs = Math.max(0, b.endTime.getTime() - b.startTime.getTime());
        hoursBooked += diffMs / (1000 * 60 * 60);
      });

      // Workday is 10 hours. Total available workday hours = 10 * daysCount
      const availableWorkdayHours = 10 * daysCount;
      const occupancyRate = Math.min(100, Math.round((hoursBooked / availableWorkdayHours) * 100));

      return {
        room,
        bookingsCount: roomBookings.length,
        hoursBooked: parseFloat(hoursBooked.toFixed(1)),
        occupancyRate
      };
    });

    const busiestRoomObj = [...roomStats].sort((a, b) => b.hoursBooked - a.hoursBooked)[0];
    const busiestRoom = busiestRoomObj && busiestRoomObj.hoursBooked > 0 ? busiestRoomObj.room.name : t.noBookings;

    // Department breakdown
    const departmentStats: Record<string, { count: number; hours: number }> = {};
    analyticsBookingsForDate.forEach(b => {
      const dept = b.department || 'Other';
      if (!departmentStats[dept]) {
        departmentStats[dept] = { count: 0, hours: 0 };
      }
      departmentStats[dept].count += 1;
      const diffMs = Math.max(0, b.endTime.getTime() - b.startTime.getTime());
      departmentStats[dept].hours += diffMs / (1000 * 60 * 60);
    });

    const departmentData = Object.entries(departmentStats).map(([name, stats]) => ({
      name,
      count: stats.count,
      hours: parseFloat(stats.hours.toFixed(1)),
      pct: totalBookings > 0 ? Math.round((stats.count / totalBookings) * 100) : 0
    })).sort((a, b) => b.count - a.count);

    // Peak booking hour
    const hourCounts = Array(24).fill(0);
    analyticsBookingsForDate.forEach(b => {
      const startH = b.startTime.getHours();
      const endH = b.endTime.getHours();
      for (let h = startH; h < endH; h++) {
        if (h >= 0 && h < 24) {
          hourCounts[h]++;
        }
      }
    });

    let peakHour = -1;
    let peakCount = 0;
    hourCounts.forEach((count, h) => {
      if (count > peakCount) {
        peakCount = count;
        peakHour = h;
      }
    });

    return {
      totalBookings,
      busiestRoom,
      busiestRoomHours: busiestRoomObj ? busiestRoomObj.hoursBooked : 0,
      departmentData,
      peakHour,
      peakCount,
      roomStats
    };
  }, [analyticsBookingsForDate, rooms, language]);

  const getBookingSubmittedAt = (booking: Booking): Date | null => {
    const value = booking.createdAt as any;
    if (!value) return null;
    const date = value instanceof Date
      ? value
      : typeof value.toDate === 'function'
        ? value.toDate()
        : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const getBookingTransactionTime = (booking: Booking) =>
    getBookingSubmittedAt(booking)?.getTime() ?? booking.startTime.getTime();

  const formatBookingSubmittedTime = (booking: Booking) => {
    const date = getBookingSubmittedAt(booking);
    if (!date) return '-';
    return formatTimeString(
      `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
      language,
    );
  };

  const cancelledLabel = uiText(language, 'Cancelled', 'ยกเลิกแล้ว', 'キャンセル済み', '已取消', '已取消');

  const bookingMatchesTransactionFilters = (booking: Booking) => {
    if (transactionDateFilter && getDateInputValue(booking.startTime) !== transactionDateFilter) {
      return false;
    }
    if (transactionRoomFilter !== 'all' && booking.roomId !== transactionRoomFilter) {
      return false;
    }
    if (transactionStatusFilter === 'cancelled') {
      return booking.status === BookingStatus.REJECTED && (!isPortable || booking.cancelledByOwner === true);
    }
    if (transactionStatusFilter === 'rejected') {
      return booking.status === BookingStatus.REJECTED && !booking.cancelledByOwner;
    }
    if (transactionStatusFilter === 'used') {
      return booking.status === BookingStatus.VERIFIED || Boolean(booking.actualStartTime);
    }
    if (transactionStatusFilter === 'upcoming') {
      return booking.status !== BookingStatus.REJECTED && booking.startTime.getTime() > liveTime.getTime();
    }
    return true;
  };

  // Admin transaction list: retain every booking record and show the newest submission first.
  const filteredBookings = bookings
    .filter(bookingMatchesSearch)
    .filter(bookingMatchesTransactionFilters)
    .sort((a, b) => getBookingTransactionTime(b) - getBookingTransactionTime(a));

  const weekStartsOnSunday = (date: Date) => {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - start.getDay());
    return start;
  };

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    const currentYear = new Date().getFullYear();
    years.add(currentYear);
    years.add(currentYear - 1);

    bookings.forEach(b => {
      if (b.startTime) {
        years.add(new Date(b.startTime).getFullYear());
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [bookings]);

  const combinedEmailHistory = useMemo(() => {
    const list = [...emailHistory];

    bookings.forEach((booking) => {
      const isScheduledForSend = booking.status === BookingStatus.CONFIRMED && (
        booking.verificationEmailStatus === 'queued' ||
        booking.verificationEmailStatus === 'pending_retry' ||
        booking.verificationEmailStatus === 'sending'
      );

      if (!isScheduledForSend) return;

      const alreadySent = emailHistory.some(
        (history) => history.relatedBookingId === booking.id && history.status === 'successful'
      );
      const alreadyListed = list.some(
        (history) => history.relatedBookingId === booking.id && history.status === 'queued'
      );

      if (alreadySent || alreadyListed) return;

      const scheduledDate = booking.verificationEmailScheduledAt || booking.startTime;
      list.push({
        id: `queued-${booking.id}`,
        recipientEmail: booking.email || '',
        recipientName: booking.organizer || '',
        subject: isPortable ? `[TOKIN Smart Room] ${portableReminderLabel}: ${booking.title}` : `[TOKIN Smart Room] Please Verify Your Booking: ${booking.title}`,
        purpose: isPortable ? 'Meeting Reminder' : 'Booking Verification',
        sentAt: scheduledDate ? new Date(scheduledDate) : new Date(),
        status: 'queued',
        relatedBookingId: booking.id,
        relatedBookingTitle: booking.title,
        relatedRoomId: booking.roomId,
        relatedRoomName: getRoomName(booking.roomId),
      });
    });

    return list.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
  }, [emailHistory, bookings, rooms, isPortable, portableReminderLabel]);

  const getEmailHistoryVerificationStatus = (record: EmailSentHistoryRecord, booking?: Booking): EmailHistoryVerificationStatus => {
    if (record.status === 'queued') return 'pendingSend';
    if (!booking) return 'na';

    const isVerified = booking.status === BookingStatus.VERIFIED || !!booking.verifiedAt || !!booking.actualStartTime;
    if (isVerified) return 'verified';

    if (record.status !== 'successful') return 'na';

    const cutoffTime = booking.verificationWindowClosedAt
      ? new Date(booking.verificationWindowClosedAt).getTime()
      : new Date(booking.startTime).getTime() + 15 * 60 * 1000;

    return liveTime.getTime() <= cutoffTime && booking.status === BookingStatus.CONFIRMED
      ? 'waitForVerify'
      : 'notVerified';
  };

  const emailHistoryStats = useMemo(() => {
    let unverified = 0;
    let waitForVerify = 0;
    let verified = 0;
    let notVerified = 0;
    let failed = 0;

    combinedEmailHistory.forEach(record => {
      if (record.status === 'failed') {
        failed += 1;
        return;
      }
      const booking = bookings.find(b => b.id === record.relatedBookingId);
      const status = getEmailHistoryVerificationStatus(record, booking);
      if (status === 'verified') {
        verified += 1;
      } else if (status === 'waitForVerify') {
        waitForVerify += 1;
        unverified += 1;
      } else if (status === 'notVerified') {
        notVerified += 1;
        unverified += 1;
      }
    });

    return {
      total: combinedEmailHistory.length,
      unverified,
      waitForVerify,
      verified,
      notVerified,
      failed
    };
  }, [combinedEmailHistory, bookings, liveTime]);

  const filteredEmailHistory = useMemo(() => {
    const term = emailSearchTerm.trim().toLowerCase();
    
    let result = combinedEmailHistory;
    if (term) {
      result = result.filter(record => {
        const recipientName = (record.recipientName || '').toLowerCase();
        const recipientEmail = (record.recipientEmail || '').toLowerCase();
        const subject = (record.subject || '').toLowerCase();
        const purpose = (record.purpose || '').toLowerCase();
        const relatedBookingTitle = (record.relatedBookingTitle || '').toLowerCase();
        const relatedRoomName = (record.relatedRoomName || '').toLowerCase();
        const relatedRoomId = (record.relatedRoomId || '').toLowerCase();
        const relatedBookingId = (record.relatedBookingId || '').toLowerCase();

        return (
          recipientName.includes(term) ||
          recipientEmail.includes(term) ||
          subject.includes(term) ||
          purpose.includes(term) ||
          relatedBookingTitle.includes(term) ||
          relatedRoomName.includes(term) ||
          relatedRoomId.includes(term) ||
          relatedBookingId.includes(term)
        );
      });
    }

    if (emailDateFilter) {
      result = result.filter(record => {
        if (!record.sentAt) return false;
        const recordDate = record.sentAt instanceof Date ? record.sentAt : new Date(record.sentAt);
        if (Number.isNaN(recordDate.getTime())) return false;
        
        const year = recordDate.getFullYear();
        const month = String(recordDate.getMonth() + 1).padStart(2, '0');
        const day = String(recordDate.getDate()).padStart(2, '0');
        const recordDateStr = `${year}-${month}-${day}`;
        return recordDateStr === emailDateFilter;
      });
    }

    if (emailVerificationFilter !== 'all') {
      result = result.filter(record => {
        if (emailVerificationFilter === 'failed') return record.status === 'failed';
        const booking = bookings.find(b => b.id === record.relatedBookingId);
        const status = getEmailHistoryVerificationStatus(record, booking);
        if (emailVerificationFilter === 'unverified') {
          return status === 'waitForVerify' || status === 'notVerified';
        }
        return status === emailVerificationFilter;
      });
    }

    return result;
  }, [combinedEmailHistory, emailSearchTerm, emailDateFilter, emailVerificationFilter, bookings, liveTime]);

  const bookingMatchesHistoryDateFilter = (booking: Booking) => {
    const bookingDate = booking.startTime;
    if (!bookingDate) return false;

    // 1. Specific Day Filter (if selected)
    if (historyFilterDay) {
      const selectedDayDate = new Date(`${historyFilterDay}T00:00:00`);
      if (!Number.isNaN(selectedDayDate.getTime())) {
        if (!isSameDay(bookingDate, selectedDayDate)) return false;
      }
    }

    // 3. Year Filter (if selected)
    if (historyFilterYear !== 'all') {
      const selectedYear = parseInt(historyFilterYear, 10);
      if (bookingDate.getFullYear() !== selectedYear) return false;
    }

    // 4. Month Filter (if selected)
    if (historyFilterMonth !== 'all') {
      const selectedMonth = parseInt(historyFilterMonth, 10);
      if ((bookingDate.getMonth() + 1) !== selectedMonth) return false;
    }

    // 5. Room Filter (if selected)
    if (historyFilterRoom !== 'all') {
      if (booking.roomId !== historyFilterRoom) return false;
    }

    return true;
  };

  const bookingHistory = bookings
    .filter(bookingMatchesSearch)
    .filter(bookingMatchesHistoryDateFilter)
    .sort((a, b) => getBookingTransactionTime(b) - getBookingTransactionTime(a));

  const formatCsvDateTime = (date?: Date) => {
    if (!date) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}`;
  };

  const escapeCsvValue = (value: string | number | null | undefined) => {
    const stringValue = value === null || value === undefined ? '' : String(value);
    return `"${stringValue.replace(/"/g, '""')}"`;
  };

  const handleExportBookingHistoryCsv = () => {
    const headers = [
      'Booking ID',
      'Room',
      'Title',
      'Organizer',
      'Employee ID',
      'Department',
      'Email',
      'Booked At',
      'Start Time',
      'End Time',
      'Status',
      'Desk Number',
      'Actual Start',
      'Actual End'
    ];

    const rows = bookingHistory.map(booking => [
      booking.id,
      getRoomName(booking.roomId),
      booking.title,
      booking.organizer,
      booking.employeeId,
      formatDepartment(booking.department),
      booking.email || '',
      formatCsvDateTime(getBookingSubmittedAt(booking) || undefined),
      formatCsvDateTime(booking.startTime),
      formatCsvDateTime(booking.endTime),
      getAdminBookingStatusLabel(booking),
      booking.deskNumber || '',
      formatCsvDateTime(booking.actualStartTime),
      formatCsvDateTime(booking.actualEndTime)
    ]);

    const csvContent = '\uFEFF' + [headers, ...rows]
      .map(row => row.map(escapeCsvValue).join(','))
      .join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `booking_history_${getDateInputValue(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };
  const pendingCount = bookings.filter(b => b.status === BookingStatus.PENDING).length;


  const getLegacyAdminBookingDisplayState = (booking: Booking): AdminBookingDisplayState => {
    if (booking.status === BookingStatus.PENDING) return 'pending';
    if (booking.status === BookingStatus.REJECTED || !booking.status) return 'rejected';
    const now = liveTime.getTime();
    const startTime = booking.startTime.getTime();
    const endTime = booking.endTime.getTime();
    const hasVerifiedOrStarted = booking.status === BookingStatus.VERIFIED || !!booking.actualStartTime;

    if (hasVerifiedOrStarted) {
      if (now > endTime) return 'used';
      if (now >= startTime && now <= endTime) return 'roomInUse';
      if (booking.actualEndTime) return 'used';
      return 'verified';
    }

    if (booking.status === BookingStatus.CONFIRMED) {
      const verifyCutoffTime = startTime + 15 * 60 * 1000;
      const verifyStartTime = startTime - 15 * 60 * 1000;
      if (now >= verifyStartTime && now <= verifyCutoffTime) return 'waitForVerify';
      if (now > verifyCutoffTime) return 'noCheckIn';
      return 'confirmed';
    }
    return 'confirmed';
  };

  const getAdminBookingDisplayState = (booking: Booking): AdminBookingDisplayState => {
    if (!isPortable) return getLegacyAdminBookingDisplayState(booking);
    if (hasPortableBookingEndedEarly(booking.status, booking.actualEndTime)) return 'used';
    if (booking.status === BookingStatus.PENDING) return 'pending';
    if (booking.status === BookingStatus.VERIFIED) return 'verified';
    if (booking.status === BookingStatus.REJECTED) return booking.cancelledByOwner ? 'cancelled' : 'rejected';
    if (booking.status === BookingStatus.NO_SHOW || String(booking.status) === 'MISSED_CHECK_IN') return 'noCheckIn';
    return 'confirmed';
  };

  const getAdminBookingStatusLabel = (booking: Booking) => {
    const state = getAdminBookingDisplayState(booking);
    if (state === 'cancelled') return cancelledLabel;
    if (isPortable) return getPortableBookingStatusLabel(booking.status, language, booking.actualEndTime);
    if (state === 'pending') return t.pendingApproval;
    if (state === 'waitForVerify') return t.waitForVerify;
    if (state === 'verified') return t.verified;
    if (state === 'roomInUse') return t.roomInUseStatus;
    if (state === 'used') return t.usedRoomStatus;
    if (state === 'rejected') return t.rejected;
    if (state === 'noCheckIn') return t.cancelledNoVerification;
    return t.waitForVerify;
  };

  const getAdminBookingStatusClass = (state: AdminBookingDisplayState, department?: string) => {
    if (state === 'pending') return 'bg-orange-100 text-orange-700';
    if (state === 'rejected') return 'bg-red-100 text-red-700';
    if (state === 'cancelled') return 'bg-slate-100 text-slate-700';
    if (state === 'noCheckIn') return 'bg-rose-100 text-rose-805 ring-1 ring-rose-200';

    const departmentBadgeClass = department ? getBookingDepartmentBadgeClass(department) : '';
    if (state === 'roomInUse') return `${departmentBadgeClass || 'bg-blue-100 text-blue-700 ring-1 ring-blue-200'} animate-pulse`;
    if (departmentBadgeClass) return departmentBadgeClass;
    if (state === 'waitForVerify') return 'bg-violet-100 text-violet-700';
    if (state === 'verified') return 'bg-blue-100 text-blue-700';
    if (state === 'used') return 'bg-slate-100 text-slate-600';
    return 'bg-green-100 text-green-700';
  };
  const getRoomTypeLabel = (type: string) => {
    if (type === 'Meeting') return t.meetingRoom;
    if (type === 'Reception') return t.receptionArea;
    if (type === 'Training') return t.trainingRoom;
    return type;
  };

  const parseHistoryDate = (value: any): Date => {
    if (!value) return new Date(0);
    if (value instanceof Date) return value;
    if (typeof value.toDate === 'function') return value.toDate();
    if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
  };

  const formatEmailSentAt = (value: Date): string => {
    if (!value || value.getTime() === 0 || Number.isNaN(value.getTime())) return '-';
    const locale = localeOf(language);
    const time = value.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: language === 'en',
    });
    return `${formatDate(value, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })} ${time}`;
  };

  const normalizeEmailHistoryRecord = (raw: any): EmailSentHistoryRecord => ({
    id: String(raw?.id || Math.random().toString(36).slice(2)),
    recipientEmail: String(raw?.recipientEmail || ''),
    recipientName: String(raw?.recipientName || ''),
    subject: String(raw?.subject || ''),
    purpose: String(raw?.purpose || ''),
    sentAt: parseHistoryDate(raw?.sentAt || raw?.createdAt),
    status: raw?.status === 'failed' ? 'failed' : raw?.status === 'queued' ? 'queued' : 'successful',
    relatedBookingId: String(raw?.relatedBookingId || ''),
    relatedBookingTitle: String(raw?.relatedBookingTitle || ''),
    relatedRoomId: String(raw?.relatedRoomId || ''),
    relatedRoomName: String(raw?.relatedRoomName || ''),
    errorCode: String(raw?.errorCode || ''),
    errorMessage: String(raw?.errorMessage || ''),
    createdAt: raw?.createdAt,
  });

  const loadEmailHistory = async () => {
    if (!currentUser) return;
    if (isPortableMailApiEnabled()) {
      setIsEmailHistoryLoading(true);
      setEmailHistoryError('');
      try {
        const history = await getPortableAdminEmailHistory();
        const records = history.map(normalizeEmailHistoryRecord);
        records.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
        setEmailHistory(records);
      } catch (error) {
        setEmailHistoryError(error instanceof Error ? error.message : uiText(language, 'Email history load failed.', 'Email history load failed.', 'メール送信履歴を読み込めませんでした。', '無法載入郵件寄送紀錄。', '无法加载邮件发送记录。'));
      } finally {
        setIsEmailHistoryLoading(false);
      }
      return;
    }

    setIsEmailHistoryLoading(true);
    setEmailHistoryError('');
    try {
      const listHistory = httpsCallable(functions, 'listEmailSentHistory');
      const response = await listHistory({
        limit: 200,
        admin: {
          id: currentUser.id,
          firestoreDocId: currentUser.id,
          username: currentUser.username,
          password: currentUser.password || '',
          role: currentUser.role,
        },
      });
      const data = response.data as { history?: unknown[] };
      const records = Array.isArray(data.history)
        ? data.history.map(normalizeEmailHistoryRecord)
        : [];
      records.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
      setEmailHistory(records);
    } catch (error) {
      console.error('Failed to load email sent history', error);
      setEmailHistoryError(t.emailHistoryLoadFailed);
    } finally {
      setIsEmailHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser && activeTab === 'emails') {
      void loadEmailHistory();
    }
  }, [activeTab, currentUser?.id, currentUser?.username, language]);

  const loadAnnouncements = async () => {
    const adminPayload = getCurrentAdminAuthPayload();
    if (!isPortableMailApiEnabled() && !adminPayload) return;

    setIsAnnouncementLoading(true);
    try {
      let announcementRecords: unknown[] = [];
      if (isPortableMailApiEnabled()) {
        const data = await runPortableAdminTool<{ announcements?: unknown[] }>('list_announcements', {});
        announcementRecords = data.announcements || [];
      } else {
        if (!auth.currentUser) await signInAnonymously(auth);
        const listAnnouncements = httpsCallable(functions, 'listAnnouncements');
        const response = await listAnnouncements({ admin: adminPayload });
        const data = response.data as { announcements?: unknown[] };
        announcementRecords = data.announcements || [];
      }
      const nextAnnouncements = Array.isArray(announcementRecords)
        ? announcementRecords.map(normalizeAnnouncementRecord)
        : [];
      nextAnnouncements.sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return b.updatedAt && a.updatedAt
          ? new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          : b.startAt.getTime() - a.startAt.getTime();
      });
      setAnnouncements(nextAnnouncements);
    } catch (error) {
      console.error('Failed to load announcements', error);
      showNotification(uiText(language, `Announcement load failed: ${error instanceof Error ? error.message : String(error)}`, `Announcement load failed: ${error instanceof Error ? error.message : String(error)}`, `お知らせを読み込めませんでした：${error instanceof Error ? error.message : String(error)}`, `無法載入公告：${error instanceof Error ? error.message : String(error)}`, `无法加载公告：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsAnnouncementLoading(false);
    }
  };

  const handleDeleteRoom = (room: Room) => {
    if (!isPortableMailApiEnabled()) {
      onDeleteRoom(room.id);
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: uiText(language, 'Confirm Delete Room', 'Confirm Delete Room', '会議室の削除を確認', '確認刪除會議室', '确认删除会议室'),
      message: t.confirmDeleteRoom,
      isDanger: true,
      confirmText: uiText(language, 'Delete Room', 'Delete Room', '会議室を削除', '刪除會議室', '删除会议室'),
      cancelText: uiText(language, 'Cancel', 'Cancel', 'キャンセル', '取消', '取消'),
      onConfirm: async () => {
        try {
          await runPortableAdminTool('delete_room', { roomId: room.id });
          onDeleteRoom(room.id);
          showNotification(uiText(language, `Room ${room.name} deleted successfully`, `Room ${room.name} deleted successfully`, `会議室「${room.name}」を削除しました`, `已刪除會議室 ${room.name}`, `已删除会议室 ${room.name}`), 'success');
        } catch (error) {
          console.error('Portable room delete failed', error);
          showNotification(uiText(language, `Room delete failed: ${error instanceof Error ? error.message : String(error)}`, `Room delete failed: ${error instanceof Error ? error.message : String(error)}`, `会議室を削除できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法刪除會議室：${error instanceof Error ? error.message : String(error)}`, `无法删除会议室：${error instanceof Error ? error.message : String(error)}`), 'error');
        } finally {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const handleDeleteBooking = (booking: Booking) => {
    if (isPortable) {
      onDeleteBooking(booking.id);
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: uiText(language, 'Confirm Delete Booking', 'Confirm Delete Booking', '予約の削除を確認', '確認刪除預約', '确认删除预订'),
      message: t.confirmDeleteBooking,
      isDanger: true,
      confirmText: uiText(language, 'Delete', 'Delete', '削除', '刪除', '删除'),
      cancelText: uiText(language, 'Cancel', 'Cancel', 'キャンセル', '取消', '取消'),
      onConfirm: async () => {
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        try {
          const adminPayload = getCurrentAdminAuthPayload();
          if (adminPayload) {
            const deleteBookingAsAdmin = httpsCallable(functions, 'deleteBookingAsAdmin');
            await deleteBookingAsAdmin({
              bookingId: booking.id,
              admin: adminPayload
            });
          } else {
            await deleteDoc(doc(db, 'bookings', booking.id));
          }
          onDeleteBooking(booking.id);
          showNotification(uiText(language, 'Booking successfully deleted', 'Booking successfully deleted', '予約を削除しました', '已刪除預約', '已删除预订'), 'success');
        } catch (error) {
          console.error('Portable booking delete failed', error);
          showNotification(uiText(language, `Booking delete failed: ${error instanceof Error ? error.message : String(error)}`, `Booking delete failed: ${error instanceof Error ? error.message : String(error)}`, `予約を削除できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法刪除預約：${error instanceof Error ? error.message : String(error)}`, `无法删除预订：${error instanceof Error ? error.message : String(error)}`), 'error');
        } finally {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const persistMascotAssignment = async (email: string, selectedMascotId: MascotId | null) => {
    if (onSaveMascotAssignment) {
      await onSaveMascotAssignment(email, selectedMascotId);
      return;
    }

    if (!isPortableMailApiEnabled()) {
      throw new Error(uiText(language, 'Mascot assignments require the portable API.', 'Mascot assignments require the portable API.', 'マスコットの割り当てには Portable API が必要です。', '吉祥物指派需要 Portable API。', '吉祥物分配需要 Portable API。'));
    }

    await runPortableAdminTool('save_email_mascot_assignment', {
      email,
      mascotId: selectedMascotId,
    });
  };

  const updateAdminMascotAssignment = (email: string, selectedMascotId: MascotId | null) => {
    setAdminMascotAssignments((current) => {
      if (!selectedMascotId) return current.filter((assignment) => assignment.email !== email);
      const nextAssignment: PortableAdminMascotAssignment = {
        email,
        mascotId: selectedMascotId,
        updatedBy: currentUser?.username || '',
        updatedAt: new Date().toISOString(),
      };
      return [...current.filter((assignment) => assignment.email !== email), nextAssignment]
        .sort((a, b) => a.email.localeCompare(b.email));
    });
  };

  const handleSaveMascotAssignment = async () => {
    const email = normalizeMascotEmail(mascotEmail);
    if (!email) {
      showNotification(uiText(language, 'Enter a valid YAGEO email address.', 'Enter a valid YAGEO email address.', '有効な YAGEO メールアドレスを入力してください。', '請輸入有效的 YAGEO 電子郵件地址。', '请输入有效的 YAGEO 邮箱地址。'), 'error');
      return;
    }
    try {
      setIsSavingMascot(true);
      await persistMascotAssignment(email, mascotId);
      updateAdminMascotAssignment(email, mascotId);
      showNotification(uiText(language, 'Mascot assignment saved.', 'Mascot assignment saved.', 'マスコットの割り当てを保存しました。', '已儲存吉祥物指派。', '已保存吉祥物分配。'), 'success');
    } catch (error) {
      showNotification(uiText(language, `Mascot assignment failed: ${error instanceof Error ? error.message : String(error)}`, `Mascot assignment failed: ${error instanceof Error ? error.message : String(error)}`, `マスコットを割り当てられませんでした：${error instanceof Error ? error.message : String(error)}`, `無法指派吉祥物：${error instanceof Error ? error.message : String(error)}`, `无法分配吉祥物：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsSavingMascot(false);
    }
  };

  const handleRemoveMascotAssignment = async (email: string) => {
    try {
      setIsSavingMascot(true);
      await persistMascotAssignment(email, null);
      updateAdminMascotAssignment(email, null);
      showNotification(uiText(language, 'Mascot assignment removed.', 'Mascot assignment removed.', 'マスコットの割り当てを解除しました。', '已移除吉祥物指派。', '已移除吉祥物分配。'), 'success');
    } catch (error) {
      showNotification(uiText(language, `Could not remove mascot: ${error instanceof Error ? error.message : String(error)}`, `Could not remove mascot: ${error instanceof Error ? error.message : String(error)}`, `マスコットの割り当てを解除できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法移除吉祥物：${error instanceof Error ? error.message : String(error)}`, `无法移除吉祥物：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsSavingMascot(false);
    }
  };

  useEffect(() => {
    if (currentUser && activeTab === 'announcements') {
      void loadAnnouncements();
    }
  }, [activeTab, currentUser?.id, currentUser?.username]);

  const validateAnnouncementForm = (form: AnnouncementFormState): AnnouncementFormErrors => {
    const errors: AnnouncementFormErrors = {};
    const title = form.title.trim();
    const message = form.message.trim();
    const startAt = new Date(form.startAt);
    const endAt = new Date(form.endAt);
    const priority = Number(form.priority);

    if (!title) errors.title = uiText(language, 'Title is required.', 'Title is required.', 'タイトルを入力してください。', '請輸入標題。', '请输入标题。');
    if (title.length > 160) errors.title = uiText(language, 'Title must be 160 characters or fewer.', 'Title must be 160 characters or fewer.', 'タイトルは 160 文字以内にしてください。', '標題不得超過 160 個字元。', '标题不得超过 160 个字符。');
    if (!message) errors.message = uiText(language, 'Message is required.', 'Message is required.', '本文を入力してください。', '請輸入訊息。', '请输入消息。');
    if (message.length > 2000) errors.message = uiText(language, 'Message must be 2,000 characters or fewer.', 'Message must be 2,000 characters or fewer.', '本文は 2,000 文字以内にしてください。', '訊息不得超過 2,000 個字元。', '消息不得超过 2,000 个字符。');
    if (!ANNOUNCEMENT_CATEGORY_OPTIONS.some(option => option.value === form.category)) errors.category = uiText(language, 'Select a valid icon category.', 'Select a valid icon category.', '有効なアイコンカテゴリを選択してください。', '請選取有效的圖示類別。', '请选择有效的图标类别。');
    if (!form.startAt || Number.isNaN(startAt.getTime())) errors.startAt = uiText(language, 'Start date and time is required.', 'Start date and time is required.', '開始日時を入力してください。', '請輸入開始日期與時間。', '请输入开始日期和时间。');
    if (!form.endAt || Number.isNaN(endAt.getTime())) errors.endAt = uiText(language, 'End date and time is required.', 'End date and time is required.', '終了日時を入力してください。', '請輸入結束日期與時間。', '请输入结束日期和时间。');
    if (!errors.startAt && !errors.endAt && endAt <= startAt) errors.endAt = uiText(language, 'End date must be after start date.', 'End date must be after start date.', '終了日時は開始日時より後にしてください。', '結束時間必須晚於開始時間。', '结束时间必须晚于开始时间。');
    if (!Number.isInteger(priority) || priority < 0 || priority > 9999) errors.priority = uiText(language, 'Priority must be 0-9999.', 'Priority must be 0-9999.', '優先順位は 0～9999 の整数を入力してください。', '優先順序必須是 0 到 9999 的整數。', '优先级必须是 0 到 9999 的整数。');
    if (form.targetPages.length === 0) errors.targetPages = uiText(language, 'Select at least one target page.', 'Select at least one target page.', '表示対象ページを 1 つ以上選択してください。', '請至少選取一個目標頁面。', '请至少选择一个目标页面。');
    if (form.buttonText.trim() && !form.buttonUrl.trim()) errors.buttonUrl = uiText(language, 'Button URL is required when button text is set.', 'Button URL is required when button text is set.', 'ボタンの表示文言を設定した場合は URL を入力してください。', '設定按鈕文字後，請輸入按鈕連結。', '设置按钮文字后，请输入按钮链接。');
    if (form.buttonUrl.trim() && !form.buttonText.trim()) errors.buttonText = uiText(language, 'Button text is required when button URL is set.', 'Button text is required when button URL is set.', 'ボタンの URL を設定した場合は表示文言を入力してください。', '設定按鈕連結後，請輸入按鈕文字。', '设置按钮链接后，请输入按钮文字。');

    const validateUrl = (value: string, field: keyof AnnouncementFormState, label: string) => {
      const url = value.trim();
      if (!url) return;
      if (url.startsWith('/') && !url.startsWith('//')) return;
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') {
          errors[field] = uiText(language, `${label} must use HTTPS.`, `${label} must use HTTPS.`, `${label} には HTTPS を使用してください。`, `${label} 必須使用 HTTPS。`, `${label} 必须使用 HTTPS。`);
        }
      } catch {
        errors[field] = uiText(language, `${label} must be a valid URL.`, `${label} must be a valid URL.`, `${label} に有効な URL を入力してください。`, `${label} 必須是有效的網址。`, `${label} 必须是有效的链接。`);
      }
    };

    validateUrl(form.imageUrl, 'imageUrl', uiText(language, 'Image URL', 'Image URL', '画像の URL', '圖片網址', '图片链接'));
    validateUrl(form.buttonUrl, 'buttonUrl', uiText(language, 'Button URL', 'Button URL', 'ボタンの URL', '按鈕連結', '按钮链接'));

    return errors;
  };

  const buildAnnouncementPayload = (form: AnnouncementFormState) => ({
    id: form.id || undefined,
    title: form.title.trim(),
    message: form.message.trim(),
    category: form.category,
    imageUrl: form.imageUrl.trim(),
    buttonText: form.buttonText.trim(),
    buttonUrl: form.buttonUrl.trim(),
    startAt: new Date(form.startAt).toISOString(),
    endAt: new Date(form.endAt).toISOString(),
    isActive: form.isActive,
    showOnce: form.showOnce,
    targetPages: form.targetPages,
    audience: form.audience,
    priority: Number(form.priority || 0),
  });

  const saveAnnouncementForm = async (nextForm: AnnouncementFormState = announcementForm) => {
    const adminPayload = getCurrentAdminAuthPayload();
    if (!isPortableMailApiEnabled() && !adminPayload) return false;

    const errors = validateAnnouncementForm(nextForm);
    setAnnouncementFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      showNotification(uiText(language, 'Fix announcement form errors before saving.', 'Fix announcement form errors before saving.', '保存する前にお知らせフォームのエラーを修正してください。', '請先修正公告表單錯誤，再儲存。', '请先修正公告表单错误，再保存。'), 'error');
      return false;
    }

    setIsSavingAnnouncement(true);
    try {
      let data: { announcement?: unknown };
      if (isPortableMailApiEnabled()) {
        data = await runPortableAdminTool<{ announcement?: unknown }>('save_announcement', {
          announcement: buildAnnouncementPayload(nextForm),
        });
      } else {
        const saveAnnouncement = httpsCallable(functions, 'saveAnnouncement');
        const response = await saveAnnouncement({
          admin: adminPayload,
          announcement: buildAnnouncementPayload(nextForm),
        });
        data = response.data as { announcement?: unknown };
      }
      const saved = normalizeAnnouncementRecord(data.announcement);
      setAnnouncementForm(announcementToForm(saved));
      setAnnouncementFormErrors({});
      showNotification(saved.isActive ? uiText(language, 'Announcement published.', 'Announcement published.', 'お知らせを公開しました。', '已發布公告。', '已发布公告。') : uiText(language, 'Announcement saved.', 'Announcement saved.', 'お知らせを保存しました。', '已儲存公告。', '已保存公告。'), 'success');
      await loadAnnouncements();
      return true;
    } catch (error) {
      console.error('Announcement save failed', error);
      showNotification(uiText(language, `Announcement save failed: ${error instanceof Error ? error.message : String(error)}`, `Announcement save failed: ${error instanceof Error ? error.message : String(error)}`, `お知らせを保存できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法儲存公告：${error instanceof Error ? error.message : String(error)}`, `无法保存公告：${error instanceof Error ? error.message : String(error)}`), 'error');
      return false;
    } finally {
      setIsSavingAnnouncement(false);
    }
  };

  const handleAnnouncementSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void saveAnnouncementForm();
  };

  const handleAnnouncementStatusChange = (announcement: Announcement, isActive: boolean) => {
    void saveAnnouncementForm({
      ...announcementToForm(announcement),
      isActive,
    });
  };

  const handleDeleteAnnouncement = (announcement: Announcement) => {
    const adminPayload = getCurrentAdminAuthPayload();
    if (!isPortableMailApiEnabled() && !adminPayload) return;

    setConfirmModal({
      isOpen: true,
      title: uiText(language, 'Delete Announcement', 'Delete Announcement', 'お知らせを削除', '刪除公告', '删除公告'),
      message: uiText(language, `Delete "${announcement.title}"? This cannot be undone.`, `Delete "${announcement.title}"? This cannot be undone.`, `「${announcement.title}」を削除しますか？この操作は取り消せません。`, `確定刪除「${announcement.title}」？此操作無法復原。`, `确定删除“${announcement.title}”？此操作无法撤销。`),
      isDanger: true,
      confirmText: uiText(language, 'Delete', 'Delete', '削除', '刪除', '删除'),
      cancelText: uiText(language, 'Cancel', 'Cancel', 'キャンセル', '取消', '取消'),
      onConfirm: async () => {
        try {
          if (isPortableMailApiEnabled()) {
            await runPortableAdminTool('delete_announcement', { id: announcement.id });
          } else {
            const deleteAnnouncement = httpsCallable(functions, 'deleteAnnouncement');
            await deleteAnnouncement({ admin: adminPayload, id: announcement.id });
          }
          showNotification(uiText(language, 'Announcement deleted.', 'Announcement deleted.', 'お知らせを削除しました。', '已刪除公告。', '已删除公告。'), 'success');
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          if (announcementForm.id === announcement.id) {
            setAnnouncementForm(createDefaultAnnouncementForm());
          }
          await loadAnnouncements();
        } catch (error) {
          console.error('Announcement delete failed', error);
          showNotification(uiText(language, `Announcement delete failed: ${error instanceof Error ? error.message : String(error)}`, `Announcement delete failed: ${error instanceof Error ? error.message : String(error)}`, `お知らせを削除できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法刪除公告：${error instanceof Error ? error.message : String(error)}`, `无法删除公告：${error instanceof Error ? error.message : String(error)}`), 'error');
        }
      },
    });
  };

  const toggleAnnouncementTargetPage = (targetPage: string) => {
    setAnnouncementForm(prev => {
      if (targetPage === 'all') {
        return { ...prev, targetPages: ['all'] };
      }

      const withoutAll = prev.targetPages.filter(page => page !== 'all');
      const nextPages = withoutAll.includes(targetPage)
        ? withoutAll.filter(page => page !== targetPage)
        : [...withoutAll, targetPage];

      return { ...prev, targetPages: nextPages.length > 0 ? nextPages : ['all'] };
    });
  };

  const isYageoEmailAddress = (email: string) => /^[^\s@]+@yageo\.com$/i.test(email.trim());

  const sortedInternalBookingOptions = useMemo(() => (
    [...bookings].sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
  ), [bookings]);
  const forceEmailBookingOptions = useMemo(() => (
    sortedInternalBookingOptions.filter(booking => (
      booking.status === BookingStatus.CONFIRMED &&
      !booking.actualStartTime &&
      (isPortableMailApiEnabled() || isYageoEmailAddress(booking.email || ''))
    ))
  ), [sortedInternalBookingOptions]);

  useEffect(() => {
    if (sortedInternalBookingOptions.length === 0) {
      setInternalBookingId('');
      return;
    }

    if (!internalBookingId || !sortedInternalBookingOptions.some(booking => booking.id === internalBookingId)) {
      setInternalBookingId(sortedInternalBookingOptions[0].id);
    }
  }, [sortedInternalBookingOptions, internalBookingId]);

  useEffect(() => {
    if (forceEmailBookingOptions.length === 0) {
      setForceEmailBookingId('');
      return;
    }

    if (!forceEmailBookingId || !forceEmailBookingOptions.some(booking => booking.id === forceEmailBookingId)) {
      setForceEmailBookingId(forceEmailBookingOptions[0].id);
    }
  }, [forceEmailBookingOptions, forceEmailBookingId]);

  const getCurrentAdminAuthPayload = () => {
    if (!currentUser || isPortable) return null;
    return {
      id: currentUser.id,
      firestoreDocId: currentUser.id,
      username: currentUser.username,
      password: currentUser.password || '',
      role: currentUser.role,
    };
  };

  const runInternalAdminTool = async <T,>(tool: InternalAdminToolName, payload: Record<string, unknown> = {}) => {
    if (isPortable) return runPortableAdminTool<T>(tool, payload);
    const adminPayload = getCurrentAdminAuthPayload();
    if (!adminPayload) {
      throw new Error(uiText(language, 'Admin session is required.', 'Admin session is required.', '管理者としてログインしてください。', '請以管理員身分登入。', '请以管理员身份登录。'));
    }
    const runTool = httpsCallable(functions, 'runInternalAdminTool');
    const response = await runTool({
      tool,
      payload,
      admin: adminPayload,
    });
    return response.data as T;
  };

  const getInternalStatusLabel = (status: InternalBookingStatus) => {
    if (isPortable) return getPortableBookingStatusLabel(status, language);
    if (status === BookingStatus.VERIFIED) return uiText(language, 'Verified', 'Verified', '確認済み', '已確認', '已确认');
    if (status === BookingStatus.NO_SHOW) return uiText(language, 'No show', 'No show', '未チェックイン', '未報到', '未签到');
    return uiText(language, 'Confirmed / wait for verify', 'Confirmed / wait for verify', '確定済み・利用確認待ち', '預約已成立／等待確認', '预订已成立／等待确认');
  };

  const getInternalTestMailboxEmail = (user: PortableMailboxUser) => (
    user.mail || user.userPrincipalName || ''
  ).trim().toLowerCase();

  const getInternalTestMailboxRoleLine = (user: PortableMailboxUser) => (
    [user.jobTitle, user.department].map(value => value?.trim()).filter(Boolean).join(' - ')
  );

  const getInternalTestMailboxInitials = (user: PortableMailboxUser) => {
    const label = user.displayName || getInternalTestMailboxEmail(user);
    const words = label.split(/[\s.]+/).filter(Boolean);
    if (words.length === 0) return 'YG';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  };

  const handleSelectInternalTestMailbox = (user: PortableMailboxUser) => {
    const selectedEmail = getInternalTestMailboxEmail(user);
    if (!selectedEmail) return;
    setSelectedInternalTestMailbox(user);
    setInternalTestEmail(selectedEmail);
    setInternalTestEmailSuggestions([]);
    setIsInternalTestEmailSuggestionsOpen(false);
  };

  const handleSelectMascotMailbox = (user: PortableMailboxUser) => {
    const selectedEmail = getInternalTestMailboxEmail(user);
    if (!selectedEmail) return;
    setSelectedMascotMailbox(user);
    setMascotEmail(selectedEmail);
    setMascotEmailSuggestions([]);
    setIsMascotEmailSuggestionsOpen(false);
  };

  const handleSendInternalTestEmail = async (event: React.FormEvent) => {
    event.preventDefault();

    const email = internalTestEmail.trim().toLowerCase();
    if (!isYageoEmailAddress(email)) {
      showNotification(uiText(language, 'Enter a valid @yageo.com email address.', 'Enter a valid @yageo.com email address.', '有効な @yageo.com メールアドレスを入力してください。', '請輸入有效的 @yageo.com 電子郵件地址。', '请输入有效的 @yageo.com 邮箱地址。'), 'error');
      return;
    }

    setIsSendingInternalTestEmail(true);
    try {
      await runInternalAdminTool('send_test_email', { email });
      showNotification(uiText(language, 'Booking template email sent successfully.', 'Booking template email sent successfully.', '予約メールのテンプレートを送信しました。', '已寄送預約郵件範本。', '已发送预订邮件模板。'), 'success');
      setSelectedInternalTestMailbox(null);
      setInternalTestEmail('');
      setInternalTestEmailSuggestions([]);
      setIsInternalTestEmailSuggestionsOpen(false);
      if (activeTab === 'emails') {
        void loadEmailHistory();
      }
    } catch (error) {
      console.error('Internal test email failed', error);
      showNotification(uiText(language, `Internal test email failed: ${error instanceof Error ? error.message : String(error)}`, `Internal test email failed: ${error instanceof Error ? error.message : String(error)}`, `テストメールを送信できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法寄送測試郵件：${error instanceof Error ? error.message : String(error)}`, `无法发送测试邮件：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsSendingInternalTestEmail(false);
    }
  };

  const runInternalBookingStatusUpdate = async () => {
    setIsUpdatingInternalBookings(true);
    try {
      const data = await runInternalAdminTool<{ updatedCount?: number; missingIds?: string[] }>('update_booking_verify_status', {
        targetStatus: internalBookingStatus,
        allBookings: internalBookingTarget === 'all',
        bookingIds: internalBookingTarget === 'single' ? [internalBookingId] : [],
      });
      const missingCount = Array.isArray(data.missingIds) ? data.missingIds.length : 0;
      showNotification(
        uiText(language, `Updated ${data.updatedCount || 0} booking${data.updatedCount === 1 ? '' : 's'}${missingCount ? ` (${missingCount} missing)` : ''}.`, `Updated ${data.updatedCount || 0} booking${data.updatedCount === 1 ? '' : 's'}${missingCount ? ` (${missingCount} missing)` : ''}.`, `${data.updatedCount || 0} 件の予約を更新しました${missingCount ? `（${missingCount} 件は見つかりませんでした）` : ''}。`, `已更新 ${data.updatedCount || 0} 筆預約${missingCount ? `（${missingCount} 筆找不到）` : ''}。`, `已更新 ${data.updatedCount || 0} 条预订${missingCount ? `（${missingCount} 条未找到）` : ''}。`),
        'success'
      );
    } catch (error) {
      console.error('Internal booking status update failed', error);
      showNotification(uiText(language, `Booking status update failed: ${error instanceof Error ? error.message : String(error)}`, `Booking status update failed: ${error instanceof Error ? error.message : String(error)}`, `予約の利用確認ステータスを更新できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法更新預約狀態：${error instanceof Error ? error.message : String(error)}`, `无法更新预订状态：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsUpdatingInternalBookings(false);
      setConfirmModal(prev => ({ ...prev, isOpen: false }));
    }
  };

  const handleInternalBookingStatusSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    if (internalBookingTarget === 'single' && !internalBookingId) {
      showNotification(uiText(language, 'Select a booking first.', 'Select a booking first.', '先に予約を選択してください。', '請先選取預約。', '请先选择预订。'), 'error');
      return;
    }

    const targetText = internalBookingTarget === 'all'
      ? uiText(language, 'all bookings in the collection', 'all bookings in the collection', 'コレクション内のすべての予約', '集合中的所有預約', '集合中的所有预订')
      : uiText(language, `booking ${internalBookingId}`, `booking ${internalBookingId}`, `予約 ${internalBookingId}`, `預約 ${internalBookingId}`, `预订 ${internalBookingId}`);
    const statusText = getInternalStatusLabel(internalBookingStatus);

    setConfirmModal({
      isOpen: true,
      title: isPortable ? t.bookingStatus : uiText(language, 'Change Booking Verification Status', 'Change Booking Verification Status', '予約の利用確認ステータスを変更', '變更預約確認狀態', '更改预订确认状态'),
      message: uiText(language, `Change ${targetText} to ${statusText}?`, `Change ${targetText} to ${statusText}?`, `${targetText} のステータスを「${statusText}」に変更しますか？`, `確定將 ${targetText} 的狀態變更為「${statusText}」？`, `确定将 ${targetText} 的状态更改为“${statusText}”？`),
      isDanger: internalBookingTarget === 'all',
      confirmText: uiText(language, 'Apply', 'Apply', '適用', '套用', '应用'),
      cancelText: uiText(language, 'Cancel', 'Cancel', 'キャンセル', '取消', '取消'),
      onConfirm: runInternalBookingStatusUpdate,
    });
  };

  const runForceSendBookingEmail = async () => {
    setIsForceSendingBookingEmail(true);
    try {
      await runInternalAdminTool('force_send_booking_email', {
        bookingId: forceEmailBookingId,
      });
      showNotification(isPortable
        ? uiText(language, 'Booking reminder sent.', 'ส่งอีเมลเตือนการจองแล้ว', '予約リマインダーを送信しました。', '已寄送預約提醒。', '已发送预订提醒。')
        : uiText(language, 'Booking verification email force sent successfully.', 'Booking verification email force sent successfully.', '予約の利用確認メールを即時送信しました。', '已立即寄送預約確認郵件。', '已立即发送预订确认邮件。'), 'success');
      void loadEmailHistory();
    } catch (error) {
      console.error('Force send booking email failed', error);
      showNotification(uiText(language, `Force send failed: ${error instanceof Error ? error.message : String(error)}`, `Force send failed: ${error instanceof Error ? error.message : String(error)}`, `メールを即時送信できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法立即寄送郵件：${error instanceof Error ? error.message : String(error)}`, `无法立即发送邮件：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsForceSendingBookingEmail(false);
      setConfirmModal(prev => ({ ...prev, isOpen: false }));
    }
  };

  const handleForceSendBookingEmail = (event: React.FormEvent) => {
    event.preventDefault();

    if (!forceEmailBookingId) {
      showNotification(uiText(language, 'Select a confirmed booking with a valid @yageo.com email first.', 'Select a confirmed booking with a valid @yageo.com email first.', '有効な @yageo.com メールアドレスが登録されている確定済みの予約を選択してください。', '請先選取已成立且填有有效 @yageo.com 電子郵件的預約。', '请先选择已成立且填写了有效 @yageo.com 邮箱的预订。'), 'error');
      return;
    }

    const booking = forceEmailBookingOptions.find(item => item.id === forceEmailBookingId);
    const bookingLabel = booking
      ? `${booking.title} (${booking.email || '-'})`
      : forceEmailBookingId;

    setConfirmModal({
      isOpen: true,
      title: uiText(language, 'Force Send Booking Email', 'Force Send Booking Email', '予約メールを即時送信', '立即寄送預約郵件', '立即发送预订邮件'),
      message: isPortable
        ? uiText(language, `Send a booking reminder now for ${bookingLabel}?`, `ส่งอีเมลเตือนการจอง ${bookingLabel} ตอนนี้หรือไม่`, `${bookingLabel} の予約リマインダーを今すぐ送信しますか？`, `要立即寄送 ${bookingLabel} 的預約提醒嗎？`, `要立即发送 ${bookingLabel} 的预订提醒吗？`)
        : uiText(language, `Send verification email now for ${bookingLabel}? This bypasses the 15-minute pre-check-in schedule.`, `Send verification email now for ${bookingLabel}? This bypasses the 15-minute pre-check-in schedule.`, `${bookingLabel} の利用確認メールを今すぐ送信しますか？チェックイン開始 15 分前の送信予定を待たずに送信します。`, `確定立即寄送 ${bookingLabel} 的確認郵件？郵件將直接寄送，不受報到前 15 分鐘的排程限制。`, `确定立即发送 ${bookingLabel} 的确认邮件？邮件将直接发送，不受签到前 15 分钟的计划限制。`),
      isDanger: false,
      confirmText: uiText(language, 'Send Now', 'Send Now', '今すぐ送信', '立即寄送', '立即发送'),
      cancelText: uiText(language, 'Cancel', 'Cancel', 'キャンセル', '取消', '取消'),
      onConfirm: runForceSendBookingEmail,
    });
  };

  const handleScanBookingDataRepair = async () => {
    setIsScanningBookingRepair(true);
    try {
      const result = await runInternalAdminTool<BookingRepairResult>('scan_booking_data_repair');
      setBookingRepairResult(result);
      showNotification(uiText(language, `Found ${result.issues?.length || 0} booking data issue${result.issues?.length === 1 ? '' : 's'}.`, `Found ${result.issues?.length || 0} booking data issue${result.issues?.length === 1 ? '' : 's'}.`, `予約データに ${result.issues?.length || 0} 件の問題が見つかりました。`, `找到 ${result.issues?.length || 0} 個預約資料問題。`, `找到 ${result.issues?.length || 0} 个预订数据问题。`), 'info');
    } catch (error) {
      console.error('Booking data repair scan failed', error);
      showNotification(uiText(language, `Booking data scan failed: ${error instanceof Error ? error.message : String(error)}`, `Booking data scan failed: ${error instanceof Error ? error.message : String(error)}`, `予約データをスキャンできませんでした：${error instanceof Error ? error.message : String(error)}`, `無法掃描預約資料：${error instanceof Error ? error.message : String(error)}`, `无法扫描预订数据：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsScanningBookingRepair(false);
    }
  };

  const runBookingDataRepair = async () => {
    setIsRepairingBookingData(true);
    try {
      const result = await runInternalAdminTool<BookingRepairResult>('apply_booking_data_repair');
      const nextScan = result.scan || result;
      setBookingRepairResult(nextScan);
      showNotification(uiText(language, `Repaired ${result.repairedCount || 0} booking${result.repairedCount === 1 ? '' : 's'}.`, `Repaired ${result.repairedCount || 0} booking${result.repairedCount === 1 ? '' : 's'}.`, `${result.repairedCount || 0} 件の予約を修復しました。`, `已修復 ${result.repairedCount || 0} 筆預約。`, `已修复 ${result.repairedCount || 0} 条预订。`), 'success');
    } catch (error) {
      console.error('Booking data repair failed', error);
      showNotification(uiText(language, `Booking data repair failed: ${error instanceof Error ? error.message : String(error)}`, `Booking data repair failed: ${error instanceof Error ? error.message : String(error)}`, `予約データを修復できませんでした：${error instanceof Error ? error.message : String(error)}`, `無法修復預約資料：${error instanceof Error ? error.message : String(error)}`, `无法修复预订数据：${error instanceof Error ? error.message : String(error)}`), 'error');
    } finally {
      setIsRepairingBookingData(false);
      setConfirmModal(prev => ({ ...prev, isOpen: false }));
    }
  };

  const handleApplyBookingDataRepair = () => {
    const repairableCount = bookingRepairResult?.repairableCount || 0;
    if (repairableCount === 0) {
      showNotification(uiText(language, 'No safe booking data repairs are available.', 'No safe booking data repairs are available.', '安全に修復できる予約データはありません。', '沒有可安全修復的預約資料。', '没有可安全修复的预订数据。'), 'info');
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: uiText(language, 'Apply Booking Data Repairs', 'Apply Booking Data Repairs', '予約データの修復を実行', '套用預約資料修復', '应用预订数据修复'),
      message: uiText(language, `Apply ${repairableCount} safe booking data repair${repairableCount === 1 ? '' : 's'}? This archives expired unverified bookings as missed check-in.`, `Apply ${repairableCount} safe booking data repair${repairableCount === 1 ? '' : 's'}? This archives expired unverified bookings as missed check-in.`, `${repairableCount} 件の安全な修復を実行しますか？確認期限が切れた未確認の予約を未チェックインとして保存します。`, `確定執行 ${repairableCount} 筆安全修復？逾期且未確認的預約將以未報到狀態封存。`, `确定执行 ${repairableCount} 条安全修复？过期且未确认的预订将以未签到状态归档。`),
      isDanger: false,
      confirmText: uiText(language, 'Repair', 'Repair', '修復', '修復', '修复'),
      cancelText: uiText(language, 'Cancel', 'Cancel', 'キャンセル', '取消', '取消'),
      onConfirm: runBookingDataRepair,
    });
  };

  const loginCard = (
    <div className="relative bg-white p-8 rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm">
      {loginPresentation === 'modal' && onCancelLogin && (
        <button
          type="button"
          onClick={onCancelLogin}
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          aria-label={t.close}
        >
          <X className="h-5 w-5" />
        </button>
      )}
      <div className="text-center mb-6">
        <div className="bg-brand-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
          <Lock className="w-8 h-8 text-brand-500" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900">{t.adminPortal}</h2>
        <p className="text-slate-500 text-sm mt-2">{t.adminSignInSub}</p>
      </div>
      <form onSubmit={handleLogin} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1 ml-1">{t.username}</label>
          <div className="relative">
            <User className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={loginUsername}
              onChange={(e) => setLoginUsername(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all font-medium"
              placeholder={t.enterUsername}
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1 ml-1">{t.password}</label>
          <div className="relative">
            <Lock className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
            <input
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all font-medium"
              placeholder={t.enterPassword}
            />
          </div>
        </div>
        {loginErrorMessage && <p className="text-red-500 text-sm text-center bg-red-50 p-2 rounded-lg font-medium">{loginErrorMessage}</p>}
        <button
          type="submit"
          className="w-full bg-brand-600 text-white py-2.5 rounded-xl font-bold hover:bg-brand-700 transition-colors shadow-sm hover:shadow flex items-center justify-center"
        >
          <LogIn className="w-4 h-4 mr-2" />
          {t.signIn}
        </button>


        {loginPresentation === 'modal' && onCancelLogin && (
          <button
            type="button"
            onClick={onCancelLogin}
            className="w-full border border-slate-200 text-slate-600 py-2.5 rounded-xl font-bold hover:bg-slate-50 transition-colors"
          >
            {t.cancel}
          </button>
        )}
      </form>
    </div>
  );

  if (!currentUser) {
    if (loginPresentation === 'modal') {
      return loginCard;
    }

    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)] animate-in fade-in zoom-in duration-300">
        {loginCard}
      </div>
    );
  }

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="w-full sm:w-56">
          {setLanguage && <LanguageSelect language={language} onChange={setLanguage} />}
        </div>
        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-3">
          <div className="flex items-center px-3 py-1.5 rounded-full text-sm font-semibold bg-white border border-slate-200 text-slate-700 shadow-sm">
            <User className="w-4 h-4 mr-2 text-brand-500" />
            {currentUser.username}
          </div>
          <div className={`flex items-center px-3 py-1.5 rounded-full text-sm font-semibold shadow-sm ${currentUser.role === 'SUPER_ADMIN' ? 'bg-brand-100 text-brand-700 border border-brand-200' : 'bg-teal-100 text-teal-700 border border-teal-200'}`}>
            {currentUser.role === 'SUPER_ADMIN' ? <ShieldCheck className="w-4 h-4 mr-2" /> : <Shield className="w-4 h-4 mr-2" />}
            {currentUser.role === 'SUPER_ADMIN' ? t.superAdmin : t.approver}
          </div>
          <button
            type="button"
            onClick={() => setIsAdminGuideOpen(true)}
            className="inline-flex items-center text-sm text-brand-600 hover:bg-brand-50 px-3 py-2 rounded-lg transition-colors font-semibold border border-brand-100 shadow-sm"
          >
            <BookOpen className="w-4 h-4 mr-1.5" />
            {uiText(language, 'Admin Guide', 'คู่มือแอดมิน', '管理者ガイド', '管理員指南', '管理员指南')}
          </button>
          <button
            disabled={isLoggingOut}
            onClick={async () => {
              if (isPortable) {
                setIsLoggingOut(true);
                try {
                  await logoutPortableAdmin();
                } catch {
                  showNotification(uiText(language,
                    'Admin sign-out could not be confirmed. Try again.',
                    'ไม่สามารถยืนยันการออกจากระบบผู้ดูแลได้ โปรดลองอีกครั้ง',
                    '管理者のログアウトを確認できませんでした。もう一度お試しください。',
                    '無法確認管理員已登出，請再試一次。',
                    '无法确认管理员已退出，请重试。'), 'error');
                  return;
                } finally {
                  setIsLoggingOut(false);
                }
              }
              updateCurrentUser(null);
              setLoginUsername('');
              setLoginPassword('');
              setLoginErrorKey('');
              onBackToUser?.();
            }}
            className="text-sm text-red-600 hover:bg-red-50 px-3 py-2 rounded-lg transition-colors font-semibold"
          >
            {t.logout}
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex space-x-1 bg-white p-1 rounded-xl border border-slate-200 w-fit overflow-x-auto">
        <button
          onClick={() => setActiveTab('bookings')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'bookings' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          <Calendar className="w-4 h-4 mr-2" />
          {uiText(language, 'Booking Transactions', 'รายการจอง', '予約一覧', '預約紀錄', '预订记录')}
        </button>

        <button
          onClick={() => setActiveTab('analytics')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'analytics' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          <BarChart2 className="w-4 h-4 mr-2" />
          {t.insightsStats}
        </button>

        <button
          onClick={() => setActiveTab('emails')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'emails' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          <Mail className="w-4 h-4 mr-2" />
          {t.emailHistoryTab}
        </button>

        <button
          onClick={() => setActiveTab('announcements')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'announcements' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          <Megaphone className="w-4 h-4 mr-2" />
          {uiText(language, 'Announcements', 'Announcements', 'お知らせ', '公告', '公告')}
        </button>

        {currentUser.role === 'SUPER_ADMIN' && (
          <button
            onClick={() => setActiveTab('mascots')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'mascots' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <Sparkles className="w-4 h-4 mr-2" />
            {uiText(language, 'Mascot Assignments', 'Mascot Assignments', 'マスコットの割り当て', '吉祥物指派', '吉祥物分配')}
          </button>
        )}

        <button
          onClick={() => setActiveTab('tools')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'tools' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          <Wrench className="w-4 h-4 mr-2" />
          {uiText(language, 'Internal Tools', 'Internal Tools', '内部ツール', '內部工具', '内部工具')}
        </button>

        {/* Room management is accessible to all admins */}
        <button
          onClick={() => setActiveTab('rooms')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${activeTab === 'rooms' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          {t.roomMgmtTab}
        </button>

        {/* Only Super Admin can see User Management */}
        {currentUser.role === 'SUPER_ADMIN' && (
          <button
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'users' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <UserCog className="w-4 h-4 mr-2" />
            {t.userMgmtTab}
          </button>
        )}

        {currentUser.role === 'SUPER_ADMIN' && (
          <button
            onClick={() => setActiveTab('sessions')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center whitespace-nowrap ${activeTab === 'sessions' ? 'bg-brand-50 text-brand-700 shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <Activity className="w-4 h-4 mr-2" />
            {uiText(language, 'Admin Activity', 'การใช้งานแอดมิน', '管理者の利用状況', '管理員活動', '管理员活动')}
          </button>
        )}
      </div>

      {activeTab === 'sessions' && currentUser.role === 'SUPER_ADMIN' && (
        <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="flex items-center text-lg font-black text-slate-900">
                  <Activity className="mr-2 h-5 w-5 text-brand-500" />
                  {uiText(language, 'Admin Activity', 'การใช้งานแอดมิน', '管理者の利用状況', '管理員活動', '管理员活动')}
                </h2>
                <p className="mt-1 text-sm font-medium text-slate-500">
                  {uiText(language, 'See which admin sessions are currently active by account, device, and network.', 'ตรวจสอบแอดมินที่กำลังใช้งานจากเซสชัน อุปกรณ์ และเครือข่าย', 'アカウント、端末、ネットワークごとに有効な管理者セッションを確認できます。', '依帳號、裝置與網路查看目前使用中的管理員工作階段。', '按账号、设备和网络查看当前活跃的管理员会话。')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAdminSessions()}
                disabled={isAdminSessionsLoading || !isPortableMailApiEnabled()}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`mr-2 h-4 w-4 ${isAdminSessionsLoading ? 'animate-spin' : ''}`} />
                {uiText(language, 'Refresh', 'รีเฟรช', '更新', '重新整理', '刷新')}
              </button>
            </div>
          </div>

          {!isPortableMailApiEnabled() ? (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <span className="text-sm font-bold text-slate-500">{uiText(language, 'Configured admin accounts', 'บัญชีแอดมินที่ตั้งค่าไว้', '登録済み管理者アカウント', '已設定的管理員帳號', '已配置的管理员账号')}</span>
                <p className="mt-2 text-3xl font-black text-slate-900">{adminUsers.length}</p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-900">
                {uiText(language, 'Device and IP tracking requires the Portable API because a browser cannot safely read another user’s IP. Firebase mode shows the configured admin count and account list, but not live devices or IPs.', 'การติดตามอุปกรณ์และ IP ต้องใช้ Portable API เนื่องจากเบราว์เซอร์ไม่สามารถอ่าน IP ของผู้ใช้อื่นได้อย่างปลอดภัย โหมด Firebase จะแสดงเฉพาะจำนวนและรายชื่อแอดมินที่ตั้งค่าไว้', 'ブラウザーでは他の利用者の IP を安全に取得できないため、端末と IP の追跡には Portable API が必要です。Firebase モードでは登録済みの管理者数とアカウント一覧を表示します。', '瀏覽器無法安全讀取其他使用者的 IP，因此追蹤裝置與 IP 需要 Portable API。Firebase 模式會顯示已設定的管理員人數與帳號清單。', '浏览器无法安全读取其他用户的 IP，因此跟踪设备和 IP 需要 Portable API。Firebase 模式会显示已配置的管理员人数和账号列表。')}
              </div>
            </>
          ) : (
            <>
              {adminSessionsError && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-800">
                  {adminSessionsError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: uiText(language, 'Admin accounts', 'บัญชีแอดมินทั้งหมด', '管理者アカウント', '管理員帳號', '管理员账号'),
                    value: adminSessionsData?.summary.totalAdminAccounts ?? '—',
                    icon: Users,
                    tone: 'text-indigo-500',
                  },
                  {
                    label: uiText(language, 'Admins online', 'แอดมินที่ออนไลน์', 'オンラインの管理者', '上線管理員', '在线管理员'),
                    value: adminSessionsData?.summary.activeAdminCount ?? '—',
                    icon: ShieldCheck,
                    tone: 'text-emerald-500',
                  },
                  {
                    label: uiText(language, 'Active sessions / devices', 'เซสชัน/อุปกรณ์ที่ใช้งาน', '有効なセッション／端末', '使用中的工作階段／裝置', '活跃会话／设备'),
                    value: adminSessionsData?.summary.activeSessionCount ?? '—',
                    icon: Monitor,
                    tone: 'text-brand-500',
                  },
                  {
                    label: uiText(language, 'Unique IP addresses', 'IP ที่ไม่ซ้ำกัน', '重複を除いた IP アドレス', '不重複的 IP 位址', '唯一 IP 地址'),
                    value: adminSessionsData?.summary.uniqueIpCount ?? '—',
                    icon: Wifi,
                    tone: 'text-amber-500',
                  },
                ].map(({ label, value, icon: Icon, tone }) => (
                  <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-bold text-slate-500">{label}</span>
                      <Icon className={`h-5 w-5 ${tone}`} />
                    </div>
                    <p className="mt-2 text-3xl font-black text-slate-900">{value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm font-medium leading-6 text-sky-900">
                {uiText(language, `Online means the session checked in within the last ${adminSessionsData?.summary.activeWindowMinutes || 5} minutes. An IP identifies a network connection, not a person; multiple admins can share one IP.`, `สถานะออนไลน์หมายถึงเซสชันส่งสัญญาณภายใน ${adminSessionsData?.summary.activeWindowMinutes || 5} นาทีล่าสุด IP ใช้ระบุการเชื่อมต่อเครือข่าย ไม่ใช่ตัวตนของบุคคล และหลายคนอาจใช้ IP เดียวกันได้`, `セッションが直近 ${adminSessionsData?.summary.activeWindowMinutes || 5} 分以内に応答していればオンラインと表示します。IP はネットワーク接続を示し、複数の管理者が同じ IP を共有する場合があります。`, `工作階段在最近 ${adminSessionsData?.summary.activeWindowMinutes || 5} 分鐘內回報即顯示上線。IP 代表網路連線，多位管理員可能共用同一個 IP。`, `会话在最近 ${adminSessionsData?.summary.activeWindowMinutes || 5} 分钟内报到即显示在线。IP 代表网络连接，多位管理员可能共用同一个 IP。`)}
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-200 p-4">
                  <h3 className="font-bold text-slate-900">{uiText(language, 'Active admin sessions', 'เซสชันแอดมินที่ใช้งานอยู่', '有効な管理者セッション', '使用中的管理員工作階段', '活跃的管理员会话')}</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-5 py-3">{uiText(language, 'Admin', 'แอดมิน', '管理者', '管理員', '管理员')}</th>
                        <th className="px-5 py-3">{uiText(language, 'Device', 'อุปกรณ์', '端末', '裝置', '设备')}</th>
                        <th className="px-5 py-3">{uiText(language, 'IP address', 'IP address', 'IP アドレス', 'IP 位址', 'IP 地址')}</th>
                        <th className="px-5 py-3">{uiText(language, 'Last seen', 'ใช้งานล่าสุด', '最終アクセス', '最近活動', '最后活动')}</th>
                        <th className="px-5 py-3">{uiText(language, 'Status', 'สถานะ', 'ステータス', '狀態', '状态')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminSessionsData?.sessions.length ? adminSessionsData.sessions.map((session) => (
                        <tr key={session.id} className="hover:bg-slate-50">
                          <td className="px-5 py-4">
                            <div className="font-bold text-slate-900">{session.username}</div>
                            <div className="mt-1 text-xs font-semibold text-slate-500">
                              {session.role === 'SUPER_ADMIN' ? t.superAdmin : t.approver}
                              {session.isCurrent && <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-brand-700">{uiText(language, 'This browser', 'เบราว์เซอร์นี้', 'このブラウザー', '此瀏覽器', '此浏览器')}</span>}
                            </div>
                          </td>
                          <td className="px-5 py-4 font-semibold text-slate-700">{session.deviceLabel || (uiText(language, 'Unknown device', 'ไม่ทราบอุปกรณ์', '不明な端末', '未知裝置', '未知设备'))}</td>
                          <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-700">{session.ipAddress || 'unknown'}</td>
                          <td className="px-5 py-4 font-medium text-slate-600">{session.lastSeenAt ? new Date(session.lastSeenAt).toLocaleString(localeOf(language), { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
                          <td className="px-5 py-4">
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                              <span className="mr-1.5 h-2 w-2 rounded-full bg-emerald-500" />
                              {uiText(language, 'Active', 'ออนไลน์', 'オンライン', '上線', '在线')}
                            </span>
                          </td>
                        </tr>
                      )) : (
                        <tr>
                          <td colSpan={5} className="px-5 py-10 text-center font-semibold text-slate-400">
                            {isAdminSessionsLoading ? (uiText(language, 'Loading...', 'กำลังโหลด...', '読み込み中…', '載入中…', '加载中…')) : (uiText(language, 'No active admin sessions.', 'ไม่พบเซสชันแอดมินที่ใช้งานอยู่', '有効な管理者セッションはありません。', '沒有使用中的管理員工作階段。', '没有活跃的管理员会话。'))}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'bookings' && (
        <>
          {/* Stats Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 text-left transition-all hover:border-brand-300 hover:shadow-md active:scale-[0.99]"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-slate-500 text-sm font-medium">{t.totalBookingsHeader}</span>
                <Calendar className="w-5 h-5 text-indigo-500 opacity-75" />
              </div>
              <p className="text-3xl font-bold text-slate-800">{bookings.length}</p>
              <p className="text-[11px] text-brand-600 font-bold mt-2">{uiText(language, 'View analytics and history', 'คลิกเพื่อดูสถิติและประวัติทั้งหมด', '分析と履歴を表示', '查看分析與歷史紀錄', '查看分析和历史记录')}</p>
            </button>
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-slate-500 text-sm font-medium">{t.activeRooms}</span>
                <LayoutGrid className="w-5 h-5 text-green-500 opacity-75" />
              </div>
              <p className="text-3xl font-bold text-slate-800">{rooms.length}</p>
            </div>
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-slate-500 text-sm font-medium">{t.upcomingToday}</span>
                <Calendar className="w-5 h-5 text-brand-500 opacity-75" />
              </div>
              <p className="text-3xl font-bold text-slate-800">
                {todayBookings.length}
              </p>
            </div>
          </div>

          {/* Booking transaction table */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
              <div>
                <h2 className="font-bold text-slate-800">{uiText(language, 'Booking Transactions', 'รายการจองทั้งหมด', '予約一覧', '預約紀錄', '预订记录')}</h2>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  {uiText(language, 'All bookings, ordered by booking date and time (newest first).', 'เรียงตามวันและเวลาที่จอง จากใหม่ไปเก่า', 'すべての予約を申込日時の新しい順で表示します。', '依預約建立時間由新到舊列出所有預約。', '按预订创建时间从新到旧列出所有预订。')}
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder={t.searchPlaceholder}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent font-medium"
                />
              </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  aria-label={uiText(language, 'Filter booking transactions by status', 'Filter booking transactions by status', '予約をステータスで絞り込む', '依狀態篩選預約紀錄', '按状态筛选预订记录')}
                  value={transactionStatusFilter}
                  onChange={(e) => setTransactionStatusFilter(e.target.value as TransactionStatusFilter)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="all">{uiText(language, 'All statuses', 'ทุกสถานะ', 'すべてのステータス', '所有狀態', '所有状态')}</option>
                  <option value="upcoming">{uiText(language, 'Upcoming', 'กำลังจะมาถึง', '今後の予約', '即將開始', '即将开始')}</option>
                  <option value="used">{uiText(language, 'Used', 'ใช้งานแล้ว', '利用済み', '已使用', '已使用')}</option>
                  <option value="cancelled">{cancelledLabel}</option>
                  {isPortable && <option value="rejected">{t.rejected}</option>}
                </select>
                <input
                  aria-label={uiText(language, 'Filter booking transactions by scheduled date', 'Filter booking transactions by scheduled date', '予約を利用日で絞り込む', '依預約使用日期篩選紀錄', '按预订使用日期筛选记录')}
                  type="date"
                  value={transactionDateFilter}
                  onChange={(e) => setTransactionDateFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <select
                  aria-label={uiText(language, 'Filter booking transactions by room', 'Filter booking transactions by room', '予約を会議室で絞り込む', '依會議室篩選預約紀錄', '按会议室筛选预订记录')}
                  value={transactionRoomFilter}
                  onChange={(e) => setTransactionRoomFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="all">{uiText(language, 'All rooms', 'ทุกห้อง', 'すべての会議室', '所有會議室', '所有会议室')}</option>
                  {sortedRooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3">{t.room}</th>
                    <th className="px-6 py-3">{t.dateTimeCol}</th>
                    <th className="px-6 py-3">{uiText(language, 'Booked At', 'เวลาที่จอง', '申込日時', '預約建立時間', '预订创建时间')}</th>
                    <th className="px-6 py-3">{t.eventCol}</th>
                    <th className="px-6 py-3">{t.userCol}</th>
                    <th className="px-6 py-3">{t.status}</th>
                    <th className="px-6 py-3 text-right">{t.actionsCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-8 text-center text-slate-500 italic">
                        {t.noBookingsTable}
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((booking) => {
                      const displayState = getAdminBookingDisplayState(booking);
                      return (
                        <tr key={booking.id} className="transition-colors hover:bg-slate-50 border-b border-slate-100 bg-white">
                          <td className="px-6 py-4">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-50 text-brand-700">
                              {getRoomName(booking.roomId)}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="font-semibold text-slate-900">
                              {formatDate(booking.startTime, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })}
                            </div>
                            <div className="text-slate-500 text-xs font-semibold font-mono mt-0.5">
                              {formatTimeRange(booking.startTime, booking.endTime, language)}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            {getBookingSubmittedAt(booking) ? (
                              <>
                                <div className="font-semibold text-slate-900">
                                  {formatDate(getBookingSubmittedAt(booking)!, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })}
                                </div>
                                <div className="text-slate-500 text-xs font-semibold font-mono mt-0.5">
                                  {formatBookingSubmittedTime(booking)}
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-6 py-4 font-semibold text-slate-800">{booking.title}</td>
                          <td className="px-6 py-4 text-slate-500">
                            <div className="flex flex-col space-y-1">
                              <div className="flex items-center">
                                <User className="w-3 h-3 mr-1.5 text-brand-500" />
                                {booking.organizer}
                              </div>
                              <div className="flex items-center text-xs text-slate-400">
                                <IdCard className="w-3 h-3 mr-1.5" />
                                {booking.employeeId || 'N/A'}
                              </div>
                              <div className="flex items-center text-xs text-slate-400">
                                <span className={`w-2 h-2 rounded-full mr-1.5 ${getBookingDepartmentDotClass(booking.department)}`}></span>
                                {formatDepartment(booking.department) || '-'}
                              </div>
                              {booking.deskNumber && (
                                <div className="flex items-center text-xs text-slate-400">
                                  <span className="font-bold text-[10px] bg-slate-100 text-slate-600 px-1 py-0.2 rounded mr-1.5 shrink-0">
                                    {t.deskNumber}
                                  </span>
                                  {booking.deskNumber}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 mr-0">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${getAdminBookingStatusClass(displayState, booking.department)}`}>
                              {getAdminBookingStatusLabel(booking)}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end space-x-1.5">
                              {booking.status === BookingStatus.PENDING && (
                                <>
                                  <button
                                    onClick={() => onApproveBooking(booking.id)}
                                    className="inline-flex items-center justify-center text-white bg-green-500 hover:bg-green-600 border border-green-600 hover:border-green-700 p-1.5 rounded-lg transition-all shadow-sm"
                                    title={t.approve}
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => onRejectBooking(booking.id)}
                                    className="inline-flex items-center justify-center text-white bg-orange-500 hover:bg-orange-600 border border-orange-600 hover:border-orange-700 p-1.5 rounded-lg transition-all shadow-sm"
                                    title={t.reject}
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                              {getLegacyAdminBookingDisplayState(booking) === 'waitForVerify' && onVerifyBooking && (
                                <button
                                  onClick={() => onVerifyBooking(booking.id)}
                                  className="inline-flex items-center justify-center text-white bg-indigo-500 hover:bg-indigo-600 border border-indigo-600 hover:border-indigo-700 p-1.5 rounded-lg transition-all shadow-sm"
                                  title={isPortable ? portableMarkVerifiedLabel : uiText(language, 'Verify Booking', 'ยืนยันการใช้งานห้อง', '利用を確認', '確認預約使用', '确认预订使用')}
                                >
                                  <ShieldCheck className="w-4 h-4" />
                                </button>
                              )}
                              {onUpdateBooking && (
                                <button
                                  onClick={() => setEditingBooking(booking)}
                                  className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 border border-slate-200 bg-white hover:bg-brand-50 hover:text-brand-600 hover:border-brand-200 shadow-sm transition-all"
                                  title={t.edit}
                                >
                                  <Edit className="w-4 h-4" />
                                </button>
                              )}
                              {(!isPortableMailApiEnabled() || currentUser?.role === 'SUPER_ADMIN') && (
                                <button
                                  onClick={() => handleDeleteBooking(booking)}
                                  className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm transition-all"
                                  title={t.deleteButton}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'analytics' && (
        <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
          {/* Total Bookings Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl shadow-sm border border-slate-200">
            <div>
              <h2 className="font-bold text-slate-900 flex items-center">
                <BarChart2 className="w-5 h-5 mr-2 text-brand-500" />
                {t.totalBookingsHeader}
              </h2>
              <p className="text-xs text-slate-500 font-semibold mt-1">{uiText(language, 'Overall booking analytics and historical booking data', 'สถิติการจองทั้งหมดและประวัติย้อนหลัง', '予約全体の分析と過去の予約データ', '整體預約分析與歷史資料', '整体预订分析与历史数据')}</p>
            </div>
          </div>

          {/* Booking History Table Section */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-slate-800">
            <div className="p-4 border-b border-slate-200 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <h4 className="font-bold text-slate-800 text-sm uppercase tracking-wider">{uiText(language, 'Booking History', 'ประวัติการจอง', '予約履歴', '預約歷史', '预订历史')}</h4>
                  <p className="text-xs text-slate-400 mt-1 font-semibold">{uiText(language, 'Today first, then future bookings, then past bookings newest to oldest', 'วันนี้ก่อน ตามด้วยอนาคต และย้อนหลังจากใหม่ไปเก่า', '本日と今後の予約を先に表示し、過去の予約は新しい順に表示します。', '先顯示今天與未來的預約，再依日期由新到舊顯示過去的預約。', '先显示今天和未来的预订，再按日期从新到旧显示过去的预订。')}</p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder={t.searchPlaceholder}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent font-medium"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end mt-2">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{uiText(language, 'Year', 'ปี', '年', '年份', '年份')}</label>
                  <select
                    value={historyFilterYear}
                    onChange={(e) => {
                      const yr = e.target.value;
                      setHistoryFilterYear(yr);
                      if (yr === 'all') setHistoryFilterMonth('all');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white shadow-sm"
                  >
                    <option value="all">{uiText(language, 'All Years', 'ทั้งหมด', 'すべての年', '所有年份', '所有年份')}</option>
                    {availableYears.map(yr => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{uiText(language, 'Month', 'เดือน', '月', '月份', '月份')}</label>
                  <select
                    value={historyFilterMonth}
                    onChange={(e) => setHistoryFilterMonth(e.target.value)}
                    disabled={historyFilterYear === 'all'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white disabled:bg-slate-50 disabled:text-slate-400 shadow-sm"
                  >
                    <option value="all">{uiText(language, 'All Months', 'ทั้งหมด', 'すべての月', '所有月份', '所有月份')}</option>
                    {months.map((m, idx) => (
                      <option key={idx} value={idx + 1}>{m}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{uiText(language, 'Specific Day', 'เจาะจงวันที่', '指定日', '指定日期', '指定日期')}</label>
                  <div className="relative">
                    <input
                      type="date"
                      lang={isLegacyLocale ? 'en-US' : localeOf(language)}
                      value={historyFilterDay}
                      onChange={(e) => setHistoryFilterDay(e.target.value)}
                      className="w-full pl-3 pr-8 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white shadow-sm"
                    />
                    {historyFilterDay ? (
                      <button
                        type="button"
                        onClick={() => setHistoryFilterDay('')}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : (
                      <span className="absolute right-2.5 top-2.5 text-xs text-slate-300 font-bold select-none pointer-events-none">{uiText(language, 'All', 'ทั้งหมด', 'すべて', '全部', '全部')}</span>
                    )}
                  </div>
                </div>

                <div className="hidden sm:block sm:col-span-3"></div>

                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleExportBookingHistoryCsv}
                    className="inline-flex w-full items-center justify-center px-4 py-2 text-sm font-bold text-white bg-indigo-600 rounded-lg shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 transition-all active:scale-[0.98]"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    {uiText(language, 'Export CSV', 'ส่งออก CSV', 'CSV をエクスポート', '匯出 CSV', '导出 CSV')}
                  </button>
                </div>

                {/* Second Row - Room Filter starts directly below Year filter on desktop */}
                <div className="sm:col-span-4 mt-2">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{uiText(language, 'Filter by Room', 'กรองตามห้อง', '会議室で絞り込む', '依會議室篩選', '按会议室筛选')}</label>
                  <select
                    value={historyFilterRoom}
                    onChange={(e) => setHistoryFilterRoom(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white shadow-sm"
                  >
                    <option value="all">{uiText(language, 'All Rooms', 'ห้องทั้งหมด', 'すべての会議室', '所有會議室', '所有会议室')}</option>
                    {rooms.map(r => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>

                {/* Spacer for desktop to align properly */}
                <div className="hidden sm:block sm:col-span-8"></div>

                <div className="sm:col-span-12 text-xs font-bold text-slate-500 pt-1">
                  {(() => {
                    const segments: string[] = [];

                    if (historyFilterRoom !== 'all') {
                      const roomName = getRoomName(historyFilterRoom);
                      segments.push(uiText(language, `Room: ${roomName}`, `ห้อง: ${roomName}`, `会議室：${roomName}`, `會議室：${roomName}`, `会议室：${roomName}`));
                    }

                    if (historyFilterDay) {
                      segments.push(uiText(language, `Specific Date: ${formatDateInputDisplay(historyFilterDay)}`, `เฉพาะวันที่: ${formatDateInputDisplay(historyFilterDay)}`, `指定日：${formatDateInputDisplay(historyFilterDay)}`, `指定日期：${formatDateInputDisplay(historyFilterDay)}`, `指定日期：${formatDateInputDisplay(historyFilterDay)}`));
                    }

                    if (historyFilterYear !== 'all') {
                      const monthIndex = historyFilterMonth === 'all' ? -1 : parseInt(historyFilterMonth, 10) - 1;
                      const monthLabel = monthIndex === -1
                        ? (uiText(language, 'All Months', 'ทุกเดือน', 'すべての月', '所有月份', '所有月份'))
                        : months[monthIndex];
                      segments.push(uiText(language, `Period: ${monthLabel} ${historyFilterYear}`, `ช่วงเวลา: ${monthLabel} ปี ${historyFilterYear}`, `期間：${historyFilterYear}年 ${monthLabel}`, `期間：${historyFilterYear}年 ${monthLabel}`, `期间：${historyFilterYear}年 ${monthLabel}`));
                    } else {
                      if (!historyFilterDay) {
                        segments.push(uiText(language, 'Showing all dates', 'แสดงทุกช่วงเวลา', 'すべての日付を表示', '顯示所有日期', '显示所有日期'));
                      }
                    }

                    return segments.join(' | ');
                  })()}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full min-w-[1280px] table-fixed text-left text-sm">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-[11px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur">
                  <tr>
                    <th className="w-[150px] px-5 py-3">{t.room}</th>
                    <th className="px-5 py-3">{t.eventCol}</th>
                    <th className="w-[170px] px-5 py-3">{t.dateTimeCol}</th>
                    <th className="w-[170px] px-5 py-3">{uiText(language, 'Booked At', 'เวลาที่จอง', '申込日時', '預約建立時間', '预订创建时间')}</th>
                    <th className="w-[170px] px-5 py-3">{t.organizerName}</th>
                    <th className="w-[135px] px-5 py-3">{t.employeeId}</th>
                    <th className="w-[110px] px-5 py-3">{t.department}</th>
                    <th className="w-[100px] px-5 py-3">{t.deskNumber}</th>
                    <th className="w-[150px] px-5 py-3">{t.status}</th>
                    <th className="sticky right-0 z-20 w-[110px] bg-slate-50/95 pl-2 pr-4 py-3 text-right backdrop-blur">{t.actionsCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white font-medium">
                  {bookingHistory.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-6 py-10 text-center text-sm font-semibold text-slate-400">{t.noBookingsTable}</td>
                    </tr>
                  ) : bookingHistory.map(booking => {
                    const displayState = getAdminBookingDisplayState(booking);
                    const departmentDisplayName = formatDepartment(booking.department);
                    return (
                      <tr key={booking.id} className="group border-b border-slate-100 transition-colors hover:bg-slate-50/50 bg-white">
                        <td className="px-5 py-4 align-top">
                          <span className="inline-flex max-w-full items-center truncate rounded-md border border-brand-100 bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700" title={getRoomName(booking.roomId)}>{getRoomName(booking.roomId)}</span>
                        </td>
                        <td className="px-5 py-4 align-top">
                          <div className="truncate font-bold text-slate-800" title={booking.title}>{booking.title}</div>
                          <div className="mt-1 truncate font-mono text-[11px] text-slate-400" title={booking.id}>{booking.id}</div>
                        </td>
                        <td className="px-5 py-4 align-top">
                          <div className="font-bold text-slate-900">{formatDate(booking.startTime, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })}</div>
                          <div className="mt-1 font-mono text-xs font-semibold text-slate-500">{formatTimeRange(booking.startTime, booking.endTime, language)}</div>
                        </td>
                        <td className="px-5 py-4 align-top">
                          {getBookingSubmittedAt(booking) ? (
                            <>
                              <div className="font-bold text-slate-900">{formatDate(getBookingSubmittedAt(booking)!, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })}</div>
                              <div className="mt-1 font-mono text-xs font-semibold text-slate-500">{formatBookingSubmittedTime(booking)}</div>
                            </>
                          ) : (
                            <span className="text-sm font-semibold text-slate-300">-</span>
                          )}
                        </td>
                        <td className="px-5 py-4 align-top text-slate-600">
                          <div className="truncate font-bold text-slate-800" title={booking.organizer || '-'}>{booking.organizer || '-'}</div>
                          {booking.email && <div className="mt-1 truncate text-xs font-semibold text-slate-400" title={booking.email}>{booking.email}</div>}
                        </td>
                        <td className="px-5 py-4 align-top">
                          <span className="font-mono text-xs font-bold text-slate-600">{booking.employeeId || '-'}</span>
                        </td>
                        <td className="px-5 py-4 align-top">
                          <span className={`inline-flex min-w-10 items-center justify-center rounded-md border px-2 py-1 font-mono text-xs font-bold uppercase ${getBookingDepartmentBadgeClass(booking.department)}`}>{departmentDisplayName || '-'}</span>
                        </td>
                        <td className="px-5 py-4 align-top">
                          {booking.deskNumber ? (
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-1 font-mono text-xs font-bold text-slate-600">{booking.deskNumber}</span>
                          ) : (
                            <span className="text-sm font-semibold text-slate-300">-</span>
                          )}
                        </td>
                        <td className="px-5 py-4 align-top">
                          <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${getAdminBookingStatusClass(displayState, booking.department)}`}>{getAdminBookingStatusLabel(booking)}</span>
                        </td>
                        <td className="sticky right-0 z-10 bg-white pl-2 pr-4 py-4 text-right align-top group-hover:bg-slate-50 shadow-[-10px_0_14px_rgba(15,23,42,0.04)]">
                          <div className="flex items-center justify-end space-x-1.5">
                            {getLegacyAdminBookingDisplayState(booking) === 'waitForVerify' && onVerifyBooking && (
                              <button
                                onClick={() => onVerifyBooking(booking.id)}
                                className="inline-flex items-center justify-center rounded-lg p-1.5 text-white border border-indigo-600 bg-indigo-500 hover:bg-indigo-600 shadow-sm transition-all"
                                title={isPortable ? portableMarkVerifiedLabel : uiText(language, 'Verify Booking', 'ยืนยันการใช้งานห้อง', '利用を確認', '確認預約使用', '确认预订使用')}
                              >
                                <ShieldCheck className="w-4 h-4" />
                              </button>
                            )}
                            {onUpdateBooking && (
                              <button
                                onClick={() => setEditingBooking(booking)}
                                className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 border border-slate-200 bg-white hover:bg-brand-50 hover:text-brand-600 hover:border-brand-200 shadow-sm transition-all"
                                title={t.edit}
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                            )}
                            {(!isPortableMailApiEnabled() || currentUser?.role === 'SUPER_ADMIN') && (
                              <button
                                onClick={() => handleDeleteBooking(booking)}
                                className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm transition-all"
                                title={t.deleteButton}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Metrics Stats Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center space-x-4">
              <div className="p-3 rounded-lg bg-brand-50 text-brand-600">
                <FileText className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">{t.totalBookingsHeader}</div>
                <div className="text-2xl font-bold text-slate-800">{analyticsData.totalBookings}</div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-bold">{uiText(language, 'all records in the system', 'รายการทั้งหมดในระบบ', 'システム内の全件', '系統中的所有紀錄', '系统中的所有记录')}</div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center space-x-4">
              <div className="p-3 rounded-lg bg-orange-50 text-orange-600">
                <Flame className="w-6 h-6 animate-pulse" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">{t.busiestRoomHeader}</div>
                <div className="text-lg font-bold text-slate-800 truncate max-w-[150px]" title={analyticsData.busiestRoom}>{analyticsData.busiestRoom}</div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-bold">{analyticsData.busiestRoomHours > 0 ? `${analyticsData.busiestRoomHours} ${t.hoursBookedLabel}` : t.noReservations}</div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center space-x-4">
              <div className="p-3 rounded-lg bg-indigo-50 text-indigo-600">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">{t.peakActiveTime}</div>
                <div className="text-2xl font-bold text-slate-800">
                  {analyticsData.peakHour !== -1 ? formatTimeValue(analyticsData.peakHour, language) : t.none}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-bold">{analyticsData.peakCount > 0 ? `${analyticsData.peakCount} ${t.overlappingBookings}` : t.noOverlappingBookings}</div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center space-x-4">
              <div className="p-3 rounded-lg bg-emerald-50 text-emerald-600">
                <TrendingUp className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">{t.departmentMax}</div>
                <div className="text-lg font-bold text-slate-800 truncate max-w-[150px]">
                  {analyticsData.departmentData[0] ? formatDepartment(analyticsData.departmentData[0].name) : t.none}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-bold">{analyticsData.departmentData[0] ? `${analyticsData.departmentData[0].count} ${t.bookingsTotal}` : `0 ${t.bookingsTotal}`}</div>
              </div>
            </div>
          </div>

          {/* Dual Column Chart lists */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left Column: Room Occupancy Rates */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-slate-800">
              <h4 className="font-bold text-slate-800 text-sm uppercase tracking-wider mb-4 flex items-center">
                <Sparkles className="w-4 h-4 mr-2 text-yellow-500" />
                {t.occupancyLoadHeader}
              </h4>
              <p className="text-xs text-slate-400 mb-6 font-semibold">{t.occupancyLoadSub}</p>

              <div className="space-y-4">
                {analyticsData.roomStats.map(item => (
                  <div key={item.room.id} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs font-bold text-slate-705">
                      <span>{item.room.name} ({getRoomTypeLabel(item.room.type)})</span>
                      <span className="font-bold text-slate-800">{item.occupancyRate}% ({item.hoursBooked} {t.hoursShort})</span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${item.occupancyRate >= 80
                          ? 'bg-red-500'
                          : item.occupancyRate >= 50
                            ? 'bg-amber-500'
                            : 'bg-brand-500'
                          }`}
                        style={{ width: `${item.occupancyRate}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Column: Department share */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between text-slate-800">
              <div>
                <h4 className="font-bold text-slate-800 text-sm uppercase tracking-wider mb-4 flex items-center">
                  <Users className="w-4 h-4 mr-2 text-indigo-500" />
                  {t.deptVolumeHeader}
                </h4>
                <p className="text-xs text-slate-400 mb-6 font-semibold">{t.deptVolumeSub}</p>

                {analyticsData.departmentData.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 text-sm italic font-bold">{t.noDeptBookings}</div>
                ) : (
                  <div className="space-y-4">
                    {analyticsData.departmentData.map((dept, index) => (
                      <div key={dept.name} className="space-y-1.5">
                        <div className="flex justify-between items-center text-xs font-bold text-slate-707">
                          <span className="flex items-center">
                            <span className="w-2.5 h-2.5 rounded-full mr-2" style={{ backgroundColor: `hsl(${15 + index * 60}, 75%, 60%)` }} />
                            {formatDepartment(dept.name)}
                          </span>
                          <span className="font-bold text-slate-800">{dept.count} {t.timesCount} ({dept.hours} {t.hoursShort}) ({dept.pct}%)</span>
                        </div>
                        <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${dept.pct}%`,
                              backgroundColor: `hsl(${15 + index * 60}, 75%, 60%)`
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 bg-indigo-50/50 border border-indigo-150 rounded-xl mt-6 text-[11px] text-slate-600 flex items-start font-medium">
                <AlertCircle className="w-4 h-4 mr-2 text-indigo-500 flex-shrink-0 mt-0.5" />
                <span>{t.insightsFooter}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'emails' && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden text-slate-800 animate-in fade-in zoom-in-95 duration-200">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-800 flex items-center">
                <Mail className="w-4 h-4 mr-2 text-brand-500" />
                {t.emailHistoryTitle}
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-1">{isPortable ? uiText(language, 'Delivery history for booking reminders and system emails.', 'ประวัติการส่งอีเมลเตือนการจองและอีเมลระบบ', '予約リマインダーとシステムメールの送信履歴です。', '預約提醒及系統郵件的寄送紀錄。', '预订提醒及系统邮件的发送记录。') : t.emailHistorySub}</p>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative w-full sm:w-60">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder={uiText(language, 'Search recipient, subject, room...', 'ค้นหาผู้รับ หัวข้อ หรือห้อง...', '宛先、件名、会議室で検索…', '搜尋收件者、主旨、會議室…', '搜索收件人、主题、会议室…')}
                  value={emailSearchTerm}
                  onChange={(e) => setEmailSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent font-medium"
                />
              </div>
              <div className="relative w-full sm:w-44 flex items-center">
                <Calendar className="absolute left-3 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="date"
                  value={emailDateFilter}
                  onChange={(e) => setEmailDateFilter(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent font-medium text-slate-700 bg-white"
                />
                {emailDateFilter && (
                  <button
                    type="button"
                    onClick={() => setEmailDateFilter('')}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 p-0.5"
                    title={uiText(language, 'Clear Date', 'ล้างวันที่', '日付をクリア', '清除日期', '清除日期')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={loadEmailHistory}
                disabled={isEmailHistoryLoading}
                className="inline-flex items-center justify-center px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 disabled:cursor-wait whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${isEmailHistoryLoading ? 'animate-spin' : ''}`} />
                {t.refreshEmailHistory}
              </button>
            </div>
          </div>

          {/* Summary Stats Cards */}
          <div className={`p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-2 gap-3 ${isPortable ? '' : 'sm:grid-cols-4'}`}>
            <button
              type="button"
              onClick={() => setEmailVerificationFilter('all')}
              className={`p-3 rounded-xl border text-left transition-all ${emailVerificationFilter === 'all' ? 'bg-white border-brand-500 shadow-sm ring-1 ring-brand-500' : 'bg-white/60 border-slate-200 hover:bg-white'}`}
            >
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">{uiText(language, 'Total Emails', 'อีเมลทั้งหมด', 'メール総数', '電子郵件總數', '邮件总数')}</div>
              <div className="text-xl font-black text-slate-900 mt-1">{emailHistoryStats.total}</div>
            </button>

            {!isPortable && (<>
              <button
                type="button"
                onClick={() => setEmailVerificationFilter('unverified')}
                className={`p-3 rounded-xl border text-left transition-all ${emailVerificationFilter === 'unverified' ? 'bg-amber-50 border-amber-500 shadow-sm ring-1 ring-amber-500' : 'bg-white/60 border-amber-200 hover:bg-amber-50/50'}`}
              >
                <div className="text-xs font-bold text-amber-700 uppercase tracking-wider flex items-center justify-between">
                  <span>{uiText(language, 'Sent - Unverified', 'ส่งแล้ว - ยังไม่ยืนยัน', '送信済み・未確認', '已寄送－未確認', '已发送－未确认')}</span>
                  {emailHistoryStats.unverified > 0 && (
                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                  )}
                </div>
                <div className="text-xl font-black text-amber-900 mt-1">{emailHistoryStats.unverified}</div>
              </button>

              <button
                type="button"
                onClick={() => setEmailVerificationFilter('verified')}
                className={`p-3 rounded-xl border text-left transition-all ${emailVerificationFilter === 'verified' ? 'bg-emerald-50 border-emerald-500 shadow-sm ring-1 ring-emerald-500' : 'bg-white/60 border-emerald-200 hover:bg-emerald-50/50'}`}
              >
                <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">{uiText(language, 'Verified', 'ยืนยันเรียบร้อย', '確認済み', '已確認', '已确认')}</div>
                <div className="text-xl font-black text-emerald-900 mt-1">{emailHistoryStats.verified}</div>
              </button>
            </>)}

            <button
              type="button"
              onClick={() => setEmailVerificationFilter('failed')}
              className={`p-3 rounded-xl border text-left transition-all ${emailVerificationFilter === 'failed' ? 'bg-rose-50 border-rose-500 shadow-sm ring-1 ring-rose-500' : 'bg-white/60 border-rose-200 hover:bg-rose-50/50'}`}
            >
              <div className="text-xs font-bold text-rose-700 uppercase tracking-wider">{uiText(language, 'Failed Send', 'ส่งไม่สำเร็จ', '送信失敗', '寄送失敗', '发送失败')}</div>
              <div className="text-xl font-black text-rose-900 mt-1">{emailHistoryStats.failed}</div>
            </button>
          </div>

          {/* Quick Filter Bar */}
          <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="text-slate-400 mr-1">{uiText(language, 'Filter:', 'ตัวกรองสถานะ:', '絞り込み：', '篩選：', '筛选：')}</span>
            <button
              type="button"
              onClick={() => setEmailVerificationFilter('all')}
              className={`px-3 py-1.5 rounded-lg border transition-all ${emailVerificationFilter === 'all' ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
            >
              {uiText(language, 'All', 'ทั้งหมด', 'すべて', '全部', '全部')} ({emailHistoryStats.total})
            </button>
            {!isPortable && (<>
              <button
                type="button"
                onClick={() => setEmailVerificationFilter('unverified')}
                className={`px-3 py-1.5 rounded-lg border transition-all flex items-center space-x-1.5 ${emailVerificationFilter === 'unverified' ? 'bg-amber-600 text-white border-amber-600 shadow-sm font-black' : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'}`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{uiText(language, 'Sent (Unverified)', 'ส่งแล้ว (ยังไม่ยืนยัน)', '送信済み（未確認）', '已寄送（未確認）', '已发送（未确认）')}</span>
                <span className="ml-1 bg-amber-200/60 px-1.5 py-0.2 rounded-full text-[10px]">{emailHistoryStats.unverified}</span>
              </button>
              <button
                type="button"
                onClick={() => setEmailVerificationFilter('waitForVerify')}
                className={`px-3 py-1.5 rounded-lg border transition-all ${emailVerificationFilter === 'waitForVerify' ? 'bg-amber-500 text-white border-amber-500 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
              >
                {uiText(language, 'In Check-in Window', 'อยู่ระหว่างรอเช็คอิน (15 นาที)', 'チェックイン受付中', '報到時段內', '签到时段内')} ({emailHistoryStats.waitForVerify})
              </button>
              <button
                type="button"
                onClick={() => setEmailVerificationFilter('verified')}
                className={`px-3 py-1.5 rounded-lg border transition-all ${emailVerificationFilter === 'verified' ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
              >
                {uiText(language, 'Verified', 'ยืนยันแล้ว', '確認済み', '已確認', '已确认')} ({emailHistoryStats.verified})
              </button>
              <button
                type="button"
                onClick={() => setEmailVerificationFilter('notVerified')}
                className={`px-3 py-1.5 rounded-lg border transition-all ${emailVerificationFilter === 'notVerified' ? 'bg-rose-600 text-white border-rose-600 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
              >
                {uiText(language, 'Expired / Not Verified', 'ไม่ยืนยัน / หมดเวลา', '期限切れ・未確認', '已逾期／未確認', '已过期／未确认')} ({emailHistoryStats.notVerified})
              </button>
            </>)}

            <button
              type="button"
              onClick={() => setEmailVerificationFilter('failed')}
              className={`px-3 py-1.5 rounded-lg border transition-all ${emailVerificationFilter === 'failed' ? 'bg-rose-700 text-white border-rose-700 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
            >
              {uiText(language, 'Failed', 'ส่งไม่สำเร็จ', '失敗', '失敗', '失败')} ({emailHistoryStats.failed})
            </button>
          </div>

          {emailHistoryError && (
            <div className="m-4 p-3 bg-rose-50 border border-rose-100 rounded-lg text-sm font-semibold text-rose-700 flex items-center">
              <AlertCircle className="w-4 h-4 mr-2 flex-shrink-0" />
              {emailHistoryError}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3">{t.recipientCol}</th>
                  <th className="px-6 py-3">{t.subjectPurposeCol}</th>
                  <th className="px-6 py-3">{t.relatedCol}</th>
                  <th className="px-6 py-3">{t.sentAtCol}</th>
                  <th className="px-6 py-3">{t.sentStatusCol}</th>
                  <th className="px-6 py-3">{isPortable ? t.bookingStatus : t.userVerifiedCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {isEmailHistoryLoading && combinedEmailHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                      {t.loadingEmailHistory}...
                    </td>
                  </tr>
                ) : combinedEmailHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-slate-500 italic">
                      {t.noEmailHistory}
                    </td>
                  </tr>
                ) : filteredEmailHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-slate-500 italic">
                      {uiText(language, 'No matching email records found', 'ไม่พบข้อมูลประวัติการส่งอีเมลที่ค้นหา', '一致するメール履歴はありません', '找不到符合條件的電子郵件紀錄', '找不到匹配的邮件记录')}
                    </td>
                  </tr>
                ) : (
                  filteredEmailHistory.map((record) => {
                    const isQueuedStatus = record.status === 'queued';
                    const relatedBooking = record.relatedBookingTitle || record.relatedBookingId;
                    const relatedRoom = record.relatedRoomName || (record.relatedRoomId ? getRoomName(record.relatedRoomId) : '');
                    const purpose = isPortable && ['Booking Verification', 'Meeting Reminder'].includes(record.purpose)
                      ? portableReminderLabel
                      : record.purpose === 'Booking Verification' ? t.bookingVerificationPurpose : translateText(record.purpose, language);

                    const booking = bookings.find(b => b.id === record.relatedBookingId);
                    const verifiedStatus = getEmailHistoryVerificationStatus(record, booking);

                    return (
                      <tr key={record.id} className="hover:bg-slate-50 transition-colors align-top">
                        <td className="px-6 py-4">
                          <div className="font-semibold text-slate-900">{record.recipientName || '-'}</div>
                          <div className="text-xs text-slate-500 font-mono mt-0.5">{record.recipientEmail || '-'}</div>
                        </td>
                        <td className="px-6 py-4 max-w-sm">
                          <div className="font-semibold text-slate-800 truncate" title={record.subject}>
                            {record.subject || '-'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{purpose || '-'}</div>
                          {record.status === 'failed' && (record.errorMessage || record.errorCode) && (
                            <div className="mt-2 text-[11px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 rounded-md px-2 py-1">
                              {t.errorLabel}: {record.errorCode ? `${record.errorCode} - ` : ''}{record.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {relatedBooking || relatedRoom ? (
                            <div className="space-y-1">
                              {relatedBooking && (
                                <div className="text-xs text-slate-600">
                                  <span className="font-bold text-slate-500">{t.bookingLabel}:</span> {relatedBooking}
                                </div>
                              )}
                              {relatedRoom && (
                                <div className="text-xs text-slate-600">
                                  <span className="font-bold text-slate-500">{t.roomLabel}:</span> {relatedRoom}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs italic text-slate-400">{t.noRelatedItem}</span>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-slate-600 font-semibold">
                          {formatEmailSentAt(record.sentAt)}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${isQueuedStatus
                            ? 'bg-amber-100 text-amber-700'
                            : record.status === 'successful'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-rose-100 text-rose-700'
                            }`}>
                            {getEmailSentStatusLabel(record.status)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col gap-1.5 items-start">
                            {isPortable ? (
                              booking && <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${getAdminBookingStatusClass(getAdminBookingDisplayState(booking), booking.department)}`}>
                                {getAdminBookingStatusLabel(booking)}
                              </span>
                            ) : verifiedStatus === 'verified' ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                <Check className="w-3.5 h-3.5 mr-1" />
                                {getEmailHistoryVerificationStatusLabel(verifiedStatus)}
                              </span>
                            ) : verifiedStatus === 'pendingSend' ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700 border border-amber-200">
                                <Clock className="w-3.5 h-3.5 mr-1" />
                                {getEmailHistoryVerificationStatusLabel(verifiedStatus)}
                              </span>
                            ) : verifiedStatus === 'waitForVerify' ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700 border border-amber-200">
                                <Clock className="w-3.5 h-3.5 mr-1" />
                                {getEmailHistoryVerificationStatusLabel(verifiedStatus)}
                              </span>
                            ) : verifiedStatus === 'notVerified' ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                <XCircle className="w-3.5 h-3.5 mr-1" />
                                {getEmailHistoryVerificationStatusLabel(verifiedStatus)}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-semibold">{getEmailHistoryVerificationStatusLabel(verifiedStatus)}</span>
                            )}

                            {(verifiedStatus === 'waitForVerify' || verifiedStatus === 'notVerified') && record.relatedBookingId && (
                              <div className="flex items-center space-x-1.5 mt-1">
                                {onVerifyBooking && (
                                  <button
                                    type="button"
                                    onClick={() => onVerifyBooking(record.relatedBookingId)}
                                    className="px-2 py-0.5 text-[10px] font-bold bg-emerald-600 text-white rounded hover:bg-emerald-700 transition-all flex items-center shadow-xs"
                                    title={isPortable ? portableMarkVerifiedLabel : uiText(language, 'Verify booking as Admin', 'ยืนยันการใช้งานห้องแทนผู้ใช้', '管理者として利用を確認', '以管理員身分確認預約', '以管理员身份确认预订')}
                                  >
                                    <CheckCircle2 className="w-3 h-3 mr-1" />
                                    {isPortable ? portableMarkVerifiedLabel : uiText(language, 'Verify', 'ยืนยันแทนผู้ใช้', '確認', '確認', '确认')}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'mascots' && currentUser.role === 'SUPER_ADMIN' && (
        <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center text-lg font-black text-slate-900"><Sparkles className="mr-2 h-5 w-5 text-amber-500" />{uiText(language, 'Mascot Assignments', 'Mascot Assignments', 'マスコットの割り当て', '吉祥物指派', '吉祥物分配')}</h2>
            <p className="mt-1 text-sm font-medium text-slate-500">{uiText(language, 'The monthly top five verified bookers automatically receive King Cat, Bunny, Pig, Penguin, and Panda by rank. A Super Admin can manually assign any mascot; the manual choice overrides the automatic reward.', 'The monthly top five verified bookers automatically receive King Cat, Bunny, Pig, Penguin, and Panda by rank. A Super Admin can manually assign any mascot; the manual choice overrides the automatic reward.', '毎月、利用確認済みの予約件数の上位5名に、順位に応じて王様ネコ、ウサギ、ブタ、ペンギン、パンダが自動で割り当てられます。特権管理者が手動で割り当てたマスコットが優先されます。', '每月依已確認預約次數排名，前五名會依序自動獲得貓國王、兔子、小豬、企鵝和貓熊。超級管理員可手動指派任一吉祥物，手動指派優先於自動獎勵。', '每月按已确认预订次数排名，前五名依次自动获得猫国王、兔子、小猪、企鹅和熊猫。超级管理员可手动分配任意吉祥物，手动分配优先于自动奖励。')}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="relative">
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">{uiText(language, 'YAGEO email', 'YAGEO email', 'YAGEO メールアドレス', 'YAGEO 電子郵件', 'YAGEO 邮箱')}</label>
                <input
                  type="text"
                  inputMode="email"
                  value={mascotEmail}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSelectedMascotMailbox(null);
                    setMascotEmail(value);
                    setIsMascotEmailSuggestionsOpen(value.trim().length >= 2);
                  }}
                  onFocus={() => setIsMascotEmailSuggestionsOpen(!selectedMascotMailbox && mascotEmail.trim().length >= 2)}
                  onBlur={() => window.setTimeout(() => setIsMascotEmailSuggestionsOpen(false), 150)}
                  placeholder={uiText(language, 'Search name or email...', 'Search name or email...', '名前またはメールアドレスで検索…', '搜尋姓名或電子郵件…', '搜索姓名或邮箱…')}
                  role="combobox"
                  aria-expanded={isMascotEmailSuggestionsOpen}
                  aria-controls="admin-mascot-email-suggestions"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                {isMascotEmailSuggestionsOpen && (
                  <div
                    id="admin-mascot-email-suggestions"
                    role="listbox"
                    className="absolute left-0 right-0 top-full z-[80] mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-2xl"
                  >
                    {isMascotEmailLookupLoading ? (
                      <div className="px-3 py-3 text-xs font-semibold text-slate-500">{uiText(language, 'Searching YAGEO mailboxes...', 'Searching YAGEO mailboxes...', 'YAGEO メールボックスを検索中…', '正在搜尋 YAGEO 信箱…', '正在搜索 YAGEO 邮箱…')}</div>
                    ) : mascotEmailSuggestions.length > 0 ? (
                      mascotEmailSuggestions.map(user => {
                        const mailboxEmail = getInternalTestMailboxEmail(user);
                        if (!mailboxEmail) return null;

                        return (
                          <button
                            key={mailboxEmail}
                            type="button"
                            role="option"
                            onMouseDown={(event) => {
                              event.preventDefault();
                              handleSelectMascotMailbox(user);
                            }}
                            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-amber-50 focus:bg-amber-50 focus:outline-none"
                          >
                            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-amber-500 text-[11px] font-black text-white">
                              {getInternalTestMailboxInitials(user)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-black text-slate-950">
                                {user.displayName || mailboxEmail}
                              </span>
                              <span className="block truncate text-xs font-semibold text-slate-600">
                                {mailboxEmail}
                              </span>
                              {getInternalTestMailboxRoleLine(user) && (
                                <span className="block truncate text-[11px] font-bold tracking-wide text-amber-800">
                                  {getInternalTestMailboxRoleLine(user)}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className="px-3 py-3 text-xs font-semibold text-slate-500">{uiText(language, 'No matching YAGEO mailbox found.', 'No matching YAGEO mailbox found.', '一致する YAGEO メールボックスがありません。', '找不到符合條件的 YAGEO 信箱。', '找不到匹配的 YAGEO 邮箱。')}</div>
                    )}
                  </div>
                )}
                {selectedMascotMailbox && (
                  <div className="mt-2 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-black text-white">
                      {getInternalTestMailboxInitials(selectedMascotMailbox)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black text-emerald-950">{uiText(language, 'Selected:', 'Selected:', '選択済み：', '已選取：', '已选择：')} {selectedMascotMailbox.displayName || mascotEmail}</span>
                      <span className="block truncate text-xs font-semibold text-emerald-800">{mascotEmail}</span>
                      {getInternalTestMailboxRoleLine(selectedMascotMailbox) && (
                        <span className="block truncate text-[11px] font-bold tracking-wide text-emerald-700">{getInternalTestMailboxRoleLine(selectedMascotMailbox)}</span>
                      )}
                    </span>
                    <button type="button" onClick={() => { setSelectedMascotMailbox(null); setMascotEmail(''); }} className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100" title={uiText(language, 'Clear selected mailbox', 'Clear selected mailbox', 'メールボックスの選択を解除', '清除選取的信箱', '清除选中的邮箱')} aria-label={uiText(language, 'Clear selected mailbox', 'Clear selected mailbox', 'メールボックスの選択を解除', '清除選取的信箱', '清除选中的邮箱')}>
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <p className="mt-1 text-[11px] font-medium text-slate-400">{uiText(language, 'Search by name or email, then select a mailbox before assigning.', 'Search by name or email, then select a mailbox before assigning.', '名前またはメールアドレスで検索し、割り当て先のメールボックスを選択してください。', '依姓名或電子郵件搜尋，然後選取要指派的信箱。', '按姓名或邮箱搜索，然后选择要分配的邮箱。')}</p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">{uiText(language, 'Animated mascot', 'Animated mascot', 'アニメーション付きマスコット', '動態吉祥物', '动态吉祥物')}</label>
                <select value={mascotId} onChange={(event) => setMascotId(event.target.value as MascotId)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500">
                  {MASCOT_OPTIONS.map((mascot) => <option key={mascot.id} value={mascot.id}>{mascot.emoji} {getMascotLabel(mascot)}</option>)}
                </select>
              </div>
              <div className="flex items-end">
                <button type="button" disabled={isSavingMascot} onClick={handleSaveMascotAssignment} className="inline-flex w-full items-center justify-center rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60">
                  <Save className="mr-2 h-4 w-4" />{isSavingMascot ? uiText(language, 'Saving...', 'Saving...', '保存中…', '儲存中…', '保存中…') : uiText(language, 'Assign mascot', 'Assign mascot', 'マスコットを割り当てる', '指派吉祥物', '分配吉祥物')}
                </button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {MASCOT_OPTIONS.map((mascot) => <div key={mascot.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center"><div className={`${mascot.animation} flex h-11 items-center justify-center text-3xl`}><MascotIcon mascotId={mascot.id} size={42} /></div><div className="mt-1 text-xs font-bold text-slate-700">{getMascotLabel(mascot)}</div></div>)}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 p-4">
              <h3 className="font-bold text-slate-900">{uiText(language, 'Current assignments', 'Current assignments', '現在の割り当て', '目前指派', '当前分配')}</h3>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400">{adminMascotAssignments.length} {uiText(language, 'assigned', 'assigned', '件割り当て済み', '筆已指派', '条已分配')}</span>
                <button type="button" onClick={() => void loadAdminMascotAssignments()} disabled={isAdminMascotAssignmentsLoading} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-50" title={uiText(language, 'Refresh mascot assignments', 'Refresh mascot assignments', 'マスコットの割り当て一覧を更新', '重新整理吉祥物指派', '刷新吉祥物分配')} aria-label={uiText(language, 'Refresh mascot assignments', 'Refresh mascot assignments', 'マスコットの割り当て一覧を更新', '重新整理吉祥物指派', '刷新吉祥物分配')}>
                  <RefreshCw className={`h-4 w-4 ${isAdminMascotAssignmentsLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            {adminMascotAssignmentsError && (
              <div className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs font-semibold text-amber-800">
                {uiText(language, 'Could not refresh assignments:', 'Could not refresh assignments:', '割り当てを更新できませんでした：', '無法重新整理指派：', '无法刷新分配：')} {adminMascotAssignmentsError}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <tr><th className="px-5 py-3">{uiText(language, 'User email', 'User email', 'ユーザーのメールアドレス', '使用者電子郵件', '用户邮箱')}</th><th className="px-5 py-3">{uiText(language, 'Mascot', 'Mascot', 'マスコット', '吉祥物', '吉祥物')}</th><th className="px-5 py-3">{uiText(language, 'Assigned by', 'Assigned by', '割り当てた管理者', '指派者', '分配者')}</th><th className="px-5 py-3 text-right">{uiText(language, 'Action', 'Action', '操作', '操作', '操作')}</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isAdminMascotAssignmentsLoading && adminMascotAssignments.length === 0 ? (
                    <tr><td colSpan={4} className="px-5 py-8 text-center text-sm font-semibold text-slate-400">{uiText(language, 'Loading current assignments...', 'Loading current assignments...', '現在の割り当てを読み込み中…', '正在載入目前的指派…', '正在加载当前分配…')}</td></tr>
                  ) : adminMascotAssignments.length === 0 ? (
                    <tr><td colSpan={4} className="px-5 py-8 text-center text-sm font-semibold text-slate-400">{uiText(language, 'No mascot assignments yet.', 'No mascot assignments yet.', 'マスコットの割り当てはまだありません。', '目前尚無吉祥物指派。', '暂无吉祥物分配。')}</td></tr>
                  ) : adminMascotAssignments.map((assignment) => {
                    const mascot = getMascotOption(assignment.mascotId);
                    return (
                      <tr key={assignment.email}>
                        <td className="px-5 py-4 font-semibold text-slate-700">{assignment.email}</td>
                        <td className="px-5 py-4 font-bold text-slate-800"><MascotIcon mascotId={assignment.mascotId} size={24} className="mr-1" />{mascot ? getMascotLabel(mascot) : assignment.mascotId}</td>
                        <td className="px-5 py-4 text-xs font-semibold text-slate-500">
                          <div>{assignment.updatedBy || '-'}</div>
                          {assignment.updatedAt && <div className="mt-0.5 text-[11px] text-slate-400">{new Date(assignment.updatedAt).toLocaleString(isLegacyLocale ? undefined : localeOf(language))}</div>}
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <button type="button" onClick={() => { setSelectedMascotMailbox(null); setMascotEmail(assignment.email); setMascotId(assignment.mascotId as MascotId); }} className="rounded-lg px-3 py-1.5 text-xs font-bold text-brand-600 hover:bg-brand-50">{uiText(language, 'Edit', 'Edit', '編集', '編輯', '编辑')}</button>
                          <button type="button" disabled={isSavingMascot} onClick={() => void handleRemoveMascotAssignment(assignment.email)} className="ml-2 rounded-lg px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50">{uiText(language, 'Remove', 'Remove', '削除', '移除', '移除')}</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'announcements' && (
        <div className="space-y-5 text-slate-800 animate-in fade-in zoom-in-95 duration-200">
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-bold text-slate-900 flex items-center">
                  <Megaphone className="w-4 h-4 mr-2 text-brand-500" />
                  {uiText(language, 'Announcement Modal', 'Announcement Modal', 'お知らせの管理', '公告視窗', '公告弹窗')}
                </h2>
                <p className="text-xs text-slate-500 font-medium mt-1">{uiText(language, 'Create scheduled website announcements with page, audience, and priority targeting.', 'Create scheduled website announcements with page, audience, and priority targeting.', '表示ページ、対象者、優先順位を指定し、公開日時を設定したお知らせを作成できます。', '建立排程網站公告，並指定顯示頁面、對象和優先順序。', '创建定时网站公告，并指定显示页面、受众和优先级。')}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => void loadAnnouncements()} disabled={isAnnouncementLoading} className="inline-flex items-center justify-center px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold disabled:opacity-60">
                  <RefreshCw className={`w-4 h-4 mr-1.5 ${isAnnouncementLoading ? 'animate-spin' : ''}`} />
                  {uiText(language, 'Refresh', 'Refresh', '更新', '重新整理', '刷新')}
                </button>
                <button type="button" onClick={() => { setAnnouncementForm(createDefaultAnnouncementForm()); setAnnouncementFormErrors({}); }} className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-brand-600 text-white hover:bg-brand-700 text-xs font-bold">
                  <Plus className="w-4 h-4 mr-1.5" />
                  {uiText(language, 'New', 'New', '新規', '新增', '新建')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] gap-5 p-5">
              <form onSubmit={handleAnnouncementSubmit} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Announcement title', 'Announcement title', 'お知らせのタイトル', '公告標題', '公告标题')} <span className="text-rose-500">*</span></label>
                    <input value={announcementForm.title} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, title: event.target.value }))} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${announcementFormErrors.title ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} maxLength={160} />
                    {announcementFormErrors.title && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.title}</p>}
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Message', 'Message', '本文', '訊息', '消息')} <span className="text-rose-500">*</span></label>
                    <textarea value={announcementForm.message} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, message: event.target.value }))} className={`w-full min-h-[120px] px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium resize-y ${announcementFormErrors.message ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} maxLength={2000} />
                    {announcementFormErrors.message && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.message}</p>}
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-600 mb-2">{uiText(language, 'Decorate icon category', 'Decorate icon category', 'アイコンのカテゴリ', '圖示類別', '图标类别')}</label>
                    <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                      {ANNOUNCEMENT_CATEGORY_OPTIONS.map(option => {
                        const Icon = option.Icon;
                        const isSelected = announcementForm.category === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => setAnnouncementForm(prev => ({ ...prev, category: option.value }))}
                            className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${isSelected ? `${option.badgeClass} ring-2 ring-offset-1 ring-brand-300` : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                          >
                            <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${isSelected ? option.iconClass : 'bg-slate-100 text-slate-500'}`}>
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-black">{formatOption(option.label, option.localized)}</span>
                              <span className="block truncate text-[11px] font-bold opacity-70">{formatOption(option.helper, option.localizedHelper)}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {announcementFormErrors.category && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.category}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Optional image URL', 'Optional image URL', '画像の URL（任意）', '圖片網址（選填）', '图片链接（选填）')}</label>
                    <input value={announcementForm.imageUrl} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, imageUrl: event.target.value }))} placeholder={uiText(language, 'https://... or /image.png', 'https://... or /image.png', 'https://... または /image.png', 'https://... 或 /image.png', 'https://... 或 /image.png')} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${announcementFormErrors.imageUrl ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} />
                    {announcementFormErrors.imageUrl && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.imageUrl}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Priority', 'Priority', '優先順位', '優先順序', '优先级')}</label>
                    <input type="number" min={0} max={9999} step={1} value={announcementForm.priority} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, priority: event.target.value }))} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${announcementFormErrors.priority ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} />
                    {announcementFormErrors.priority && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.priority}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Button text', 'Button text', 'ボタンの表示文言', '按鈕文字', '按钮文字')}</label>
                    <input value={announcementForm.buttonText} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, buttonText: event.target.value }))} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${announcementFormErrors.buttonText ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} maxLength={80} />
                    {announcementFormErrors.buttonText && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.buttonText}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Button URL', 'Button URL', 'ボタンの URL', '按鈕連結', '按钮链接')}</label>
                    <input value={announcementForm.buttonUrl} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, buttonUrl: event.target.value }))} placeholder={uiText(language, 'https://... or /dashboard', 'https://... or /dashboard', 'https://... または /dashboard', 'https://... 或 /dashboard', 'https://... 或 /dashboard')} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${announcementFormErrors.buttonUrl ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} />
                    {announcementFormErrors.buttonUrl && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.buttonUrl}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Start date and time', 'Start date and time', '開始日時', '開始日期與時間', '开始日期和时间')} <span className="text-rose-500">*</span></label>
                    <input type="datetime-local" value={announcementForm.startAt} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, startAt: event.target.value }))} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${announcementFormErrors.startAt ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} />
                    {announcementFormErrors.startAt && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.startAt}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'End date and time', 'End date and time', '終了日時', '結束日期與時間', '结束日期和时间')} <span className="text-rose-500">*</span></label>
                    <input type="datetime-local" value={announcementForm.endAt} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, endAt: event.target.value }))} className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${announcementFormErrors.endAt ? 'border-rose-300 focus:ring-rose-500' : 'border-slate-300 focus:ring-brand-500'}`} />
                    {announcementFormErrors.endAt && <p className="mt-1 text-xs font-semibold text-rose-600">{announcementFormErrors.endAt}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-xs font-bold text-slate-600 mb-3">{uiText(language, 'Status', 'Status', 'ステータス', '狀態', '状态')}</div>
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={announcementForm.isActive} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, isActive: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-brand-500 focus:ring-brand-500" />{uiText(language, 'Active / published', 'Active / published', '有効・公開済み', '啟用／發布', '启用／发布')}</label>
                    <label className="mt-3 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={announcementForm.showOnce} onChange={(event) => setAnnouncementForm(prev => ({ ...prev, showOnce: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-brand-500 focus:ring-brand-500" />{uiText(language, 'Show once per user', 'Show once per user', '各ユーザーに一度だけ表示', '每位使用者僅顯示一次', '每位用户仅显示一次')}</label>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-xs font-bold text-slate-600 mb-3">{uiText(language, 'Target audience', 'Target audience', '対象者', '目標對象', '目标受众')}</div>
                    <div className="space-y-2">
                      {ANNOUNCEMENT_AUDIENCE_OPTIONS.map(option => (
                        <label key={option.value} className="flex items-center gap-2 text-sm font-bold text-slate-700"><input type="radio" name="announcement-audience" value={option.value} checked={announcementForm.audience === option.value} onChange={() => setAnnouncementForm(prev => ({ ...prev, audience: option.value }))} className="h-4 w-4 border-slate-300 text-brand-500 focus:ring-brand-500" />{formatOption(option.label, option.localized)}</label>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-xs font-bold text-slate-600 mb-3">{uiText(language, 'Target pages', 'Target pages', '表示対象ページ', '目標頁面', '目标页面')}</div>
                    <div className="grid grid-cols-1 gap-2">
                      {ANNOUNCEMENT_TARGET_OPTIONS.map(option => (
                        <label key={option.value} className="flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={announcementForm.targetPages.includes(option.value)} onChange={() => toggleAnnouncementTargetPage(option.value)} className="h-4 w-4 rounded border-slate-300 text-brand-500 focus:ring-brand-500" />{formatOption(option.label, option.localized)}</label>
                      ))}
                    </div>
                    {announcementFormErrors.targetPages && <p className="mt-2 text-xs font-semibold text-rose-600">{announcementFormErrors.targetPages}</p>}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <button type="submit" disabled={isSavingAnnouncement} className="inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-brand-600 text-white hover:bg-brand-700 transition-colors font-bold disabled:opacity-60 disabled:cursor-wait">{isSavingAnnouncement ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}{announcementForm.id ? uiText(language, 'Save changes', 'Save changes', '変更を保存', '儲存變更', '保存更改') : uiText(language, 'Create announcement', 'Create announcement', 'お知らせを作成', '建立公告', '创建公告')}</button>
                  <button type="button" onClick={() => setAnnouncementPreview(announcementForm)} className="inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors font-bold"><Eye className="w-4 h-4 mr-2" />{uiText(language, 'Preview', 'Preview', 'プレビュー', '預覽', '预览')}</button>
                </div>
              </form>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 h-fit">
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">{uiText(language, 'Live Preview', 'Live Preview', 'リアルタイムプレビュー', '即時預覽', '实时预览')}</div>
                <div className="rounded-2xl bg-white shadow-lg border border-slate-200 overflow-hidden">
                  {announcementForm.imageUrl && <img src={announcementForm.imageUrl} alt="" className="h-40 w-full object-cover bg-slate-100" />}
                  <div className="p-5">
                    {(() => {
                      const meta = getAnnouncementCategoryMeta(announcementForm.category);
                      const Icon = meta.Icon;
                      return (
                        <div className={`inline-flex items-center rounded-full border px-3 py-1.5 text-[10px] font-black uppercase tracking-wide mb-3 ${meta.badgeClass}`}>
                          <span className={`mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full ${meta.iconClass}`}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          {formatOption(meta.label, meta.localized)}
                        </div>
                      );
                    })()}
                    <h3 className="text-xl font-black text-slate-900 break-words">{announcementForm.title || uiText(language, 'Announcement title', 'Announcement title', 'お知らせのタイトル', '公告標題', '公告标题')}</h3>
                    <p className="mt-2 whitespace-pre-line text-sm font-semibold leading-6 text-slate-600 break-words">{announcementForm.message || uiText(language, 'Message preview appears here.', 'Message preview appears here.', 'ここに本文のプレビューが表示されます。', '訊息預覽會顯示在此處。', '消息预览会显示在此处。')}</p>
                    {announcementForm.buttonText && <div className={`mt-4 inline-flex rounded-lg px-4 py-2 text-sm font-bold text-white ${getAnnouncementCategoryMeta(announcementForm.category).ctaClass}`}>{announcementForm.buttonText}</div>}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">{uiText(language, 'All announcements', 'All announcements', 'すべてのお知らせ', '所有公告', '所有公告')}</h3>
              <span className="text-xs font-bold text-slate-400">{announcements.length} {uiText(language, 'total', 'total', '件', '筆', '条')}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-sm text-left">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <tr><th className="px-5 py-3">{uiText(language, 'Title', 'Title', 'タイトル', '標題', '标题')}</th><th className="px-5 py-3">{uiText(language, 'Category', 'Category', 'カテゴリ', '類別', '类别')}</th><th className="px-5 py-3">{uiText(language, 'Status', 'Status', 'ステータス', '狀態', '状态')}</th><th className="px-5 py-3">{uiText(language, 'Schedule', 'Schedule', '公開期間', '排程', '计划')}</th><th className="px-5 py-3">{uiText(language, 'Audience', 'Audience', '対象者', '對象', '受众')}</th><th className="px-5 py-3">{uiText(language, 'Pages', 'Pages', 'ページ', '頁面', '页面')}</th><th className="px-5 py-3">{uiText(language, 'Priority', 'Priority', '優先順位', '優先順序', '优先级')}</th><th className="px-5 py-3 text-right">{uiText(language, 'Actions', 'Actions', '操作', '操作', '操作')}</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {announcements.length === 0 ? (
                    <tr><td colSpan={8} className="px-5 py-8 text-center text-slate-400 font-bold">{isAnnouncementLoading ? uiText(language, 'Loading announcements...', 'Loading announcements...', 'お知らせを読み込み中…', '正在載入公告…', '正在加载公告…') : uiText(language, 'No announcements yet.', 'No announcements yet.', 'お知らせはまだありません。', '目前尚無公告。', '暂无公告。')}</td></tr>
                  ) : announcements.map(announcement => {
                    const now = Date.now();
                    const isScheduled = announcement.startAt.getTime() > now;
                    const isExpired = announcement.endAt.getTime() < now;
                    const statusLabel = !announcement.isActive ? 'Inactive' : isScheduled ? 'Scheduled' : isExpired ? 'Expired' : 'Live';
                    const statusClass = statusLabel === 'Live' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : statusLabel === 'Scheduled' ? 'bg-blue-100 text-blue-800 border-blue-200' : statusLabel === 'Expired' ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-amber-100 text-amber-800 border-amber-200';
                    const categoryMeta = getAnnouncementCategoryMeta(announcement.category);
                    const CategoryIcon = categoryMeta.Icon;
                    return (
                      <tr key={announcement.id} className="hover:bg-slate-50">
                        <td className="px-5 py-4"><div className="font-bold text-slate-900 max-w-[260px] truncate">{announcement.title}</div><div className="text-xs text-slate-400 font-mono mt-0.5">{announcement.id}</div></td>
                        <td className="px-5 py-4"><span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${categoryMeta.badgeClass}`}><CategoryIcon className="mr-1.5 h-3.5 w-3.5" />{formatOption(categoryMeta.label, categoryMeta.localized)}</span></td>
                        <td className="px-5 py-4"><span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusClass}`}>{statusLabel === 'Live' ? uiText(language, 'Live', 'Live', '公開中', '發布中', '发布中') : statusLabel === 'Scheduled' ? uiText(language, 'Scheduled', 'Scheduled', '公開予定', '已排程', '已排期') : statusLabel === 'Expired' ? uiText(language, 'Expired', 'Expired', '期限切れ', '已到期', '已到期') : uiText(language, 'Inactive', 'Inactive', '無効', '已停用', '已停用')}</span></td>
                        <td className="px-5 py-4 text-xs text-slate-600 font-bold"><div>{formatDate(announcement.startAt, language)} {announcement.startAt.toLocaleTimeString(isLegacyLocale ? 'en-GB' : localeOf(language), { hour: '2-digit', minute: '2-digit' })}</div><div className="text-slate-400">{uiText(language, 'to', 'to', '〜', '至', '至')} {formatDate(announcement.endAt, language)} {announcement.endAt.toLocaleTimeString(isLegacyLocale ? 'en-GB' : localeOf(language), { hour: '2-digit', minute: '2-digit' })}</div></td>
                        <td className="px-5 py-4 text-xs font-bold text-slate-600">{isLegacyLocale ? announcement.audience : getAnnouncementAudienceLabel(announcement.audience)}</td>
                        <td className="px-5 py-4 text-xs font-bold text-slate-600 max-w-[180px] truncate">{(isLegacyLocale ? announcement.targetPages : announcement.targetPages.map(getAnnouncementTargetLabel)).join(', ')}</td>
                        <td className="px-5 py-4 text-xs font-black text-slate-800">{announcement.priority}</td>
                        <td className="px-5 py-4">
                          <div className="flex justify-end gap-1">
                            <button type="button" onClick={() => setAnnouncementPreview(announcementToForm(announcement))} className="p-2 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50" title={uiText(language, 'Preview', 'Preview', 'プレビュー', '預覽', '预览')}><Eye className="w-4 h-4" /></button>
                            <button type="button" onClick={() => { setAnnouncementForm(announcementToForm(announcement)); setAnnouncementFormErrors({}); }} className="p-2 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50" title={uiText(language, 'Edit', 'Edit', '編集', '編輯', '编辑')}><Edit className="w-4 h-4" /></button>
                            <button type="button" onClick={() => handleAnnouncementStatusChange(announcement, !announcement.isActive)} className={`p-2 rounded-lg ${announcement.isActive ? 'text-slate-400 hover:text-amber-600 hover:bg-amber-50' : 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50'}`} title={announcement.isActive ? uiText(language, 'Disable', 'Disable', '無効にする', '停用', '停用') : uiText(language, 'Publish', 'Publish', '公開する', '發布', '发布')}>{announcement.isActive ? <XCircle className="w-4 h-4" /> : <Check className="w-4 h-4" />}</button>
                            <button type="button" onClick={() => handleDeleteAnnouncement(announcement)} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title={uiText(language, 'Delete', 'Delete', '削除', '刪除', '删除')}><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'tools' && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden text-slate-800 animate-in fade-in zoom-in-95 duration-200">
          <div className="p-5 border-b border-slate-200">
            <h2 className="font-bold text-slate-800 flex items-center">
              <Wrench className="w-4 h-4 mr-2 text-brand-500" />
              {uiText(language, 'Internal Tools', 'Internal Tools', '内部ツール', '內部工具', '内部工具')}
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-1">{isPortable ? uiText(language, 'Admin tools for checking email delivery and updating booking status.', 'เครื่องมือผู้ดูแลสำหรับตรวจสอบการส่งอีเมลและอัปเดตสถานะการจอง', 'メール配信の確認と予約ステータスの更新を行う管理者ツールです。', '供管理員檢查郵件寄送及更新預約狀態的工具。', '供管理员检查邮件发送和更新预订状态的工具。') : uiText(language, 'Admin-only utilities for email delivery checks and booking verification status changes.', 'Admin-only utilities for email delivery checks and booking verification status changes.', 'メールの配信確認と予約の利用確認ステータスを変更する管理者専用ツールです。', '限管理員使用，可測試郵件寄送及更改預約確認狀態。', '仅管理员可用，可测试邮件发送并更改预订确认状态。')}</p>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-4 gap-5 p-5">
            <form onSubmit={handleSendInternalTestEmail} className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center">
                  <Mail className="w-4 h-4 mr-2 text-brand-500" />
                  {uiText(language, 'Mail Send Test', 'Mail Send Test', 'メール送信テスト', '測試郵件寄送', '测试邮件发送')}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-1">{uiText(language, 'Send the booking detail template to a test recipient using sample room and time data. No real name, email, or booking ID is included in the template.', 'Send the booking detail template to a test recipient using sample room and time data. No real name, email, or booking ID is included in the template.', 'サンプルの会議室と時刻を使った予約詳細メールをテスト宛先に送信します。テンプレートに実際の氏名、メールアドレス、予約 ID は含まれません。', '使用範例會議室和時間資料，將預約明細範本寄給測試收件者。範本不會包含真實姓名、電子郵件或預約編號。', '使用示例会议室和时间数据，将预订详情模板发送给测试收件人。模板不包含真实姓名、邮箱或预订编号。')}</p>
              </div>

              <div className="relative">
                <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Test recipient email', 'Test recipient email', 'テスト宛先のメールアドレス', '測試收件者電子郵件', '测试收件人邮箱')}</label>
                <input
                  type="text"
                  inputMode="email"
                  value={internalTestEmail}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSelectedInternalTestMailbox(null);
                    setInternalTestEmail(value);
                    setIsInternalTestEmailSuggestionsOpen(value.trim().length >= 2);
                  }}
                  onFocus={() => setIsInternalTestEmailSuggestionsOpen(!selectedInternalTestMailbox && internalTestEmail.trim().length >= 2)}
                  onBlur={() => window.setTimeout(() => setIsInternalTestEmailSuggestionsOpen(false), 150)}
                  placeholder="@yageo.com"
                  role="combobox"
                  aria-expanded={isInternalTestEmailSuggestionsOpen}
                  aria-controls="admin-test-email-suggestions"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                />
                {isInternalTestEmailSuggestionsOpen && (
                  <div
                    id="admin-test-email-suggestions"
                    role="listbox"
                    className="absolute left-0 right-0 top-full z-[80] mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-2xl"
                  >
                    {isInternalTestEmailLookupLoading ? (
                      <div className="px-3 py-3 text-xs font-semibold text-slate-500">{uiText(language, 'Searching YAGEO mailboxes...', 'Searching YAGEO mailboxes...', 'YAGEO メールボックスを検索中…', '正在搜尋 YAGEO 信箱…', '正在搜索 YAGEO 邮箱…')}</div>
                    ) : internalTestEmailSuggestions.length > 0 ? (
                      internalTestEmailSuggestions.map(user => {
                        const mailboxEmail = getInternalTestMailboxEmail(user);
                        if (!mailboxEmail) return null;

                        return (
                          <button
                            key={mailboxEmail}
                            type="button"
                            role="option"
                            onMouseDown={(event) => {
                              event.preventDefault();
                              handleSelectInternalTestMailbox(user);
                            }}
                            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none"
                          >
                            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-black text-white">
                              {getInternalTestMailboxInitials(user)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-black text-slate-950">
                                {user.displayName || mailboxEmail}
                              </span>
                              <span className="block truncate text-xs font-semibold text-slate-600">
                                {mailboxEmail}
                              </span>
                              {getInternalTestMailboxRoleLine(user) && (
                                <span className="block truncate text-[11px] font-bold tracking-wide text-indigo-800">
                                  {getInternalTestMailboxRoleLine(user)}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className="px-3 py-3 text-xs font-semibold text-slate-500">{uiText(language, 'No matching YAGEO mailbox found.', 'No matching YAGEO mailbox found.', '一致する YAGEO メールボックスがありません。', '找不到符合條件的 YAGEO 信箱。', '找不到匹配的 YAGEO 邮箱。')}</div>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-slate-400 font-medium mt-1">{uiText(language, 'The address is used only as the recipient and is not inserted into the booking details.', 'The address is used only as the recipient and is not inserted into the booking details.', 'このアドレスは宛先としてのみ使われ、予約の詳細には挿入されません。', '此電子郵件僅作為收件地址，不會加入預約明細。', '此邮箱仅作为收件地址，不会写入预订详情。')}</p>
              </div>

              <button
                type="submit"
                disabled={isSendingInternalTestEmail}
                className="inline-flex items-center justify-center px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition-colors font-bold disabled:opacity-60 disabled:cursor-wait"
              >
                {isSendingInternalTestEmail ? (
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 mr-2" />
                )}
                {uiText(language, 'Send Template Preview', 'Send Template Preview', 'テンプレートの見本を送信', '寄送範本預覽', '发送模板预览')}
              </button>
            </form>

            <form onSubmit={handleForceSendBookingEmail} className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center">
                  <Send className="w-4 h-4 mr-2 text-brand-500" />
                  {uiText(language, 'Force Booking Mail', 'Force Booking Mail', '予約メールを即時送信', '立即寄送預約郵件', '立即发送预订邮件')}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-1">{isPortable ? uiText(language, 'Send the booking reminder now instead of waiting for its scheduled delivery.', 'ส่งอีเมลเตือนการจองทันทีโดยไม่ต้องรอเวลาที่กำหนด', '配信予定時刻を待たずに予約リマインダーを送信します。', '立即寄送預約提醒，無須等候排程時間。', '立即发送预订提醒，无需等待计划时间。') : uiText(language, 'Send a booking verification email immediately without waiting for the 15-minute check-in window.', 'Send a booking verification email immediately without waiting for the 15-minute check-in window.', '15 分間のチェックイン受付期間を待たずに予約の利用確認メールを送信します。', '不必等到 15 分鐘的報到時段，即可立即寄送預約確認郵件。', '无需等待 15 分钟的签到时段，即可立即发送预订确认邮件。')}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Booking', 'Booking', '予約', '預約', '预订')}</label>
                <select
                  value={forceEmailBookingId}
                  onChange={(event) => setForceEmailBookingId(event.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                >
                  {forceEmailBookingOptions.length === 0 ? (
                    <option value="">{uiText(language, 'No confirmed email bookings available', 'No confirmed email bookings available', 'メールアドレス付きの確定済み予約がありません', '沒有已成立且填有電子郵件的預約', '没有已成立且填写了邮箱的预订')}</option>
                  ) : (
                    forceEmailBookingOptions.map((booking) => (
                      <option key={booking.id} value={booking.id}>
                        {`${formatDate(booking.startTime, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })} | ${formatTimeRange(booking.startTime, booking.endTime, language)} | ${getRoomName(booking.roomId)} | ${isPortableMailApiEnabled() ? booking.title : `${booking.email || '-'} | ${booking.title}`}`}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <button
                type="submit"
                disabled={isForceSendingBookingEmail || !forceEmailBookingId}
                className="inline-flex items-center justify-center px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition-colors font-bold disabled:opacity-60 disabled:cursor-wait"
              >
                {isForceSendingBookingEmail ? (
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 mr-2" />
                )}
                {uiText(language, 'Send Now', 'Send Now', '今すぐ送信', '立即寄送', '立即发送')}
              </button>
            </form>

            <form onSubmit={handleInternalBookingStatusSubmit} className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center">
                  <ShieldCheck className="w-4 h-4 mr-2 text-brand-500" />
                  {isPortable ? t.bookingStatus : uiText(language, 'Booking Verify Status', 'Booking Verify Status', '予約の利用確認ステータス', '預約確認狀態', '预订确认状态')}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-1">{isPortable ? uiText(language, 'Change the status of one booking or all current bookings.', 'เปลี่ยนสถานะการจองหนึ่งรายการหรือทุกรายการปัจจุบัน', '個別の予約または現在の全予約のステータスを変更します。', '變更單筆預約或目前所有預約的狀態。', '更改单条预订或当前所有预订的状态。') : uiText(language, 'Change the verification status for one booking or all current bookings.', 'Change the verification status for one booking or all current bookings.', '個別の予約または現在の全予約の利用確認ステータスを変更します。', '變更單筆預約或目前所有預約的確認狀態。', '更改单条预订或当前所有预订的确认状态。')}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Target', 'Target', '対象', '目標', '目标')}</label>
                <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setInternalBookingTarget('single')}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${internalBookingTarget === 'single' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    {uiText(language, 'One booking', 'One booking', '個別の予約', '單筆預約', '单条预订')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInternalBookingTarget('all')}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${internalBookingTarget === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    {uiText(language, 'All bookings', 'All bookings', 'すべての予約', '所有預約', '所有预订')}
                  </button>
                </div>
              </div>

              {internalBookingTarget === 'single' && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'Booking', 'Booking', '予約', '預約', '预订')}</label>
                  <select
                    value={internalBookingId}
                    onChange={(event) => setInternalBookingId(event.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                  >
                    {sortedInternalBookingOptions.length === 0 ? (
                      <option value="">{uiText(language, 'No bookings available', 'No bookings available', '対象の予約はありません', '目前沒有預約', '当前没有预订')}</option>
                    ) : (
                      sortedInternalBookingOptions.map((booking) => (
                        <option key={booking.id} value={booking.id}>
                          {`${formatDate(booking.startTime, language, { weekday: undefined, month: 'short', day: 'numeric', year: 'numeric' })} | ${formatTimeRange(booking.startTime, booking.endTime, language)} | ${getRoomName(booking.roomId)} | ${booking.title}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {internalBookingTarget === 'all' && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs font-semibold text-amber-800 flex items-start">
                  <AlertCircle className="w-4 h-4 mr-2 mt-0.5 flex-shrink-0" />
                  {uiText(language, 'This will update every current booking in the bookings collection. You will be asked to confirm before it runs.', 'This will update every current booking in the bookings collection. You will be asked to confirm before it runs.', '予約コレクション内にある現在の予約をすべて更新します。実行前に確認画面が表示されます。', '此操作會更新 bookings 集合中的所有現有預約，並在執行前要求確認。', '此操作会更新 bookings 集合中的所有现有预订，并在运行前要求确认。')}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">{uiText(language, 'New verify status', 'New verify status', '新しい利用確認ステータス', '新的確認狀態', '新的确认状态')}</label>
                <select
                  value={internalBookingStatus}
                  onChange={(event) => setInternalBookingStatus(event.target.value as InternalBookingStatus)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                >
                  <option value={BookingStatus.CONFIRMED}>{uiText(language, 'Confirmed / wait for verify', 'Confirmed / wait for verify', '確定済み・利用確認待ち', '預約已成立／等待確認', '预订已成立／等待确认')}</option>
                  <option value={BookingStatus.VERIFIED}>{uiText(language, 'Verified', 'Verified', '確認済み', '已確認', '已确认')}</option>
                  <option value={BookingStatus.NO_SHOW}>{uiText(language, 'No show', 'No show', '未チェックイン', '未報到', '未签到')}</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={isUpdatingInternalBookings || (internalBookingTarget === 'single' && !internalBookingId)}
                className="inline-flex items-center justify-center px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors font-bold disabled:opacity-60 disabled:cursor-wait"
              >
                {isUpdatingInternalBookings ? (
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4 mr-2" />
                )}
                {uiText(language, 'Apply Status', 'Apply Status', 'ステータスを適用', '套用狀態', '应用状态')}
              </button>
            </form>

            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center">
                  <FileText className="w-4 h-4 mr-2 text-brand-500" />
                  {uiText(language, 'Booking Data Repair', 'Booking Data Repair', '予約データ修復', '修復預約資料', '修复预订数据')}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-1">{uiText(language, 'Find missing email, invalid status, missing room, and expired verification-window issues.', 'Find missing email, invalid status, missing room, and expired verification-window issues.', 'メールアドレス未登録、不正なステータス、会議室未登録、確認期限切れの問題を検出します。', '找出缺少電子郵件、狀態無效、缺少會議室及確認逾期等問題。', '查找缺少邮箱、状态无效、缺少会议室和确认超期等问题。')}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleScanBookingDataRepair}
                  disabled={isScanningBookingRepair || isRepairingBookingData}
                  className="inline-flex items-center justify-center px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 disabled:cursor-wait"
                >
                  {isScanningBookingRepair ? (
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4 mr-2" />
                  )}
                  {uiText(language, 'Scan', 'Scan', 'スキャン', '掃描', '扫描')}
                </button>
                <button
                  type="button"
                  onClick={handleApplyBookingDataRepair}
                  disabled={isRepairingBookingData || (bookingRepairResult?.repairableCount || 0) === 0}
                  className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isRepairingBookingData ? (
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4 mr-2" />
                  )}
                  {uiText(language, 'Repair Safe', 'Repair Safe', '安全に修復', '執行安全修復', '执行安全修复')}
                </button>
              </div>

              {bookingRepairResult ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                      <div className="font-bold text-slate-500">{uiText(language, 'Checked', 'Checked', '確認済み', '已檢查', '已检查')}</div>
                      <div className="text-lg font-black text-slate-900">{bookingRepairResult.checkedCount || 0}</div>
                    </div>
                    <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-2">
                      <div className="font-bold text-emerald-700">{uiText(language, 'Safe repair', 'Safe repair', '安全に修復可能', '可安全修復', '可安全修复')}</div>
                      <div className="text-lg font-black text-emerald-800">{bookingRepairResult.repairableCount || 0}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] font-bold text-slate-600">
                    <div className="rounded-md bg-slate-50 px-2 py-1">{uiText(language, 'Missing email:', 'Missing email:', 'メールアドレス未登録：', '缺少電子郵件：', '缺少邮箱：')} {bookingRepairResult.summary?.missingEmail || 0}</div>
                    <div className="rounded-md bg-slate-50 px-2 py-1">{uiText(language, 'Invalid status:', 'Invalid status:', '不正なステータス：', '狀態無效：', '状态无效：')} {bookingRepairResult.summary?.invalidStatus || 0}</div>
                    <div className="rounded-md bg-slate-50 px-2 py-1">{uiText(language, 'Missing room:', 'Missing room:', '会議室未登録：', '缺少會議室：', '缺少会议室：')} {bookingRepairResult.summary?.missingRoom || 0}</div>
                    <div className="rounded-md bg-slate-50 px-2 py-1">{uiText(language, 'Expired window:', 'Expired window:', '確認期限切れ：', '已逾確認期限：', '确认已超期：')} {bookingRepairResult.summary?.expiredVerificationWindow || 0}</div>
                  </div>

                  <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {(bookingRepairResult.issues || []).length === 0 ? (
                      <div className="px-3 py-4 text-xs font-semibold text-slate-500 text-center">{uiText(language, 'No booking data issues found.', 'No booking data issues found.', '予約データに問題は見つかりませんでした。', '未發現預約資料問題。', '未发现预订数据问题。')}</div>
                    ) : (
                      (bookingRepairResult.issues || []).slice(0, 20).map((issue) => (
                        <div key={`${issue.bookingId}-${issue.issueType}`} className="p-3 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-bold text-slate-900 truncate">{issue.title || issue.bookingId}</div>
                            <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${issue.safeRepair ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                              {issue.safeRepair ? uiText(language, 'safe', 'safe', '安全に修復可能', '可安全修復', '可安全修复') : uiText(language, 'review', 'review', '要確認', '需要檢查', '需要检查')}
                            </span>
                          </div>
                          <div className="mt-1 font-semibold text-slate-500">{issue.bookingId} | {issue.status || '-'}</div>
                          <div className="mt-1 text-slate-600">{issue.detail}</div>
                        </div>
                      ))
                    )}
                  </div>
                  {(bookingRepairResult.issues || []).length > 20 && (
                    <p className="text-[11px] font-semibold text-slate-500">{uiText(language, 'Showing first 20 issues.', 'Showing first 20 issues.', '最初の 20 件の問題を表示しています。', '顯示前 20 個問題。', '显示前 20 个问题。')}</p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs font-semibold text-slate-500">
                  {uiText(language, 'Run a scan to review booking data issues.', 'Run a scan to review booking data issues.', 'スキャンを実行して予約データの問題を確認してください。', '請執行掃描以檢查預約資料問題。', '请运行扫描以检查预订数据问题。')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'rooms' && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden text-slate-800">
          <div className="p-4 border-b border-slate-200 flex justify-between items-center">
            <h2 className="font-bold text-slate-800">{t.roomMgmtTab}</h2>
            <button
              onClick={openAddRoomModal}
              className="flex items-center space-x-2 bg-brand-600 text-white px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-700 transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addRoom}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3">{t.image}</th>
                  <th className="px-6 py-3">{t.name}</th>
                  <th className="px-6 py-3">{t.type}</th>
                  <th className="px-6 py-3">{t.capacity}</th>
                  <th className="px-6 py-3">{t.amenities}</th>
                  <th className="px-6 py-3">{t.roomStatusCol}</th>
                  <th className="px-6 py-3 text-right">{t.actionsCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {sortedRooms.map(room => (
                  <tr key={room.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="h-12 w-20 overflow-hidden rounded-lg bg-slate-100 border border-slate-200">
                        {room.imageUrl ? (
                          <img src={room.imageUrl} alt={room.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="h-full w-full bg-gradient-to-r from-brand-500 to-brand-600" />
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 font-semibold text-slate-900">{room.name}</td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                        {getRoomTypeLabel(room.type)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-slate-600">{room.capacity} {t.ppl}</td>
                    <td className="px-6 py-4 text-slate-500 max-w-xs truncate">
                      {translateAmenities(room.amenities, language).join(', ')}
                    </td>
                    <td className="px-6 py-4">
                      {isRoomCurrentlyClosed(room) ? (
                        <div className="flex flex-col">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700">
                            ● {t.statusClosed}
                          </span>
                          {room.closureReason && (
                            <span className="text-[10px] font-bold text-rose-500 -mt-0.5 truncate max-w-[150px]" title={translateText(room.closureReason, language)}>
                              {translateText(room.closureReason, language)}
                            </span>
                          )}
                          {(room.closureStartDate || room.closureStartTime !== undefined) && (
                            <span className="text-[9px] text-slate-500 font-semibold font-mono mt-0.5">
                              {room.closureStartDate && formatDateInputDisplay(room.closureStartDate)}
                              {room.closureStartTime !== undefined && ` [${String(room.closureStartTime).padStart(2, '0')}:00-${String(room.closureEndTime || 24).padStart(2, '0')}:00]`}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">
                          ● {t.statusOpen}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end space-x-2">
                        <button
                          onClick={() => openEditRoomModal(room)}
                          className="text-slate-400 hover:text-brand-500 hover:bg-brand-50 p-2 rounded-lg transition-all"
                          title={t.edit}
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteRoom(room)}
                          className="text-slate-400 hover:text-red-600 hover:bg-red-50 p-2 rounded-lg transition-all"
                          title={t.deleteButton}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'users' && currentUser.role === 'SUPER_ADMIN' && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden text-slate-800">
          <div className="p-4 border-b border-slate-200 flex justify-between items-center">
            <h2 className="font-bold text-slate-800">{t.userMgmtTab}</h2>
            <button
              disabled={isPortable && adminUsersLoad !== 'ready'}
              onClick={() => {
                setNewUserFormErrors({ password: '', employeeId: '', phone: '' });
                setIsUserModalOpen(true);
              }}
              className="flex items-center space-x-2 bg-brand-600 text-white px-3 py-2 rounded-lg text-sm font-semibold hover:bg-brand-700 transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addAdmin}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3">{t.username}</th>
                  <th className="px-6 py-3">{t.role}</th>
                  {!isPortable && <th className="px-6 py-3">{t.password}</th>}
                  <th className="px-6 py-3 text-right">{t.actionsCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {isPortable && adminUsersLoad !== 'ready' ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-4">
                      {adminUsersLoad === 'loading' ? (
                        <p role="status">{uiText(language, 'Loading admin accounts…', 'กำลังโหลดบัญชีผู้ดูแล…', '管理者アカウントを読み込み中…', '正在載入管理員帳號…', '正在加载管理员账号…')}</p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-3">
                          <p role="alert">{uiText(language, 'The Portable API could not load admin accounts.', 'Portable API ไม่สามารถโหลดบัญชีผู้ดูแลได้', 'Portable APIから管理者アカウントを読み込めませんでした。', 'Portable API 無法載入管理員帳號。', 'Portable API 无法加载管理员账号。')}</p>
                          <button type="button" className="font-semibold text-brand-700 underline" onClick={() => setAdminUsersLoadAttempt(attempt => attempt + 1)}>
                            {uiText(language, 'Try again', 'ลองอีกครั้ง', '再試行', '再試一次', '重试')}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ) : visibleAdminUsers.map(user => (
                  <tr key={user.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-4 font-semibold text-slate-900 flex items-center">
                      <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center mr-3">
                        <User className="w-4 h-4 text-slate-500" />
                      </div>
                      {user.username}
                      {user.id === currentUser.id && <span className="ml-2 text-xs bg-brand-100 text-brand-700 px-2 py-0.5 rounded-full font-bold">{t.currentUserBadge}</span>}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${user.role === 'SUPER_ADMIN' ? 'bg-brand-100 text-brand-700' : 'bg-teal-100 text-teal-700'}`}>
                        {user.role === 'SUPER_ADMIN' ? t.superAdmin : t.approver}
                      </span>
                    </td>
                    {!isPortable && (
                      <td className="px-6 py-4 text-slate-400 font-mono text-xs font-semibold">{user.password}</td>
                    )}
                    <td className="px-6 py-4 text-right">
                      {user.id !== currentUser.id && (
                        <button
                          onClick={() => handleDeleteUser(user.id)}
                          className="text-slate-400 hover:text-red-600 hover:bg-red-50 p-2 rounded-lg transition-all"
                          title={t.deleteButton}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <EditBookingModal
        isOpen={!!editingBooking}
        onClose={() => setEditingBooking(null)}
        language={language}
        rooms={rooms}
        booking={editingBooking}
        onSave={onUpdateBooking || (async () => false)}
        t={t}
        showNotification={showNotification}
      />

      {/* Add/Edit Room Modal */}
      {isRoomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] animate-in fade-in zoom-in duration-200 overflow-hidden flex flex-col">
            <form onSubmit={handleRoomSubmit} className="flex max-h-[calc(100dvh-1rem)] flex-col flex-1 min-h-0">
              <div className="flex flex-shrink-0 justify-between items-center p-4 sm:p-6 border-b border-slate-100">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingRoom ? t.editRoom : t.addNewRoom}
                </h3>
                <button type="button" onClick={() => setIsRoomModalOpen(false)} className="text-slate-400 hover:text-slate-600 transition-colors p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">{t.roomName}</label>
                  <input
                    required
                    type="text"
                    value={roomForm.name}
                    onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                    placeholder={t.roomNamePlaceholder}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">{t.type}</label>
                    <select
                      value={roomForm.type}
                      onChange={(e) => setRoomForm({ ...roomForm, type: e.target.value as RoomType })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold"
                    >
                      <option value={RoomType.MEETING}>{t.meetingRoom}</option>
                      <option value={RoomType.RECEPTION}>{t.receptionArea}</option>
                      <option value={RoomType.TRAINING}>{t.trainingRoom}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">{t.capacity}</label>
                    <input
                      required
                      type="number"
                      min="1"
                      value={roomForm.capacity}
                      onChange={(e) => setRoomForm({ ...roomForm, capacity: parseInt(e.target.value) })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">{t.amenitiesCommaSeparated}</label>
                  <input
                    type="text"
                    value={amenitiesString}
                    onChange={(e) => setAmenitiesString(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                    placeholder={t.amenitiesPlaceholder}
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">{t.roomImage}</label>
                  <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-3 items-stretch">
                    <div className="relative h-28 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                      {roomForm.imageUrl ? (
                        <img
                          src={roomForm.imageUrl}
                          alt={String(roomForm.name || t.roomImage)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full bg-gradient-to-r from-brand-500 to-brand-700" />
                      )}
                    </div>
                    <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-center transition-colors hover:border-brand-300 hover:bg-brand-50">
                      <Upload className="mb-2 h-5 w-5 text-brand-500" />
                      <span className="text-sm font-bold text-slate-700">
                        {roomForm.imageUrl ? t.replaceRoomImage : t.clickToUpload}
                      </span>
                      <span className="mt-1 text-xs font-medium text-slate-500">{t.uploadRoomImageHelp}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleImageUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-bold text-slate-800">{t.roomStatusLabel}</label>
                    <div className="flex items-center space-x-1.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setRoomForm({ ...roomForm, isClosed: false })}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${!roomForm.isClosed ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        {t.statusOpen}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomForm({
                          ...roomForm,
                          isClosed: true,
                          closureStartTime: roomForm.closureStartTime ?? BOOKING_START_HOUR,
                          closureEndTime: roomForm.closureEndTime &&
                            roomForm.closureEndTime > (roomForm.closureStartTime ?? BOOKING_START_HOUR) &&
                            roomForm.closureEndTime <= BOOKING_END_HOUR
                            ? roomForm.closureEndTime
                            : Math.min((roomForm.closureStartTime ?? BOOKING_START_HOUR) + 1, BOOKING_END_HOUR)
                        })}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${roomForm.isClosed ? 'bg-rose-500 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        {t.statusClosed}
                      </button>
                    </div>
                  </div>

                  {roomForm.isClosed && (
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3 animate-in slide-in-from-top-2 duration-150">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">{t.closureReasonLabel}</label>
                        <select
                          value={
                            roomForm.closureReason === ''
                              ? ''
                              : CLOSURE_REASONS.some(r => r.key === roomForm.closureReason)
                                ? roomForm.closureReason
                                : 'Other'
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'Other') {
                              // Set a dynamic placeholder reason for User to start editing
                              setRoomForm({ ...roomForm, closureReason: t.customRenovationReason });
                            } else {
                              setRoomForm({ ...roomForm, closureReason: val });
                            }
                          }}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium bg-white"
                        >
                          <option value="">{t.closureReasonSelectPlaceholder}</option>
                          {CLOSURE_REASONS.map(r => (
                            <option key={r.key} value={r.key}>
                              {language === 'th' ? r.labelTh : language === 'en' ? r.labelEn : r.key === 'Other' ? uiText(language, "Other (Custom)", "Other (Custom)", "その他（自由入力）", "其他（自訂）", "其他（自定义）") : translateText(r.key, language)}
                            </option>
                          ))}
                        </select>

                        {/* Show text input only if 'Other' is selected or a custom reason (not matching any standard values) exists */}
                        {(roomForm.closureReason !== '' &&
                          !CLOSURE_REASONS.some(r => r.key === roomForm.closureReason && r.key !== 'Other')) && (
                            <div className="mt-2 animate-in fade-in slide-in-from-top-1 duration-200">
                              <input
                                type="text"
                                value={roomForm.closureReason === 'Custom Renovation' || roomForm.closureReason === 'ปรับปรุงห้อง' ? '' : roomForm.closureReason || ''}
                                onChange={(e) => setRoomForm({ ...roomForm, closureReason: e.target.value })}
                                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium bg-white"
                                placeholder={t.customClosureReasonPlaceholder}
                              />
                            </div>
                          )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1">{t.closureSelectedDateLabel}</label>
                        <input
                          type="date"
                          lang={isLegacyLocale ? 'en-US' : localeOf(language)}
                          value={roomForm.closureStartDate || ''}
                          onChange={(e) => setRoomForm({
                            ...roomForm,
                            closureStartDate: e.target.value,
                            closureEndDate: e.target.value
                          })}
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium bg-white"
                        />
                        {roomForm.closureStartDate && (
                          <p className="mt-1 text-[11px] font-bold text-slate-500">{formatDateInputDisplay(roomForm.closureStartDate)}</p>
                        )}
                        <p className="mt-1 text-[11px] font-semibold text-slate-500">{t.selectDisableDateFirst}</p>
                      </div>

                      {roomForm.closureStartDate && (
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-slate-600 mb-1">{t.closureStartTimeLabel}</label>
                            <select
                              value={roomForm.closureStartTime !== undefined ? roomForm.closureStartTime : BOOKING_START_HOUR}
                              onChange={(e) => {
                                const start = parseInt(e.target.value);
                                const currentEnd = roomForm.closureEndTime !== undefined ? roomForm.closureEndTime : 12;
                                setRoomForm({
                                  ...roomForm,
                                  closureStartTime: start,
                                  closureEndTime: currentEnd <= start ? Math.min(start + 1, BOOKING_END_HOUR) : currentEnd
                                });
                              }}
                              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                            >
                              {Array.from({ length: BOOKING_END_HOUR - BOOKING_START_HOUR }, (_, i) => i + BOOKING_START_HOUR).map(h => (
                                <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-600 mb-1">{t.closureEndTimeLabel}</label>
                            <select
                              value={roomForm.closureEndTime !== undefined ? roomForm.closureEndTime : 12}
                              onChange={(e) => setRoomForm({ ...roomForm, closureEndTime: parseInt(e.target.value) })}
                              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                            >
                              {Array.from({
                                length: BOOKING_END_HOUR - (roomForm.closureStartTime !== undefined ? roomForm.closureStartTime : BOOKING_START_HOUR)
                              }, (_, i) => i + (roomForm.closureStartTime !== undefined ? roomForm.closureStartTime : BOOKING_START_HOUR) + 1).map(h => (
                                <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex-shrink-0 border-t border-slate-100 bg-white p-6 flex space-x-3 shadow-[0_-8px_20px_rgba(15,23,42,0.04)]">
                <button
                  type="button"
                  onClick={() => setIsRoomModalOpen(false)}
                  className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition-colors font-bold flex justify-center items-center"
                >
                  <Save className="w-4 h-4 mr-2" />
                  {t.saveRoom}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add User Modal */}
      {isUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] animate-in fade-in zoom-in duration-200 overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-4 sm:p-6 border-b border-slate-100 flex-shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">{t.addNewAdmin}</h3>
              <button
                onClick={() => {
                  setNewUserFormErrors({ password: '', employeeId: '', phone: '' });
                  if (isPortable) setNewUserForm(previous => ({ ...previous, password: '' }));
                  setIsUserModalOpen(false);
                }}
                className="text-slate-400 hover:text-slate-600 transition-colors p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="new-admin-username" className="block text-sm font-semibold text-slate-700 mb-1">
                    {t.username} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    id="new-admin-username"
                    maxLength={isPortable ? 128 : undefined}
                    value={newUserForm.username}
                    onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                    placeholder={isPortable ? t.username : t.usernameEmailPlaceholder}
                  />
                </div>
                <div>
                  <label htmlFor="new-admin-password" className="block text-sm font-semibold text-slate-700 mb-1">
                    {t.password} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    type="password"
                    id="new-admin-password"
                    autoComplete={isPortable ? 'new-password' : undefined}
                    maxLength={isPortable ? 256 : undefined}
                    value={newUserForm.password}
                    onChange={(e) => {
                      const password = e.target.value;
                      setNewUserForm({ ...newUserForm, password });
                      setNewUserFormErrors(prev => ({
                        ...prev,
                        password: prev.password && validatePassword(isPortable ? password : password.trim()) ? '' : prev.password
                      }));
                    }}
                    aria-invalid={Boolean(newUserFormErrors.password)}
                    aria-describedby={newUserFormErrors.password ? 'new-admin-password-error' : undefined}
                    className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${newUserFormErrors.password
                      ? 'border-rose-300 focus:ring-rose-500'
                      : 'border-slate-300 focus:ring-brand-500'
                      }`}
                    placeholder={t.passwordPlaceholder}
                  />
                  {newUserFormErrors.password && (
                    <p id="new-admin-password-error" className="mt-1 text-xs font-semibold text-rose-600">
                      {newUserFormErrors.password}
                    </p>
                  )}
                </div>
              </div>

              {!isPortable && <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    {t.employeeId} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    id="new-admin-employee-id"
                    type="text"
                    inputMode="numeric"
                    maxLength={7}
                    value={newUserForm.employeeId}
                    onChange={(e) => {
                      const employeeId = e.target.value.replace(/\D/g, '').slice(0, 7);
                      setNewUserForm({ ...newUserForm, employeeId });
                      setNewUserFormErrors(prev => ({
                        ...prev,
                        employeeId: prev.employeeId && /^\d{7}$/.test(employeeId.trim()) ? '' : prev.employeeId
                      }));
                    }}
                    aria-invalid={Boolean(newUserFormErrors.employeeId)}
                    aria-describedby={newUserFormErrors.employeeId ? 'new-admin-employee-id-error' : undefined}
                    className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${newUserFormErrors.employeeId
                      ? 'border-rose-300 focus:ring-rose-500'
                      : 'border-slate-300 focus:ring-brand-500'
                      }`}
                    placeholder={t.employeeIdPlaceholder}
                  />
                  {newUserFormErrors.employeeId && (
                    <p id="new-admin-employee-id-error" className="mt-1 text-xs font-semibold text-rose-600">
                      {newUserFormErrors.employeeId}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    {t.deskNumber} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    id="new-admin-phone"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={newUserForm.phone}
                    onChange={(e) => {
                      const phone = e.target.value.replace(/\D/g, '').slice(0, 4);
                      setNewUserForm({ ...newUserForm, phone });
                      setNewUserFormErrors(prev => ({
                        ...prev,
                        phone: prev.phone && /^\d{4}$/.test(phone.trim()) ? '' : prev.phone
                      }));
                    }}
                    aria-invalid={Boolean(newUserFormErrors.phone)}
                    aria-describedby={newUserFormErrors.phone ? 'new-admin-phone-error' : undefined}
                    className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 font-medium ${newUserFormErrors.phone
                      ? 'border-rose-300 focus:ring-rose-500'
                      : 'border-slate-300 focus:ring-brand-500'
                      }`}
                    placeholder={t.deskNumberPlaceholder}
                  />
                  {newUserFormErrors.phone && (
                    <p id="new-admin-phone-error" className="mt-1 text-xs font-semibold text-rose-600">
                      {newUserFormErrors.phone}
                    </p>
                  )}
                </div>
              </div>}

              <div className={isPortable ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-2 gap-4'}>
                {!isPortable && <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    {t.department} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={newUserForm.department}
                    onChange={(e) => setNewUserForm({ ...newUserForm, department: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                  >
                    {getDepartmentSelectOptions(DEPARTMENTS).map(({ value, label }) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>}
                <div>
                  <label htmlFor="new-admin-role" className="block text-sm font-semibold text-slate-700 mb-1">
                    {t.role} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    id="new-admin-role"
                    value={newUserForm.role}
                    onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as AdminRole })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                  >
                    <option value="APPROVER">{t.approverRoleLabel}</option>
                    <option value="SUPER_ADMIN">{t.superAdminRoleLabel}</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 flex space-x-3">
                <button
                  type="button"
                  onClick={() => {
                    setNewUserFormErrors({ password: '', employeeId: '', phone: '' });
                    if (isPortable) setNewUserForm(previous => ({ ...previous, password: '' }));
                    setIsUserModalOpen(false);
                  }}
                  className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isPortable && isSavingAdminUser}
                  className="flex-1 px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 transition-colors font-bold"
                >
                  {t.createAdminUser}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {announcementPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] overflow-hidden rounded-2xl bg-white shadow-2xl border border-white/20 flex flex-col">
            <div className="overflow-y-auto flex-1 min-h-0">
              {announcementPreview.imageUrl && (
                <img src={announcementPreview.imageUrl} alt="" className="h-40 sm:h-56 w-full object-cover bg-slate-100" />
              )}
              <div className="p-4 sm:p-6">
              {(() => {
                const meta = getAnnouncementCategoryMeta(announcementPreview.category);
                const Icon = meta.Icon;
                return (
                  <div className={`mb-4 inline-flex items-center rounded-full border px-3 py-1.5 text-[10px] font-black uppercase tracking-wide ${meta.badgeClass}`}>
                    <span className={`mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full ${meta.iconClass}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    {formatOption(meta.label, meta.localized)}
                  </div>
                );
              })()}
              <h3 className="text-2xl font-black text-slate-900 break-words">{announcementPreview.title || uiText(language, 'Announcement title', 'Announcement title', 'お知らせのタイトル', '公告標題', '公告标题')}</h3>
              <p className="mt-3 whitespace-pre-line text-sm font-semibold leading-6 text-slate-600 break-words">{announcementPreview.message || uiText(language, 'Message preview appears here.', 'Message preview appears here.', 'ここに本文のプレビューが表示されます。', '訊息預覽會顯示在此處。', '消息预览会显示在此处。')}</p>
              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setAnnouncementPreview(null)}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  {uiText(language, 'Close', 'Close', '閉じる', '關閉', '关闭')}
                </button>
                {announcementPreview.buttonText && (
                  <a
                    href={announcementPreview.buttonUrl || '#'}
                    target={announcementPreview.buttonUrl.startsWith('http') ? '_blank' : undefined}
                    rel={announcementPreview.buttonUrl.startsWith('http') ? 'noreferrer' : undefined}
                    className={`inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-bold text-white ${getAnnouncementCategoryMeta(announcementPreview.category).ctaClass}`}
                  >
                    {announcementPreview.buttonText}
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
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
        onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
      />

      <AdminGuideModal
        isOpen={isAdminGuideOpen}
        onClose={() => setIsAdminGuideOpen(false)}
        language={language}
        t={t}
      />
    </div>
  );
};

export default AdminPanel;

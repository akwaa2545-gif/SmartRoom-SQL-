import { ensureFirebaseUser, isPortableLocalDevelopment } from '../firebase';
import { MascotAssignments, isMascotId } from './mascots';

const viteEnvironment = (import.meta as unknown as { env?: { VITE_SMARTROOM_API_URL?: string } }).env;
const apiBaseUrl = (viteEnvironment?.VITE_SMARTROOM_API_URL || '').trim().replace(/\/+$/, '');
if (isPortableLocalDevelopment && apiBaseUrl !== 'http://127.0.0.1:8787') {
  throw new Error('Portable local mode requires VITE_SMARTROOM_API_URL=http://127.0.0.1:8787.');
}

const fetchFromApi = (path: string, init: RequestInit) =>
  fetch(`${apiBaseUrl}${path}`, isPortableLocalDevelopment ? { ...init, redirect: 'error' } : init);
const ADMIN_SESSION_STORAGE_KEY = 'smartroom_portable_admin_session';

const getStoredAdminSessionToken = () => {
  try {
    return sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

const saveAdminSessionToken = (token: string) => {
  try {
    if (token) {
      sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    }
  } catch {
    // Private browsing or restrictive browser settings can block session storage.
  }
};

let adminSessionToken = getStoredAdminSessionToken();
if (apiBaseUrl) {
  try {
    sessionStorage.removeItem('smartroom_portable_admin_password');
  } catch {
    // Session storage may be unavailable.
  }
}

export type LocalNetworkAccessResult = 'granted' | 'requested' | 'denied' | 'failed' | 'unavailable';

/** JSON representation returned by the SQL-backed room read endpoint. */
export interface PortableRoom {
  id: string;
  name: string;
  type: string;
  capacity: number;
  amenities: string[];
  imageUrl: string;
  isClosed: boolean;
  closureReason?: string;
  closureStartDate?: string;
  closureEndDate?: string;
  closureStartTime?: number;
  closureEndTime?: number;
}

/** JSON representation of a SQL-backed booking. */
export interface PortableBooking {
  id: string;
  roomId: string;
  title: string;
  organizer: string;
  department: string;
  employeeId?: string;
  deskNumber?: string;
  email?: string;
  emailDisplayName?: string;
  emailJobTitle?: string;
  emailDepartment?: string;
  startTime: string;
  endTime: string;
  status: 'PENDING' | 'CONFIRMED' | 'VERIFIED' | 'REJECTED' | 'NO_SHOW' | 'MISSED_CHECK_IN';
  createdAt?: string;
  actualStartTime?: string;
  hasCheckedIn?: boolean;
  actualEndTime?: string;
  noShowMarkedAt?: string;
  verifiedAt?: string;
  verificationEmailStatus?: 'queued' | 'pending_retry' | 'sending' | 'sent' | 'failed' | 'skipped';
  verificationEmailScheduledAt?: string | null;
  notificationEligibility?: 'confirmation-only' | 'confirmation-and-reminder';
  verificationWindowOpenedAt?: string;
  verificationWindowClosedAt?: string;
  canCancel?: boolean;
  bookingVersion?: string;
  adminEditVersion?: string;
  cancelledByOwner?: boolean;
  verificationEmailNextRetryAt?: string;
  verificationEmailLastAttemptAt?: string;
  verificationEmailFailedAt?: string;
  verificationEmailRetryCount?: number;
  verificationEmailFailureCode?: string;
  verificationEmailFailureMessage?: string;
}

/** Safe booking details exposed to a holder of a valid verification link. */
export interface PortableVerificationContext {
  id: string;
  title?: string;
  roomId: string;
  startTime: string;
  endTime: string;
  status: PortableBooking['status'];
  actualStartTime?: string;
  verificationWindowOpenedAt?: string;
  verificationWindowClosedAt?: string;
}

/** JSON representation returned by the SQL-backed maintenance-history endpoint. */
export interface PortableMaintenanceHistoryRecord {
  id: string;
  roomId: string;
  roomName: string;
  reason: string;
  startDate: string;
  endDate: string;
  startTime: number;
  endTime: number;
  createdAt?: string;
}

/** Public, privacy-safe monthly leaderboard information. Email addresses are never returned. */
export interface PortableLeaderboardEntry {
  rank: number;
  displayName: string;
  minutes: number;
  bookings: number;
}

export interface PortableLeaderboardBookingRank {
  bookingId: string;
  rank: number;
}

export interface PortableLeaderboard {
  periodStart: string;
  periodEnd: string;
  leaders: PortableLeaderboardEntry[];
  bookingRanks: PortableLeaderboardBookingRank[];
}

export interface PortableAnnouncement {
  id: string;
  title: string;
  message: string;
  category: 'info' | 'alert' | 'warning' | 'success' | 'maintenance' | 'event';
  imageUrl: string;
  buttonText: string;
  buttonUrl: string;
  startAt: string | null;
  endAt: string | null;
  isActive: boolean;
  showOnce: boolean;
  targetPages: string[];
  audience: 'all' | 'guests' | 'logged_in';
  priority: number;
  createdAt?: string | null;
  updatedAt?: string | null;
  publishedAt?: string | null;
  disabledAt?: string | null;
}

export interface PortableAdminSession {
  id: string;
  username: string;
  role: 'SUPER_ADMIN' | 'APPROVER';
  ipAddress: string;
  deviceLabel: string;
  createdAt?: string | null;
  lastSeenAt?: string | null;
  expiresAt?: string | null;
  isCurrent?: boolean;
}

export interface PortableAdminSessionSummary {
  totalAdminAccounts: number;
  activeAdminCount: number;
  activeSessionCount: number;
  uniqueIpCount: number;
  activeWindowMinutes: number;
}

export interface PortableAdminSessionsResponse {
  sessions: PortableAdminSession[];
  summary: PortableAdminSessionSummary;
}

export interface PortableMailboxUser {
  displayName?: string;
  mail?: string;
  userPrincipalName?: string;
  department?: string;
  jobTitle?: string;
}

export interface PortableMailboxLookupResponse {
  exists?: boolean;
  email?: string;
  user?: PortableMailboxUser;
}

export interface PortableAdminMascotAssignment {
  email: string;
  mascotId: string;
  updatedBy?: string;
  updatedAt?: string | null;
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const user = await ensureFirebaseUser();
  const token = await user.getIdToken();
  init?.signal?.throwIfAborted();
  const response = await fetchFromApi(path, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(init?.headers || {}) },
  });
  const payload = await response.json().catch(() => ({})) as { success?: boolean; data?: T; error?: { message?: string; code?: string } };
  if (!response.ok || !payload.success) {
    throw Object.assign(new Error(payload.error?.message || 'Portable mail API request failed.'), {
      status: response.status,
      code: payload.error?.code,
    });
  }
  return payload.data as T;
};

export const isPortableMailApiEnabled = () => Boolean(apiBaseUrl);

export const getPortableRooms = (signal?: AbortSignal) => request<{ rooms: PortableRoom[] }>('/api/rooms', { signal });
export const getPortableBookings = (signal?: AbortSignal) => request<{ bookings: PortableBooking[] }>('/api/bookings', { signal });
export interface PortableBookingAvailability {
  roomId: string;
  date: string;
  serverTime: string;
  minimums: { advanceMinutes: number; bookNowMinutes: number };
  bookNowCutoffMinute: number;
  freeIntervals: { startTime: string; endTime: string }[];
}

export const getPortableBookingAvailability = (roomId: string, date: string, signal?: AbortSignal) => {
  const params = new URLSearchParams({ roomId, date });
  return request<PortableBookingAvailability>(`/api/bookings/availability?${params}`, { signal });
};
export const getPortableActiveAnnouncement = async (page: string, audience: 'guests' | 'logged_in', signal?: AbortSignal) => {
  const response = await fetchFromApi(`/api/announcements/active?page=${encodeURIComponent(page)}&audience=${encodeURIComponent(audience)}`, {
    headers: { accept: 'application/json' },
    signal,
  });
  const result = await response.json().catch(() => ({})) as {
    success?: boolean;
    data?: { announcement?: PortableAnnouncement | null };
    error?: { message?: string };
  };
  if (!response.ok || !result.success) throw new Error(result.error?.message || 'Announcement request failed.');
  return result.data || { announcement: null };
};
export const cancelPortableBooking = (input: {
  bookingId: string;
  action: 'cancel';
  bookingVersion: string;
  requestId: string;
}, signal?: AbortSignal) => request<{
  bookingId: string;
  action: 'cancelled';
  status: PortableBooking['status'];
  endTime: string;
  actualEndTime: string | null;
  bookingVersion: string;
  notificationStatus: 'queued';
}>('/api/bookings/cancel', { method: 'POST', body: JSON.stringify(input), signal });
export const archivePortableExpiredBooking = (bookingId: string, signal?: AbortSignal) =>
  request<{ bookingId: string; archived: boolean }>(`/api/bookings/${encodeURIComponent(bookingId)}/archive-expired`, { method: 'POST', signal });
export const getPortableMaintenanceHistory = () => request<{ history: PortableMaintenanceHistoryRecord[] }>('/api/room-maintenance-history');
export const getPortableLeaderboard = () => request<PortableLeaderboard>('/api/leaderboard');
export const getPortableMascotAssignments = async (): Promise<MascotAssignments> => {
  const data = await request<{ assignments?: Array<{ bookingId?: string; mascotId?: string }> }>('/api/mascot-assignments');
  return Object.fromEntries((data.assignments || []).flatMap(({ bookingId, mascotId }) =>
    bookingId && isMascotId(mascotId) ? [[bookingId, mascotId]] : [],
  ));
};

export const requestPortableLocalNetworkAccess = async () => {
  if (!apiBaseUrl) return 'unavailable' as const;

  try {
    // Explicitly mark this as a local-network request. Supporting Chrome/Edge
    // versions use this to show their native Local network permission prompt.
    // Older browsers ignore the extra fetch option and continue with CORS.
    const response = await fetchFromApi('/health', {
      mode: 'cors',
      cache: 'no-store',
      ...(!isPortableLocalDevelopment && { targetAddressSpace: 'local' }),
    } as RequestInit & { targetAddressSpace: 'local' });
    if (!response.ok) return 'failed' as const;
    // A successful cross-origin health request proves that this browser was allowed
    // to reach the local-network API. Some Edge/Chrome versions do not expose the
    // local-network permission through navigator.permissions, so do not block a
    // working connection just because that optional status API is unavailable.
    return 'granted' as const;
  } catch {
    return 'failed' as const;
  }
};
export const loginPortableAdmin = async (username: string, password: string) => {
  const response = await fetchFromApi('/api/admin/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
  const payload = await response.json().catch(() => ({})) as { success?: boolean; data?: { token?: string; user?: { id: string; username: string; role: 'SUPER_ADMIN' | 'APPROVER'; name?: string } }; error?: { message?: string } };
  if (!response.ok || !payload.success || !payload.data?.token || !payload.data.user) throw new Error(payload.error?.message || 'Admin login failed.');
  adminSessionToken = payload.data.token;
  saveAdminSessionToken(adminSessionToken);
  return payload.data.user;
};
const clearAdminSession = (token: string) => {
  if (adminSessionToken !== token) return;
  adminSessionToken = '';
  saveAdminSessionToken('');
};
export const logoutPortableAdmin = async () => {
  const token = adminSessionToken;
  if (!token) return;
  const response = await fetchFromApi('/api/admin/session/logout', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    keepalive: true,
  });
  if (response.status !== 401) {
    const result = await response.json().catch(() => ({})) as { success?: boolean; data?: { revoked?: boolean } };
    if (!response.ok || !result.success || result.data?.revoked !== true) throw new Error('Admin logout failed.');
  }
  clearAdminSession(token);
};
const requestPortableAdmin = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const token = adminSessionToken;
  if (!token) throw Object.assign(new Error('Please sign in to Admin again.'), { status: 401 });
  const response = await fetchFromApi(path, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init?.headers || {}) },
  });
  const result = await response.json().catch(() => ({})) as { success?: boolean; data?: T; error?: { message?: string } };
  if (response.status === 401) clearAdminSession(token);
  if (!response.ok || !result.success) {
    throw Object.assign(new Error(result.error?.message || 'Admin request failed.'), { status: response.status });
  }
  return result.data as T;
};

export const getPortableAdminSessions = () => requestPortableAdmin<PortableAdminSessionsResponse>('/api/admin/sessions');
export const getPortableAdminBookings = (signal?: AbortSignal) =>
  requestPortableAdmin<{ bookings: PortableBooking[] }>('/api/admin/bookings', { signal, cache: 'no-store' });
export const heartbeatPortableAdminSession = () => requestPortableAdmin<{ lastSeenAt?: string; username?: string }>('/api/admin/session/heartbeat', { method: 'POST' });
export const getPortableAdminMascotAssignments = () => requestPortableAdmin<{ assignments?: PortableAdminMascotAssignment[] }>('/api/admin/mascot-assignments');

export const runPortableAdminTool = async <T>(tool: string, payload: Record<string, unknown>) => {
  const token = adminSessionToken;
  if (!token) throw new Error('Please sign in to Admin again.');
  const response = await fetchFromApi('/api/admin/tools', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ tool, payload }) });
  const result = await response.json().catch(() => ({})) as { success?: boolean; data?: T; error?: { message?: string; code?: string } };
  if (response.status === 401) clearAdminSession(token);
  if (!response.ok || !result.success) {
    throw Object.assign(new Error(result.error?.message || 'Admin tool request failed.'), {
      code: result.error?.code,
    });
  }
  return result.data as T;
};

export interface PortableAdminUser {
  id: string;
  username: string;
  role: 'SUPER_ADMIN' | 'APPROVER';
}

export const listPortableAdminUsers = () =>
  runPortableAdminTool<{ users: PortableAdminUser[] }>('list_admin_users', {});
export const createPortableAdminUser = (input: Pick<PortableAdminUser, 'username' | 'role'> & { password: string }) =>
  runPortableAdminTool<{ user: PortableAdminUser }>('create_admin_user', input);
export const deletePortableAdminUser = (id: string) =>
  runPortableAdminTool<{ id: string; deleted: true }>('delete_admin_user', { id });

export const deletePortableAdminBooking = (bookingId: string) =>
  runPortableAdminTool<{ bookingId: string; deleted: boolean }>('delete_booking', { bookingId });
export const getPortableAdminEmailHistory = async () => {
  const token = adminSessionToken;
  if (!token) throw new Error('Please sign in to Admin again.');
  const response = await fetchFromApi('/api/admin/email-history?limit=200', { headers: { authorization: `Bearer ${token}` } });
  const result = await response.json().catch(() => ({})) as { success?: boolean; data?: { history?: unknown[] }; error?: { message?: string } };
  if (response.status === 401) clearAdminSession(token);
  if (!response.ok || !result.success) throw new Error(result.error?.message || 'Email history request failed.');
  return result.data?.history || [];
};
export const createPortableBooking = (booking: Record<string, unknown>) =>
  request<{ booking: PortableBooking; status: 'queued' | 'skipped'; scheduledAt: string | null }>('/api/bookings', { method: 'POST', body: JSON.stringify(booking) });
export const createPortableBookingBatch = (bookings: Record<string, unknown>[]) =>
  request<{ bookings: PortableBooking[] }>('/api/bookings/batch', { method: 'POST', body: JSON.stringify({ bookings }) });
export const getPortableVerificationContext = (bookingId: string, token: string) => request<PortableVerificationContext>(`/api/bookings/${encodeURIComponent(bookingId)}/verification-context?token=${encodeURIComponent(token)}`);
export const searchPortableMailboxes = (query: string) => request<{ users?: PortableMailboxUser[] }>(`/api/mailboxes?query=${encodeURIComponent(query)}`);
export const lookupPortableMailbox = (email: string) => request<PortableMailboxLookupResponse>('/api/mailboxes/lookup', { method: 'POST', body: JSON.stringify({ email }) });
export const sendPortableBookingVerificationEmail = (bookingId: string, email: string) => request<{ bookingId?: string; scheduledAt?: string; windowStart?: string; windowEnd?: string; sentAt?: string; verifyUrl?: string; status?: 'queued' | 'sent' | 'skipped' }>('/api/booking-verification-emails', { method: 'POST', body: JSON.stringify({ bookingId, email }) });
export const verifyPortableBookingToken = (bookingId: string, token: string) => request<{ title?: string; alreadyVerified?: boolean }>('/api/bookings/verify-token', { method: 'POST', body: JSON.stringify({ bookingId, token }) });

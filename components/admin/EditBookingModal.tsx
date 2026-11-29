import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { Booking, Room, BookingStatus } from '../../types';
import { DEPARTMENTS, BOOKING_START_HOUR, BOOKING_END_HOUR } from '../../constants';
import { getDepartmentSelectOptions, Language, localeOf, uiText } from '../../translations';
import { isPortableMailApiEnabled } from '../../utils/portableMailApi';
import { bangkokBookingDate } from '../../utils/portableTimeline';

// Helper to get local date input value in YYYY-MM-DD format
const getDateInputValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatDateInputDisplay = (dateStr: string, language: Language): string => {
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return uiText(language, `${month}/${day}/${year}`, `${month}/${day}/${year}`, `${year}年${Number(month)}月${Number(day)}日`, `${year}/${month}/${day}`, `${year}/${month}/${day}`);
  }
  return dateStr;
};
const bangkokTimeInputValue = (time: Date) => new Date(+time + 7 * 3_600_000).toISOString().slice(11, 16);

interface EditBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
  rooms: Room[];
  booking: Booking | null;
  onSave: (bookingId: string, updatedFields: Partial<Booking>, expectedBookingVersion?: string) => Promise<boolean>;
  t: any;
  showNotification: (msg: string, type: 'success' | 'error') => void;
}

export const EditBookingModal: React.FC<EditBookingModalProps> = ({
  isOpen,
  onClose,
  language,
  rooms,
  booking,
  onSave,
  t,
  showNotification
}) => {
  const [roomId, setRoomId] = useState('');
  const [title, setTitle] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [email, setEmail] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [department, setDepartment] = useState('');
  const [deskNumber, setDeskNumber] = useState('');
  const [date, setDate] = useState('');
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(10);
  const [startMinute, setStartMinute] = useState('09:00');
  const [endMinute, setEndMinute] = useState('10:00');
  const [status, setStatus] = useState<BookingStatus>(BookingStatus.CONFIRMED);
  const [isSaving, setIsSaving] = useState(false);
  const isPortable = isPortableMailApiEnabled();

  useEffect(() => {
    if (booking) {
      setRoomId(booking.roomId);
      setTitle(booking.title || '');
      setOrganizer(booking.organizer || '');
      setEmail(booking.email || '');
      setEmployeeId(booking.employeeId || '');
      setDepartment(booking.department || '');
      setDeskNumber(booking.deskNumber || '');
      if (isPortable) {
        setDate(bangkokBookingDate(+booking.startTime));
        setStartMinute(bangkokTimeInputValue(booking.startTime));
        setEndMinute(bangkokTimeInputValue(booking.endTime));
      } else {
        setDate(getDateInputValue(booking.startTime));
        setStartHour(booking.startTime.getHours());
        setEndHour(Math.max(booking.startTime.getHours() + 1, booking.endTime.getHours()));
      }
      setStatus(booking.status || BookingStatus.CONFIRMED);
    }
  }, [booking, isOpen, isPortable]);

  if (!isOpen || !booking) return null;

  const sortedRooms = [...rooms].sort((a, b) => a.name.localeCompare(b.name));
  const bangkokLabel = uiText(language, 'Bangkok time', 'เวลากรุงเทพฯ', 'バンコク時間', '曼谷時間', '曼谷时间');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPortable && isSaving) return;
    const startH = Number(startHour);
    const endH = Number(endHour);
    const dateChanged = isPortable && date !== bangkokBookingDate(+booking.startTime);
    const startChanged = isPortable && (dateChanged || startMinute !== bangkokTimeInputValue(booking.startTime));
    const endChanged = isPortable && (dateChanged || endMinute !== bangkokTimeInputValue(booking.endTime));
    const startTime = isPortable
      ? (startChanged ? new Date(`${date}T${startMinute}:00+07:00`) : booking.startTime)
      : new Date(`${date}T${String(startH).padStart(2, '0')}:00:00`);
    const endTime = isPortable
      ? (endChanged ? new Date(`${date}T${endMinute}:00+07:00`) : booking.endTime)
      : new Date(`${date}T${String(endH).padStart(2, '0')}:00:00`);
    if (!date || (isPortable ? !(endTime > startTime) : endH <= startH)) {
      showNotification(uiText(language, 'Please check the booking date and time.', 'กรุณาตรวจสอบวันที่และเวลา', "予約の日時を確認してください。", "請檢查預約日期與時間。", "请检查预订日期和时间。"), 'error');
      return;
    }

    if (email && !/^[^@\s]+@yageo\.com$/i.test(email.trim())) {
      showNotification(uiText(language, 'Please use @yageo.com email only.', 'กรุณาใช้อีเมล @yageo.com เท่านั้น', "@yageo.com のメールアドレスを使用してください。", "請使用 @yageo.com 電子郵件。", "请使用 @yageo.com 邮箱。"), 'error');
      return;
    }

    const updatedFields = {
      roomId,
      title: title.trim(),
      organizer: organizer.trim(),
      email: email.trim(),
      employeeId: employeeId.trim(),
      department,
      deskNumber: deskNumber.trim(),
      ...(!isPortable || startChanged ? { startTime } : {}),
      ...(!isPortable || endChanged ? { endTime } : {}),
      ...(!isPortable && { status }),
    };

    if (isPortable) setIsSaving(true);
    try {
      if (await onSave(booking.id, updatedFields, isPortable ? booking.adminEditVersion : undefined)) {
        onClose();
        if (!isPortable) {
          showNotification(uiText(language, 'Booking updated successfully.', 'อัปเดตรายการจองเรียบร้อยแล้ว', "予約を更新しました。", "已更新預約。", "已更新预订。"), 'success');
        }
      }
    } finally {
      if (isPortable) setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] animate-in fade-in zoom-in duration-200 overflow-hidden flex flex-col">
        <form onSubmit={handleSubmit} className="flex max-h-[calc(100dvh-1rem)] flex-col flex-1 min-h-0">
          <div className="flex flex-shrink-0 justify-between items-center p-4 sm:p-6 border-b border-slate-100">
            <h3 className="text-base sm:text-lg font-bold text-slate-900">{uiText(language, 'Edit Booking', 'แก้ไขรายการจอง', "予約を編集", "編輯預約", "编辑预订")}</h3>
            <button type="button" onClick={onClose} aria-label={t.close} className="text-slate-400 hover:text-slate-600 transition-colors p-1">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.room}</label>
                <select
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                >
                  {sortedRooms.map(room => (
                    <option key={room.id} value={room.id}>{room.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.organizerName}</label>
                <input
                  required
                  type="text"
                  value={organizer}
                  onChange={(e) => setOrganizer(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">{uiText(language, 'Booker Email', 'อีเมลผู้จอง', "予約者のメールアドレス", "預約人電子郵件", "预订人邮箱")}</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                placeholder="@yageo.com"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.bookingTitle}</label>
                <input
                  required
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.employeeId}</label>
                <input
                  required
                  type="text"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.department}</label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                >
                  <option value="">{t.selectDeptOption}</option>
                  {getDepartmentSelectOptions(DEPARTMENTS).map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.deskNumber}</label>
                <input
                  type="text"
                  value={deskNumber}
                  onChange={(e) => setDeskNumber(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t.dateTimeCol}</label>
                <input
                  required
                  type="date"
                  lang={language === 'en' || language === 'th' ? 'en-US' : localeOf(language)}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                />
                {date && (
                  <p className="mt-1 text-[11px] font-bold text-slate-500">{formatDateInputDisplay(date, language)}</p>
                )}
              </div>
              <div>
                <label htmlFor={isPortable ? 'admin-booking-start-time' : undefined} className="block text-sm font-semibold text-slate-700 mb-1">{uiText(language, 'Start Time', 'เวลาเริ่ม', "開始時刻", "開始時間", "开始时间")}</label>
                {isPortable ? <input
                  id="admin-booking-start-time"
                  type="time"
                  step={60}
                  required
                  value={startMinute}
                  onChange={e => setStartMinute(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                /> : <select
                  value={startHour}
                  onChange={(e) => {
                    const h = Number(e.target.value);
                    setStartHour(h);
                    setEndHour(prev => prev <= h ? Math.min(h + 1, BOOKING_END_HOUR) : prev);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                >
                  {Array.from({ length: BOOKING_END_HOUR - BOOKING_START_HOUR }, (_, i) => i + BOOKING_START_HOUR).map(hour => (
                    <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
                  ))}
                </select>}
              </div>
              <div>
                <label htmlFor={isPortable ? 'admin-booking-end-time' : undefined} className="block text-sm font-semibold text-slate-700 mb-1">{uiText(language, 'End Time', 'เวลาสิ้นสุด', "終了時刻", "結束時間", "结束时间")}</label>
                {isPortable ? <input
                  id="admin-booking-end-time"
                  type="time"
                  step={60}
                  required
                  value={endMinute}
                  onChange={e => setEndMinute(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                /> : <select
                  value={endHour}
                  onChange={(e) => setEndHour(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-semibold bg-white"
                >
                  {Array.from({ length: BOOKING_END_HOUR - BOOKING_START_HOUR }, (_, i) => i + BOOKING_START_HOUR + 1).map(hour => (
                    <option key={hour} value={hour} disabled={hour <= startHour}>{String(hour).padStart(2, '0')}:00</option>
                  ))}
                </select>}
              </div>
            </div>
            {isPortable && <p className="text-xs text-slate-500">{bangkokLabel}</p>}
          </div>

          <div className="flex flex-shrink-0 justify-end space-x-3 p-6 border-t border-slate-100 bg-slate-50">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 hover:text-slate-900 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={isPortable && isSaving}
              className="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow-md hover:shadow-lg transition-all active:scale-[0.98]"
            >
              {t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

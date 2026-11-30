import { TRANSLATIONS, uiText, type Language } from '../translations';

export function hasPortableBookingEndedEarly(status: string | undefined, actualEndTime?: Date) {
  return (status === 'CONFIRMED' || status === 'VERIFIED') && actualEndTime instanceof Date && Number.isFinite(+actualEndTime);
}

export function getPortableBookingEndedLabel(language: Language) {
  return uiText(language, 'Ended', 'สิ้นสุดแล้ว', '終了済み', '已結束', '已结束');
}

export function getPortableBookingStatusLabel(status: string | undefined, language: Language, actualEndTime?: Date) {
  if (hasPortableBookingEndedEarly(status, actualEndTime)) return getPortableBookingEndedLabel(language);
  const t = TRANSLATIONS[language];
  switch (status) {
    case 'CONFIRMED': return t.confirmed;
    case 'PENDING': return t.pendingApproval;
    case 'VERIFIED': return t.verified;
    case 'REJECTED': return t.rejected;
    case 'NO_SHOW':
    case 'MISSED_CHECK_IN':
      return uiText(language, 'No show', 'ไม่มาใช้งาน', '未利用', '未到場', '未到场');
    default:
      return uiText(language, 'Status unavailable', 'ไม่ทราบสถานะ', 'ステータス不明', '無法取得狀態', '无法获取状态');
  }
}

export function getPortableBookingConfirmation(
  bookings: { status?: string; verificationEmailStatus?: string }[],
  language: Language,
) {
  const t = TRANSLATIONS[language];
  const count = bookings.length;
  const confirmed = count > 0 && bookings.every(booking => booking.status === 'CONFIRMED');
  const title = confirmed
    ? uiText(language, 'Booking confirmed', 'ยืนยันการจองแล้ว', '予約が確定しました', '預約已確認', '预订已确认')
    : uiText(language, 'Booking saved', 'บันทึกการจองแล้ว', '予約を保存しました', '預約已儲存', '预订已保存');
  const status = [...new Set(bookings.map(booking => getPortableBookingStatusLabel(booking.status, language)))].join(' / ');
  const message = confirmed
    ? count === 1 ? t.bookingConfirmedOk : uiText(language, `All ${count} time ranges are confirmed.`, `ยืนยันการจองทั้ง ${count} ช่วงเวลาแล้ว`, `${count}件の時間枠の予約が確定しました。`, `已確認全部 ${count} 個時段。`, `已确认全部 ${count} 个时段。`)
    : status ? `${t.bookingStatus} · ${status}` : title;
  const queued = bookings.filter(booking => booking.verificationEmailStatus === 'queued').length;
  const reminder = queued === 0 ? '' : count === 1
    ? uiText(language, 'A reminder email is queued.', 'ตั้งคิวส่งอีเมลเตือนแล้ว', 'リマインダーメールの送信が予約されています。', '提醒郵件已排入寄送佇列。', '提醒邮件已加入发送队列。')
    : uiText(language, `Reminder emails queued for ${queued} time ranges.`, `ตั้งคิวส่งอีเมลเตือนสำหรับ ${queued} ช่วงเวลาแล้ว`, `${queued}件の時間枠についてリマインダーメールの送信が予約されています。`, `已將 ${queued} 個時段的提醒郵件排入寄送佇列。`, `已将 ${queued} 个时段的提醒邮件加入发送队列。`);

  return { title, message: [message, reminder].filter(Boolean).join(' ') };
}

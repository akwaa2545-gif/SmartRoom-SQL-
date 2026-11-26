import React, { useEffect, useState } from 'react';
import { localeOf, type Language, uiText } from '../translations';
import { CalendarDays, CheckCircle2, Clock3, MapPin, XCircle } from 'lucide-react';
import { cancelPortableBooking, getPortableCancellationContext } from '../utils/portableMailApi';

type BookingSummary = {
  id: string;
  roomId: string;
  roomName?: string;
  title: string;
  status: string;
  startTime: Date;
  endTime: Date;
};

type CancelPageState = 'loading' | 'ready' | 'submitting' | 'success' | 'error';

interface CancelBookingPageProps {
  bookingId: string;
  token: string;
  language: Language;
}

const formatDate = (value: Date, language: Language) => value.toLocaleDateString(
  language === 'en' ? 'en-GB' : localeOf(language),
  { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' },
);

const formatTime = (value: Date, language: Language) => value.toLocaleTimeString(
  language === 'en' ? 'en-GB' : localeOf(language),
  { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' },
);

const CancelBookingPage: React.FC<CancelBookingPageProps> = ({ bookingId, token, language }) => {
  const [state, setState] = useState<CancelPageState>('loading');
  const [booking, setBooking] = useState<BookingSummary | null>(null);
  const [action, setAction] = useState<'cancelled' | 'ended-early' | null>(null);
  const [notificationStatus, setNotificationStatus] = useState<'sent' | 'failed' | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let disposed = false;
    if (!bookingId) {
      setState('error');
      setMessage(uiText(language, 'This link is missing its booking ID.', 'ไม่พบรหัสการจองในลิงก์นี้', 'このリンクに予約IDがありません。', '此連結缺少預約識別碼。', '此链接缺少预订编号。'));
      return () => { disposed = true; };
    }

    if (!token) {
      setState('error');
      setMessage(uiText(language, 'This cancellation link is invalid or has expired.', 'ลิงก์ยกเลิกนี้ไม่ถูกต้องหรือหมดอายุแล้ว', 'このキャンセルリンクは無効か、有効期限が切れています。', '此取消連結無效或已過期。', '此取消链接无效或已过期。'));
      return () => { disposed = true; };
    }

    void getPortableCancellationContext(bookingId, token).then(async (found) => {
      if (disposed) return;
      setBooking({
        id: found.id,
        roomId: found.roomId,
        roomName: found.roomName,
        title: found.title,
        status: found.status,
        startTime: new Date(found.startTime),
        endTime: new Date(found.endTime),
      });
      if (['REJECTED', 'NO_SHOW'].includes(found.status) || new Date(found.endTime).getTime() <= Date.now()) {
        setState('error');
        setMessage(uiText(language, 'This booking is already cancelled or has ended.', 'การจองนี้ยกเลิกหรือสิ้นสุดแล้ว', 'この予約はキャンセル済み、または終了しています。', '此預約已取消或已結束。', '此预订已取消或已结束。'));
        return;
      }

      setState('submitting');
      try {
        const result = await cancelPortableBooking(found.id, token);
        if (disposed) return;
        setAction(result.action);
        setNotificationStatus(result.notificationStatus);
        setBooking((previous) => previous
          ? result.action === 'cancelled'
            ? { ...previous, status: 'REJECTED' }
            : { ...previous, endTime: new Date(result.endTime) }
          : previous);
        setState('success');
      } catch (cause) {
        if (disposed) return;
        setState('error');
        setMessage(cause instanceof Error ? cause.message : uiText(language, 'Cancellation failed. Please try again.', 'ยกเลิกการจองไม่สำเร็จ กรุณาลองอีกครั้ง', 'キャンセルできませんでした。もう一度お試しください。', '取消失敗，請再試一次。', '取消失败，请重试。'));
      }
    }).catch((cause: unknown) => {
      if (disposed) return;
      setState('error');
      setMessage(cause instanceof Error ? cause.message : (uiText(language, 'Could not load this booking.', 'โหลดข้อมูลการจองไม่สำเร็จ', '予約情報を読み込めませんでした。', '無法載入此預約。', '无法加载此预订。')));
    });

    return () => { disposed = true; };
  }, [bookingId, language, token]);

  const canCancel = booking &&
    !['REJECTED', 'NO_SHOW'].includes(booking.status) &&
    booking.endTime.getTime() > Date.now();
  const isEarlyRelease = booking ? Date.now() > booking.startTime.getTime() : false;

  const submitCancellation = async () => {
    if (!booking || !canCancel) return;
    setState('submitting');
    setMessage('');
    try {
      const result = await cancelPortableBooking(booking.id, token);
      setAction(result.action);
      setNotificationStatus(result.notificationStatus);
      setBooking((previous) => previous
        ? result.action === 'cancelled'
          ? { ...previous, status: 'REJECTED' }
          : { ...previous, endTime: new Date(result.endTime) }
        : previous);
      setState('success');
    } catch (cause) {
      setState('ready');
      setMessage(cause instanceof Error ? cause.message : (uiText(language, 'Cancellation failed. Please try again.', 'ยกเลิกการจองไม่สำเร็จ กรุณาลองอีกครั้ง', 'キャンセルできませんでした。もう一度お試しください。', '取消失敗，請再試一次。', '取消失败，请重试。')));
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center gap-3 border-b-4 border-[#e5673e] px-6 py-5">
          <img src="/favicon.png" alt="TOKIN Smart Room" className="h-9 w-9" />
          <div>
            <div className="font-extrabold tracking-tight text-[#e5673e]">TOKIN</div>
            <div className="text-xs text-slate-500">Smart Room</div>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          {state === 'loading' && (
            <div role="status" className="py-10 text-center text-sm font-semibold text-slate-500">
              {uiText(language, 'Loading booking details…', 'กำลังโหลดข้อมูลการจอง…', '予約の詳細を読み込み中…', '正在載入預約詳情…', '正在加载预订详情…')}
            </div>
          )}

          {state === 'error' && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-800">
              <XCircle className="mb-3 h-7 w-7" />
              <h1 className="text-lg font-extrabold">{uiText(language, 'Unable to open this booking', 'ไม่สามารถเปิดการจองนี้ได้', 'この予約を開けません', '無法開啟此預約', '无法打开此预订')}</h1>
              <p className="mt-2 text-sm leading-6">{message}</p>
            </div>
          )}

          {booking && (state === 'submitting' || state === 'success') && (
            <>
              {state === 'submitting' ? (
                <div role="status" className="rounded-xl border border-orange-200 bg-orange-50 p-5 text-slate-800">
                  <Clock3 className="mb-3 h-8 w-8 animate-pulse text-[#e5673e]" />
                  <h1 className="text-xl font-extrabold">{uiText(language, 'Cancelling your booking…', 'กำลังยกเลิกการจอง', '予約をキャンセル中…', '正在取消預約…', '正在取消预订…')}</h1>
                  <p className="mt-2 text-sm leading-6">{uiText(language, 'Please wait while we update the room schedule.', 'กรุณารอสักครู่', '会議室の予定を更新しています。しばらくお待ちください。', '正在更新會議室時程，請稍候。', '正在更新会议室日程，请稍候。')}</p>
                </div>
              ) : state === 'success' ? (
                <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
                  <CheckCircle2 className="mb-3 h-8 w-8 text-emerald-600" />
                  <h1 className="text-xl font-extrabold">
                    {action === 'ended-early'
                      ? (uiText(language, 'Remaining room time released', 'คืนเวลาห้องที่เหลือแล้ว', '会議室の残り時間を解放しました', '已釋出會議室剩餘時段', '已释放会议室剩余时段'))
                      : (uiText(language, 'Booking cancelled', 'ยกเลิกการจองแล้ว', '予約をキャンセルしました', '已取消預約', '已取消预订'))}
                  </h1>
                  <p className="mt-2 text-sm leading-6">
                    {notificationStatus === 'sent'
                      ? (uiText(language, 'An email and Microsoft Teams notice were sent to the booking owner.', 'ส่งการแจ้งเตือนทางอีเมลและ Microsoft Teams ไปยังผู้จองแล้ว', '予約者にメールと Microsoft Teams で通知しました。', '已透過電子郵件和 Microsoft Teams 通知預約人。', '已通过电子邮件和 Microsoft Teams 通知预订人。'))
                      : (uiText(language, 'The booking changed, but its email and Teams notice could not be sent. Please contact an administrator.', 'ยกเลิกการจองแล้ว แต่ส่งการแจ้งเตือนทางอีเมลและ Teams ไม่สำเร็จ กรุณาติดต่อผู้ดูแลระบบ', '予約は変更されましたが、メールと Teams の通知を送信できませんでした。管理者にお問い合わせください。', '預約已變更，但無法傳送電子郵件和 Teams 通知。請聯絡管理員。', '预订已更改，但无法发送电子邮件和 Teams 通知。请联系管理员。'))}
                  </p>
                </div>
              ) : (
                <>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#e5673e]">
                    {uiText(language, 'Manage booking', 'จัดการการจอง', '予約の管理', '管理預約', '管理预订')}
                  </div>
                  <h1 className="mt-2 text-2xl font-extrabold tracking-tight">
                    {isEarlyRelease
                      ? (uiText(language, 'End this booking early?', 'คืนเวลาห้องที่เหลือ?', 'この予約を早めに終了しますか？', '要提前結束此預約嗎？', '要提前结束此预订吗？'))
                      : (uiText(language, 'Cancel this booking?', 'ยกเลิกการจองนี้?', 'この予約をキャンセルしますか？', '要取消此預約嗎？', '要取消此预订吗？'))}
                  </h1>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {isEarlyRelease
                      ? (uiText(language, 'The booking will end now, and its unused time will become available to others.', 'เวลาการจองจะสิ้นสุดตอนนี้ และช่วงเวลาที่เหลือจะเปิดให้ผู้อื่นจอง', '予約は今すぐ終了し、残り時間は他の利用者が予約できるようになります。', '預約將立即結束，其他人可預約剩餘時段。', '预订将立即结束，其他人可预订剩余时段。'))
                      : (uiText(language, 'The entire reservation will be cancelled and its room time released.', 'การจองทั้งหมดจะถูกยกเลิกและคืนเวลาห้องให้ผู้อื่นจอง', '予約全体をキャンセルし、会議室の時間枠を解放します。', '將取消整筆預約並釋出會議室時段。', '将取消整笔预订并释放会议室时段。'))}
                  </p>

                  <div className="mt-6 space-y-3 rounded-xl border border-orange-200 bg-orange-50/70 p-4">
                    <div className="font-bold text-slate-900">{booking.title || (uiText(language, 'Room booking', 'การจองห้องประชุม', '会議室の予約', '會議室預約', '会议室预订'))}</div>
                    <div className="flex items-center gap-2 text-sm text-slate-700"><MapPin className="h-4 w-4 text-[#e5673e]" />{booking.roomName || booking.roomId}</div>
                    <div className="flex items-center gap-2 text-sm text-slate-700"><CalendarDays className="h-4 w-4 text-[#e5673e]" />{formatDate(booking.startTime, language)}</div>
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-800"><Clock3 className="h-4 w-4 text-[#e5673e]" />{formatTime(booking.startTime, language)} – {formatTime(booking.endTime, language)}</div>
                  </div>

                  {message && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm font-medium text-rose-700">{message}</p>}

                  <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <a href="/" className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50">
                      {uiText(language, 'Back to Smart Room', 'กลับไปที่ Smart Room', 'Smart Room に戻る', '返回 Smart Room', '返回 Smart Room')}
                    </a>
                    {canCancel ? (
                      <button
                        type="button"
                        disabled={state === 'submitting'}
                        onClick={() => void submitCancellation()}
                        className="inline-flex items-center justify-center rounded-xl bg-rose-600 px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60"
                      >
                        {state === 'submitting'
                          ? (uiText(language, 'Processing…', 'กำลังบันทึก…', '処理中…', '處理中…', '处理中…'))
                          : isEarlyRelease
                            ? (uiText(language, 'Confirm and release remaining time', 'ยืนยันคืนเวลาที่เหลือ', '確認して残り時間を解放する', '確認釋出剩餘時段', '确认释放剩余时段'))
                            : (uiText(language, 'Confirm cancellation', 'ยืนยันยกเลิกการจอง', 'キャンセルを確定', '確認取消', '确认取消'))}
                      </button>
                    ) : (
                      <div className="rounded-xl bg-slate-100 px-5 py-3 text-center text-sm font-bold text-slate-500">
                        {uiText(language, 'This booking is already cancelled or has ended.', 'การจองนี้ยกเลิกหรือสิ้นสุดแล้ว', 'この予約はキャンセル済み、または終了しています。', '此預約已取消或已結束。', '此预订已取消或已结束。')}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          <div className="mt-7 border-t border-slate-100 pt-4 text-center text-xs text-slate-400">
            TOKIN Smart Room · {uiText(language, 'Booking management', 'การแจ้งเตือนอัตโนมัติ', '予約管理', '預約管理', '预订管理')}
          </div>
        </div>
      </div>
    </main>
  );
};

export default CancelBookingPage;

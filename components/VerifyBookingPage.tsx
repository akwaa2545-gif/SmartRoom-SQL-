import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatDate, localeOf, type Language, uiText } from '../translations';
import { httpsCallable } from 'firebase/functions';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db, functions } from '../firebase';
import { getPortableVerificationContext, isPortableMailApiEnabled, verifyPortableBookingToken } from '../utils/portableMailApi';

interface VerifyBookingPageProps {
  language: Language;
}

type VerificationState =
  | { status: 'loading' }
  | { status: 'ready'; booking: VerificationBooking }
  | { status: 'submitting'; booking: VerificationBooking }
  | { status: 'success'; title?: string; alreadyVerified?: boolean }
  | { status: 'error'; message: string };

interface VerificationBooking {
  title?: string;
  startTime: Date;
  endTime: Date;
  windowStart: Date;
  windowEnd: Date;
  emailScheduledAt?: Date;
}

const parseDate = (value: any): Date | null => {
  if (!value) return null;
  const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const VerifyBookingPage: React.FC<VerifyBookingPageProps> = ({ language }) => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const bookingId = params.get('bookingId') || '';
  const token = params.get('token') || '';
  const [state, setState] = useState<VerificationState>({ status: 'loading' });
  const [now, setNow] = useState(() => new Date());
  const expiredArchiveRequestedRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const formatLocal = (date: Date) => {
    const time = date.toLocaleTimeString(localeOf(language), {
      hour: language === 'en' ? 'numeric' : '2-digit',
      minute: '2-digit',
      hourCycle: language === 'en' ? 'h12' : 'h23',
    });
    return `${formatDate(date, language)} ${time}`;
  };

  const verifyBooking = async (booking: VerificationBooking) => {
    setState({ status: 'submitting', booking });
    try {
      const data = isPortableMailApiEnabled()
        ? await verifyPortableBookingToken(bookingId, token)
        : (await httpsCallable(functions, 'verifyBookingToken')({ bookingId, token })).data as { title?: string; alreadyVerified?: boolean };
      setState({
        status: 'success',
        title: data.title,
        alreadyVerified: data.alreadyVerified,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isExpired = message.includes('deadline-exceeded') || message.toLowerCase().includes('expired');
      const isTooEarly = message.includes('failed-precondition') || message.toLowerCase().includes('not available yet');

      setState({
        status: 'error',
        message: isExpired
          ? uiText(language,
            'The check-in window has expired. This booking has been released.',
            'เลยช่วงเวลา Check-in แล้ว ระบบได้ปล่อยเวลาจองนี้กลับสู่สถานะว่าง',
            'チェックイン可能時間を過ぎたため、この予約は解放されました。',
            '已超過報到時段，此預約時段已釋出。',
            '已超过签到时段，此预订时段已释放。',
          )
          : isTooEarly
            ? uiText(language,
              'Check-in is not available yet. Please return during the allowed check-in window.',
              'ยังไม่ถึงช่วงเวลา Check-in กรุณากลับมายืนยันภายในช่วงเวลาที่กำหนด',
              'まだチェックインできません。受付時間内にもう一度お試しください。',
              '尚未開放報到，請於指定時段返回辦理。',
              '尚未开放签到，请在指定时段返回办理。',
            )
            : uiText(language,
            message || 'Booking verification failed. Check the link or request a new email.',
            'ไม่สามารถยืนยันการจองได้ กรุณาตรวจสอบลิงก์หรือขออีเมลใหม่',
            '予約を確認できませんでした。リンクを確認するか、新しいメールをリクエストしてください。',
            '無法驗證預約。請檢查連結或要求重新傳送電子郵件。',
            '无法验证预订。请检查链接或申请重新发送邮件。',
          ),
      });
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadBooking = async () => {
      if (!bookingId || !token) {
        setState({
          status: 'error',
          message: uiText(language, 'The verification link is missing required data.', 'ลิงก์ยืนยันไม่สมบูรณ์', '確認リンクに必要な情報がありません。', '驗證連結缺少必要資料。', '验证链接缺少必要信息。'),
        });
        return;
      }

      try {
        if (isPortableMailApiEnabled()) {
          const data = await getPortableVerificationContext(bookingId, token);
          if (cancelled) return;

          const startTime = parseDate(data.startTime);
          const endTime = parseDate(data.endTime);
          const actualStartTime = parseDate(data.actualStartTime);
          const windowStart = parseDate(data.verificationWindowOpenedAt) || (startTime ? new Date(startTime.getTime() - 15 * 60 * 1000) : null);
          const windowEnd = parseDate(data.verificationWindowClosedAt) || (startTime ? new Date(startTime.getTime() + 15 * 60 * 1000) : null);

          if (!startTime || !endTime) {
            setState({
              status: 'error',
              message: uiText(language, 'The booking time data is invalid.', 'ข้อมูลเวลาจองไม่ถูกต้อง', '予約時刻のデータが無効です。', '預約時間資料無效。', '预订时间数据无效。'),
            });
            return;
          }

          if (data.status === 'VERIFIED' || actualStartTime) {
            setState({ status: 'success', title: data.title, alreadyVerified: true });
            return;
          }

          if (data.status === 'REJECTED' || data.status === 'NO_SHOW' || data.status === 'MISSED_CHECK_IN') {
            setState({
              status: 'error',
              message: uiText(language, 'This booking can no longer be verified.', 'รายการจองนี้ไม่สามารถยืนยันได้แล้ว', 'この予約はもう確認できません。', '此預約已無法驗證。', '此预订已无法验证。'),
            });
            return;
          }

          setState({
            status: 'ready',
            booking: {
              title: data.title,
              startTime,
              endTime,
              windowStart: windowStart || new Date(startTime.getTime() - 15 * 60 * 1000),
              windowEnd: windowEnd || new Date(startTime.getTime() + 15 * 60 * 1000),
              emailScheduledAt: windowStart || undefined,
            },
          });
          return;
        }

        const snap = await getDoc(doc(db, 'bookings', bookingId));
        if (cancelled) return;

        if (!snap.exists()) {
          setState({
            status: 'error',
            message: uiText(language, 'This booking was not found or has already been released.', 'ไม่พบรายการจองนี้ หรือรายการนี้ถูกปล่อยกลับเป็นเวลาว่างแล้ว', '予約が見つからないか、すでに解放されています。', '找不到此預約，或其時段已釋出。', '找不到此预订，或其时段已释放。'),
          });
          return;
        }

        const data = snap.data();
        const startTime = parseDate(data.startTime);
        const endTime = parseDate(data.endTime);
        const actualStartTime = parseDate(data.actualStartTime);
        const windowStart = parseDate(data.verificationWindowOpenedAt) || (startTime ? new Date(startTime.getTime() - 15 * 60 * 1000) : null);
        const windowEnd = parseDate(data.verificationWindowClosedAt) || (startTime ? new Date(startTime.getTime() + 15 * 60 * 1000) : null);
        const emailScheduledAt = parseDate(data.verificationEmailScheduledAt) || windowStart;

        if (!startTime || !endTime) {
          setState({
            status: 'error',
            message: uiText(language, 'The booking time data is invalid.', 'ข้อมูลเวลาจองไม่ถูกต้อง', '予約時刻のデータが無効です。', '預約時間資料無效。', '预订时间数据无效。'),
          });
          return;
        }

        if (data.status === 'VERIFIED' || actualStartTime) {
          setState({
            status: 'success',
            title: data.title,
            alreadyVerified: true,
          });
          return;
        }

        if (data.status === 'REJECTED' || data.status === 'NO_SHOW' || data.status === 'MISSED_CHECK_IN') {
          setState({
            status: 'error',
            message: uiText(language, 'This booking can no longer be verified.', 'รายการจองนี้ไม่สามารถยืนยันได้แล้ว', 'この予約はもう確認できません。', '此預約已無法驗證。', '此预订已无法验证。'),
          });
          return;
        }

        setState({
          status: 'ready',
          booking: {
            title: data.title,
            startTime,
            endTime,
            windowStart: windowStart || new Date(startTime.getTime() - 15 * 60 * 1000),
            windowEnd: windowEnd || new Date(startTime.getTime() + 15 * 60 * 1000),
            emailScheduledAt: emailScheduledAt || undefined,
          },
        });
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({
          status: 'error',
          message: uiText(language,
            message || 'Booking verification failed. Check the link or request a new email.',
            'ไม่สามารถยืนยันการจองได้ กรุณาตรวจสอบลิงก์หรือขออีเมลใหม่',
            '予約を確認できませんでした。リンクを確認するか、新しいメールをリクエストしてください。',
            '無法驗證預約。請檢查連結或要求重新傳送電子郵件。',
            '无法验证预订。请检查链接或申请重新发送邮件。',
          ),
        });
      }
    };

    loadBooking();
    return () => {
      cancelled = true;
    };
  }, [bookingId, language, token]);

  useEffect(() => {
    if (state.status !== 'ready') return;
    if (expiredArchiveRequestedRef.current) return;
    if (now.getTime() <= state.booking.windowEnd.getTime()) return;

    expiredArchiveRequestedRef.current = true;
    void verifyBooking(state.booking);
  }, [now, state]);

  const goHome = () => {
    window.history.replaceState({}, '', '/');
    window.location.assign('/');
  };

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {state.status === 'loading' && (
          <div className="flex flex-col items-center text-center">
            <Loader2 className="h-10 w-10 animate-spin text-brand-500" />
            <h1 className="mt-4 text-xl font-bold text-slate-900">
              {uiText(language, 'Checking booking', 'กำลังตรวจสอบรายการจอง', '予約を確認中', '正在檢查預約', '正在检查预订')}
            </h1>
          </div>
        )}

        {(state.status === 'ready' || state.status === 'submitting') && (() => {
          const booking = state.booking;
          const canVerify = now >= booking.windowStart && now <= booking.windowEnd;
          const isTooEarly = now < booking.windowStart;
          return (
            <div className="flex flex-col items-center text-center">
              <CheckCircle2 className={`h-12 w-12 ${canVerify ? 'text-emerald-500' : 'text-slate-300'}`} />
              <h1 className="mt-4 text-xl font-bold text-slate-900">
                {uiText(language, 'Verify Email / Check in', 'Verify Email / Check-in', 'メール確認・チェックイン', '驗證電子郵件／報到', '验证电子邮件／签到')}
              </h1>
              {booking.title && (
                <p className="mt-2 text-sm font-semibold text-slate-600">{booking.title}</p>
              )}
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-left text-xs font-semibold text-slate-600">
                {booking.emailScheduledAt && (
                  <div>{uiText(language, 'Verification email is scheduled for', 'อีเมลยืนยันจะถูกส่งเวลา', '確認メールの送信予定', '驗證電子郵件預定傳送時間', '验证邮件预计发送时间')}: {formatLocal(booking.emailScheduledAt)}</div>
                )}
                <div>{uiText(language, 'Booking starts', 'เวลาเริ่มจอง', '予約開始時刻', '預約開始時間', '预订开始时间')}: {formatLocal(booking.startTime)}</div>
                <div>{uiText(language, 'Check-in window', 'ช่วงเวลา Check-in', 'チェックイン可能時間', '可報到時段', '可签到时段')}: {formatLocal(booking.windowStart)} - {formatLocal(booking.windowEnd)}</div>
              </div>
              <p className="mt-3 text-sm text-slate-500">
                {canVerify
                  ? (uiText(language, 'You can verify and check in now.', 'ขณะนี้สามารถยืนยันและ Check-in ได้', '確認とチェックインができます。', '現在可以驗證並報到。', '现在可以验证并签到。'))
                  : isTooEarly
                    ? (uiText(language, 'Check-in is not available yet. The button will enable during the allowed window.', 'ยังไม่ถึงช่วงเวลา Check-in ปุ่มจะใช้งานได้เมื่อถึงเวลาที่กำหนด', 'まだチェックインできません。受付時間になるとボタンを押せるようになります。', '尚未開放報到，按鈕將於開放時段啟用。', '尚未开放签到，按钮将在开放时段启用。'))
                    : (uiText(language, 'The check-in window has expired.', 'เลยช่วงเวลา Check-in แล้ว', 'チェックイン可能時間を過ぎました。', '已超過報到時段。', '已超过签到时段。'))}
              </p>
              <button
                type="button"
                disabled={!canVerify || state.status === 'submitting'}
                onClick={() => verifyBooking(booking)}
                className="mt-5 w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
              >
                {state.status === 'submitting'
                  ? (uiText(language, 'Verifying...', 'กำลังยืนยัน...', '確認中…', '驗證中…', '验证中…'))
                  : (uiText(language, 'Verify Email / Check in', 'Verify Email / Check-in', 'メール確認・チェックイン', '驗證電子郵件／報到', '验证电子邮件／签到'))}
              </button>
            </div>
          );
        })()}

        {state.status === 'success' && (
          <div className="flex flex-col items-center text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-500" />
            <h1 className="mt-4 text-xl font-bold text-slate-900">
              {state.alreadyVerified
                ? (uiText(language, 'You already verified this booking', 'ยืนยันการจองนี้แล้ว', 'この予約は確認済みです', '此預約已驗證', '此预订已验证'))
                : (uiText(language, 'Booking verified', 'ยืนยันการจองสำเร็จ', '予約を確認しました', '預約已驗證', '预订已验证'))}
            </h1>
            {state.title && (
              <p className="mt-2 text-sm font-semibold text-slate-600">{state.title}</p>
            )}
            <p className="mt-3 text-sm text-slate-500">
              {uiText(language, 'The room check-in time has been recorded.', 'ระบบได้บันทึกเวลาเข้าใช้งานห้องเรียบร้อยแล้ว', '会議室へのチェックイン時刻を記録しました。', '已記錄會議室報到時間。', '已记录会议室签到时间。')}
            </p>
          </div>
        )}

        {state.status === 'error' && (
          <div className="flex flex-col items-center text-center">
            <AlertCircle className="h-12 w-12 text-rose-500" />
            <h1 className="mt-4 text-xl font-bold text-slate-900">
              {uiText(language, 'Verification failed', 'ยืนยันไม่สำเร็จ', '確認できませんでした', '驗證失敗', '验证失败')}
            </h1>
            <p className="mt-3 text-sm text-slate-500">{state.message}</p>
          </div>
        )}

        <button
          type="button"
          onClick={goHome}
          className="mt-6 w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
        >
          {uiText(language, 'Back to TOKIN Smart Room', 'กลับหน้าแรก', 'TOKIN Smart Room に戻る', '返回 TOKIN Smart Room', '返回 TOKIN Smart Room')}
        </button>
      </section>
    </main>
  );
};

export default VerifyBookingPage;

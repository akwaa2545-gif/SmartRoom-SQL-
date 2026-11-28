import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import { formatDate, formatTimeRange, uiText, type Language } from '../translations';
import type { Booking } from '../types';
import { getPortableBookingActionFailure, type PortableBookingAction } from '../utils/portableBookingActions';
import { cancelPortableBooking } from '../utils/portableMailApi';

export type BookingOwnerActionResult = Awaited<ReturnType<typeof cancelPortableBooking>>;

interface Props {
  booking: Booking;
  action: PortableBookingAction;
  language: Language;
  onClose: () => void;
  onRefresh: () => void;
  onSuccess: (result: BookingOwnerActionResult) => void;
}

type State = 'ready' | 'submitting' | ReturnType<typeof getPortableBookingActionFailure>;

export default function BookingOwnerActionDialog({ booking, action, language, onClose, onRefresh, onSuccess }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const summaryId = useId();
  const [state, setState] = useState<State>('ready');
  const inFlight = useRef(false);
  const requestId = useRef<string | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    dialog.showModal();
    dismissRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      queueMicrotask(() => {
        if (document.activeElement === document.body) {
          document.querySelector<HTMLElement>('[data-booking-focus-fallback]')?.focus({ preventScroll: true });
        }
      });
    };
  }, []);

  useLayoutEffect(() => {
    if (state === 'stale' || state === 'forbidden' || state === 'failed' || state === 'retry') {
      dismissRef.current?.focus();
    }
  }, [state]);

  const submit = async () => {
    const bookingVersion = booking.bookingVersion;
    if (inFlight.current || !bookingVersion || (state !== 'ready' && state !== 'retry')) return;
    requestId.current ??= crypto.randomUUID();
    inFlight.current = true;
    setState('submitting');

    let result: BookingOwnerActionResult;
    try {
      result = await cancelPortableBooking(
        { bookingId: booking.id, action, bookingVersion, requestId: requestId.current },
        AbortSignal.timeout(25_000),
      );
    } catch (error) {
      const failure = getPortableBookingActionFailure(error);
      inFlight.current = false;
      setState(failure);
      if (failure === 'stale' || failure === 'forbidden') onRefresh();
      return;
    }
    onSuccess(result);
  };

  const isEarly = action === 'end-early';
  const submitting = state === 'submitting';
  const canSubmit = state === 'ready' || state === 'retry' || submitting;
  const title = isEarly
    ? uiText(language, 'End this booking early?', 'ต้องการคืนเวลาจองที่เหลือหรือไม่', '予約を早めに終了しますか？', '確定提前結束此預約嗎？', '确定提前结束此预订吗？')
    : uiText(language, 'Cancel this booking?', 'ต้องการยกเลิกการจองนี้หรือไม่', 'この予約をキャンセルしますか？', '確定取消此預約嗎？', '确定取消此预订吗？');
  const confirmText = isEarly
    ? uiText(language, 'End early', 'คืนเวลาที่เหลือ', '早めに終了', '提前結束', '提前结束')
    : uiText(language, 'Cancel booking', 'ยกเลิกการจอง', '予約をキャンセル', '取消預約', '取消预订');
  const message = state === 'stale'
    ? uiText(language, 'This booking has changed. Close this dialog and check the updated schedule before confirming again.', 'การจองนี้เปลี่ยนแปลงแล้ว กรุณาปิดหน้าต่างนี้และตรวจสอบตารางล่าสุดก่อนยืนยันอีกครั้ง', '予約内容が変更されました。この画面を閉じ、最新の予定を確認してからもう一度確定してください。', '此預約已有變更。請關閉此視窗並查看更新後的時程，再重新確認。', '此预订已有变更。请关闭此窗口并查看更新后的日程，再重新确认。')
    : state === 'forbidden'
      ? uiText(language, 'Your current session cannot manage this booking. Open Smart Room in the browser you used to book it.', 'เซสชันนี้ไม่สามารถจัดการการจองนี้ได้ กรุณาเปิด Smart Room ในเบราว์เซอร์ที่ใช้จอง', '現在のセッションではこの予約を操作できません。予約に使用したブラウザーで Smart Room を開いてください。', '目前的工作階段無法管理此預約。請使用原先預約的瀏覽器開啟 Smart Room。', '当前会话无法管理此预订。请使用原先预订的浏览器打开 Smart Room。')
      : state === 'retry'
        ? uiText(language, 'The update could not be confirmed. Try again to check the result.', 'ยังยืนยันผลการอัปเดตไม่ได้ กรุณาลองอีกครั้งเพื่อตรวจสอบผล', '変更結果を確認できませんでした。もう一度試して結果を確認してください。', '無法確認更新結果。請再試一次以確認結果。', '无法确认更新结果。请重试以确认结果。')
        : state === 'failed'
          ? uiText(language, 'The booking could not be changed.', 'ไม่สามารถเปลี่ยนแปลงการจองได้', '予約を変更できませんでした。', '無法變更預約。', '无法更改预订。')
          : null;
  const working = uiText(language, 'Updating booking…', 'กำลังอัปเดตการจอง…', '予約を更新しています…', '正在更新預約…', '正在更新预订…');

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      aria-describedby={summaryId}
      onCancel={event => {
        event.preventDefault();
        if (!inFlight.current) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_1.5rem)] w-[calc(100%_-_1.5rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-2xl backdrop:bg-slate-900/60 backdrop:backdrop-blur-sm sm:p-6"
    >
      <div className="flex items-start gap-4">
        <div className="shrink-0 rounded-xl bg-red-50 p-3 text-red-600">
          <AlertCircle aria-hidden="true" className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1 pt-1">
          <h2 id={headingId} className="text-lg font-bold leading-snug text-slate-900">{title}</h2>
          <p id={summaryId} className="mt-2 break-words text-sm font-medium text-slate-600">
            {booking.title} · {formatDate(booking.startTime, language)} · {formatTimeRange(booking.startTime, booking.endTime, language)}
          </p>
        </div>
      </div>
      {message && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}
      {submitting && <p role="status" className="sr-only">{working}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button
          ref={dismissRef}
          type="button"
          disabled={submitting}
          onClick={() => { if (!inFlight.current) onClose(); }}
          className="min-h-10 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
        >
          {state === 'ready'
            ? uiText(language, 'Keep booking', 'เก็บการจองไว้', '予約を維持', '保留預約', '保留预订')
            : uiText(language, 'Close', 'ปิด', '閉じる', '關閉', '关闭')}
        </button>
        {canSubmit && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submit()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
          >
            {submitting && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {submitting ? working : state === 'retry' ? uiText(language, 'Try again', 'ลองอีกครั้ง', '再試行', '再試一次', '重试') : confirmText}
          </button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

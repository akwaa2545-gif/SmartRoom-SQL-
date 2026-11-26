import React, { useState } from 'react';
import { type Language, uiText } from '../translations';
import { Booking } from '../types';
import { Hash, X } from 'lucide-react';

interface CheckInValidationModalProps {
  booking: Booking;
  language: Language;
  onClose: () => void;
  onCheckIn: (bookingId: string) => Promise<void>;
}

const normalize = (value?: string) => (value || '').trim().toLowerCase();

const CheckInValidationModal: React.FC<CheckInValidationModalProps> = ({
  booking,
  language,
  onClose,
  onCheckIn
}) => {
  const [deskNumber, setDeskNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const enteredDeskNumber = normalize(deskNumber);
    if (!/^\d{4}$/.test(enteredDeskNumber)) {
      setError(uiText(language, 'Enter the assigned 4-digit Desk Number.', 'กรุณากรอกเบอร์โต๊ะ 4 หลัก', '指定された4桁の座席番号を入力してください。', '請輸入指定的 4 位數座位號碼。', '请输入指定的 4 位数座位号。'));
      return;
    }

    const deskMatches = enteredDeskNumber === normalize(booking.deskNumber);

    if (!deskMatches) {
      setError(uiText(language, 'The entered Desk Number does not match this booking. Check the assigned 4-digit Desk Number.', 'เบอร์โต๊ะไม่ตรงกับรายการจองนี้ กรุณาตรวจสอบเบอร์โต๊ะ 4 หลัก', '入力した座席番号がこの予約と一致しません。指定された4桁の座席番号を確認してください。', '輸入的座位號碼與此預約不符。請確認指定的 4 位數座位號碼。', '输入的座位号与此预订不符。请确认指定的 4 位数座位号。'));
      return;
    }

    setIsSubmitting(true);
    try {
      await onCheckIn(booking.id);
      onClose();
    } catch (err) {
      console.error(err);
      setError(uiText(language, 'Check-in failed. Please try again.', 'เช็คอินไม่สำเร็จ กรุณาลองอีกครั้ง', 'チェックインできませんでした。もう一度お試しください。', '報到失敗，請再試一次。', '签到失败，请重试。'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-md max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden flex flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-4 sm:p-5 flex-shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              {uiText(language, 'Verify Check-in', 'ยืนยันข้อมูลเพื่อ Check-in', 'チェックインの確認', '確認報到', '确认签到')}
            </h3>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              {uiText(language, 'Enter the assigned 4-digit Desk Number for this booking.', 'กรอกเบอร์โต๊ะ 4 หลักที่ตรงกับรายการจองนี้', 'この予約に登録された4桁の座席番号を入力してください。', '請輸入此預約指定的 4 位數座位號碼。', '请输入此预订指定的 4 位数座位号。')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 flex-shrink-0"
            aria-label={uiText(language, 'Close', 'ปิด', '閉じる', '關閉', '关闭')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-5 overflow-y-auto flex-1 min-h-0">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">
              {uiText(language, '4-digit Desk Number', 'เบอร์โต๊ะ 4 หลัก', '4桁の座席番号', '4 位數座位號碼', '4 位数座位号')}
            </label>
            <div className="relative">
              <Hash className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={deskNumber}
                onChange={(e) => setDeskNumber(e.target.value.replace(/\D/g, ''))}
                maxLength={4}
                inputMode="numeric"
                autoFocus
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm font-medium text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                placeholder={uiText(language, 'e.g. ####', 'เช่น ####', '例：####', '例如 ####', '例如 ####')}
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {uiText(language, 'Cancel', 'ยกเลิก', 'キャンセル', '取消', '取消')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-60"
            >
              {isSubmitting ? (uiText(language, 'Checking in...', 'กำลังเช็คอิน...', 'チェックイン中…', '報到中…', '签到中…')) : (uiText(language, 'Check in', 'Check-in', 'チェックイン', '報到', '签到'))}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CheckInValidationModal;

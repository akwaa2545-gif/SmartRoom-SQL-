import React from 'react';
import { uiText, type Language } from '../translations';

export default function CancelBookingPage({ language }: { language: Language }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <section className="mx-auto w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center gap-3 border-b-4 border-brand-500 px-6 py-5">
          <img src="/favicon.png" alt="" className="h-9 w-9" />
          <span className="font-extrabold text-brand-600">TOKIN Smart Room</span>
        </div>
        <div className="space-y-4 p-6 sm:p-8">
          <h1 className="text-xl font-bold">
            {uiText(language, 'This cancellation link has been retired', 'ลิงก์ยกเลิกนี้เลิกใช้งานแล้ว', 'このキャンセルリンクは廃止されました', '此取消連結已停用', '此取消链接已停用')}
          </h1>
          <p className="text-sm leading-6 text-slate-600">
            {uiText(language, 'Open Smart Room in the browser you used to book the room and manage it from your booking card.', 'เปิด Smart Room ในเบราว์เซอร์ที่ใช้จองห้อง แล้วจัดการจากการ์ดการจองของคุณ', '予約に使用したブラウザーで Smart Room を開き、予約カードから操作してください。', '請使用原先預約的瀏覽器開啟 Smart Room，並從預約卡片管理。', '请使用原先预订的浏览器打开 Smart Room，并从预订卡片管理。')}
          </p>
          <a href="/" rel="noreferrer" className="inline-flex rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">
            {uiText(language, 'Open Smart Room', 'เปิด Smart Room', 'Smart Room を開く', '開啟 Smart Room', '打开 Smart Room')}
          </a>
        </div>
      </section>
    </main>
  );
}

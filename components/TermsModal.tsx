import React from 'react';
import LanguageSelect from './LanguageSelect';
import { Room } from '../types';
import { TRANSLATIONS, type Language, uiText } from '../translations';
import { ShieldAlert, CheckCircle, XCircle, ArrowRight, UserCheck, ShieldCheck, Flame, Ban, RefreshCw, Eye } from 'lucide-react';

interface TermsModalProps {
  language: Language;
  isPortable: boolean;
  setLanguage: (lang: Language) => void;
  rooms: Room[];
  onAccept: () => void;
  onDecline: () => void;
}

export const TermsModal: React.FC<TermsModalProps> = ({
  language,
  isPortable,
  setLanguage,
  rooms,
  onAccept,
  onDecline
}) => {
  const t = TRANSLATIONS[language];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[88vh] animate-in zoom-in-95 duration-300">

        {/* Header */}
        <div className="bg-gradient-to-r from-brand-600 to-brand-800 px-4 sm:px-6 py-4 sm:py-5 text-white flex items-center justify-between flex-shrink-0">
          <div className="flex items-center space-x-3 min-w-0 pr-2">
            <ShieldAlert className="w-6 h-6 text-brand-300 animate-pulse flex-shrink-0" />
            <div className="min-w-0">
              <h2 className="font-bold text-base sm:text-lg leading-snug truncate">{t.termsTitle}</h2>
              <p className="text-[10px] sm:text-xs text-slate-100/80 font-medium">{uiText(language, 'TOKIN SMART ROOM SERVICE RULES', 'TOKIN SMART ROOM SERVICE RULES', 'TOKIN Smart Room 利用規則', 'TOKIN Smart Room 使用守則', 'TOKIN Smart Room 使用守则')}</p>
            </div>
          </div>

          <div className="shrink-0">
            <LanguageSelect language={language} onChange={setLanguage} />
          </div>
        </div>

        {/* Scrollable Rules Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 flex-grow text-slate-800 scrollbar-thin">

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start space-x-3">
            <Flame className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5 animate-bounce" />
            <div className="text-xs leading-relaxed text-amber-900 font-semibold">
              {uiText(language, 'Please read and understand the room service guidelines and rules of the TOKIN office to ensure order, safety, and operational efficiency.', 'โปรดอ่านและทำความเข้าใจแนวปฏิบัติในการใช้บริการห้องประชุม/ห้องค้นคว้าของสํานักงาน TOKIN เพื่อความเป็นระเบียบเรียบร้อยและความปลอดภัยสูงสุด', '職場の秩序と安全を保ち、円滑に運用するため、TOKIN オフィスの会議室利用ガイドラインとルールをお読みください。', '為維護秩序、安全及作業效率，請閱讀並瞭解 TOKIN 辦公室的場地使用守則。', '为维护秩序、安全及运营效率，请阅读并了解 TOKIN 办公室的场地使用守则。')}
            </div>
          </div>

          <div className="space-y-4">
            {/* Rule 1 */}
            <div className="flex space-x-3 items-start border-b border-slate-100 pb-3">
              <span className="flex-shrink-0 bg-brand-50 text-brand-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">1</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900">{t.ruleEligibleTitle}</h3>
                <p className="text-xs text-slate-600 mt-1 font-medium leading-relaxed">{t.ruleEligibleDesc}</p>
              </div>
            </div>

            {/* Rule 2 */}
            <div className="flex space-x-3 items-start border-b border-slate-100 pb-3">
              <span className="flex-shrink-0 bg-brand-50 text-brand-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">2</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900">{isPortable
                  ? uiText(language, 'Advance Booking and Book Now', 'การจองล่วงหน้าและจองตอนนี้', '事前予約と今すぐ予約', '提前預約與立即預約', '提前预订与立即预订')
                  : t.ruleSystemOnlyTitle}</h3>
                <p className="text-xs text-slate-600 mt-1 font-medium leading-relaxed">{isPortable ? uiText(language,
                  'Select available time on the Timeline Grid. Advance Booking reserves the selected future interval. Book Now starts at the current time. Each continuous range must meet its minimum duration. Bookings must fit within operating hours and avoid existing reservations and room closures.',
                  'เลือกเวลาว่างในตารางเวลา การจองล่วงหน้าจะจองตามช่วงเวลาในอนาคตที่เลือก ส่วนจองตอนนี้จะเริ่มจากเวลาปัจจุบัน แต่ละช่วงเวลาที่ต่อเนื่องต้องมีระยะเวลาถึงขั้นต่ำ จองได้เฉพาะในเวลาทำการและต้องไม่ทับช่วงที่มีการจองหรือปิดห้อง',
                  'タイムライングリッドで空いている時間を選択してください。事前予約は選択した将来の時間帯を予約します。「今すぐ予約」は現在時刻から始まります。連続する予約枠ごとに最低利用時間が適用されます。利用時間内で、既存の予約や利用停止時間と重ならないようにしてください。',
                  '請在時間表格中選擇可用時段。提前預約會保留所選的未來時段，立即預約則從目前時間開始。每段連續預約都必須符合最短時長。預約須在開放時間內，並避開既有預約及場地暫停開放的時段。',
                  '请在时间表格中选择可用时段。提前预订会保留所选的未来时段，立即预订则从当前时间开始。每段连续预订都必须符合最短时长。预订须在开放时间内，并避开已有预订及场地暂停开放的时段。') : t.ruleSystemOnlyDesc}</p>
              </div>
            </div>

            {/* Rule 3 */}
            <div className="flex space-x-3 items-start border-b border-slate-100 pb-3">
              <span className="flex-shrink-0 bg-rose-50 text-rose-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">3</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 flex items-center">
                  {isPortable ? uiText(language, 'Booking confirmation and reminders', 'การยืนยันการจองและการแจ้งเตือน', '予約の確定とリマインダー', '預約確認與提醒', '预订确认与提醒') : t.ruleLateTitle}
                  {!isPortable && <span className="ml-2 bg-rose-100 text-rose-700 text-[10px] px-2 py-0.5 rounded-full font-bold animate-pulse">{uiText(language, '15 Mins Limit', '15 Mins Limit', '15分の制限', '15 分鐘限制', '15 分钟限制')}</span>}
                </h3>
                <p className="text-xs text-slate-600 mt-1 font-semibold leading-relaxed">{isPortable ? uiText(language,
                  'Check the result after submitting your booking. If you book more than 15 minutes before the start, the system schedules a reminder for 15 minutes before the start. Book Now and bookings that start within 15 minutes do not get a reminder. No verification or check-in link is required.',
                  'ตรวจสอบผลหลังส่งการจอง หากจองล่วงหน้ามากกว่า 15 นาที ระบบจะกำหนดการแจ้งเตือน 15 นาทีก่อนเริ่ม จองตอนนี้และรายการที่เริ่มภายใน 15 นาทีจะไม่มีการแจ้งเตือน ไม่ต้องกดลิงก์ยืนยันหรือเช็กอิน',
                  '予約を送信したら結果を確認してください。開始の15分より前に予約した場合、開始15分前にリマインダーが送信されるよう設定されます。「今すぐ予約」と開始まで15分以内の予約にはリマインダーはありません。確認やチェックイン用のリンクは不要です。',
                  '送出預約後請確認結果。若在開始前超過 15 分鐘預約，系統會安排在開始前 15 分鐘發送提醒。立即預約及 15 分鐘內開始的預約不會收到提醒。無須使用驗證或簽到連結。',
                  '提交预订后请确认结果。若在开始前超过 15 分钟预订，系统会安排在开始前 15 分钟发送提醒。立即预订及 15 分钟内开始的预订不会收到提醒。无需使用验证或签到链接。') : t.ruleLateDesc}</p>
              </div>
            </div>

            {/* Rule 4 */}
            <div className="flex space-x-3 items-start border-b border-slate-100 pb-3">
              <span className="flex-shrink-0 bg-brand-50 text-brand-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">4</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900">{t.ruleCapacityTitle}</h3>
                <p className="text-xs text-slate-600 mt-1 font-medium leading-relaxed">{t.ruleCapacityDesc}</p>

                {/* Dynamically List Capacities */}
                <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {rooms.map(room => (
                    <div key={room.id} className="text-[11px] bg-slate-50 border border-slate-200/60 rounded-lg p-2 flex items-center justify-between font-bold text-slate-700 shadow-sm">
                      <span className="truncate max-w-[80px]">{room.name}</span>
                      <span className="text-brand-600 ml-1.5">{room.capacity} {uiText(language, 'ppl', 'คน', '名', '人', '人')}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Rule 5 */}
            <div className="flex space-x-3 items-start border-b border-slate-100 pb-3">
              <span className="flex-shrink-0 bg-rose-50 text-rose-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">5</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900">{t.ruleFoodTitle}</h3>
                <p className="text-xs text-slate-600 mt-1 font-semibold leading-relaxed">{t.ruleFoodDesc}</p>
              </div>
            </div>

            {/* Rule 6 */}
            <div className="flex space-x-3 items-start border-b border-slate-100 pb-3">
              <span className="flex-shrink-0 bg-brand-50 text-brand-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">6</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900">{t.ruleFurnitureTitle}</h3>
                <p className="text-xs text-slate-600 mt-1 font-medium leading-relaxed">{isPortable ? uiText(language,
                  'Use the room for the booked purpose, keep it clean, and take care of the equipment. From the same browser you booked with, open the booking details to cancel an eligible upcoming booking or end an eligible active booking early. Confirm the action to release the remaining time. Contact an Admin for booking edits or help.',
                  'ใช้ห้องตามวัตถุประสงค์ที่จอง รักษาความสะอาดและดูแลอุปกรณ์ เปิดรายละเอียดการจองในเบราว์เซอร์ที่ใช้จองเพื่อยกเลิกรายการที่ยังไม่เริ่มหรือคืนเวลาของรายการที่กำลังใช้งานเมื่อระบบอนุญาต ยืนยันการดำเนินการเพื่อเปิดเวลาที่เหลือให้จองได้ ติดต่อผู้ดูแลระบบหากต้องการแก้ไขการจองหรือขอความช่วยเหลือ',
                  '予約した目的で部屋を使用し、清潔に保ち、設備を大切にしてください。予約時と同じブラウザーで予約の詳細を開くと、対象となる開始前の予約をキャンセルしたり、利用中の予約を早めに終了したりできます。操作を確定すると残り時間が解放されます。予約の変更やサポートは管理者にご連絡ください。',
                  '請依預約用途使用場地，保持整潔並愛護設備。使用原本預約的瀏覽器開啟預約詳細資料，即可取消符合條件且尚未開始的預約，或提前結束符合條件且使用中的預約。確認操作後即釋出剩餘時段。如需修改預約或協助，請聯絡管理員。',
                  '请按预订用途使用场地，保持整洁并爱护设备。使用原先预订的浏览器打开预订详情，即可取消符合条件且尚未开始的预订，或提前结束符合条件且使用中的预订。确认操作后即释放剩余时段。如需修改预订或帮助，请联系管理员。') : t.ruleFurnitureDesc}</p>
              </div>
            </div>

            {/* Rule 7 */}
            <div className="flex space-x-3 items-start pb-2">
              <span className="flex-shrink-0 bg-brand-50 text-brand-600 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono">7</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900">{t.ruleClosingTitle}</h3>
                <p className="text-xs text-slate-600 mt-1 font-semibold leading-relaxed">{t.ruleClosingDesc}</p>
              </div>
            </div>
          </div>

        </div>

        {/* Footer Buttons */}
        <div className="bg-slate-50 px-6 py-4 border-t border-slate-150 flex items-center justify-between flex-shrink-0">
          <button
            type="button"
            onClick={onDecline}
            className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl hover:bg-slate-100 hover:text-slate-800 text-xs font-bold transition-all"
          >
            {t.declineTerms}
          </button>

          <button
            type="button"
            onClick={onAccept}
            className="px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow-md hover:shadow-lg transition-all flex items-center space-x-1.5"
          >
            <ShieldCheck className="w-4 h-4 text-white" />
            <span>{t.acceptTerms}</span>
          </button>
        </div>

      </div>
    </div>
  );
};

interface AccessDeniedOverlayProps {
  language: Language;
  onReview: () => void;
}

export const AccessDeniedOverlay: React.FC<AccessDeniedOverlayProps> = ({
  language,
  onReview
}) => {
  const t = TRANSLATIONS[language];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950 flex-col text-center">
      <div className="w-20 h-20 bg-rose-500/10 rounded-full flex items-center justify-center border border-rose-500/20 mb-6 animate-pulse">
        <Ban className="w-10 h-10 text-rose-500" />
      </div>

      <h1 className="text-2xl font-black text-white tracking-tight mb-2">
        {t.declineTitle}
      </h1>

      <p className="text-sm font-medium text-slate-400 max-w-md mb-8 leading-relaxed px-4">
        {t.declineMessage}
      </p>

      <button
        type="button"
        onClick={onReview}
        className="px-6 py-3 bg-brand-600 hover:bg-brand-700 hover:scale-[1.02] active:scale-[0.98] text-white rounded-xl text-sm font-bold shadow-lg transition-all flex items-center space-x-2"
      >
        <RefreshCw className="w-4 h-4 animate-spin-reverse" />
        <span>{t.reviewTermsBtn}</span>
      </button>
    </div>
  );
};

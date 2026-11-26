import React, { useState } from 'react';
import { TRANSLATIONS, type Language, uiText } from '../translations';
import { X, Layout, CalendarRange, BookOpen, Clock, Users, CheckCircle, ShieldAlert, Monitor, Ban, MailCheck, Wrench } from 'lucide-react';
import { Room } from '../types';

interface UserGuideModalProps {
  language: Language;
  rooms: Room[];
  onClose: () => void;
}

const copy = {
  en: {
    tabs: {
      overview: 'Overview & Timeline',
      booking: 'How to Book',
      rules: 'Room Rules',
    },
    overviewTitle: 'TOKIN Smart Room at a glance',
    overviewBody: 'Use the system to check room availability, select a date in MM/DD/YYYY format, book available time slots with instant confirmation, and receive an automated email reminder 15 minutes before your meeting.',
    timelineTitle: 'Timeline grid',
    timelineItems: [
      'The grid shows each room by capacity and the hourly schedule from 07:00 to 19:00.',
      'A continuous booking appears as one block across its full time range.',
      'Disabled or maintenance periods cannot be selected for new bookings.',
      'Color themes and badges show department info and live meeting status (Confirmed, In Use, Finished).',
    ],
    roomsTitle: 'Room capacity reference',
    bookingTitle: 'Booking workflow',
    steps: [
      ['Choose date and room', 'Select the booking date (MM/DD/YYYY) and pick a room that fits your participant count.'],
      ['Select time', 'Choose available time slots from 07:00 to 19:00. Overlapping bookings and maintenance periods are blocked.'],
      ['Enter booking details', 'Provide booker name, employee ID, department, contact number, YAGEO email, and meeting purpose.'],
      ['Instant Confirmation', 'Your booking is confirmed immediately upon submission without requiring manual verification link clicking.'],
      ['15-Minute Email Reminder', 'If booked >15 minutes before start time, an automated reminder is sent 15 minutes prior to the meeting. If booking on short notice (within 15 minutes), you can use the room immediately without waiting for an email.'],
    ],
    rulesTitle: 'Agreement & responsibilities',
    rules: [
      ['Booking rules', 'Book through TOKIN Smart Room with accurate meeting details. Select appropriate room capacity and avoid reserving extra unused time.'],
      ['Instant Confirmation & Room Usage', 'Bookings are confirmed immediately upon submission. Please arrive on time and release the room as scheduled.'],
      ['Cancellation or changes', 'Cancel or request changes as early as possible. Admins can edit or delete booking records when operational changes occur.'],
      ['Maintenance and temporary disable', 'Rooms marked as disabled or under maintenance cannot be booked for affected dates/times.'],
      ['User responsibility', 'Keep the room clean, respect capacity limits, leave on time, turn off equipment/lights/AC, and report room issues.'],
      ['Admin responsibility', 'Admins oversee room inventory, booking history, analytics, and scheduled maintenance windows.'],
    ],
    formatNote: 'Date format used across the app: MM/DD/YYYY. Time format uses a 24-hour clock.',
  },
  th: {
    tabs: {
      overview: 'ภาพรวมและตารางเวลา',
      booking: 'วิธีจองห้อง',
      rules: 'กฎการใช้ห้อง',
    },
    overviewTitle: 'ภาพรวมระบบ TOKIN Smart Room',
    overviewBody: 'ใช้ระบบนี้เพื่อตรวจสอบสถานะห้อง เลือกวันที่ในรูปแบบ MM/DD/YYYY เลือกช่วงเวลาที่ว่าง จองแล้วยืนยันอัตโนมัติทันที พร้อมรับอีเมลแจ้งเตือนการประชุมล่วงหน้า 15 นาที',
    timelineTitle: 'ตารางเวลา Timeline Grid',
    timelineItems: [
      'ตารางแสดงห้องตามจำนวนคนที่รองรับ และแสดงช่วงเวลารายชั่วโมงตั้งแต่ 07:00 ถึง 19:00 น.',
      'รายการจองต่อเนื่องจะแสดงเป็นบล็อกเดียวครอบคลุมช่วงเวลาทั้งหมด',
      'ช่วงเวลาที่ปิดใช้งานชั่วคราวหรืออยู่ระหว่างซ่อมบำรุงจะไม่สามารถเลือกจองได้',
      'สีตามแผนกและป้ายสถานะแสดงข้อมูลการจองและการใช้งานห้องแบบเรียลไทม์ (จองแล้ว, กำลังใช้งาน, เสร็จสิ้น)',
    ],
    roomsTitle: 'ข้อมูลความจุห้อง',
    bookingTitle: 'ขั้นตอนการจอง',
    steps: [
      ['เลือกวันที่และห้อง', 'เลือกวันที่ต้องการจอง โดยปฏิทินและช่องวันที่จะแสดงรูปแบบ MM/DD/YYYY จากนั้นเลือกห้องให้เหมาะกับจำนวนผู้ใช้'],
      ['เลือกเวลา', 'เลือกเฉพาะช่วงเวลาที่ว่าง การจองต้องอยู่ในช่วง 07:00-19:00 น. และต้องไม่ทับกับรายการจองหรือช่วงปิดใช้งานชั่วคราว'],
      ['กรอกรายละเอียด', 'กรอกชื่อผู้จอง รหัสพนักงาน แผนก เบอร์โต๊ะ/เบอร์ติดต่อ อีเมล YAGEO และวัตถุประสงค์ให้ถูกต้อง'],
      ['ยืนยันการจองทันที', 'ระบบจะยืนยันการจองห้องให้อัตโนมัติทันที (Instant Confirmation) สามารถเข้าใช้งานห้องได้เลยโดยไม่ต้องกดยืนยันผ่านลิงก์'],
      ['อีเมลแจ้งเตือนล่วงหน้า 15 นาที', 'หากจองล่วงหน้าเกิน 15 นาที ระบบจะส่งอีเมลแจ้งเตือนการประชุมให้ล่วงหน้า 15 นาที หากจองกระชั้นชิด (ภายใน 15 นาทีของเวลาประชุม) สามารถเข้าใช้งานห้องได้ทันทีโดยไม่ต้องรออีเมล'],
    ],
    rulesTitle: 'ข้อตกลงและความรับผิดชอบ',
    rules: [
      ['กฎการจอง', 'จองผ่านระบบ TOKIN Smart Room เท่านั้น ใช้ข้อมูลส่วนตัวและข้อมูลการประชุมที่ถูกต้อง เลือกห้องให้เหมาะสม และไม่จองเกินเวลาที่จำเป็น'],
      ['การยืนยันและการเข้าใช้งานห้อง', 'ระบบจะยืนยันการจองให้อัตโนมัติทันที ผู้ใช้งานสามารถเข้าใช้ห้องได้ตามเวลาที่จองไว้ กรุณารักษาเวลาและคืนห้องตรงเวลา'],
      ['การยกเลิกหรือแก้ไข', 'ควรยกเลิกหรือแจ้งแก้ไขล่วงหน้าให้เร็วที่สุด ผู้ดูแลระบบสามารถแก้ไขหรือลบรายการได้เมื่อข้อมูลผิด ยกเลิก หรือมีความจำเป็นด้านการปฏิบัติงาน'],
      ['ซ่อมบำรุงและปิดใช้งานชั่วคราว', 'ห้องที่ถูกปิดใช้งาน อยู่ระหว่างซ่อมบำรุง หรือไม่พร้อมใช้งาน จะไม่สามารถจองในวันและเวลาที่ได้รับผลกระทบ'],
      ['ความรับผิดชอบของผู้ใช้', 'ผู้ใช้ต้องรักษาความสะอาด ใช้ห้องไม่เกินความจุ ออกจากห้องตรงเวลา ปิดอุปกรณ์/ไฟ/แอร์ตามความเหมาะสม และแจ้งปัญหาห้องเมื่อพบความผิดปกติ'],
      ['ความรับผิดชอบของผู้ดูแลระบบ', 'ผู้ดูแลระบบจัดการสถานะห้อง รายการจอง การอัปเดตสถานะ ประวัติการจอง ประวัติอีเมล สถิติ และช่วงปิดใช้งาน/ซ่อมบำรุง'],
    ],
    formatNote: 'รูปแบบวันที่ที่ใช้ในระบบ: MM/DD/YYYY และเวลาจะแสดงแบบ 24 ชั่วโมงในหน้าระบบ',
  },
  'ja-JP': {
    tabs: {
      overview: '概要とタイムライン',
      booking: '予約方法',
      rules: '会議室のルール',
    },
    overviewTitle: 'TOKIN Smart Room の概要',
    overviewBody: '空室状況を確認し、日付と空いている時間帯を選んでください。予約はすぐに確定し、会議の15分前にリマインダーメールが自動送信されます。',
    timelineTitle: 'タイムライン',
    timelineItems: [
      '会議室ごとに定員と07:00から19:00までの1時間単位の予定を表示します。',
      '連続した予約は、時間帯全体を覆う1つのブロックとして表示されます。',
      '利用停止中やメンテナンス中の時間帯は予約できません。',
      '色とバッジで部署や会議室の利用状況（予約済み、使用中、終了）を表示します。',
    ],
    roomsTitle: '会議室の定員',
    bookingTitle: '予約手順',
    steps: [
      ['日付と会議室を選択', '予約日を指定し、参加人数に合った会議室を選んでください。'],
      ['時間帯を選択', '07:00から19:00までの空き時間帯を選びます。既存の予約やメンテナンスと重なる時間帯は選べません。'],
      ['予約情報を入力', '予約者名、社員番号、部署、連絡先、YAGEOのメールアドレス、会議の目的を入力してください。'],
      ['予約の即時確定', '送信すると予約が確定します。確認リンクを開く操作は不要です。'],
      ['15分前のメール通知', '開始の15分より前に予約した場合、会議の15分前に通知が送信されます。直前の予約では、メールを待たずに会議室を利用できます。'],
    ],
    rulesTitle: '利用規約と責任',
    rules: [
      ['予約ルール', 'TOKIN Smart Room で正確な会議情報を入力して予約してください。参加人数に合った会議室を選び、必要な時間だけ予約してください。'],
      ['予約の確定と会議室の利用', '送信後、すぐに予約が確定します。開始時刻を守り、終了時刻までに退室してください。'],
      ['キャンセル・変更', 'キャンセルや変更の申し出は早めに行ってください。運用上の変更が生じた場合、管理者が予約を編集または削除できます。'],
      ['メンテナンスと一時利用停止', '利用停止中やメンテナンス中の会議室は、対象の日時に予約できません。'],
      ['利用者の責任', '会議室を清潔に保ち、定員と終了時刻を守り、機器・照明・空調を適宜オフにしてください。不具合があれば報告してください。'],
      ['管理者の責任', '管理者は会議室、予約履歴、利用統計、メンテナンス予定を管理します。'],
    ],
    formatNote: '日付は年・月・日の順、時刻は24時間制で表示されます。',
  },
  'zh-TW': {
    tabs: {
      overview: '總覽與時程表',
      booking: '如何預約',
      rules: '會議室守則',
    },
    overviewTitle: 'TOKIN Smart Room 總覽',
    overviewBody: '查詢會議室的空閒狀態，選擇日期及空閒時段。預約會立即確認，系統會在會議前 15 分鐘自動寄出提醒郵件。',
    timelineTitle: '時程表',
    timelineItems: [
      '時程表按會議室列出容納人數與 07:00 至 19:00 的每小時安排。',
      '連續的預約會以涵蓋完整時段的單一區塊顯示。',
      '暫停使用或維護的時段無法預約。',
      '顏色和標記會顯示部門及即時使用狀態（已確認、使用中、已結束）。',
    ],
    roomsTitle: '會議室容納人數',
    bookingTitle: '預約流程',
    steps: [
      ['選擇日期和會議室', '選擇預約日期，並依與會人數選擇合適的會議室。'],
      ['選擇時段', '選擇 07:00 至 19:00 的空閒時段。不能選擇與其他預約或維護重疊的時段。'],
      ['輸入預約資料', '填寫預約人姓名、員工編號、部門、聯絡號碼、YAGEO 電子郵件地址及會議用途。'],
      ['立即確認', '送出預約後立即確認，無須點擊驗證連結。'],
      ['提前 15 分鐘的郵件提醒', '如在會議開始前超過 15 分鐘完成預約，系統將提前 15 分鐘寄出提醒。若在開始前 15 分鐘內預約，可以直接使用會議室，無須等待郵件。'],
    ],
    rulesTitle: '使用規範與責任',
    rules: [
      ['預約守則', '請透過 TOKIN Smart Room 預約並填寫正確會議資料。選擇符合人數的會議室，只預約所需時間。'],
      ['即時確認與會議室使用', '送出預約後立即確認。請準時入場，並在預約結束時離開。'],
      ['取消或變更', '請儘早取消或提出變更申請。若有作業上的變動，管理員可以編輯或刪除預約紀錄。'],
      ['維護和暫停使用', '標記為暫停使用或維護中的會議室在受影響的日期與時段無法預約。'],
      ['使用者責任', '保持會議室整潔，遵守人數限制並準時離開。請關閉設備、照明和空調，並回報會議室的問題。'],
      ['管理員責任', '管理員負責管理會議室、預約紀錄、使用統計及維護時段。'],
    ],
    formatNote: '日期以年、月、日順序顯示，時間採 24 小時制。',
  },
  'zh-CN': {
    tabs: {
      overview: '概览与日程表',
      booking: '如何预订',
      rules: '会议室规则',
    },
    overviewTitle: 'TOKIN Smart Room 概览',
    overviewBody: '查询会议室的空闲状态，选择日期和空闲时段。预订会立即确认，系统会在会议前 15 分钟自动发送提醒邮件。',
    timelineTitle: '日程表',
    timelineItems: [
      '日程表按会议室列出容纳人数以及 07:00 至 19:00 的每小时安排。',
      '连续的预订会显示为覆盖完整时段的单个区块。',
      '暂停使用或维护期间无法预订。',
      '颜色与标记会显示部门以及实时使用状态（已确认、使用中、已结束）。',
    ],
    roomsTitle: '会议室容纳人数',
    bookingTitle: '预订流程',
    steps: [
      ['选择日期和会议室', '选择预订日期，并按参会人数选择合适的会议室。'],
      ['选择时段', '选择 07:00 至 19:00 的空闲时段。无法选择与其他预订或维护时间重叠的时段。'],
      ['填写预订信息', '填写预订人姓名、员工编号、部门、联系电话、YAGEO 电子邮箱和会议用途。'],
      ['立即确认', '提交预订后立即确认，无需点击验证链接。'],
      ['提前 15 分钟的邮件提醒', '如果提前超过 15 分钟预订，系统将在会议前 15 分钟发送提醒。若在开始前 15 分钟内预订，可以直接使用会议室，无需等待邮件。'],
    ],
    rulesTitle: '使用规则与责任',
    rules: [
      ['预订规则', '请通过 TOKIN Smart Room 预订，并准确填写会议信息。请选择符合人数的会议室，只预订所需时间。'],
      ['即时确认和会议室使用', '提交预订后立即确认。请准时到场并按时离开。'],
      ['取消或更改', '请尽早取消或申请更改。如有运营调整，管理员可以编辑或删除预订记录。'],
      ['维护和暂停使用', '标记为暂停使用或正在维护的会议室无法在受影响的日期和时段预订。'],
      ['用户责任', '保持会议室清洁，遵守人数限制并按时离开。请关闭设备、灯光和空调，并报告会议室问题。'],
      ['管理员责任', '管理员负责管理会议室、预订记录、使用统计及维护时段。'],
    ],
    formatNote: '日期按年、月、日顺序显示，时间采用 24 小时制。',
  },
} as const;

export const UserGuideModal: React.FC<UserGuideModalProps> = ({ language, rooms, onClose }) => {
  const t = TRANSLATIONS[language];
  const c = copy[language];
  const [activeTab, setActiveTab] = useState<'overview' | 'booking' | 'rules'>('overview');

  const tabs = [
    { id: 'overview', label: c.tabs.overview, icon: Layout },
    { id: 'booking', label: c.tabs.booking, icon: CalendarRange },
    { id: 'rules', label: c.tabs.rules, icon: BookOpen },
  ] as const;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[85vh] h-full sm:h-auto animate-in zoom-in-95 duration-300">
        <div className="bg-slate-50 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-150 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0 pr-2">
            <BookOpen className="w-5 h-5 text-brand-600 flex-shrink-0" />
            <h2 className="font-bold text-slate-850 text-sm sm:text-lg truncate">{t.userGuideTitle}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 hover:bg-slate-200/70 text-slate-400 hover:text-slate-600 rounded-lg transition-colors flex-shrink-0" aria-label={t.close}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-slate-100/60 border-b border-slate-150 flex overflow-x-auto scrollbar-none flex-shrink-0 px-2">
          <div className="flex space-x-1.5 py-2">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-bold rounded-lg flex items-center space-x-2 transition-all flex-shrink-0 ${activeTab === tab.id ? 'bg-white text-brand-600 shadow-sm border border-slate-200' : 'text-slate-600 hover:text-slate-850 hover:bg-white/40'}`}>
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-grow text-slate-800 scrollbar-thin text-xs sm:text-sm leading-relaxed space-y-4 sm:space-y-5">
          {activeTab === 'overview' && (
            <div className="space-y-4 sm:space-y-5">
              <div className="bg-brand-50 border border-brand-100 rounded-xl p-3.5 sm:p-4 flex items-start space-x-3">
                <Monitor className="w-5 h-5 text-brand-600 mt-0.5 flex-shrink-0" />
                <div>
                  <h3 className="font-bold text-brand-900 text-xs sm:text-sm">{c.overviewTitle}</h3>
                  <p className="text-xs text-brand-700 font-medium mt-1">{c.overviewBody}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                <div className="border border-slate-150 rounded-xl p-3.5 sm:p-4 bg-slate-50/50">
                  <h4 className="font-bold text-slate-900 text-xs flex items-center"><Clock className="w-4 h-4 mr-2 text-brand-600" />{c.timelineTitle}</h4>
                  <ul className="text-xs text-slate-600 font-medium list-disc pl-5 space-y-1.5 mt-2">
                    {c.timelineItems.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>

                <div className="border border-slate-150 rounded-xl p-3.5 sm:p-4 bg-slate-50/50">
                  <h4 className="font-bold text-slate-900 text-xs flex items-center"><Users className="w-4 h-4 mr-2 text-brand-600" />{c.roomsTitle}</h4>
                  <div className="mt-2 grid grid-cols-1 gap-2">
                    {rooms.slice(0, 8).map((room) => (
                      <div key={room.id} className="flex items-center justify-between text-xs text-slate-600 font-semibold border-b border-slate-200/70 pb-1 last:border-b-0">
                        <span className="truncate pr-3">{room.name}</span>
                        <span className="text-brand-700 flex-shrink-0">{room.capacity} {uiText(language, 'people', 'คน', '名', '人', '人')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border border-amber-200 bg-amber-50 rounded-xl p-3.5 sm:p-4 text-xs font-semibold text-amber-800">{c.formatNote}</div>
            </div>
          )}

          {activeTab === 'booking' && (
            <div className="space-y-4">
              <h3 className="font-bold text-slate-900 text-xs sm:text-sm">{c.bookingTitle}</h3>
              <div className="space-y-3">
                {c.steps.map(([title, body], index) => (
                  <div key={title} className="flex space-x-3 items-start rounded-xl border border-slate-150 bg-slate-50/60 p-3 sm:p-3.5">
                    <div className="bg-brand-100 text-brand-700 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono flex-shrink-0 mt-0.5">{index + 1}</div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-slate-900 leading-snug">{title}</h4>
                      <p className="text-xs text-slate-600 mt-0.5 font-semibold leading-relaxed">{body}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 sm:p-4 flex items-start space-x-3">
                <MailCheck className="w-5 h-5 text-emerald-600 mt-0.5 flex-shrink-0" />
                <p className="text-xs font-semibold text-emerald-800 leading-relaxed">{uiText(language, 'All bookings are confirmed instantly with "Upcoming" status, and the system automatically sends a reminder email 15 minutes before the meeting.', 'การจองทุกรายการได้รับการยืนยันทันที พร้อมมีสถานะ "รอถึงเวลาประชุม" (Upcoming) และระบบจะส่งอีเมลแจ้งเตือนล่วงหน้า 15 นาทีให้อัตโนมัติ', '予約はすべてすぐに確定し、ステータスは「予定」となります。システムは会議の15分前にリマインダーメールを自動送信します。', '所有預約都會立即確認並標示為「即將開始」。系統會在會議前 15 分鐘自動寄出提醒郵件。', '所有预订都会立即确认并标记为「即将开始」。系统会在会议前 15 分钟自动发送提醒邮件。')}</p>
              </div>
            </div>
          )}

          {activeTab === 'rules' && (
            <div className="space-y-4">
              <h3 className="font-bold text-slate-900 text-xs sm:text-sm">{c.rulesTitle}</h3>
              <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 sm:p-4">
                {c.rules.map(([title, body], index) => {
                  const icons = [CheckCircle, MailCheck, ShieldAlert, Wrench, Users, Monitor];
                  const Icon = icons[index] ?? CheckCircle;
                  return (
                    <div key={title} className="flex space-x-2.5 items-start border-t border-slate-200/50 pt-3 first:border-t-0 first:pt-0">
                      <Icon className="w-4 h-4 text-brand-600 flex-shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-slate-900 leading-snug">{title}</h4>
                        <p className="text-xs text-slate-700 font-medium mt-0.5 leading-relaxed">{body}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 sm:p-4 flex items-start space-x-3">
                <Ban className="w-5 h-5 text-rose-600 mt-0.5 flex-shrink-0" />
                <p className="text-xs font-semibold text-rose-800 leading-relaxed">{uiText(language, 'Rooms cannot be booked during temporary disable or maintenance periods.', 'ไม่สามารถจองห้องในช่วงเวลาที่ถูกปิดใช้งานชั่วคราวหรือซ่อมบำรุงได้', '一時利用停止中やメンテナンス中の会議室は予約できません。', '暫停使用或維護期間無法預約會議室。', '暂停使用或维护期间无法预订会议室。')}</p>
              </div>
            </div>
          )}
        </div>

        <div className="bg-slate-50 px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-150 flex justify-end flex-shrink-0">
          <button type="button" onClick={onClose} className="px-5 py-2 sm:py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95">{t.close}</button>
        </div>
      </div>
    </div>
  );
};

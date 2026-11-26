import React from 'react';
import { BookOpen, X, Building2, Calendar, UserCog } from 'lucide-react';
import type { Language } from '../../translations';

export const copyAdminGuide = {
  en: {
    title: 'TOKIN Smart Room - Admin Guide & Manual',
    tabs: {
      rooms: 'Room Management',
      bookings: 'Booking Management',
      users: 'Roles & Settings',
    },
    rooms: [
      ['Adding/Editing Rooms', 'Go to the Rooms tab. Click "Add Room" to create a new room, or click "Edit" on an existing room. You can upload an image, set capacity, select amenities, and save.'],
      ['Maintenance & Disabling Rooms', 'Edit a room, toggle "Temporarily Disable Room" (ปิดใช้งานห้องชั่วคราว), set the date range, choose a closure reason (e.g. Renovation, AC Maintenance), and save. This automatically prevents users from booking this room during the specified period.'],
    ],
    bookings: [
      ['Approving / Rejecting', 'Review pending bookings under the "Pending Bookings" section or on the room timeline. Click "Approve" to officially confirm, or "Reject" to decline (you can provide a reason).'],
      ['Editing / Deleting Bookings', 'Click "Edit" on a booking in the history list to change the room, title, contact, or time slots. Click the trash icon to delete/release the booking immediately.'],
      ['Filtering & Exporting', 'Filter the booking history by Year, Month, or Specific Date. The summary bar shows active filters. Click "Export CSV" to download the filtered results.'],
      ['Email Logs & Status Tracker', 'Go to the Email Sent History tab to search and inspect when booking reminder emails were queued or dispatched, verify their current delivery status, and inspect recipient addresses.'],
    ],
    users: [
      ['Super Admin vs Approver', 'Super Admin accounts can manage other admin users, add/delete rooms, and edit all settings. Approvers are read-only for rooms/users but can approve/reject bookings.'],
      ['Creating Admin Accounts', 'Only Super Admins can access the Admin Management tab to register new admin accounts. Specify their role, department, and credentials.'],
    ]
  },
  th: {
    title: 'คู่มือสำหรับผู้ดูแลระบบ (Admin Guide & Manual)',
    tabs: {
      rooms: 'การจัดการห้อง',
      bookings: 'การจัดการจอง & ส่งออก',
      users: 'สิทธิ์ระบบ & ตั้งค่า',
    },
    rooms: [
      ['การเพิ่ม/แก้ไขห้อง', 'ไปที่แท็บ "จัดการห้องประชุม" คลิก "เพิ่มห้องประชุมใหม่" หรือกด "แก้ไข" ที่ห้องเดิม คุณสามารถอัปโหลดรูปภาพ กำหนดความจุคน เลือกสิ่งอำนวยความสะดวก และบันทึกได้'],
      ['การปิดห้อง/ซ่อมบำรุง', 'กดแก้ไขห้อง แล้วติ๊กถูกที่ "ปิดใช้งานห้องชั่วคราว" ระบุช่วงวันที่ และเลือกเหตุผล (เช่น ปรับปรุงชั่วคราว, ล้างแอร์) เพื่อปิดกั้นไม่ให้ผู้ใช้กดจองในช่วงเวลาดังกล่าวโดยอัตโนมัติ'],
    ],
    bookings: [
      ['การอนุมัติ / ปฏิเสธ', 'ตรวจสอบคำขอที่แท็บคำขอจอง หรือบนปฏิทิน คลิก "อนุมัติ" เพื่อยืนยันการใช้งานจริง หรือคลิก "ปฏิเสธ" เพื่อส่งอีเมลยกเลิกรายการจอง'],
      ['การแก้ไข / ลบรายการจอง', 'คลิก "แก้ไข" รายการจองใดๆ เพื่อเปลี่ยนห้อง ชื่อเรื่อง ผู้ติดต่อ หรือเวลาได้ทันที หรือคลิกไอคอนถังขยะเพื่อยกเลิกและปล่อยห้องว่างทันที'],
      ['การกรองประวัติและการส่งออก', 'กรองรายการจองย้อนหลังแยกตาม ปี, เดือน หรือระบุวันเจาะจง แล้วคลิก "ส่งออก CSV" เพื่อดึงรายงานเฉพาะรายการที่แสดงอยู่บนหน้าจอ'],
      ['ประวัติอีเมลแจ้งเตือนการประชุม', 'ไปที่แท็บ "ประวัติการส่งอีเมล" เพื่อค้นหาหรือตรวจสอบช่วงเวลาที่ระบบส่งอีเมลแจ้งเตือนการประชุมล่วงหน้า 15 นาที เพื่อติดตามสถานะการส่งออกจริง'],
    ],
    users: [
      ['สิทธิ์ Super Admin และ Approver', 'Super Admin สามารถจัดการบัญชีผู้ดูแลระบบท่านอื่น เพิ่ม/ลบห้อง และตั้งค่าทุกอย่างได้ ส่วน Approver สามารถเข้ามาเพื่อตรวจและกดอนุมัติ/ปฏิเสธรายการจองเท่านั้น'],
      ['การสร้างบัญชีแอดมินใหม่', 'เฉพาะ Super Admin เท่านั้นที่สามารถเข้าแท็บ "จัดการผู้ดูแลระบบ" เพื่อลงทะเบียนบัญชีแอดมินใหม่ กำหนดแผนก และเลือกประเภทสิทธิ์ได้'],
    ]
  },
  "ja-JP": {
    title: "TOKIN Smart Room 管理者ガイド",
    tabs: {
      rooms: "会議室の管理",
      bookings: "予約の管理",
      users: "権限と設定",
    },
    rooms: [
      ["会議室の追加と編集", "「会議室」タブで「会議室を追加」をクリックして新規作成するか、既存の会議室の「編集」をクリックします。画像をアップロードし、定員と設備を設定して保存します。"],
      ["メンテナンスと一時利用停止", "会議室の編集画面で「会議室を一時停止」を有効にし、期間と停止理由（改装工事、空調のメンテナンスなど）を設定して保存します。指定した期間は予約を受け付けません。"],
    ],
    bookings: [
      ["予約の承認と却下", "「承認待ちの予約」または会議室のタイムラインで申請を確認します。「承認」で予約を確定し、「却下」で申請を却下します。却下理由も入力できます。"],
      ["予約の編集と削除", "予約履歴で「編集」をクリックすると、会議室、タイトル、連絡先、利用時間を変更できます。ごみ箱アイコンをクリックすると、その予約が削除され、会議室が空きになります。"],
      ["絞り込みとエクスポート", "年、月、指定日で予約履歴を絞り込めます。適用中の条件は一覧の上部に表示されます。「CSV をエクスポート」で表示中の結果をダウンロードできます。"],
      ["メール送信履歴とステータス", "「メール送信履歴」タブで、予約リマインダーメールの送信待ちや送信の日時、配信状況、宛先を検索・確認できます。"],
    ],
    users: [
      ["特権管理者と承認者", "特権管理者は他の管理者アカウントや会議室、すべての設定を管理できます。承認者は会議室やユーザーの情報を閲覧し、予約を承認または却下できます。"],
      ["管理者アカウントの作成", "特権管理者は「管理者の管理」タブで管理者アカウントを作成できます。権限、所属部署、ログイン情報を指定します。"],
    ],
  },
  "zh-TW": {
    title: "TOKIN Smart Room 管理員指南",
    tabs: {
      rooms: "會議室管理",
      bookings: "預約管理",
      users: "角色與設定",
    },
    rooms: [
      ["新增與編輯會議室", "前往「會議室」分頁，點選「新增會議室」，或在現有會議室點選「編輯」。您可以上傳圖片、設定容納人數、選取設備並儲存。"],
      ["維護與停用會議室", "編輯會議室，開啟「暫時停用會議室」，設定日期範圍並選擇停用原因（例如整修、空調維護），然後儲存。指定期間內，使用者將無法預約該會議室。"],
    ],
    bookings: [
      ["核准或拒絕預約", "在「待核准預約」區塊或會議室時間軸查看申請。點選「核准」以確認預約，或點選「拒絕」並視需要填寫原因。"],
      ["編輯與刪除預約", "在預約歷史中點選「編輯」，即可更改會議室、標題、聯絡人或時段。點選垃圾桶圖示可刪除預約並立即釋出會議室。"],
      ["篩選與匯出", "依年份、月份或指定日期篩選預約歷史。摘要列會顯示套用中的篩選條件。點選「匯出 CSV」即可下載篩選結果。"],
      ["郵件寄送紀錄與狀態", "在「郵件寄送紀錄」分頁搜尋預約提醒郵件，並查看排入佇列或寄送的時間、目前寄送狀態及收件地址。"],
    ],
    users: [
      ["超級管理員與審核者", "超級管理員可管理其他管理員帳號、新增與刪除會議室，以及編輯所有設定。審核者可查看會議室和使用者資料，並核准或拒絕預約。"],
      ["建立管理員帳號", "只有超級管理員能在「管理員管理」分頁建立新的管理員帳號。請設定角色、部門與登入資料。"],
    ],
  },
  "zh-CN": {
    title: "TOKIN Smart Room 管理员指南",
    tabs: {
      rooms: "会议室管理",
      bookings: "预订管理",
      users: "角色与设置",
    },
    rooms: [
      ["新增和编辑会议室", "前往“会议室”选项卡，点击“新增会议室”，或在现有会议室点击“编辑”。您可以上传图片、设置容纳人数、选择设备并保存。"],
      ["维护和停用会议室", "编辑会议室，开启“暂时停用会议室”，设置日期范围并选择停用原因（如装修、空调维护），然后保存。指定期间内，用户将无法预订该会议室。"],
    ],
    bookings: [
      ["批准或拒绝预订", "在“待审批预订”区域或会议室时间轴查看申请。点击“批准”以确认预订，或点击“拒绝”并按需填写原因。"],
      ["编辑和删除预订", "在预订历史中点击“编辑”，即可更改会议室、标题、联系人或时段。点击垃圾桶图标可删除预订并立即释放会议室。"],
      ["筛选和导出", "按年份、月份或指定日期筛选预订历史。摘要栏会显示当前应用的筛选条件。点击“导出 CSV”即可下载筛选结果。"],
      ["邮件发送记录和状态", "在“邮件发送记录”选项卡中搜索预订提醒邮件，并查看加入队列或发送的时间、当前发送状态及收件地址。"],
    ],
    users: [
      ["超级管理员和审批人", "超级管理员可管理其他管理员账号、新增和删除会议室，以及编辑所有设置。审批人可查看会议室和用户资料，并批准或拒绝预订。"],
      ["创建管理员账号", "只有超级管理员能在“管理员管理”选项卡创建新的管理员账号。请设置角色、部门和登录凭据。"],
    ],
  },
} as const;

interface AdminGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
  t: any;
}

export const AdminGuideModal: React.FC<AdminGuideModalProps> = ({
  isOpen,
  onClose,
  language,
  t
}) => {
  if (!isOpen) return null;

  const c = copyAdminGuide[language];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[85vh] h-full sm:h-auto animate-in zoom-in-95 duration-300">
        <div className="bg-slate-50 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-150 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0 pr-2">
            <BookOpen className="w-5 h-5 text-brand-600 flex-shrink-0" />
            <h2 className="font-bold text-slate-850 text-sm sm:text-lg truncate">{c.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-slate-200/70 text-slate-400 hover:text-slate-600 rounded-lg transition-colors flex-shrink-0"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-grow text-slate-800 scrollbar-thin text-xs sm:text-sm leading-relaxed space-y-5 sm:space-y-6">
          <div>
            <h3 className="font-bold text-brand-700 text-xs sm:text-sm border-b border-brand-100 pb-1.5 flex items-center">
              <Building2 className="w-4 h-4 mr-2 flex-shrink-0" />
              {c.tabs.rooms}
            </h3>
            <div className="mt-3 space-y-3">
              {c.rooms.map(([title, desc]) => (
                <div key={title} className="bg-slate-50 p-3 rounded-lg border border-slate-200/60">
                  <h4 className="font-bold text-xs text-slate-900 leading-snug">{title}</h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="font-bold text-brand-700 text-xs sm:text-sm border-b border-brand-100 pb-1.5 flex items-center">
              <Calendar className="w-4 h-4 mr-2 flex-shrink-0" />
              {c.tabs.bookings}
            </h3>
            <div className="mt-3 space-y-3">
              {c.bookings.map(([title, desc]) => (
                <div key={title} className="bg-slate-50 p-3 rounded-lg border border-slate-200/60">
                  <h4 className="font-bold text-xs text-slate-900 leading-snug">{title}</h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="font-bold text-brand-700 text-xs sm:text-sm border-b border-brand-100 pb-1.5 flex items-center">
              <UserCog className="w-4 h-4 mr-2 flex-shrink-0" />
              {c.tabs.users}
            </h3>
            <div className="mt-3 space-y-3">
              {c.users.map(([title, desc]) => (
                <div key={title} className="bg-slate-50 p-3 rounded-lg border border-slate-200/60">
                  <h4 className="font-bold text-xs text-slate-900 leading-snug">{title}</h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-slate-50 px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-150 flex justify-end flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 sm:py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95"
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
};

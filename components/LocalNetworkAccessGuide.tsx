import React, { useEffect, useRef, useState } from 'react';
import { type Language, uiText } from '../translations';
import { CheckCircle2, Network, X } from 'lucide-react';
import permissionGuideImage from '../Screenshot 2026-08-10 115135.png';
import stepOneImage from '../stetp1.png';
import { isPortableLocalDevelopment } from '../firebase';
import { requestPortableLocalNetworkAccess } from '../utils/portableMailApi';

interface LocalNetworkAccessGuideProps {
  onAccessGranted: (source: 'startup' | 'retry') => void;
  language?: Language;
}

export const LocalNetworkAccessGuide = ({ onAccessGranted, language = 'en' }: LocalNetworkAccessGuideProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'requesting' | 'granted' | 'help'>('idle');
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const startupCheck = useRef<ReturnType<typeof requestPortableLocalNetworkAccess> | null>(null);

  const handleClose = () => {
    if (status === 'granted') {
      setIsOpen(false);
    } else {
      setStatus('help');
    }
  };

  useEffect(() => {
    let isMounted = true;
    startupCheck.current ??= requestPortableLocalNetworkAccess();
    startupCheck.current.then((result) => {
      if (!isMounted) return;
      if (result === 'granted') {
        setStatus('granted');
        onAccessGranted('startup');
        setIsOpen(false);
      } else {
        setStatus('help');
        setIsOpen(true);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [onAccessGranted]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, [isOpen]);

  if (!isOpen) return null;

  const requestAccess = async () => {
    setStatus('requesting');
    const result = await requestPortableLocalNetworkAccess();
    if (result === 'granted') {
      setStatus('granted');
      onAccessGranted('retry');
      setIsOpen(!isPortableLocalDevelopment);
      return;
    }
    setStatus('help');
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      if (!isPortableLocalDevelopment) handleClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (isPortableLocalDevelopment) {
    return (
      <div ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown} className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="local-network-title">
        <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center gap-3 bg-slate-900 px-5 py-3.5 text-white">
            <Network className="h-5 w-5 shrink-0 text-brand-300" aria-hidden="true" />
            <h2 id="local-network-title" className="text-sm font-bold sm:text-base">
              {uiText(language, 'Local API connection', 'การเชื่อมต่อ API ในเครื่อง', 'ローカル API 接続', '本機 API 連線', '本地 API 连接')}
            </h2>
          </div>
          <div className="space-y-3 p-5">
            <p role="status" className="text-xs leading-5 text-slate-600">
              {uiText(language,
                'SmartRoom could not reach the local API. Make sure the Portable API is running and open SmartRoom at http://127.0.0.1:3000.',
                'SmartRoom เชื่อมต่อกับ API ในเครื่องไม่ได้ โปรดตรวจสอบว่า Portable API กำลังทำงาน และเปิด SmartRoom ที่ http://127.0.0.1:3000',
                'SmartRoom がローカル API に接続できませんでした。Portable API が起動していることを確認し、http://127.0.0.1:3000 で SmartRoom を開いてください。',
                'SmartRoom 無法連線至本機 API。請確認 Portable API 正在執行，並在 http://127.0.0.1:3000 開啟 SmartRoom。',
                'SmartRoom 无法连接本地 API。请确认 Portable API 正在运行，并在 http://127.0.0.1:3000 打开 SmartRoom。')}
            </p>
            <button type="button" onClick={requestAccess} disabled={status === 'requesting'} className="w-full rounded-xl bg-brand-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-70">
              {status === 'requesting'
                ? uiText(language, 'Checking connection…', 'กำลังตรวจสอบการเชื่อมต่อ…', '接続を確認中…', '正在檢查連線…', '正在检查连接…')
                : uiText(language, 'Retry connection', 'ลองเชื่อมต่ออีกครั้ง', '再接続', '重試連線', '重试连接')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allowAccessHelp = uiText(language, 'If no prompt appears, select the lock icon next to the site name, set Local network to Allow, then refresh the page.', 'หากไม่มีหน้าต่างแจ้งเตือน ให้กดไอคอนรูปกุญแจข้างชื่อเว็บไซต์ แล้วตั้งค่า Local network เป็น Allow จากนั้นรีเฟรชหน้าเว็บ', '確認画面が表示されない場合は、サイト名の横の鍵アイコンを選び、「ローカル ネットワーク」を「許可」に設定してページを更新してください。', '如果沒有出現提示，請點選網站名稱旁的鎖頭圖示，將「本機網路」設為「允許」，然後重新整理頁面。', '如果没有出现提示，请点击网站名称旁的锁形图标，将“本地网络”设为“允许”，然后刷新页面。');

  return (
    <div ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown} className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="local-network-title">
      <div className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-2xl flex flex-col">
        <div className="flex items-center justify-between gap-3 bg-slate-900 px-4 sm:px-5 py-3 sm:py-3.5 text-white flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0 pr-2">
            <Network className="h-5 w-5 sm:h-6 sm:w-6 text-brand-300 flex-shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="local-network-title" className="text-sm sm:text-base font-bold truncate">{uiText(language, 'Set up email delivery', 'ตั้งค่าระบบส่งอีเมล', 'メール送信の設定', '設定電子郵件傳送', '设置邮件发送')}</h2>
              <p className="text-[11px] sm:text-xs text-slate-300 truncate">{uiText(language, 'Allow SmartRoom to connect to the company’s internal systems', 'กรุณาอนุญาตให้ SmartRoom เชื่อมต่อกับระบบภายในของบริษัท', 'SmartRoom が社内システムに接続できるようにしてください', '請允許 SmartRoom 連線至公司內部系統', '请允许 SmartRoom 连接公司内部系统')}</p>
            </div>
          </div>
          <button type="button" onClick={handleClose} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white flex-shrink-0" aria-label={uiText(language, 'Close local network access guide', 'ปิดคู่มือการเข้าถึงเครือข่ายภายใน', 'ローカル ネットワークのアクセスガイドを閉じる', '關閉區域網路存取指南', '关闭本地网络访问指南')}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-4 sm:gap-5 p-3.5 sm:p-5 md:grid-cols-[1fr,1.1fr] overflow-y-auto flex-1 min-h-0 custom-scrollbar">
          <div className="space-y-3">
            <p className="text-xs leading-5 text-slate-600">{uiText(language, 'Email delivery uses the internal network. Set it up before booking a room so you can look up email addresses and send booking confirmations.', 'เนื่องจากระบบส่งอีเมลใช้งานผ่านเครือข่ายภายใน กรุณาตั้งค่าก่อนเริ่มจองห้อง เพื่อให้ค้นหาอีเมลและส่งการยืนยันการจองได้', 'メール送信には社内ネットワークを使用します。メールアドレスの検索と予約確認メールの送信ができるよう、予約前に設定してください。', '電子郵件透過內部網路傳送。請在預約會議室前完成設定，以便查詢電子郵件地址並傳送預約確認。', '邮件通过内部网络发送。请在预订会议室前完成设置，以便查询电子邮件地址并发送预订确认。')}</p>
            <div className="rounded-xl border border-brand-100 bg-brand-50 p-3 sm:p-3.5 space-y-2">
              <p className="text-xs font-bold text-brand-900">{uiText(language, 'Step 1: Select Allow', 'ขั้นตอนที่ 1: กดปุ่มอนุญาต', '手順1：アクセスを許可', '步驟 1：選取「允許」', '步骤 1：选择“允许”')}</p>
              <p className="text-[11px] text-brand-800 leading-snug">{uiText(language, 'Select the button below to have your browser request access to the internal network.', 'กดปุ่มด้านล่างเพื่อให้เบราว์เซอร์ขอสิทธิ์การใช้งานเครือข่ายภายใน', '下のボタンを押して、ブラウザーから社内ネットワークへのアクセス許可を求めます。', '選取下方按鈕，讓瀏覽器要求存取內部網路的權限。', '选择下方按钮，让浏览器请求访问内部网络的权限。')}</p>
              <img src={stepOneImage} alt={uiText(language, 'Allow local network access button', 'ปุ่มอนุญาตการเข้าถึงเครือข่ายภายใน', 'ローカル ネットワークへのアクセスを許可するボタン', '允許存取區域網路按鈕', '允许访问本地网络按钮')} className="w-full rounded-lg border border-brand-100 bg-white shadow-sm max-h-28 sm:max-h-36 object-contain mx-auto" />
              <button type="button" onClick={requestAccess} disabled={status === 'requesting'} className="w-full rounded-xl bg-brand-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-70">
                {status === 'requesting' ? uiText(language, 'Requesting browser permission…', 'กำลังขอสิทธิ์จากเบราว์เซอร์…', 'ブラウザーに許可を要求しています…', '正在向瀏覽器要求權限…', '正在向浏览器请求权限…') : uiText(language, 'Allow access to the internal network', 'อนุญาตการเข้าถึงเครือข่ายภายใน', '社内ネットワークへのアクセスを許可', '允許存取內部網路', '允许访问内部网络')}
              </button>
            </div>
            <div role="status" aria-live="polite" aria-atomic="true" className="min-h-6 text-xs">
              {status === 'granted' && <p className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4 flex-shrink-0" />{uiText(language, 'Setup is complete. You can now look up YAGEO email addresses.', 'ตั้งค่าเรียบร้อยแล้ว คุณสามารถค้นหาอีเมล YAGEO ได้', '設定が完了しました。YAGEO のメールアドレスを検索できます。', '設定完成，現在可以查詢 YAGEO 電子郵件地址。', '设置完成，现在可以查询 YAGEO 电子邮件地址。')}</p>}
              {status === 'help' && <p className="text-amber-700 leading-snug">{allowAccessHelp}</p>}
            </div>
            <button
              type="button"
              onClick={handleClose}
              disabled={status !== 'granted'}
              className="w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {uiText(language, 'Continue to SmartRoom', 'เข้าสู่ SmartRoom', 'SmartRoom を開く', '進入 SmartRoom', '进入 SmartRoom')}
            </button>
          </div>
          <div className="space-y-2.5">
            <p className="text-xs font-bold text-slate-900">{uiText(language, 'Step 2: Enable Local network', 'ขั้นตอนที่ 2: เปิด Local network', '手順2：ローカル ネットワークを有効化', '步驟 2：啟用「本機網路」', '步骤 2：启用“本地网络”')}</p>
            <p className="text-xs leading-5 text-slate-600">{allowAccessHelp}</p>
            <img src={permissionGuideImage} alt={uiText(language, 'Browser site permissions menu with Local network access enabled', 'เมนูสิทธิ์เว็บไซต์ของเบราว์เซอร์ที่เปิดการเข้าถึงเครือข่ายภายใน', 'ローカル ネットワークへのアクセスを有効にしたブラウザーのサイト権限メニュー', '瀏覽器的網站權限選單，已啟用區域網路存取', '浏览器的网站权限菜单，已启用本地网络访问')} className="w-full rounded-xl border border-slate-200 shadow-sm max-h-44 sm:max-h-60 object-contain mx-auto" />
          </div>
        </div>
      </div>
    </div>
  );
};

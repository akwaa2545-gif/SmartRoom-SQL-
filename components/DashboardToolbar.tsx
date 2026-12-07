import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock, LayoutGrid } from 'lucide-react';
import { formatDate, localeOf, TRANSLATIONS, uiText, type Language } from '../translations';
import type { DashboardMainView } from './Dashboard';

interface DashboardClockProps {
  language: Language;
  dashboardNow: number;
  isPortable: boolean;
}

export function DashboardCurrentTime({ language, dashboardNow, isPortable }: DashboardClockProps) {
  return (
    <div className="flex shrink-0 select-none items-center space-x-1.5 whitespace-nowrap rounded-xl border border-corporate-line bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600">
      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
      <span>
        {uiText(language, 'Current Time:', 'เวลาปัจจุบัน:', "現在時刻：", "目前時間：", "当前时间：")} <span className="font-mono font-extrabold text-slate-800 text-xs tracking-wider">{new Date(dashboardNow).toLocaleTimeString(localeOf(language), { hourCycle: language === 'en' ? 'h12' : 'h23', ...(isPortable && { timeZone: 'Asia/Bangkok' }) })}</span> {language === 'th' ? 'น.' : ''}
      </span>
    </div>
  );
}

interface DashboardToolbarProps extends DashboardClockProps {
  activeView: DashboardMainView;
  onViewChange: (view: DashboardMainView) => void;
  selectedDateObj: Date;
  onDateChange: (date: string) => void;
  isSubmittingBooking: boolean;
}

export default function DashboardToolbar({
  language, dashboardNow, isPortable, activeView, onViewChange, selectedDateObj, onDateChange, isSubmittingBooking,
}: DashboardToolbarProps) {
  const t = TRANSLATIONS[language];
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarYear, setCalendarYear] = useState(() => {
    return selectedDateObj.getFullYear();
  });
  const [calendarMonth, setCalendarMonth] = useState(() => {
    return selectedDateObj.getMonth();
  });

  useEffect(() => {
    if (isCalendarOpen) {
      const parsed = selectedDateObj;
      if (!isNaN(parsed.getTime())) {
        setCalendarYear(parsed.getFullYear());
        setCalendarMonth(parsed.getMonth());
      }
    }
  }, [selectedDateObj, isCalendarOpen]);

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(calendarYear, calendarMonth, 1);
    const lastDayOfMonth = new Date(calendarYear, calendarMonth + 1, 0);
    const numDays = lastDayOfMonth.getDate();
    const startDayOfWeek = firstDayOfMonth.getDay();

    const days: (Date | null)[] = [];
    for (let i = 0; i < startDayOfWeek; i++) {
      days.push(null);
    }
    for (let d = 1; d <= numDays; d++) {
      days.push(new Date(calendarYear, calendarMonth, d));
    }
    return days;
  }, [calendarYear, calendarMonth]);

  const views = [
    { view: 'status' as const, label: t.statusCards, Icon: LayoutGrid },
    { view: 'timeline' as const, label: t.timelineGrid, Icon: Clock },
  ];

  return (
    <div className="dashboard-toolbar flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-corporate-line pb-2 lg:pb-1">
      <div className="grid w-full grid-cols-2 gap-1.5 rounded-xl border border-corporate-line bg-corporate-header p-1 sm:w-auto">
        {views.map(({ view, label, Icon }) => (
          <button
            key={view}
            type="button"
            onClick={() => onViewChange(view)}
            aria-pressed={activeView === view}
            data-booking-focus-fallback={isPortable && activeView === view ? '' : undefined}
            disabled={view === 'status' && isSubmittingBooking}
            className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:whitespace-nowrap sm:px-4 lg:py-1.5 ${activeView === view
              ? 'border-transparent bg-brand-600 text-white transition-none'
              : 'border-transparent text-corporate-muted transition-colors hover:bg-white hover:text-corporate-ink'
              }`}
          >
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        <DashboardCurrentTime language={language} dashboardNow={dashboardNow} isPortable={isPortable} />
        <div className="relative flex select-none items-center gap-2 rounded-xl border border-corporate-line bg-white px-3 py-1.5">
          <span className="text-xs font-bold text-corporate-muted whitespace-nowrap shrink-0">
            {uiText(language, 'Booking Date:', 'วันที่ต้องการจอง:', "予約日：", "預約日期：", "预订日期：")}
          </span>
          <div className="relative">
            {/* Toggle Button */}
            <button
              type="button"
              id="booking-date-btn"
              aria-expanded={isCalendarOpen}
              disabled={isSubmittingBooking}
              onClick={() => setIsCalendarOpen(!isCalendarOpen)}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-transparent bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              <Calendar className="w-3.5 h-3.5 text-brand-600" />
              <span>
                {formatDate(selectedDateObj, language)}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isPortable ? 'text-brand-600' : 'text-brand-500'} ${isCalendarOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Backdrop to close calendar when clicking outside */}
            {isCalendarOpen && (
              <div
                className="fixed inset-0 z-40 cursor-default"
                onClick={() => setIsCalendarOpen(false)}
              />
            )}

            {/* Custom Calendar Dropdown */}
            {isCalendarOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-corporate-line bg-white p-4 shadow-popover animate-in fade-in zoom-in-95 duration-150">
                {/* Calendar Header */}
                <div className="flex items-center justify-between mb-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (calendarMonth === 0) {
                        setCalendarMonth(11);
                        setCalendarYear(y => y - 1);
                      } else {
                        setCalendarMonth(m => m - 1);
                      }
                    }}
                    className="p-1 hover:bg-slate-100 rounded-lg text-slate-650 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-extrabold text-slate-800">
                    {language === 'th'
                      ? `${['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'][calendarMonth]} ${calendarYear + 543}`
                      : new Intl.DateTimeFormat(localeOf(language), { month: 'long', year: 'numeric' }).format(new Date(calendarYear, calendarMonth))
                    }
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (calendarMonth === 11) {
                        setCalendarMonth(0);
                        setCalendarYear(y => y + 1);
                      } else {
                        setCalendarMonth(m => m + 1);
                      }
                    }}
                    className="p-1 hover:bg-slate-100 rounded-lg text-slate-650 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Weekdays Grid */}
                <div className="grid grid-cols-7 gap-1 text-center mb-1 text-[11px] font-bold text-slate-400">
                  {(language === 'th' ? ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'] : language === 'en' ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] : Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(language, { weekday: 'short' }).format(new Date(2024, 0, 7 + day)))).map((day, idx) => (
                    <div key={idx} className="py-1">
                      {day}
                    </div>
                  ))}
                </div>

                {/* Days Grid */}
                <div className="grid grid-cols-7 gap-1 text-center">
                  {calendarDays.map((day, idx) => {
                    if (!day) {
                      return <div key={`empty-${idx}`} />;
                    }

                    const isSelected =
                      day.getDate() === selectedDateObj.getDate() &&
                      day.getMonth() === selectedDateObj.getMonth() &&
                      day.getFullYear() === selectedDateObj.getFullYear();

                    const today = new Date();
                    const isTodayDay =
                      day.getDate() === today.getDate() &&
                      day.getMonth() === today.getMonth() &&
                      day.getFullYear() === today.getFullYear();

                    return (
                      <button
                        key={`${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const y = day.getFullYear();
                          const m = String(day.getMonth() + 1).padStart(2, '0');
                          const d = String(day.getDate()).padStart(2, '0');
                          onDateChange(`${y}-${m}-${d}`);
                          setIsCalendarOpen(false);
                        }}
                        className={`py-1 text-xs font-semibold rounded-lg transition-all active:scale-95 ${isSelected
                          ? 'bg-brand-600 text-white font-bold animate-in fade-in duration-100'
                          : isTodayDay
                            ? 'bg-slate-100 text-brand-600 font-bold border border-brand-200'
                            : 'hover:bg-slate-100 text-slate-700'
                          }`}
                      >
                        {day.getDate()}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

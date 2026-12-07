import React, { useId, useRef, useState } from 'react';
import { FileText, UserRound } from 'lucide-react';
import { getBookingDepartmentClass } from '../bookingVisualStyles';
import { formatTimeRange, TRANSLATIONS, uiText, type Language } from '../translations';
import type { Booking } from '../types';
import type { BookingDisplayState } from '../utils/bookingStatus';
import { HOUR_MS } from '../utils/portableTimeline';
import BookingCardDetails from './BookingCardDetails';

interface BookingCardProps {
  booking: Booking;
  language: Language;
  status: BookingDisplayState;
  statusLabel: string;
  statusTooltip?: string;
  showTime?: boolean;
  className?: string;
  organizerAdornment?: React.ReactNode;
  mascot?: React.ReactNode;
  ownerAction?: React.ReactNode;
  condensed?: boolean;
  portableTimeline?: boolean;
}

const statusColors: Record<BookingDisplayState, string> = {
  noCheckIn: 'border-rose-200 bg-rose-50 text-rose-800',
  pending: 'border-orange-200 bg-orange-50 text-orange-800',
  waitForVerify: 'border-amber-200 bg-amber-50 text-amber-900',
  verified: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  roomInUse: 'border-rose-200 bg-rose-50 text-rose-800',
  used: 'border-slate-200 bg-slate-50 text-slate-700',
  confirmed: 'border-amber-200 bg-amber-50 text-amber-900',
  rejected: 'border-rose-200 bg-rose-50 text-rose-800',
};

export default function BookingCard({
  booking, language, status, statusLabel, statusTooltip, showTime = false, className = '', organizerAdornment, mascot, ownerAction, condensed = false, portableTimeline = false,
}: BookingCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const title = booking.title || '-';
  const organizer = booking.organizer || booking.emailDisplayName || '-';
  const departmentClass = getBookingDepartmentClass(booking.department, { context: 'card' });
  const isTimeline = !showTime;
  const surfaceClass = isTimeline ? getBookingDepartmentClass(booking.department, { context: 'timelineCard' }) : departmentClass;
  const hasDetailsTrigger = showTime && Boolean(ownerAction || condensed);
  const bookingDuration = +booking.endTime - +booking.startTime;
  const showSummaryTime = portableTimeline && (bookingDuration !== HOUR_MS || +booking.startTime % HOUR_MS !== 0);
  const detailsLabel = uiText(language, 'Booking details', 'รายละเอียดการจอง', '予約の詳細', '預約詳細資料', '预订详情');
  const renderStatusBadge = () => (
      <span title={statusTooltip ? `${statusLabel}\n${statusTooltip}` : statusLabel} className={`booking-card-status inline-flex max-w-full shrink-0 items-center gap-1 rounded-full border px-1.5 text-[9px] font-semibold leading-3 ${statusColors[status]}`}>
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
        <span className="min-w-0 truncate"><span className="sr-only">{TRANSLATIONS[language].bookingStatus} </span>{statusLabel}</span>
      </span>
  );
  const titleClass = `block min-w-0 flex-1 truncate text-left font-bold ${isTimeline ? 'text-xs leading-3' : 'text-xs'}`;
  return (
    <>
      <div
        data-details-open={showTime && detailsOpen ? 'true' : undefined}
        className={`booking-card relative flex min-w-0 flex-col rounded-lg border border-solid border-l-[3px] text-left leading-tight ${isTimeline ? 'booking-timeline-card shrink-0 grow overflow-hidden px-1.5 py-px focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600' : 'status-booking-card px-2 py-1.5'} ${condensed ? 'booking-card-compact' : ''} ${portableTimeline ? 'booking-card-portable-timeline' : ''} ${surfaceClass} ${className}`}
      >
        <div className="booking-card-information flex min-w-0 flex-1 flex-col">
          <div className="booking-info-row booking-info-purpose flex min-w-0 items-center gap-1.5">
            <FileText aria-hidden="true" className="h-3 w-3 shrink-0 opacity-75" />
            {hasDetailsTrigger ? (
              <button ref={triggerRef} type="button" title={title} aria-expanded={detailsOpen} aria-controls={panelId}
                className={`${titleClass} rounded-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600`}
                onClick={event => { event.stopPropagation(); setDetailsOpen(open => !open); }}>
                <span className="sr-only">{detailsLabel}: </span>{title}
              </button>
            ) : <p className={titleClass} title={showTime ? title : undefined}>{title}</p>}
            {showTime && (
              <span className="shrink-0 whitespace-nowrap text-[10px] font-medium tabular-nums">
                {formatTimeRange(booking.startTime, booking.endTime, language)}
              </span>
            )}
          </div>
          <div className="booking-card-organizer flex min-w-0 flex-1 items-stretch gap-1.5 text-[11px] font-medium leading-3">
            <div className="booking-info-row flex min-w-0 flex-1 items-center gap-1.5">
              <UserRound aria-hidden="true" className="h-3 w-3 shrink-0 opacity-75" />
              <p className="min-w-0 truncate" title={showTime ? organizer : undefined}>{organizer}</p>
              {organizerAdornment && <span className="shrink-0">{organizerAdornment}</span>}
              {isTimeline && mascot && (
                <span className="pointer-events-none relative h-3 w-5 shrink-0">
                  <span className="absolute -top-2.5 left-0 origin-left scale-50">{mascot}</span>
                </span>
              )}
            </div>
            {showTime && <div className="flex max-w-[65%] shrink-0 self-center">{renderStatusBadge()}</div>}
          </div>
          {showSummaryTime && (
            <span className="booking-card-summary-time hidden truncate text-[11px] font-medium tabular-nums">
              {formatTimeRange(booking.startTime, booking.endTime, language)}
            </span>
          )}
          {isTimeline && (
            <BookingCardDetails booking={booking} language={language} compact deskAction={ownerAction} />
          )}
        </div>
        {showTime && (
          <div id={panelId} className="booking-card-expansion" onKeyDown={event => {
            if (event.key === 'Escape') { setDetailsOpen(false); triggerRef.current?.focus(); }
          }}>
            <div className="min-h-0 overflow-hidden">
              <div className="grid gap-1 pt-1">
                <BookingCardDetails booking={booking} language={language} />
                {mascot && <div>{mascot}</div>}
                {ownerAction && <div onFocus={() => setDetailsOpen(true)}>{ownerAction}</div>}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

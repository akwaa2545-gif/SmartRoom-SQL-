import React, { useCallback, useId, useRef, useState } from 'react';
import { FileText, UserRound } from 'lucide-react';
import { getBookingDepartmentClass } from '../bookingVisualStyles';
import { formatTimeRange, TRANSLATIONS, uiText, type Language } from '../translations';
import type { Booking } from '../types';
import type { BookingDisplayState } from '../utils/bookingStatus';
import { HOUR_MS } from '../utils/portableTimeline';
import BookingCardDetails from './BookingCardDetails';
import BookingCardPopover, { hasTruncatedBookingText } from './BookingCardPopover';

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

const timelineStatusColors: Record<BookingDisplayState, string> = {
  noCheckIn: 'border-rose-300 bg-rose-100 text-rose-900',
  pending: 'border-orange-300 bg-orange-100 text-orange-900',
  waitForVerify: 'border-amber-300 bg-amber-100 text-amber-900',
  verified: 'border-cyan-300 bg-cyan-100 text-cyan-900',
  roomInUse: 'border-rose-300 bg-rose-100 text-rose-900',
  used: 'border-indigo-300 bg-indigo-100 text-indigo-900',
  confirmed: 'border-emerald-300 bg-emerald-100 text-emerald-900',
  rejected: 'border-red-300 bg-red-100 text-red-900',
};

export default function BookingCard({
  booking, language, status, statusLabel, statusTooltip, showTime = false, className = '', organizerAdornment, mascot, ownerAction, condensed = false, portableTimeline = false,
}: BookingCardProps) {
  const [hoverAnchor, setHoverAnchor] = useState<HTMLDivElement | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const dismiss = useCallback(() => {
    setHoverAnchor(null);
    setDetailsOpen(false);
  }, []);
  const title = booking.title || '-';
  const organizer = booking.organizer || booking.emailDisplayName || '-';
  const departmentClass = getBookingDepartmentClass(booking.department, { context: 'card' });
  const isTimeline = !showTime;
  const surfaceClass = isTimeline ? getBookingDepartmentClass(booking.department, { context: 'timelineCard' }) : departmentClass;
  const badgeClass = (isTimeline ? timelineStatusColors : statusColors)[status];
  const hasDetailsTrigger = Boolean(ownerAction || condensed || portableTimeline);
  const showSummaryTime = portableTimeline &&
    (+booking.endTime - +booking.startTime !== HOUR_MS || +booking.startTime % HOUR_MS !== 0);
  const canShowPopover = (card: HTMLElement) => hasDetailsTrigger || hasTruncatedBookingText(card);
  const detailsLabel = uiText(language, 'Booking details', 'รายละเอียดการจอง', '予約の詳細', '預約詳細資料', '预订详情');
  const renderStatusBadge = () => (
      <span title={statusTooltip ? `${statusLabel}\n${statusTooltip}` : statusLabel} className={`booking-card-status inline-flex max-w-full shrink-0 items-center gap-1 rounded-full border px-1.5 text-[9px] font-semibold leading-3 ${badgeClass}`}>
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
        <span className="booking-card-status-label min-w-0"><span className="sr-only">{TRANSLATIONS[language].bookingStatus} </span>{statusLabel}</span>
      </span>
  );
  const titleClass = `block min-w-0 flex-1 truncate text-left font-bold ${isTimeline ? 'text-xs leading-3' : 'text-xs'}`;
  const toggleDetails = () => {
    if (detailsOpen) {
      dismiss();
      return;
    }
    setDetailsOpen(true);
    if (isTimeline) setHoverAnchor(cardRef.current);
  };

  return (
    <>
      <div
        ref={cardRef}
        tabIndex={isTimeline && !hasDetailsTrigger ? 0 : undefined}
        aria-describedby={isTimeline && hoverAnchor && !hasDetailsTrigger ? panelId : undefined}
        data-details-open={showTime && detailsOpen ? 'true' : undefined}
        onFocus={isTimeline && !hasDetailsTrigger ? event => {
          if (canShowPopover(event.currentTarget)) setHoverAnchor(event.currentTarget);
        } : undefined}
        onBlur={isTimeline && !hasDetailsTrigger ? dismiss : undefined}
        onPointerEnter={isTimeline ? event => {
          if (event.pointerType !== 'touch' && event.buttons === 0 && canShowPopover(event.currentTarget)) {
            setHoverAnchor(event.currentTarget);
          }
        } : undefined}
        onPointerLeave={showTime ? undefined : event => {
          if (!detailsOpen && !panelRef.current?.contains(document.activeElement) &&
              !(event.relatedTarget instanceof Node && panelRef.current?.contains(event.relatedTarget))) dismiss();
        }}
        className={`booking-card relative flex min-w-0 flex-col rounded-lg border border-solid border-l-[3px] text-left leading-tight ${isTimeline ? 'booking-timeline-card shrink-0 grow overflow-hidden px-1.5 py-px focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600' : 'status-booking-card px-2 py-1.5'} ${condensed ? 'booking-card-compact' : ''} ${portableTimeline ? 'booking-card-portable-timeline' : ''} ${surfaceClass} ${className}`}
      >
        <div className="booking-card-information flex min-w-0 flex-1 flex-col">
          <div className="booking-info-row booking-info-purpose flex min-w-0 items-center gap-1.5">
            <FileText aria-hidden="true" className="h-3 w-3 shrink-0 opacity-75" />
            {hasDetailsTrigger ? (
              <button ref={triggerRef} type="button" title={title} aria-expanded={isTimeline ? Boolean(hoverAnchor) : detailsOpen}
                aria-haspopup={isTimeline ? 'dialog' : undefined}
                aria-controls={isTimeline && !hoverAnchor ? undefined : panelId}
                className={`${titleClass} rounded-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600`}
                onClick={event => { event.stopPropagation(); toggleDetails(); }}>
                <span className="sr-only">{detailsLabel}: </span>{title}
              </button>
            ) : <p className={titleClass} title={title}>{title}</p>}
            {showTime && (
              <span className="shrink-0 whitespace-nowrap text-[10px] font-medium tabular-nums">
                {formatTimeRange(booking.startTime, booking.endTime, language)}
              </span>
            )}
          </div>
          <div className="booking-card-organizer flex min-w-0 flex-1 items-stretch gap-1.5 text-[11px] font-medium leading-3">
            <div className="booking-info-row flex min-w-0 flex-1 items-center gap-1.5">
              <UserRound aria-hidden="true" className="h-3 w-3 shrink-0 opacity-75" />
              <p className="min-w-0 truncate" title={organizer}>{organizer}</p>
              {organizerAdornment && <span className="shrink-0">{organizerAdornment}</span>}
            </div>
          </div>
          {showSummaryTime && (
            <span className="booking-card-summary-time hidden truncate text-[11px] font-medium tabular-nums">
              {formatTimeRange(booking.startTime, booking.endTime, language)}
            </span>
          )}
          {isTimeline && <BookingCardDetails booking={booking} language={language} compact />}
        </div>
        {showTime && (
          <div id={panelId} className="booking-card-expansion" onKeyDown={event => {
            if (event.key === 'Escape') { dismiss(); triggerRef.current?.focus(); }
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
        <div className="mt-auto flex justify-end">{renderStatusBadge()}</div>
      </div>
      {isTimeline && hoverAnchor && (
        <BookingCardPopover
          anchor={hoverAnchor}
          panelRef={panelRef}
          id={panelId}
          departmentClass={departmentClass}
          pinned={detailsOpen}
          interactive={hasDetailsTrigger}
          triggerRef={triggerRef}
          label={detailsLabel}
          onDismiss={dismiss}
          children={(
            <div className="space-y-1.5">
              <div className="grid gap-1">
                <p className="booking-info-row booking-info-purpose flex items-start gap-1.5 text-xs font-bold"><FileText aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 opacity-75" />{title}</p>
                <p className="booking-info-row flex items-start gap-1.5 text-[11px] font-medium"><UserRound aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 opacity-75" />{organizer}</p>
              </div>
              <BookingCardDetails booking={booking} language={language} />
              <div className="flex flex-wrap items-end gap-1.5">
                {ownerAction}
                {mascot}
                <div className="ml-auto">{renderStatusBadge()}</div>
              </div>
            </div>
          )}
        />
      )}
    </>
  );
}

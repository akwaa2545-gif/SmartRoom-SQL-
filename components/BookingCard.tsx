import React, { useCallback, useId, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import { getBookingDepartmentClass } from '../bookingVisualStyles';
import { formatTimeRange, TRANSLATIONS, type Language } from '../translations';
import type { Booking } from '../types';
import type { BookingDisplayState } from '../utils/bookingStatus';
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
  ownerLabel?: string;
  ownerAction?: React.ReactNode;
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
  booking, language, status, statusLabel, statusTooltip, showTime = false, className = '', organizerAdornment, mascot, ownerLabel, ownerAction,
}: BookingCardProps) {
  const [hoverAnchor, setHoverAnchor] = useState<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const dismiss = useCallback(() => setHoverAnchor(null), []);
  const title = booking.title || '-';
  const organizer = booking.organizer || booking.emailDisplayName || '-';
  const departmentClass = getBookingDepartmentClass(booking.department, { context: 'card' });
  const isTimeline = !showTime;
  const renderStatusBadge = (fullText = false) => {
    const compact = isTimeline && !fullText;
    return (
      <span title={statusTooltip ? `${statusLabel}\n${statusTooltip}` : statusLabel} className={`inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-left font-semibold ${compact ? 'text-[10px]' : 'text-[9px]'} ${statusColors[status]}`}>
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
        <span className={fullText ? undefined : 'min-w-0 truncate'}><span className="sr-only">{TRANSLATIONS[language].bookingStatus} </span>{statusLabel}</span>
      </span>
    );
  };

  return (
    <>
      <div
        aria-describedby={isTimeline && hoverAnchor ? panelId : undefined}
        onPointerEnter={isTimeline ? event => {
          if (event.pointerType !== 'touch' && event.buttons === 0 && hasTruncatedBookingText(event.currentTarget)) {
            setHoverAnchor(event.currentTarget);
          }
        } : undefined}
        onPointerLeave={showTime ? undefined : event => {
          if (!(event.relatedTarget instanceof Node && panelRef.current?.contains(event.relatedTarget))) dismiss();
        }}
        onPointerCancel={showTime ? undefined : dismiss}
        onPointerDown={showTime ? undefined : dismiss}
        className={`booking-card relative min-w-0 rounded-lg border border-solid border-l-[3px] py-1.5 text-left leading-tight ${isTimeline ? 'overflow-hidden px-2.5' : 'px-2'} ${departmentClass} ${className}`}
      >
        <div className="flex min-w-0 items-baseline gap-2">
          <p className={`min-w-0 flex-1 truncate font-bold ${isTimeline ? 'text-[13px] leading-4' : 'text-xs'}`} title={title}>{title}</p>
          {showTime && (
            <span className="shrink-0 whitespace-nowrap text-[10px] font-medium tabular-nums text-slate-600">
              {formatTimeRange(booking.startTime, booking.endTime, language)}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5">
          <div className={`flex min-w-0 flex-1 items-center gap-1 font-medium ${isTimeline ? 'text-xs leading-4' : 'text-[11px]'}`}>
            <UserRound aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-500" />
            <p className="min-w-0 truncate" title={organizer}>{organizer}</p>
            {organizerAdornment && <span className="shrink-0">{organizerAdornment}</span>}
          </div>
          {ownerLabel && (
            <span className="shrink-0 self-center whitespace-nowrap rounded-full bg-slate-900/5 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700">
              {ownerLabel}
            </span>
          )}
          {showTime && (
            <div className="booking-card-status flex min-w-0 max-w-[55%] justify-end">
              {renderStatusBadge()}
            </div>
          )}
          {ownerAction}
        </div>
        {isTimeline && (
          <div className="mt-1">
            <BookingCardDetails booking={booking} language={language} statusBadge={renderStatusBadge()} compact />
          </div>
        )}
        {showTime && (
          <div className="booking-card-expansion">
            <div className="min-h-0 overflow-hidden [&>*]:pt-1.5">
              <BookingCardDetails booking={booking} language={language} mascot={mascot} />
            </div>
          </div>
        )}
      </div>
      {isTimeline && hoverAnchor && (
        <BookingCardPopover
          anchor={hoverAnchor}
          panelRef={panelRef}
          id={panelId}
          departmentClass={departmentClass}
          onDismiss={dismiss}
          children={(
            <div className="space-y-1.5">
              <div>
                <p className="text-xs font-bold">{title}</p>
                <p className="mt-0.5 text-[11px] font-medium">{organizer}</p>
              </div>
              <BookingCardDetails booking={booking} language={language} mascot={mascot} statusBadge={renderStatusBadge(true)} />
            </div>
          )}
        />
      )}
    </>
  );
}

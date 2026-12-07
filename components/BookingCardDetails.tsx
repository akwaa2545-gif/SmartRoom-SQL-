import React from 'react';
import { Briefcase, Building2, Hash } from 'lucide-react';
import type { Booking } from '../types';
import { formatDepartment, TRANSLATIONS, type Language } from '../translations';

interface BookingCardDetailsProps {
  booking: Booking;
  language: Language;
  compact?: boolean;
  deskAction?: React.ReactNode;
}

function recordedValue(value?: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed !== '-' ? trimmed : '';
}

export default function BookingCardDetails({ booking, language, compact = false, deskAction }: BookingCardDetailsProps) {
  const t = TRANSLATIONS[language];
  const fields = [
    { icon: Briefcase, label: t.jobPosition, value: recordedValue(booking.emailJobTitle) },
    { icon: Building2, label: t.department, value: formatDepartment(recordedValue(booking.department)) },
    { icon: Hash, label: t.deskNumber, value: recordedValue(booking.deskNumber), action: deskAction },
  ].filter(({ value, action }) => value || action);
  if (!fields.length) return null;

  return (
    <div className={compact ? 'booking-card-inline-details' : 'grid gap-1 text-[11px] leading-4'}>
      {fields.map(({ icon: Icon, label, value, action }) => (
        <div key={label} className={`booking-info-row flex min-w-0 gap-1.5 ${compact ? 'items-center text-[11px] leading-3' : 'items-start'} ${action ? 'booking-card-desk-action' : ''}`}>
          {value && (
            <>
              <Icon aria-hidden="true" className={`h-3 w-3 shrink-0 opacity-75 ${compact ? '' : 'mt-0.5'}`} />
              <span className={compact ? 'min-w-0 truncate' : 'min-w-0'}>
                <span className="sr-only">{label} </span>{value}
              </span>
            </>
          )}
          {action && <div className="relative z-10 ml-auto shrink-0">{action}</div>}
        </div>
      ))}
    </div>
  );
}

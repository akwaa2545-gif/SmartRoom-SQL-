import React from 'react';
import { Briefcase, Building2, Hash } from 'lucide-react';
import type { Booking } from '../types';
import { formatDepartment, TRANSLATIONS, type Language } from '../translations';

interface BookingCardDetailsProps {
  booking: Booking;
  language: Language;
  compact?: boolean;
}

function recordedValue(value?: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed !== '-' ? trimmed : '';
}

export default function BookingCardDetails({ booking, language, compact = false }: BookingCardDetailsProps) {
  const t = TRANSLATIONS[language];
  const fields = [
    { icon: Briefcase, label: t.jobPosition, value: recordedValue(booking.emailJobTitle) },
    { icon: Building2, label: t.department, value: formatDepartment(recordedValue(booking.department)) },
    { icon: Hash, label: t.deskNumber, value: recordedValue(booking.deskNumber) },
  ].filter(({ value }) => value);
  if (!fields.length) return null;

  return (
    <div className={`grid ${compact ? 'gap-px text-[11px] leading-3' : 'gap-1 text-[11px] leading-4'}`}>
      {fields.map(({ icon: Icon, label, value }) => (
        <div key={label} className="flex min-w-0 items-start gap-1.5">
          <Icon aria-hidden="true" className={`h-3 w-3 shrink-0 text-slate-500 ${compact ? '' : 'mt-0.5'}`} />
          <span className={compact ? 'min-w-0 truncate' : 'min-w-0'}>
            <span className="sr-only">{label} </span>{value}
          </span>
        </div>
      ))}
    </div>
  );
}

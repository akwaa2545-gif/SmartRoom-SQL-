import React from 'react';
import { Briefcase, Building2, Hash } from 'lucide-react';
import type { Booking } from '../types';
import { formatDepartment, formatDepartmentName, TRANSLATIONS, type Language } from '../translations';

interface BookingCardDetailsProps {
  booking: Booking;
  language: Language;
  statusBadge?: React.ReactNode;
  mascot?: React.ReactNode;
  compact?: boolean;
}

function recordedValue(value?: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed !== '-' ? trimmed : '';
}

export default function BookingCardDetails({ booking, language, statusBadge, mascot, compact = false }: BookingCardDetailsProps) {
  const t = TRANSLATIONS[language];
  const jobPosition = recordedValue(booking.emailJobTitle);
  const departmentValue = recordedValue(booking.department);
  const department = compact ? formatDepartment(departmentValue) : formatDepartmentName(departmentValue);
  const deskNumber = recordedValue(booking.deskNumber);
  if (!jobPosition && !department && !deskNumber && !statusBadge && !mascot) return null;
  const valueClass = compact ? 'min-w-0 truncate' : 'min-w-0';

  return (
    <div className={compact ? 'space-y-0.5 text-[11px] leading-[14px]' : 'space-y-1 text-[10px] leading-snug'}>
      {jobPosition && (
        <div className="flex min-w-0 items-start gap-1">
          <Briefcase aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-500" />
          <span className={valueClass}><span className="sr-only">{t.jobPosition} </span>{jobPosition}</span>
        </div>
      )}
      {department && (
        <div className="flex min-w-0 items-start gap-1">
          <Building2 aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-500" />
          <span className={valueClass}><span className="sr-only">{t.department} </span>{department}</span>
        </div>
      )}
      {(deskNumber || mascot || statusBadge) && (
        <div className={`flex min-w-0 items-end gap-1.5 ${compact ? '' : 'flex-wrap'}`}>
          {deskNumber && (
            <span className={`inline-flex min-w-0 items-center gap-1 tabular-nums ${compact ? 'max-w-[48%] shrink-0' : ''}`}>
              <Hash aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-500" />
              <span className={valueClass}><span className="sr-only">{t.deskNumber} </span>{deskNumber}</span>
            </span>
          )}
          {mascot && <span className="shrink-0">{mascot}</span>}
          {statusBadge && <span className="ml-auto flex min-w-0 max-w-full">{statusBadge}</span>}
        </div>
      )}
    </div>
  );
}

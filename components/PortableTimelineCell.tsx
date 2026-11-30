import React, { type PointerEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { localeOf, TRANSLATIONS, uiText, type Language } from '../translations';
import { HOUR_MS, MINUTE_MS, type FreeFragment, type Segment, type TimeSpan } from '../utils/portableTimeline';
import { getPortableBookingEndedLabel } from '../utils/portableBookingPresentation';

export function formatPortableClock(time: number, language: Language) {
  return new Intl.DateTimeFormat(localeOf(language), {
    timeZone: 'Asia/Bangkok', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
    ...(time % 60_000 !== 0 && { second: '2-digit' }),
  }).format(new Date(time));
}

export function formatPortableInterval(span: TimeSpan, language: Language) {
  return `${formatPortableClock(span.start, language)} – ${formatPortableClock(span.end, language)}`;
}

// At the minimum hourly column width, 12 minutes gives the target about 35 pixels.
export function needsPortableFragmentLane(fragment: FreeFragment) {
  return fragment.end - fragment.start < 12 * MINUTE_MS;
}

const segmentStyles: Record<Segment['kind'], string> = {
  booked: 'bg-sky-700',
  ended: 'bg-sky-400',
  elapsed: 'bg-slate-400',
  available: 'bg-availability-border',
  unavailable: 'bg-slate-600',
};

interface Props {
  roomName: string;
  slot: TimeSpan;
  segments: Segment[];
  fragments: FreeFragment[];
  selected: FreeFragment[];
  cards: { id: string; interval: TimeSpan; hasFreeLane: boolean; content: ReactNode }[];
  occupied: boolean;
  language: Language;
  disabled: boolean;
  onPointerDown: (event: PointerEvent<HTMLButtonElement>, fragment: FreeFragment) => void;
  onToggle: (fragment: FreeFragment, button: HTMLButtonElement, selected: boolean) => void;
}

export default function PortableTimelineCell({
  roomName, slot, segments, fragments, selected, cards, occupied, language, disabled, onPointerDown, onToggle,
}: Props) {
  const labels: Record<Segment['kind'], string> = {
    booked: uiText(language, 'Booked', 'จองแล้ว', '予約済み', '已預約', '已预订'),
    ended: getPortableBookingEndedLabel(language),
    elapsed: uiText(language, 'Passed', 'หมดเวลา', '経過済み', '已過期', '已过期'),
    available: uiText(language, 'Available', 'ว่าง', '空き', '可預約', '可预订'),
    unavailable: uiText(language, 'Unavailable', 'ไม่ว่าง', '予約不可', '無法預約', '无法预订'),
  };
  const bookNow = uiText(language, 'Book Now', 'จองตอนนี้', '今すぐ予約', '立即預約', '立即预订');
  const selectedLabel = TRANSLATIONS[language].timelineSlotSelected;
  const percent = (length: number) => `${length / HOUR_MS * 100}%`;
  const selection = segments.filter(segment => segment.kind === 'available').flatMap(segment =>
    selected.map(item => ({ start: Math.max(segment.start, item.start), end: Math.min(segment.end, item.end) }))
      .filter(span => span.start < span.end),
  );
  const isWholeFree = fragments.length === 1 && fragments[0].end - fragments[0].start === HOUR_MS;
  const emptyLabel = segments.every(segment => segment.kind === segments[0]?.kind) && segments[0] ? labels[segments[0].kind] : null;

  return (
    <td className="relative border-r border-corporate-line timeline-grid-slot" data-elapsed={emptyLabel === labels.elapsed}>
      <div className={`timeline-slot-surface flex h-[6.5rem] min-w-0 flex-col gap-0.5 rounded-md border border-corporate-line p-0.5 ${emptyLabel === labels.elapsed ? 'bg-corporate-header' : 'bg-corporate-canvas'}`}>
        <div className="timeline-slot-track relative flex h-2 shrink-0 overflow-hidden rounded-sm bg-corporate-header lg:h-1.5">
          {segments.map(segment => (
            <span key={segment.start} data-segment={segment.kind} role="img" aria-label={`${labels[segment.kind]} · ${formatPortableInterval(segment, language)}`}
              title={`${labels[segment.kind]} · ${formatPortableInterval(segment, language)}`}
              className={`h-full shrink-0 ${segmentStyles[segment.kind]}`}
              style={{ width: percent(segment.end - segment.start) }} />
          ))}
          {selection.map(span => (
            <span key={span.start} aria-hidden="true" className="pointer-events-none absolute inset-y-0 bg-brand-600"
              style={{ left: percent(span.start - slot.start), width: percent(span.end - span.start) }} />
          ))}
        </div>
        {cards.length > 0 && (
          <div className="timeline-booking-stack flex min-h-0 min-w-0 flex-1 flex-col gap-px overflow-y-auto">
            {cards.map(({ id, interval, hasFreeLane, content }) => (
              <div key={id} className="portable-timeline-booking" data-free-lane={hasFreeLane}
                style={{
                  '--booking-left': percent(interval.start - slot.start),
                  '--booking-width': percent(interval.end - interval.start),
                } as React.CSSProperties}>
                {content}
              </div>
            ))}
          </div>
        )}
        {fragments.length > 0 && (
          <div className={`flex min-w-0 gap-0.5 overflow-x-auto px-px py-px ${occupied ? 'timeline-slot-partial shrink-0' : 'flex-1'}`}
            data-aligned={occupied && fragments.every(fragment => !needsPortableFragmentLane(fragment))}>
            {fragments.map(fragment => {
              const pressed = selected.some(item => item.end === fragment.end && (item.bookNow || item.start === fragment.start));
              const interval = formatPortableInterval(fragment, language);
              const label = `${roomName} · ${pressed ? selectedLabel : fragment.bookNow ? bookNow : labels.available} · ${interval}`;
              return (
                <button key={fragment.end} type="button" data-timeline-slot={fragment.hour} data-timeline-fragment={fragment.end}
                  aria-pressed={pressed} aria-label={label} title={label} disabled={disabled}
                  onPointerDown={event => onPointerDown(event, fragment)}
                  onClick={event => onToggle(fragment, event.currentTarget, pressed)}
                  style={{
                    flexGrow: fragment.end - fragment.start,
                    '--fragment-left': percent(fragment.start - slot.start),
                    '--fragment-width': percent(fragment.end - fragment.start),
                  } as React.CSSProperties}
                  className={`min-h-7 min-w-8 basis-0 touch-manipulation select-none truncate rounded border px-1 text-center text-[10px] font-semibold focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-60 ${pressed
                    ? 'border-brand-700 bg-brand-600 text-white focus-visible:ring-white'
                    : 'border-availability-border bg-availability-hover text-availability-ink hover:bg-availability-surface focus-visible:ring-brand-600'}`}>
                  {pressed ? (
                    <span className="flex min-w-0 items-center justify-center gap-1">
                      <Check aria-hidden="true" className="h-3 w-3 shrink-0" />
                      <span className="truncate">{isWholeFree ? selectedLabel : `${selectedLabel} · ${interval}`}</span>
                    </span>
                  ) : isWholeFree ? labels.available : interval}
                </button>
              );
            })}
          </div>
        )}
        {cards.length === 0 && fragments.length === 0 && emptyLabel &&
          <p className={`flex flex-1 items-center justify-center text-[10px] font-semibold text-corporate-muted ${occupied ? 'lg:hidden' : ''}`}>{emptyLabel}</p>}
      </div>
    </td>
  );
}

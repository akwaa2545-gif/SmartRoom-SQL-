import React, { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';

export function hasTruncatedBookingText(card: HTMLElement): boolean {
  return Array.from(card.querySelectorAll<HTMLElement>('.truncate'))
    .some(field => field.clientWidth > 0 && field.scrollWidth > field.clientWidth);
}

interface BookingCardPopoverProps {
  anchor: HTMLDivElement;
  panelRef: React.RefObject<HTMLDivElement | null>;
  id: string;
  departmentClass: string;
  pinned: boolean;
  interactive: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  label: string;
  onDismiss: () => void;
  children: React.ReactNode;
}

export default function BookingCardPopover({ anchor, panelRef, id, departmentClass, pinned, interactive, triggerRef, label, onDismiss, children }: BookingCardPopoverProps) {
  useLayoutEffect(() => {
    if (pinned) {
      const panel = panelRef.current;
      (panel?.querySelector('button') ?? panel)?.focus({ preventScroll: true });
    }
  }, [pinned, panelRef]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const positionPanel = () => {
      if (!interactive && !hasTruncatedBookingText(anchor)) {
        onDismiss();
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const margin = 8;
      const viewportWidth = document.documentElement.clientWidth;
      const width = Math.min(Math.max(280, rect.width), viewportWidth - margin * 2);
      panel.style.width = `${width}px`;
      panel.style.left = `${Math.max(margin, Math.min(rect.left, viewportWidth - width - margin))}px`;

      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      const contentHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const placeBelow = below >= contentHeight || below >= above;
      panel.style.maxHeight = `${Math.max(0, placeBelow ? below : above)}px`;
      panel.style.top = `${placeBelow ? rect.bottom : rect.top - panel.offsetHeight}px`;
    };

    positionPanel();
    const observer = new ResizeObserver(positionPanel);
    observer.observe(anchor);
    observer.observe(panel);
    const dismissOnScroll = (event: Event) => {
      if (event.target !== panel) onDismiss();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.activeElement?.closest('dialog[open]')) return;
      if (panel.contains(document.activeElement)) triggerRef.current?.focus({ preventScroll: true });
      onDismiss();
    };
    const dismissOnOutsidePress = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.contains(event.target) && !panel.contains(event.target) &&
          !(event.target instanceof Element && event.target.closest('dialog[open]'))) onDismiss();
    };
    window.addEventListener('resize', positionPanel);
    window.addEventListener('scroll', dismissOnScroll, true);
    window.addEventListener('keydown', dismissOnEscape);
    window.addEventListener('pointerdown', dismissOnOutsidePress);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionPanel);
      window.removeEventListener('scroll', dismissOnScroll, true);
      window.removeEventListener('keydown', dismissOnEscape);
      window.removeEventListener('pointerdown', dismissOnOutsidePress);
    };
  }, [anchor, panelRef, interactive, triggerRef, onDismiss]);

  return createPortal(
    <div
      ref={panelRef}
      id={id}
      role={interactive ? 'dialog' : 'tooltip'}
      aria-label={interactive ? label : undefined}
      tabIndex={interactive ? -1 : undefined}
      onKeyDown={pinned ? event => {
        if (event.key !== 'Tab') return;
        event.preventDefault();
        triggerRef.current?.focus({ preventScroll: true });
        onDismiss();
      } : undefined}
      onPointerLeave={event => {
        if (!pinned && !event.currentTarget.contains(document.activeElement) && !document.activeElement?.closest('dialog[open]') &&
            !(event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) onDismiss();
      }}
      onClick={event => event.stopPropagation()}
      className={`booking-card-popover fixed z-[90] box-border overflow-y-auto overscroll-contain rounded-lg border border-solid border-l-[3px] px-2 py-1.5 text-left shadow-lg ${departmentClass}`}
    >
      {children}
    </div>,
    document.body,
  );
}

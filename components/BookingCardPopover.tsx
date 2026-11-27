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
  onDismiss: () => void;
  children: React.ReactNode;
}

export default function BookingCardPopover({ anchor, panelRef, id, departmentClass, onDismiss, children }: BookingCardPopoverProps) {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const positionPanel = () => {
      if (!hasTruncatedBookingText(anchor)) {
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
      if (event.key === 'Escape') onDismiss();
    };
    window.addEventListener('resize', positionPanel);
    window.addEventListener('scroll', dismissOnScroll, true);
    window.addEventListener('keydown', dismissOnEscape);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionPanel);
      window.removeEventListener('scroll', dismissOnScroll, true);
      window.removeEventListener('keydown', dismissOnEscape);
    };
  }, [anchor, panelRef, onDismiss]);

  return createPortal(
    <div
      ref={panelRef}
      id={id}
      role="tooltip"
      onPointerLeave={event => {
        if (!(event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) onDismiss();
      }}
      onClick={event => event.stopPropagation()}
      className={`booking-card-popover fixed z-[90] box-border overflow-y-auto overscroll-contain rounded-lg border border-solid border-l-[3px] px-2 py-1.5 text-left shadow-lg ${departmentClass}`}
    >
      {children}
    </div>,
    document.body,
  );
}

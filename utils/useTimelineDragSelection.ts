import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';

interface TimelineRange {
  roomId: string;
  hours: number[];
}

interface DragSession {
  pointerId: number;
  button: HTMLButtonElement;
  roomId: string;
  anchorHour: number;
  startX: number;
  startY: number;
  x: number;
  active: boolean;
  pressedAt: number;
  lastFrame: number;
}

interface TimelineDragOptions {
  scrollRef: RefObject<HTMLDivElement | null>;
  context: string;
  getRange: (roomId: string, anchorHour: number, targetHour: number) => number[];
  onCommit: (range: TimelineRange) => void;
}

const AUTO_SCROLL_EDGE_PX = 50;
const AUTO_SCROLL_HOLD_MS = 180;

function readTimelineEdges(grid: HTMLDivElement) {
  const left = grid.getBoundingClientRect().left + grid.clientLeft;
  return { left, right: left + grid.clientWidth };
}

function readTimelineHour(grid: HTMLDivElement, x: number, fallback: number) {
  const { left, right } = readTimelineEdges(grid);
  // The sticky room column obscures the hours behind it but does not move the scroll edge.
  const roomHeader = grid.querySelector('thead th');
  const firstVisibleHourX = Math.max(left, roomHeader?.getBoundingClientRect().right ?? left);
  if (right <= firstVisibleHourX) return fallback;
  const cursor = Math.max(firstVisibleHourX, Math.min(right - 1, x));
  const columns = Array.from(grid.querySelectorAll<HTMLTableCellElement>('thead th[data-timeline-hour]'));
  const column = columns.find(header => header.getBoundingClientRect().right > cursor) ?? columns.at(-1);
  return column ? Number(column.dataset.timelineHour) : fallback;
}

export function useTimelineDragSelection({ scrollRef, context, getRange, onCommit }: TimelineDragOptions) {
  const [preview, setPreview] = useState<TimelineRange | null>(null);
  const drag = useRef<DragSession | null>(null);
  const frame = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const currentCallbacks = useRef({ getRange, onCommit });

  useLayoutEffect(() => {
    currentCallbacks.current = { getRange, onCommit };
  }, [getRange, onCommit]);

  const stopDrag = useCallback(() => {
    const session = drag.current;
    drag.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (session?.button.hasPointerCapture(session.pointerId)) {
      session.button.releasePointerCapture(session.pointerId);
    }
  }, []);

  const cancelDrag = useCallback(() => {
    if (!drag.current) return;
    suppressClick.current = true;
    stopDrag();
    setPreview(null);
  }, [stopDrag]);

  useLayoutEffect(() => {
    setPreview(null);
    window.addEventListener('blur', cancelDrag);
    return () => {
      window.removeEventListener('blur', cancelDrag);
      if (drag.current) suppressClick.current = true;
      stopDrag();
    };
  }, [context, cancelDrag, stopDrag]);

  const rangeAtPointer = (grid: HTMLDivElement, session: DragSession): TimelineRange => ({
    roomId: session.roomId,
    hours: currentCallbacks.current.getRange(session.roomId, session.anchorHour, readTimelineHour(grid, session.x, session.anchorHour)),
  });

  const updatePreview = (range: TimelineRange) => {
    setPreview(previous => previous?.roomId === range.roomId &&
      previous.hours.length === range.hours.length &&
      previous.hours[0] === range.hours[0] ? previous : range);
  };

  const scrollFrame = (time: number) => {
    const session = drag.current;
    const grid = scrollRef.current;
    if (!session || !grid) return;

    const { left, right } = readTimelineEdges(grid);
    const distanceToLeft = session.x - left;
    const distanceToRight = right - session.x;
    const distance = Math.min(distanceToLeft, distanceToRight);
    const direction = distanceToLeft <= distanceToRight ? -1 : 1;
    const maxScrollLeft = grid.scrollWidth - grid.clientWidth;
    const canScroll = right > left && distance <= AUTO_SCROLL_EDGE_PX &&
      (direction < 0 ? grid.scrollLeft > 0 : grid.scrollLeft < maxScrollLeft);
    const elapsed = Math.min(time - session.lastFrame, 32);
    if (!session.active && canScroll && time - session.pressedAt >= AUTO_SCROLL_HOLD_MS) {
      session.active = true;
    }
    if (session.active && canScroll && elapsed > 0) {
      const pressure = 1 - Math.max(0, distance) / AUTO_SCROLL_EDGE_PX;
      // Start with a whole-pixel step so a stationary pointer at the threshold keeps scrolling.
      const step = Math.max(1, Math.round(elapsed * (0.18 + pressure * 0.62)));
      const left = Math.max(0, Math.min(maxScrollLeft, grid.scrollLeft + direction * step));
      grid.scrollTo({ left, behavior: 'instant' });
    }
    session.lastFrame = time;
    if (session.active) updatePreview(rangeAtPointer(grid, session));
    frame.current = requestAnimationFrame(scrollFrame);
  };

  const beginDrag = (event: PointerEvent<HTMLButtonElement>, roomId: string, anchorHour: number) => {
    if (drag.current || !event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (event.pointerType === 'touch') return;
    const button: HTMLButtonElement = event.currentTarget;
    button.setPointerCapture(event.pointerId);
    const pressedAt = performance.now();
    drag.current = { pointerId: event.pointerId, button, roomId, anchorHour, startX: event.clientX, startY: event.clientY, x: event.clientX, active: false, pressedAt, lastFrame: pressedAt };
    frame.current = requestAnimationFrame(scrollFrame);
  };

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const session = drag.current;
    const grid = scrollRef.current;
    if (!session || session.pointerId !== event.pointerId || !grid) return;
    session.x = event.clientX;
    if (!session.active && Math.hypot(session.x - session.startX, event.clientY - session.startY) >= 5) {
      session.active = true;
    }
    if (session.active) updatePreview(rangeAtPointer(grid, session));
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const grid = scrollRef.current;
    if (!session.active || !grid) {
      // Let the ordinary button click handle a press that did not become a drag.
      stopDrag();
      return;
    }
    session.x = event.clientX;
    const range = rangeAtPointer(grid, session);
    suppressClick.current = true;
    stopDrag();
    setPreview(null);
    if (range.hours.length) currentCallbacks.current.onCommit(range);
  };

  const cancelPointerDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === event.pointerId) cancelDrag();
  };

  const handleClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current || event.detail === 0) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return { preview, beginDrag, moveDrag, finishDrag, cancelPointerDrag, handleClickCapture };
}

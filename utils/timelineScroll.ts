export const TIMELINE_SCROLL_EDGE_PX = 50;

export function readVisibleTimeSlotEdges(grid: HTMLDivElement) {
  const gridLeft = grid.getBoundingClientRect().left + grid.clientLeft;
  const right = gridLeft + grid.clientWidth;
  // The pinned room column covers the left part of the scrollport.
  const roomHeader = grid.querySelector('thead th');
  const left = Math.max(gridLeft, roomHeader?.getBoundingClientRect().right ?? gridLeft);
  return { left, right };
}

export function scrollToSelectedTimelineSlot(grid: HTMLDivElement, slot: HTMLButtonElement, panelOpening: boolean): () => void {
  const columns = Array.from(grid.querySelectorAll<HTMLTableCellElement>('thead th[data-timeline-hour]'));
  const selectedIndex = columns.findIndex(column => column.dataset.timelineHour === slot.dataset.timelineSlot);
  const selectedColumn = columns[selectedIndex];
  if (!selectedColumn) return () => {};

  const edges = readVisibleTimeSlotEdges(grid);
  const clicked = selectedColumn.getBoundingClientRect();
  const leftDistance = clicked.left - edges.left;
  const rightDistance = edges.right - clicked.right;
  const nearEdge = Math.min(leftDistance, rightDistance) <= TIMELINE_SCROLL_EDGE_PX;
  const preferredDirection = nearEdge && leftDistance <= rightDistance ? -1 : 1;
  const direction = columns[selectedIndex + preferredDirection] ? preferredDirection : -preferredDirection;
  const includeNeighbors = panelOpening || nearEdge;

  let scrollTarget: number | undefined;
  const scroll = () => {
    if (!grid.contains(slot) || slot.getAttribute('aria-pressed') !== 'true') return;

    const { left, right } = readVisibleTimeSlotEdges(grid);
    if (right <= left) return;
    const bounds = selectedColumn.getBoundingClientRect();
    let rangeLeft = bounds.left;
    let rangeRight = bounds.right;
    // Time headers include occupied and passed slots and keep the range consecutive.
    if (includeNeighbors) {
      for (let offset = 1; offset <= 2; offset += 1) {
        const neighbor = columns[selectedIndex + offset * direction]?.getBoundingClientRect();
        if (!neighbor) break;
        const nextLeft = Math.min(rangeLeft, neighbor.left);
        const nextRight = Math.max(rangeRight, neighbor.right);
        if (nextRight - nextLeft > right - left) break;
        rangeLeft = nextLeft;
        rangeRight = nextRight;
      }
    }

    const minDelta = rangeRight - right;
    const maxDelta = rangeLeft - left;
    const delta = minDelta <= maxDelta ? Math.max(minDelta, Math.min(0, maxDelta)) : maxDelta;
    const target = Math.max(0, Math.min(grid.scrollWidth - grid.clientWidth, grid.scrollLeft + delta));
    if (Math.abs(target - grid.scrollLeft) < 1) return;
    scrollTarget = target;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    grid.scrollTo({ left: target, behavior: reduceMotion ? 'instant' : 'smooth' });
  };

  const frame = requestAnimationFrame(scroll);
  let width = grid.clientWidth;
  let resizeTimer: number | undefined;
  const observer = new ResizeObserver(() => {
    if (grid.clientWidth === width) return;
    width = grid.clientWidth;
    // Let the panel and sidebar transitions settle before correcting the target.
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(scroll, 80);
  });
  observer.observe(grid);
  const watchTimer = window.setTimeout(() => observer.disconnect(), 650);

  return () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(resizeTimer);
    window.clearTimeout(watchTimer);
    observer.disconnect();
    if (scrollTarget !== undefined && grid.isConnected && Math.abs(scrollTarget - grid.scrollLeft) >= 1) {
      grid.scrollTo({ left: grid.scrollLeft, behavior: 'instant' });
    }
  };
}

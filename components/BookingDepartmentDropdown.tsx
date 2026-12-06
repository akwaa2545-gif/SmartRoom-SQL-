import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

interface BookingDepartmentDropdownProps {
  id: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

export default function BookingDepartmentDropdown({ id, value, options, onChange }: BookingDepartmentDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef({ text: '', time: 0 });
  const selectedIndex = options.findIndex(option => option.value === value);
  const listId = `${id}-options`;

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const list = listRef.current;
    if (!isOpen || !trigger || !list) return;

    const viewport = window.visualViewport;
    const placeList = () => {
      const anchor = trigger.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const right = viewportLeft + viewportWidth - margin;
      const maxWidth = Math.max(0, viewportWidth - margin * 2);
      list.style.minWidth = `${Math.min(anchor.width, maxWidth)}px`;
      list.style.maxWidth = `${maxWidth}px`;
      const width = list.getBoundingClientRect().width;
      list.style.left = `${Math.max(viewportLeft + margin, Math.min(anchor.right - width, right - width))}px`;

      const heightLimit = 13 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const preferredHeight = Math.min(heightLimit, list.scrollHeight + list.offsetHeight - list.clientHeight);
      const above = anchor.top - gap - viewportTop - margin;
      const below = viewportTop + viewportHeight - margin - anchor.bottom - gap;
      const opensUpward = below < preferredHeight && above > below;
      list.style.maxHeight = `${Math.max(0, Math.min(heightLimit, opensUpward ? above : below))}px`;
      list.style.top = `${opensUpward ? anchor.top - gap : anchor.bottom + gap}px`;
      list.style.transform = opensUpward ? 'translateY(-100%)' : '';
    };

    const handleScroll = (event: Event) => {
      if (!(event.target instanceof Node && list.contains(event.target))) placeList();
    };
    const dismissOutside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && !trigger.contains(target) && !list.contains(target)) setIsOpen(false);
    };

    placeList();
    const resizeObserver = new ResizeObserver(placeList);
    resizeObserver.observe(trigger);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setIsOpen(false);
    });
    intersectionObserver.observe(trigger);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', placeList);
    viewport?.addEventListener('scroll', placeList);
    viewport?.addEventListener('resize', placeList);
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', placeList);
      viewport?.removeEventListener('scroll', placeList);
      viewport?.removeEventListener('resize', placeList);
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const option = list?.children[activeIndex] as HTMLElement | undefined;
    if (!isOpen || !list || !option) return;

    const listBounds = list.getBoundingClientRect();
    const optionBounds = option.getBoundingClientRect();
    if (optionBounds.top < listBounds.top) list.scrollTop -= listBounds.top - optionBounds.top;
    if (optionBounds.bottom > listBounds.bottom) list.scrollTop += optionBounds.bottom - listBounds.bottom;
  }, [isOpen, activeIndex]);

  const open = (index = Math.max(selectedIndex, 0)) => {
    searchRef.current = { text: '', time: 0 };
    setActiveIndex(index);
    setIsOpen(true);
  };

  const select = (index: number) => {
    const option = options[index];
    if (option) onChange(option.value);
    setIsOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        if (isOpen) {
          setActiveIndex(index => Math.max(0, Math.min(options.length - 1, index + direction)));
        } else {
          open(selectedIndex >= 0 ? selectedIndex : direction > 0 ? 0 : options.length - 1);
        }
        return;
      }
      case 'Home':
      case 'End': {
        event.preventDefault();
        const index = event.key === 'Home' ? 0 : options.length - 1;
        if (isOpen) setActiveIndex(index);
        else open(index);
        return;
      }
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (isOpen) select(activeIndex);
        else open();
        return;
      case 'Escape':
        if (isOpen) {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen(false);
        }
        return;
      case 'Tab':
        setIsOpen(false);
        return;
      default:
        break;
    }

    if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
    const time = Date.now();
    const key = event.key.toLowerCase();
    const previous = searchRef.current;
    const text = isOpen && time - previous.time < 500 ? previous.text + key : key;
    const match = options.findIndex(option => option.label.toLowerCase().startsWith(text));
    if (match >= 0) {
      if (!isOpen) open(match);
      else setActiveIndex(match);
    }
    searchRef.current = { text, time };
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-labelledby={`${id}-label`}
        aria-required="true"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen ? `${listId}-${activeIndex}` : undefined}
        data-filled={selectedIndex >= 0}
        onClick={event => {
          event.currentTarget.focus();
          if (isOpen) setIsOpen(false);
          else open();
        }}
        onKeyDown={handleKeyDown}
        className="timeline-department-trigger flex w-full items-center justify-between gap-2 rounded-lg border border-slate-300 px-3 text-left text-sm font-semibold text-slate-800 focus:outline-none focus:ring-1"
      >
        <span className="min-w-0 truncate" title={options[selectedIndex]?.label}>{options[selectedIndex]?.label}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && createPortal(
        <ul
          id={listId}
          ref={listRef}
          role="listbox"
          aria-labelledby={`${id}-label`}
          className="fixed z-[95] box-border w-max overflow-y-auto overscroll-contain rounded-xl border border-corporate-line bg-white p-1 shadow-popover"
        >
          {options.map(({ value: optionValue, label }, index) => (
            <li
              key={optionValue}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={optionValue === value}
              data-active={index === activeIndex}
              onPointerMove={event => {
                if (event.pointerType === 'mouse') setActiveIndex(index);
              }}
              onMouseDown={event => event.preventDefault()}
              onClick={() => select(index)}
              className="timeline-department-option flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-corporate-ink"
            >
              <span>{label}</span>
              {optionValue === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
            </li>
          ))}
        </ul>,
        document.body
      )}
    </>
  );
}

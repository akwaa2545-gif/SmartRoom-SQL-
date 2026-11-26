import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { LANGUAGE_OPTIONS, TRANSLATIONS, type Language } from '../translations';

interface LanguageSelectProps {
  language: Language;
  onChange: (language: Language) => void;
  collapsed?: boolean;
}

export default function LanguageSelect({ language, onChange, collapsed = false }: LanguageSelectProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const label = TRANSLATIONS[language].languageLabel;
  const currentLabel = LANGUAGE_OPTIONS.find(option => option.value === language)?.label ?? language;

  useLayoutEffect(() => {
    const anchor = triggerRef.current;
    const menu = menuRef.current;
    if (!open || !anchor || !menu) return;

    // The sidebar scroll container clips its children. Position the menu in the viewport.
    const desktop = window.matchMedia('(min-width: 768px)');
    const sidebar = anchor.closest('#smartroom-sidebar');
    const positionMenu = () => {
      const rect = anchor.getBoundingClientRect();
      const sideways = collapsed && desktop.matches;
      const width = Math.min(Math.max(176, rect.width), window.innerWidth - 16);
      const top = sideways ? rect.top : rect.bottom + 6;

      menu.dataset.placement = sideways ? 'right' : 'below';
      menu.style.width = `${width}px`;
      menu.style.maxHeight = `${Math.max(0, window.innerHeight - (sideways ? 16 : top + 8))}px`;
      const left = sideways ? (sidebar?.getBoundingClientRect().right ?? rect.right) + 8 : rect.left;
      menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
      menu.style.top = `${sideways ? Math.max(8, Math.min(top, window.innerHeight - menu.offsetHeight - 8)) : top}px`;
    };

    positionMenu();
    const observer = new ResizeObserver(positionMenu);
    observer.observe(anchor);
    if (sidebar) observer.observe(sidebar);
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', positionMenu, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
    };
  }, [open, collapsed]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const dismissOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [open]);

  const closeAndFocus = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleMenuKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      closeAndFocus();
      return;
    }
    const menu: HTMLDivElement = event.currentTarget;
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
    const index = options.findIndex(option => option === document.activeElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (index + 1) % options.length; break;
      case 'ArrowUp': next = (index - 1 + options.length) % options.length; break;
      case 'Home': next = 0; break;
      case 'End': next = options.length - 1; break;
      default: return;
    }
    event.preventDefault();
    options[next]?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}: ${currentLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={`${label}: ${currentLabel}`}
        onClick={() => setOpen(previous => !previous)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`flex w-full min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 text-left text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-200/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${collapsed ? 'md:justify-center md:px-0' : ''}`}
      >
        <Languages aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className={`min-w-0 flex-1 truncate ${collapsed ? 'md:hidden' : ''}`}>{currentLabel}</span>
        <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''} ${collapsed ? 'md:hidden' : ''}`} />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={handleMenuKeys}
          className="language-popover fixed z-[10020] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {LANGUAGE_OPTIONS.map(option => {
            const selected = option.value === language;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={selected}
                lang={option.value}
                onClick={() => {
                  closeAndFocus();
                  onChange(option.value);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 ${selected ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                {option.label}
                {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-600" />}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}

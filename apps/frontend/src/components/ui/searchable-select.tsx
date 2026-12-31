'use client';

import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Lock, Search, X } from 'lucide-react';

export interface SearchableSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  badge?: string;
  description?: string;
}

export interface SearchableSelectProps {
  value?: string | number | readonly string[];
  defaultValue?: string | number;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  onValueChange?: (value: string) => void;
  options?: SearchableSelectOption[];
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  searchable?: boolean;
  id?: string;
  name?: string;
  title?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  'aria-label'?: string;
}

function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractTextContent(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextContent).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return '';
}

function extractOptionsFromChildren(
  children: ReactNode,
  groupLabel?: string,
): SearchableSelectOption[] {
  const result: SearchableSelectOption[] = [];

  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      result.push(...extractOptionsFromChildren(child, groupLabel));
      return;
    }
    if (!isValidElement(child)) return;

    const el = child as ReactElement<{
      value?: string | number;
      disabled?: boolean;
      label?: string;
      children?: ReactNode;
    }>;

    if (el.type === Fragment) {
      result.push(...extractOptionsFromChildren(el.props.children, groupLabel));
      return;
    }

    if (el.type === 'optgroup') {
      const grp = el.props.label || groupLabel;
      result.push(...extractOptionsFromChildren(el.props.children, grp));
      return;
    }

    if (el.type === 'option') {
      const label = extractTextContent(el.props.children).replace(/\s+/g, ' ').trim();
      const rawValue = el.props.value !== undefined ? String(el.props.value) : label;
      result.push({
        value: rawValue,
        label: label || rawValue,
        disabled: Boolean(el.props.disabled),
        group: groupLabel,
      });
    }
  });

  return result;
}

export function SearchableSelect({
  value,
  defaultValue,
  onChange,
  onValueChange,
  options: optionsProp,
  children,
  className = '',
  disabled = false,
  required,
  searchable = true,
  id,
  name,
  title,
  placeholder = 'Selecciona una opción...',
  searchPlaceholder = 'Buscar opción...',
  emptyText = 'Sin coincidencias',
  'aria-label': ariaLabel,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [dropdownStyle, setDropdownStyle] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
    openUpward: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const allOptions = useMemo(() => {
    if (optionsProp) return optionsProp;
    return extractOptionsFromChildren(children);
  }, [optionsProp, children]);

  const currentValue =
    value !== undefined
      ? Array.isArray(value)
        ? String(value[0] ?? '')
        : String(value)
      : defaultValue !== undefined
        ? String(defaultValue)
        : '';

  const selectedOption = useMemo(
    () => allOptions.find((opt) => opt.value === currentValue) ?? null,
    [allOptions, currentValue],
  );

  const filteredOptions = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return allOptions;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allOptions.filter((opt) => {
      const hay = normalizeSearchText(`${opt.label} ${opt.group ?? ''} ${opt.value}`);
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [allOptions, query]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const desiredWidth = Math.max(rect.width, 220);
    const left = Math.min(Math.max(8, rect.left), Math.max(8, vw - desiredWidth - 8));
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const estimatedNeeded = Math.min(340, Math.max(104, allOptions.length * 32 + 54));
    const openUpward = spaceBelow < estimatedNeeded && spaceAbove > spaceBelow;
    const availableHeight = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(100, Math.min(300, availableHeight - 48));

    setDropdownStyle({
      ...(openUpward
        ? { bottom: Math.max(8, vh - rect.top + 4) }
        : { top: rect.bottom + 4 }),
      left,
      width: Math.min(desiredWidth, vw - 16),
      maxHeight,
      openUpward,
    });
  }, [allOptions.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      if (searchable) {
        searchInputRef.current?.focus();
      }
    });
    const idx = filteredOptions.findIndex((o) => o.value === currentValue && !o.disabled);
    const firstEnabled = filteredOptions.findIndex((o) => !o.disabled);
    setHighlightedIndex(idx >= 0 ? idx : firstEnabled >= 0 ? firstEnabled : 0);
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(ev: MouseEvent) {
      const target = ev.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  const commitValue = useCallback(
    (nextValue: string) => {
      setOpen(false);
      setQuery('');
      onValueChange?.(nextValue);
      if (onChange) {
        const syntheticEvent = {
          target: { value: nextValue, name: name ?? '', id: id ?? '' },
          currentTarget: { value: nextValue, name: name ?? '', id: id ?? '' },
          preventDefault: () => {},
          stopPropagation: () => {},
        } as unknown as ChangeEvent<HTMLSelectElement>;
        onChange(syntheticEvent);
      }
      triggerRef.current?.focus();
    },
    [onChange, onValueChange, name, id],
  );

  function handleTriggerKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (!searchable) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length,
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          filteredOptions.length === 0
            ? 0
            : (prev - 1 + filteredOptions.length) % filteredOptions.length,
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const target = filteredOptions[highlightedIndex];
        if (target && !target.disabled) {
          commitValue(target.value);
        }
      }
    }
  }

  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length,
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIndex];
      if (target && !target.disabled) {
        commitValue(target.value);
      }
    }
  }

  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`,
    );
    item?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, open]);

  const isDark =
    className.includes('bg-slate-9') ||
    className.includes('bg-slate-8') ||
    className.includes('text-white') ||
    className.includes('text-slate-100');

  const baseTriggerClasses = className
    ? `${className} ${className.includes('w-full') ? 'flex' : 'inline-flex'} items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60`
    : 'flex w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs text-slate-900 shadow-xs transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-60';

  const displayLabel = selectedOption ? selectedOption.label : placeholder;
  const isPlaceholder = !selectedOption || selectedOption.value === '';

  return (
    <>
      {name && <input type="hidden" name={name} value={currentValue} required={required} />}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title ?? displayLabel}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
          if (open) setQuery('');
        }}
        onKeyDown={handleTriggerKeyDown}
        className={baseTriggerClasses}
      >
        <span
          className={`truncate ${
            isPlaceholder
              ? isDark
                ? 'text-slate-400'
                : 'text-slate-500'
              : isDark
                ? 'text-white'
                : 'text-slate-900'
          }`}
        >
          {displayLabel}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${
            open ? 'rotate-180 text-blue-500' : isDark ? 'text-slate-400' : 'text-slate-400'
          }`}
        />
      </button>

      {mounted &&
        open &&
        dropdownStyle &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              ...(dropdownStyle.openUpward
                ? { bottom: dropdownStyle.bottom }
                : { top: dropdownStyle.top }),
              left: dropdownStyle.left,
              width: dropdownStyle.width,
              zIndex: 9999,
            }}
            className={`overflow-hidden rounded-xl border shadow-xl ring-1 ${
              isDark
                ? 'border-slate-700 bg-slate-900 ring-white/10'
                : 'border-slate-200 bg-white ring-slate-900/5'
            }`}
          >
            {/* Buscador interno (opcional cuando searchable = true) */}
            {searchable && (
              <div
                className={`flex items-center gap-2 border-b px-2.5 py-2 ${
                  isDark
                    ? 'border-slate-800 bg-slate-950/80'
                    : 'border-slate-100 bg-slate-50/80'
                }`}
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={searchPlaceholder}
                  className={`w-full bg-transparent text-xs focus:outline-none ${
                    isDark
                      ? 'text-white placeholder:text-slate-500'
                      : 'text-slate-900 placeholder:text-slate-400'
                  }`}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Limpiar búsqueda"
                    className={`rounded p-0.5 ${
                      isDark
                        ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                        : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}

            {/* Lista de opciones */}
            <div
              ref={listRef}
              role="listbox"
              style={{ maxHeight: dropdownStyle.maxHeight }}
              className="overflow-y-auto p-1"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-500">{emptyText}</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === currentValue;
                  const isHighlighted = idx === highlightedIndex;
                  const showGroupHeader =
                    opt.group && (idx === 0 || filteredOptions[idx - 1]?.group !== opt.group);

                  return (
                    <div key={`${opt.group ?? ''}-${opt.value}-${idx}`}>
                      {showGroupHeader && (
                        <div className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {opt.group}
                        </div>
                      )}
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={opt.disabled}
                        disabled={opt.disabled}
                        data-option-index={idx}
                        onMouseEnter={() => {
                          if (!opt.disabled) setHighlightedIndex(idx);
                        }}
                        onClick={() => {
                          if (!opt.disabled) commitValue(opt.value);
                        }}
                        className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                          opt.disabled
                            ? isDark
                              ? 'cursor-not-allowed bg-slate-950/40 text-slate-500 opacity-75'
                              : 'cursor-not-allowed bg-slate-50 text-slate-400'
                            : isSelected
                              ? isDark
                                ? 'bg-blue-900/60 font-semibold text-blue-200'
                                : 'bg-blue-50 font-semibold text-blue-900'
                              : isHighlighted
                                ? isDark
                                  ? 'bg-slate-800 text-white'
                                  : 'bg-slate-100 text-slate-900'
                                : isDark
                                  ? 'text-slate-200 hover:bg-slate-800/70'
                                  : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {opt.disabled && (
                              <Lock className="h-3 w-3 shrink-0 text-amber-600" />
                            )}
                            <span className="truncate">{opt.label}</span>
                            {opt.badge && (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold ${
                                  opt.disabled
                                    ? 'bg-slate-200 text-slate-600'
                                    : 'bg-blue-100 text-blue-800'
                                }`}
                              >
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          {opt.description && (
                            <p
                              className={`mt-0.5 text-[10.5px] leading-snug ${
                                opt.disabled ? 'text-amber-800' : 'text-slate-500'
                              }`}
                            >
                              {opt.description}
                            </p>
                          )}
                        </div>
                        {isSelected && !opt.disabled && (
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

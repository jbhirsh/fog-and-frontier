import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { appliedFilters } from '../lib/catalogFilterOptions';
import { glyphBleed } from '../lib/iconMetrics';
import { usePersonLabel } from '../lib/people';
import { FilterSheet, type FilterSheetProps } from './FilterSheet';
import { Icon } from './Icon';

/**
 * The catalog filters: one Filters button, counting active ones, opens a sheet,
 * with removable chips. Replaced a sideways row too big for phones.
 *
 * The root is `display: contents`: button and chips join the caller's flex row,
 * chips last (`order-last`). In the header (`inHeader`), the button is 44px,
 * and chips go to `chipsIn` below.
 */
export function CompactFilters({
  className = '',
  inHeader = false,
  chipsIn,
  ...sheet
}: FilterSheetProps & {
  className?: string;
  inHeader?: boolean;
  chipsIn?: HTMLElement | null;
}) {
  const authorLabel = usePersonLabel();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const on = appliedFilters(sheet.values, authorLabel);

  // A removed chip unmounts while focused, dropping focus to <body>. Move it to
  // the chip taking its place, the previous one, or the button.
  const buttonRef = useRef<HTMLButtonElement>(null);
  const chips = useRef(new Map<string, HTMLButtonElement | null>());
  const focusNext = useRef<string | null>(null);
  const keys = on.map((f) => f.key).join('|');
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === null) return;
    (chips.current.get(target) ?? buttonRef.current)?.focus();
  }, [keys]);

  function remove(index: number) {
    const rest = on.filter((_, i) => i !== index);
    focusNext.current = (rest[index] ?? rest[index - 1])?.key ?? '';
    sheet.onChange(on[index].off);
  }

  // A removing chip per active filter, on its own line or centered under the
  // header.
  const chipList = on.length > 0 && (
    <FilterChips
      on={on}
      onRemove={remove}
      register={(key, el) => {
        chips.current.set(key, el);
      }}
      className={chipsIn === undefined ? 'order-last w-full' : 'mx-auto max-w-screen-2xl'}
    />
  );

  return (
    <div className={`contents ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={`inline-flex shrink-0 items-center gap-xs rounded-full border border-primary bg-surface-container-lowest text-emphasis font-semibold text-primary transition-colors hover:bg-surface-container-low ${
          inHeader
            ? 'relative size-11 justify-center lg:w-auto lg:px-sm'
            : // 36px drawn, 44px to tap: the tap area reaches past it above and below
              "relative h-9 px-sm after:absolute after:inset-x-0 after:inset-y-[-5px] after:content-['']"
        }`}
      >
        <Icon
          name="tune"
          className="inline-flex shrink-0 items-center justify-center overflow-hidden"
          style={
            inHeader
              ? { fontSize: 20, width: 20, height: 20 }
              : { fontSize: 18, width: 18, height: 18, marginLeft: glyphBleed('tune') }
          }
        />
        <span className={inHeader ? 'max-lg:sr-only' : undefined}>Filters</span>
        {on.length > 0 && ' '}
        {on.length > 0 && (
          <span
            className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-[5px] leading-none text-on-primary tabular-nums ${
              // On the symbol alone, below lg, its count sits on the corner.
              inHeader ? 'max-lg:absolute max-lg:-top-1 max-lg:-right-1' : ''
            }`}
          >
            {on.length} <span className="sr-only">on</span>
          </span>
        )}
      </button>
      {chipsIn === undefined ? chipList : chipsIn && chipList && createPortal(chipList, chipsIn)}
      {/* On <body>: a frosted backdrop-filter parent would trap the fixed
          sheet inside it. */}
      {open && createPortal(<FilterSheet {...sheet} onClose={close} />, document.body)}
    </div>
  );
}

/** The chips for the filters on; `register` keeps each chip's element by its key. */
function FilterChips({
  on,
  onRemove,
  register,
  className,
}: {
  on: ReturnType<typeof appliedFilters>;
  onRemove: (index: number) => void;
  register: (key: string, el: HTMLButtonElement | null) => void;
  className: string;
}) {
  return (
    <ul aria-label="Filters on" className={`flex flex-wrap gap-xs ${className}`}>
      {on.map((filter, i) => (
        <li key={filter.key}>
          <button
            ref={(el) => register(filter.key, el)}
            type="button"
            aria-label={`Remove filter: ${filter.label}`}
            onClick={() => onRemove(i)}
            className="inline-flex h-8 items-center gap-xs rounded-full bg-primary-fixed pr-base pl-sm text-emphasis font-medium text-on-primary-fixed transition-colors hover:bg-primary-fixed-dim"
          >
            {filter.label}
            <Icon
              name="close"
              className="inline-flex size-4 shrink-0 items-center justify-center overflow-hidden text-[16px]"
            />
          </button>
        </li>
      ))}
    </ul>
  );
}

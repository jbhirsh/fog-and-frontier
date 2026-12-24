import { useRef } from 'react';
import { Icon } from './Icon';
import type { IconName } from '../lib/iconPaths';

/** The Curated and Map layouts (#4 / #93): list, split, map. */
export type ViewMode = 'list' | 'split' | 'map';

type Option = { value: ViewMode; label: string; icon: IconName };

// Order matters: the segmented control reads List · Split · Map left-to-right,
// and left/right arrow navigation walks this array.
const OPTIONS: readonly Option[] = [
  { value: 'list', label: 'List', icon: 'grid_view' },
  { value: 'split', label: 'Split', icon: 'vertical_split' },
  { value: 'map', label: 'Map', icon: 'map' },
];

type Props = {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
};

/**
 * Segmented List · Split · Map control with symbols, names and tooltips, 44px
 * in the header row. Only `lg+`: md uses "Show map" (CuratedAdventures, #96),
 * phones the Map tab. A radiogroup: arrows move and select; one tab stop.
 */
export function ViewModeToggle({ value, onChange }: Props) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function focusAndSelect(index: number) {
    const next = OPTIONS[index];
    onChange(next.value);
    refs.current[index]?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % OPTIONS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + OPTIONS.length) % OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = OPTIONS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      focusAndSelect(nextIndex);
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label="View mode"
      className="inline-flex items-center gap-xs rounded-xl bg-surface-container p-xs"
    >
      {OPTIONS.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            aria-label={option.label}
            title={option.label}
            className={`flex h-9 w-10 items-center justify-center rounded-lg transition-colors ${
              selected
                ? 'bg-surface-container-lowest text-primary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Icon
              name={option.icon}
              className="inline-flex shrink-0 items-center justify-center overflow-hidden"
              style={{ fontSize: 20, width: 20, height: 20 }}
            />
          </button>
        );
      })}
    </div>
  );
}

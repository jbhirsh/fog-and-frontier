import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';

// Keys that change or type-ahead a closed <select> without opening it
// (Windows/Linux fire `change`). Space opens it, so doesn't count.
function browses(e: KeyboardEvent): boolean {
  if (e.altKey) return false; // Alt+Down opens the list
  const k = e.key;
  return (
    k.startsWith('Arrow') ||
    k === 'Home' ||
    k === 'End' ||
    k === 'PageUp' ||
    k === 'PageDown' ||
    (k.length === 1 && k !== ' ')
  );
}

/**
 * <select> props for adding to a list (#9). Mouse or native picks add at once;
 * keyboard browsing adds only on Enter or leaving, not every name passed.
 */
export function useAddPicker(onAdd: (value: string) => void) {
  const [pending, setPending] = useState('');
  const browsing = useRef(false);
  // Only ever a real option: the placeholder is disabled, and Enter or blur
  // add only a browsed-to value.
  function add(value: string) {
    setPending('');
    onAdd(value);
  }
  return {
    value: pending,
    onKeyDown(e: KeyboardEvent<HTMLSelectElement>) {
      if (e.key === 'Enter' && pending) {
        e.preventDefault();
        add(pending);
      } else {
        browsing.current = browses(e);
      }
    },
    onChange(e: ChangeEvent<HTMLSelectElement>) {
      if (browsing.current) {
        browsing.current = false;
        setPending(e.target.value);
      } else {
        add(e.target.value);
      }
    },
    onBlur() {
      browsing.current = false;
      if (pending) add(pending);
    },
  };
}

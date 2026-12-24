import { useEffect, useRef } from 'react';
import { usePersonLabel } from '../lib/people';
import { useAddPicker } from '../lib/useAddPicker';
import { Icon } from './Icon';

interface Props {
  /** The accounts credited, in order. */
  value: readonly string[];
  /** Every registered account (`users`), the only ones that can be credited. */
  users: readonly string[];
  onChange: (next: string[]) => void;
}

// The server credits at most this many (api/_resolvers/catalog.ts).
const MAX_CONTRIBUTORS = 10;

// Credit for an activity (#9): a chip per account and a picker of the rest. No
// free text: the server needs a `users` row. A credited activity keeps at
// least one account, so the last chip stays.
export function ContributorsField({ value, users, onChange }: Props) {
  const authorLabel = usePersonLabel();
  const rest = value.length < MAX_CONTRIBUTORS ? users.filter((email) => !value.includes(email)) : [];
  // Focus target after a change: a chip's email, '' for the picker, null if
  // none. Unmounting drops focus to <body>; focus moved elsewhere stays. A
  // missing target falls to picker, then group.
  const focusNext = useRef<string | null>(null);
  const removers = useRef(new Map<string, HTMLButtonElement | null>());
  const pickerRef = useRef<HTMLSelectElement>(null);
  const groupRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === null || document.activeElement !== document.body) return;
    (removers.current.get(target) ?? pickerRef.current ?? groupRef.current)?.focus();
  }, [value]);

  const picker = useAddPicker((email) => {
    focusNext.current = email;
    onChange([...value, email]);
  });
  function remove(email: string) {
    const i = value.indexOf(email);
    const next = value.filter((x) => x !== email);
    // A lone chip left has no remove button, so that falls to the picker.
    focusNext.current = next[i] ?? next[i - 1] ?? '';
    onChange(next);
  }

  return (
    <fieldset ref={groupRef} tabIndex={-1} className="focus:outline-none">
      <legend className="mb-xs block font-body-sm text-on-surface-variant">Contributors</legend>
      <div className="flex flex-wrap items-center gap-xs">
        {value.map((email) => (
          <span
            key={email}
            // The remove button brings right room; a lone chip pads evenly.
            className={`inline-flex h-9 items-center gap-xs rounded-full border border-outline-variant bg-surface-container-low pl-sm ${value.length > 1 ? 'pr-xs' : 'pr-sm'} text-emphasis`}
          >
            {authorLabel(email)}
            {value.length > 1 && (
              <button
                ref={(el) => {
                  removers.current.set(email, el);
                }}
                type="button"
                aria-label={`Remove ${authorLabel(email)}`}
                onClick={() => remove(email)}
                className="inline-flex size-7 items-center justify-center rounded-full hover:bg-surface-variant"
              >
                <Icon
                  name="close"
                  className="inline-flex shrink-0 items-center justify-center overflow-hidden"
                  style={{ fontSize: 18, width: 18, height: 18 }}
                />
              </button>
            )}
          </span>
        ))}
        {rest.length > 0 && (
          // The native arrow ignores padding, so it's a drawn caret. Its glyph
          // sits ~5px inside its box, hence less right padding.
          <label className="inline-flex h-9 cursor-pointer items-center gap-xs rounded-full border border-dashed border-outline-variant pr-[9px] pl-sm text-emphasis transition-colors focus-within:border-primary-container focus-within:ring-2 focus-within:ring-primary-container/40 hover:bg-surface-container-low">
            <select
              ref={pickerRef}
              aria-label="Add contributor"
              {...picker}
              className="cursor-pointer appearance-none bg-transparent focus:outline-none"
            >
              <option value="" disabled>
                + Add contributor
              </option>
              {rest.map((email) => (
                <option key={email} value={email}>
                  {authorLabel(email)}
                </option>
              ))}
            </select>
            <Icon
              name="expand_more"
              className="inline-flex shrink-0 items-center justify-center overflow-hidden text-on-surface-variant"
              style={{ fontSize: 18, width: 18, height: 18 }}
            />
          </label>
        )}
      </div>
    </fieldset>
  );
}

import { useEffect, useState, type RefObject } from 'react';

// Modal focus (#258): Tab stays inside; closing returns it to the opener.

// The kinds of control the app puts in a dialog; [tabindex] covers the rest
// (a map, say).
const TABBABLE = ['a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', '[tabindex]'].join(', ');

/**
 * Tab-reachable controls in order: enabled, not tabindex="-1", inert, hidden or
 * (where detectable, not jsdom) invisible.
 */
export function tabbables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !(el as HTMLButtonElement).disabled &&
      !el.closest('[inert], [hidden]') &&
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
}

/**
 * Traps Tab in `dialog` while `enabled`, wrapping at both ends (Shift+Tab from
 * the dialog too). A layer beside it (edit form) isn't inside, so its keys
 * don't arrive.
 */
export function useFocusTrap(dialog: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const el = dialog.current;
    if (!el || !enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
      const order = tabbables(el);
      const first = order[0];
      const last = order[order.length - 1];
      const at = document.activeElement;
      if (!first) {
        // Nothing to go to: stay on the dialog.
        e.preventDefault();
        return;
      }
      if (e.shiftKey && (at === first || at === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, [dialog, enabled]);
}

/**
 * On unmount, refocuses what had focus at first render, if still on the page,
 * without scrolling. Page-opened dialogs have no opener, so focus goes to main rather than the
 * document.
 */
export function useReturnFocus(): void {
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener !== document.body) {
        if (opener.isConnected) opener.focus({ preventScroll: true });
      } else {
        const main = document.querySelector<HTMLElement>('main');
        main?.setAttribute('tabindex', '-1');
        main?.focus({ preventScroll: true });
      }
    },
    [opener],
  );
}

import { useEffect, useState } from 'react';

// Inputs that take a tap, not typing: no keyboard comes up for them.
const NOT_TYPED = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Whether focus on `el` brings up a phone's keyboard. */
export function takesTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return !el.readOnly && !NOT_TYPED.has(el.type);
  // jsdom leaves isContentEditable undefined.
  return el.isContentEditable === true;
}

/**
 * Whether a typing field has focus (keyboard up): iPhones float fixed bars
 * mid-screen, so the tab bar hides. Safari fires no focusout for removed
 * fields, so recheck each render.
 */
export function useTyping(): boolean {
  const [typing, setTyping] = useState(() => takesTyping(document.activeElement));
  useEffect(() => {
    const onIn = (e: FocusEvent) => setTyping(takesTyping(e.target));
    // Focus leaving for nothing ends typing; field-to-field is caught by
    // focusin.
    const onOut = (e: FocusEvent) => setTyping(takesTyping(e.relatedTarget));
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
    };
  }, []);
  return typing && takesTyping(document.activeElement);
}

import { createContext, useContext } from 'react';

/**
 * The header slot for page controls. `undefined` outside Layout (tests draw
 * them themselves); `null` until mounted.
 */
export const HeaderSlotContext = createContext<HTMLElement | null | undefined>(undefined);

export function useHeaderSlot(): HTMLElement | null | undefined {
  return useContext(HeaderSlotContext);
}

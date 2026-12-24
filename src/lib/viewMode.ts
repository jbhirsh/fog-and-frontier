import type { ViewMode } from '../components/ViewModeToggle';

/**
 * Narrows strings (e.g. `?view=`) to {@link ViewMode}. Separate from
 * ViewModeToggle: react-refresh keeps component files component-only.
 */
export function isViewMode(value: string | null | undefined): value is ViewMode {
  return value === 'list' || value === 'split' || value === 'map';
}

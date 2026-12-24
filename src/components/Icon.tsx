// An icon (#338): Material Symbols as inline SVG, paths from
// scripts/gen-icons.ts (src/lib/iconPaths.ts). Unlike Google's font, in the
// first paint; unknown names are type errors. Add with
// `npm run icons:gen -- <name>`.
//
// Keeps the font's sizing: a 1em span (`icon`: 24px default). `data-icon` is
// for tests.
import type { CSSProperties } from 'react';
import { FILLED_ICONS, ICONS, type FillableIconName, type IconName } from '../lib/iconPaths';

type IconProps = {
  className?: string;
  style?: CSSProperties;
  /** What the icon says, for an icon that's all a control shows. Without one it's hidden from assistive tech. */
  label?: string;
} & (
  | { name: IconName; fill?: never }
  // Only an icon with a filled cut can be drawn filled.
  | { name: FillableIconName; fill?: boolean }
);

export function Icon({ name, fill = false, className, style, label }: IconProps) {
  const d = fill ? FILLED_ICONS[name as FillableIconName] : ICONS[name];
  return (
    <span
      data-icon={name}
      className={className ? `icon ${className}` : 'icon'}
      style={style}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor" aria-hidden="true">
        <path d={d} />
      </svg>
    </span>
  );
}

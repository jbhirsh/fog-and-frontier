// The app's one type scale (#397), for the few places that size text outside
// Tailwind's classes: the map's pins, which Leaflet takes as HTML strings.
// The same five sizes are the `text-*` tokens in src/index.css, and
// src/test/typeScale.test.ts holds the two equal.

export const TYPE_SCALE = {
  h1: 32,
  h2: 24,
  body: 16,
  emphasis: 14,
  subtext: 12,
} as const;

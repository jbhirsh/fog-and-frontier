// The app's home base for Gemini prompts (#227). api/ may not import
// src/data/home.ts (it would pull in the SPA), so it's repeated.
// _home.test.ts fails on drift.
export const HOME_BASE = 'San Jose, CA';

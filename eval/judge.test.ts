// Unit tests for the pure helpers in eval/judge.ts, per the repo convention
// that new pure utils ship with tests. matchesSchema gates every judge verdict
// against schema drift; extractText unwraps the Gemini response envelope;
// describeEvent renders the event lines the events judge grades from (its
// ISO-date-first format is what prevents the judge mis-inferring the year).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeEvent, extractText, judgeDescriptions, matchesSchema } from './judge.js';
import type { JsonSchema } from './judge.js';

describe('matchesSchema', () => {
  it('validates primitives', () => {
    expect(matchesSchema('hi', { type: 'string' })).toBe(true);
    expect(matchesSchema(3, { type: 'string' })).toBe(false);
    expect(matchesSchema(true, { type: 'boolean' })).toBe(true);
    expect(matchesSchema('true', { type: 'boolean' })).toBe(false);
    expect(matchesSchema(1.5, { type: 'number' })).toBe(true);
    expect(matchesSchema(Number.NaN, { type: 'number' })).toBe(false);
    expect(matchesSchema(Number.POSITIVE_INFINITY, { type: 'number' })).toBe(false);
    expect(matchesSchema(3, { type: 'integer' })).toBe(true);
    expect(matchesSchema(3.5, { type: 'integer' })).toBe(false);
    // A numeric string is not a number.
    expect(matchesSchema('1.5', { type: 'number' })).toBe(false);
    expect(matchesSchema('3', { type: 'integer' })).toBe(false);
  });

  it('validates arrays element-wise', () => {
    const schema: JsonSchema = { type: 'array', items: { type: 'integer' } };
    expect(matchesSchema([1, 2, 3], schema)).toBe(true);
    expect(matchesSchema([], schema)).toBe(true);
    expect(matchesSchema([1, 'two'], schema)).toBe(false);
    expect(matchesSchema('not-an-array', schema)).toBe(false);
  });

  it('enforces required keys and property types on objects', () => {
    const schema: JsonSchema = {
      type: 'object',
      properties: {
        plausible: { type: 'boolean' },
        reason: { type: 'string' },
      },
      required: ['plausible'],
    };
    expect(matchesSchema({ plausible: true, reason: 'ok' }, schema)).toBe(true);
    expect(matchesSchema({ reason: 'missing required' }, schema)).toBe(false);
    expect(matchesSchema({ plausible: 'yes' }, schema)).toBe(false);
    // Optional property absent or undefined is fine; extra keys are tolerated.
    expect(matchesSchema({ plausible: false }, schema)).toBe(true);
    expect(matchesSchema({ plausible: false, reason: undefined }, schema)).toBe(true);
    expect(matchesSchema({ plausible: false, extra: 42 }, schema)).toBe(true);
    expect(matchesSchema(null, schema)).toBe(false);
    expect(matchesSchema([], schema)).toBe(false);
    // With no required keys, an empty object matches.
    expect(matchesSchema({}, { type: 'object', properties: { reason: { type: 'string' } } })).toBe(
      true,
    );
  });

  it('recurses through nested object/array schemas', () => {
    const schema: JsonSchema = {
      type: 'object',
      properties: {
        verdicts: {
          type: 'array',
          items: {
            type: 'object',
            properties: { index: { type: 'integer' }, ok: { type: 'boolean' } },
            required: ['index', 'ok'],
          },
        },
      },
      required: ['verdicts'],
    };
    expect(matchesSchema({ verdicts: [{ index: 0, ok: true }] }, schema)).toBe(true);
    expect(matchesSchema({ verdicts: [{ index: 0 }] }, schema)).toBe(false);
    expect(matchesSchema({ verdicts: [{ index: 0.5, ok: true }] }, schema)).toBe(false);
  });
});

describe('extractText', () => {
  const envelope = (text: unknown) => ({
    candidates: [{ content: { parts: [{ text }] } }],
  });

  it('unwraps the first candidate part text', () => {
    expect(extractText(envelope('{"plausible":true}'))).toBe('{"plausible":true}');
  });

  it('joins a reply split across parts, skipping thoughts and textless parts', () => {
    const split = {
      candidates: [
        {
          content: {
            parts: [
              { text: 'thinking…', thought: true },
              { text: '{"pass":' },
              {},
              { text: 'true}' },
            ],
          },
        },
      ],
    };
    expect(extractText(split)).toBe('{"pass":true}');
    const onlyThoughts = { candidates: [{ content: { parts: [{ text: '{}', thought: true }] } }] };
    expect(extractText(onlyThoughts)).toBeNull();
  });

  it('returns null for every malformed envelope shape', () => {
    expect(extractText(null)).toBeNull();
    expect(extractText('string')).toBeNull();
    expect(extractText({})).toBeNull();
    expect(extractText({ candidates: [] })).toBeNull();
    expect(extractText({ candidates: ['nope'] })).toBeNull();
    expect(extractText({ candidates: [null] })).toBeNull();
    expect(extractText({ candidates: [{ content: { parts: 'text' } }] })).toBeNull();
    expect(extractText({ candidates: [{ content: { parts: {} } }] })).toBeNull();
    expect(extractText({ candidates: [{ content: null }] })).toBeNull();
    expect(extractText({ candidates: [{ content: { parts: [] } }] })).toBeNull();
    expect(extractText(envelope(42))).toBeNull();
  });
});

describe('describeEvent', () => {
  it('leads with the ISO date (range) and keeps dateText as a supplement', () => {
    const line = describeEvent(
      {
        name: 'FIFA World Cup 2026',
        startDate: '2026-07-10',
        endDate: '2026-07-11',
        dateText: 'Fri–Sat',
        location: 'Santa Clara',
        blurb: 'Group stage',
        sourceUrl: 'https://example.com/wc',
      },
      2,
    );
    expect(line).toContain('[2] FIFA World Cup 2026');
    expect(line).toContain('date: 2026-07-10..2026-07-11 (Fri–Sat)');
    expect(line).toBe(
      [
        '[2] FIFA World Cup 2026',
        '    date: 2026-07-10..2026-07-11 (Fri–Sat)',
        '    location: Santa Clara',
        '    blurb: Group stage',
        '    source: https://example.com/wc',
      ].join('\n'),
    );
  });

  it('marks a missing startDate instead of silently omitting the year context', () => {
    const line = describeEvent({ name: 'Farmers Market', dateText: 'Sat Jul 11' }, 0);
    expect(line).toContain('date: (no startDate) (Sat Jul 11)');
  });

  it('renders placeholders for a non-record event', () => {
    const line = describeEvent(null, 1);
    expect(line).toContain('[1] (no name)');
    expect(line).toContain('date: (no startDate)');
    expect(line).toContain('location: (no location)');
    expect(line).toContain('blurb: (no blurb)');
    expect(line).toContain('source: (none)');
  });

  it('reads only text fields, marking one of another type missing', () => {
    expect(describeEvent({ name: 5, startDate: 20260710, blurb: true }, 0)).toBe(
      [
        '[0] (no name)',
        '    date: (no startDate)',
        '    location: (no location)',
        '    blurb: (no blurb)',
        '    source: (none)',
      ].join('\n'),
    );
  });
});

describe('the judge request', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('asks a search-grounded Gemini 3 for a schema-shaped verdict, with no temperature', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          candidates: [{ content: { parts: [{ text: '{"pass":true,"issues":[]}' }] } }],
        }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await judgeDescriptions({ activity: { name: 'X' } }, 'facts');
    expect(result.status).toBe('pass');

    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { body: string; headers: Record<string, string> },
    ];
    expect(url).toContain('/models/gemini-3.8-flash:generateContent');
    // The key travels in a header, never the URL.
    expect(url).not.toContain('test-key');
    expect(init.headers).toEqual({
      'content-type': 'application/json',
      'x-goog-api-key': 'test-key',
    });
    const body = JSON.parse(init.body) as Record<string, Record<string, unknown>>;
    expect(body.systemInstruction).toEqual({
      parts: [{ text: expect.stringMatching(/^You are a strict fact-checker/) as unknown }],
    });
    expect(body.tools).toEqual([{ googleSearch: {} }]);
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: 'low' },
    });
    expect(body.generationConfig.responseJsonSchema).toMatchObject({ type: 'object' });
    expect(body.generationConfig).not.toHaveProperty('temperature');
  });
});

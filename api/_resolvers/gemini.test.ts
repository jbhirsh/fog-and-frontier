// The Gemini resolvers called directly, with Gemini's endpoint stubbed: what
// each sends, how it reads an answer, and what it logs when one fails.
// graphql.test.ts covers them through the schema; this holds the details
// GraphQL's serialization hides (a null where a value was dropped, the
// request's exact shape, each failure's log line).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GqlContext } from '../_gqlContext.js';

const { logServerError, logEvent, claimAssist, releaseAssist, catalogActivities } = vi.hoisted(
  () => ({
    logServerError: vi.fn(),
    logEvent: vi.fn(),
    claimAssist: vi.fn(),
    releaseAssist: vi.fn(),
    catalogActivities: vi.fn(),
  }),
);
vi.mock('../_log.js', () => ({ logServerError, logEvent }));
vi.mock('../_assistBudget.js', () => ({ claimAssist, releaseAssist }));
vi.mock('../_coverImage.js', () => ({ findCoverImage: vi.fn(() => Promise.resolve(null)) }));
vi.mock('./catalog.js', () => ({ catalogActivities }));

const { geminiMutation, geminiQuery, responseText, ENDPOINT } = await import('./gemini.js');
const { generateActivity, alltrailsLookup, suggestTripActivities } = geminiMutation;
const { discover } = geminiQuery;

const OWNER: GqlContext = { caller: { email: 'owner@example.com', role: 'owner' } };
const EDITOR: GqlContext = { caller: { email: 'editor@example.com', role: 'editor' } };
const LOG = { route: '/api/graphql', method: 'POST', status: 502 };
const LONG = 'x'.repeat(600);

const fetchMock = vi.fn();
const answer = (text: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, ...extra }] }));
const refusal = (body = LONG) => new Response(body, { status: 429 });
/** The JSON body of the n-th request sent to Gemini. */
const sent = (n = 0) =>
  JSON.parse((fetchMock.mock.calls[n] as [string, RequestInit])[1].body as string) as {
    systemInstruction: { parts: { text: string }[] };
    contents: { role: string; parts: { text: string }[] }[];
    tools?: unknown;
  };
const init = (n = 0) => (fetchMock.mock.calls[n] as [string, RequestInit])[1];

const draft = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: 'Castle Rock',
    shortDescription: 'Sandstone and oaks.',
    category: 'hiking',
    city: 'Los Gatos',
    lat: 37.23,
    lng: -122.1,
    duration: '1-2 Hours',
    ...overrides,
  });

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-key';
  delete process.env.AGENT_SEARCH_API_KEY;
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  logServerError.mockReset();
  claimAssist.mockReset().mockResolvedValue(true);
  releaseAssist.mockReset().mockResolvedValue(undefined);
  catalogActivities.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('responseText', () => {
  it('joins the text of every part that is not a thought', () => {
    expect(
      responseText({
        candidates: [
          {
            content: { parts: [{ text: 'a' }, { text: 'skip', thought: true }, {}, { text: 'b' }] },
          },
        ],
      }),
    ).toBe('ab');
  });

  it('has none for an answer with no parts or no text', () => {
    expect(responseText({})).toBeUndefined();
    expect(responseText({ candidates: [{}] })).toBeUndefined();
    expect(responseText({ candidates: [{ content: {} }] })).toBeUndefined();
    expect(responseText({ candidates: [{ content: { parts: [{}] } }] })).toBeUndefined();
    const notText = { text: 5 as unknown as string };
    expect(responseText({ candidates: [{ content: { parts: [notText, { text: 'a' }] } }] })).toBe(
      'a',
    );
  });
});

describe('every resolver needs the key', () => {
  it.each([
    ['generateActivity', () => generateActivity(null, { input: { title: 'x' } }, OWNER)],
    ['alltrailsLookup', () => alltrailsLookup(null, { input: { url: 'x' } }, OWNER)],
    ['discover', () => discover(null, {}, OWNER)],
    ['suggestTripActivities', () => suggestTripActivities(null, { input: { prompt: 'x' } }, OWNER)],
  ])('%s', async (_name, call) => {
    delete process.env.GEMINI_API_KEY;
    await expect(call()).rejects.toThrow('GEMINI_API_KEY not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('generateActivity', () => {
  const generate = (input: Record<string, unknown>, ctx = OWNER) =>
    generateActivity(null, { input }, ctx);

  it('refuses a title that is not text, before calling Gemini', async () => {
    await expect(generate({ title: 5 })).rejects.toThrow('title is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the title alone when the notes are blank, as one user turn with the prompt', async () => {
    fetchMock.mockResolvedValue(answer(draft()));
    await generate({ title: ' Castle Rock ', notes: '   ' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${ENDPOINT}?key=test-key`);
    expect(init().headers).toEqual({ 'content-type': 'application/json' });
    const body = sent();
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Title: Castle Rock' }] }]);
    expect(body.systemInstruction.parts[0]?.text).toMatch(/^You are a Bay Area outdoor-activity/);
  });

  it('counts links wherever they are, up to five', async () => {
    fetchMock.mockResolvedValue(answer(draft()));
    const links = (n: number) => Array.from({ length: n }, (_, i) => `HTTPS://x.example/${i}`);
    await expect(
      generate({ title: 'x', notes: links(5).join(' ') }, EDITOR),
    ).resolves.toBeDefined();
    await expect(
      generate({ title: links(1)[0], notes: links(5).join(' ') }, EDITOR),
    ).rejects.toThrow('a draft can include at most 5 links');
  });

  it('logs a give-back that fails, and still reports the refusal', async () => {
    const lost = new Error('db down');
    releaseAssist.mockRejectedValue(lost);
    fetchMock.mockResolvedValue(refusal());
    await expect(generate({ title: 'x' }, EDITOR)).rejects.toThrow('gemini request failed');
    expect(logServerError).toHaveBeenCalledWith(lost, LOG);
  });

  it('passes on a request that failed with nothing to name', async () => {
    fetchMock.mockRejectedValue(null);
    await expect(generate({ title: 'x' })).rejects.toBeNull();
  });

  it('logs the first 500 characters of a refusal', async () => {
    fetchMock.mockResolvedValue(refusal());
    await expect(generate({ title: 'x' })).rejects.toThrow('gemini request failed');
    expect(logServerError).toHaveBeenCalledWith(new Error('gemini request failed: 429'), {
      ...LOG,
      detail: 'x'.repeat(500),
    });
  });

  it('logs an answer with no text', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [] })));
    await expect(generate({ title: 'x' })).rejects.toThrow('no content in gemini response');
    expect(logServerError).toHaveBeenCalledWith(new Error('no content in gemini response'), LOG);
  });

  it.each([
    ['not JSON', `{${LONG}`, 'gemini returned non-JSON', SyntaxError],
    ['a number', '5', 'gemini returned a non-object', Error],
    ['a string', '"just text"', 'gemini returned a non-object', Error],
    ['an array', JSON.stringify(Array<number>(300).fill(1)), 'gemini returned a non-object', Error],
    [
      'short of a field',
      draft({ city: undefined, notes: LONG }),
      'gemini response missing required field(s): city',
      Error,
    ],
    [
      'out of its categories',
      draft({ category: 'walking', notes: LONG }),
      'gemini response has an out-of-range category',
      Error,
    ],
  ])('logs an answer that is %s, with the start of it', async (_what, text, message, kind) => {
    fetchMock.mockResolvedValue(answer(text));
    await expect(generate({ title: 'x' })).rejects.toThrow(message);
    expect(logServerError).toHaveBeenCalledWith(expect.any(kind), {
      ...LOG,
      detail: text.slice(0, 500),
    });
  });

  it('drops a value outside its set, and leaves an omitted one out', async () => {
    fetchMock.mockResolvedValue(
      answer(
        draft({ difficulty: 'brutal', parkType: 'state', costTier: null, menuUrl: 'not a link' }),
      ),
    );
    const { activity } = await generate({ title: 'x' });
    expect(activity).toMatchObject({
      difficulty: null,
      parkType: 'state',
      costTier: null,
      menuUrl: null,
    });
    expect(activity).not.toHaveProperty('priceRange');
    expect(activity).not.toHaveProperty('reservationUrl');
  });

  it('has no park when the catalog can’t be read', async () => {
    catalogActivities.mockRejectedValue(new Error('no database'));
    fetchMock.mockResolvedValue(answer(draft()));
    const { activity } = await generate({ title: 'x' });
    expect(activity.parentId).toBeNull();
  });
});

describe('alltrailsLookup', () => {
  const lookup = (url: unknown, ctx = OWNER) => alltrailsLookup(null, { input: { url } }, ctx);
  const page = 'https://www.alltrails.com/trail/us/california/castle-rock';

  it('is for owners', async () => {
    await expect(lookup(page, EDITOR)).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('needs an AllTrails link, however its scheme and host are written', async () => {
    await expect(lookup(5)).rejects.toThrow('url is required');
    await expect(lookup('   ')).rejects.toThrow('url is required');
    await expect(lookup('https://evil.example/?https://alltrails.com/')).rejects.toThrow(
      'must be an alltrails.com URL',
    );
    fetchMock.mockImplementation(() => Promise.resolve(answer('{}')));
    for (const url of [
      'http://alltrails.com/trail/a',
      'HTTPS://AllTrails.com/trail/a',
      ` ${page} `,
    ]) {
      await expect(lookup(url)).resolves.toBeDefined();
    }
    expect(sent(2).contents).toEqual([{ role: 'user', parts: [{ text: `URL: ${page}` }] }]);
  });

  it('asks with the lookup prompt, and keeps only finite numbers', async () => {
    fetchMock.mockResolvedValue(
      answer(
        JSON.stringify({ allTrailsRating: 4.6, hikeDistanceMiles: '3', hikeElevationFeet: null }),
      ),
    );
    expect(await lookup(page)).toEqual({
      lookup: { allTrailsRating: 4.6, hikeDistanceMiles: null, hikeElevationFeet: null },
    });
    expect(init().headers).toEqual({ 'content-type': 'application/json' });
    expect(sent().systemInstruction.parts[0]?.text).toMatch(/^You look up hiking-trail data/);
  });

  it.each(['null', '5', '"none"', '[]'])('finds nothing in an answer of %s', async (text) => {
    fetchMock.mockResolvedValue(answer(text));
    expect(await lookup(page)).toEqual({
      lookup: { allTrailsRating: null, hikeDistanceMiles: null, hikeElevationFeet: null },
    });
  });

  it('logs a refusal, an empty answer and one that isn’t JSON', async () => {
    fetchMock.mockResolvedValueOnce(refusal());
    await expect(lookup(page)).rejects.toThrow('lookup failed');
    expect(logServerError).toHaveBeenLastCalledWith(new Error('gemini request failed: 429'), {
      ...LOG,
      detail: 'x'.repeat(500),
    });
    fetchMock.mockResolvedValueOnce(new Response('{}'));
    await expect(lookup(page)).rejects.toThrow('no content in lookup response');
    expect(logServerError).toHaveBeenLastCalledWith(
      new Error('no content in gemini response'),
      LOG,
    );
    fetchMock.mockResolvedValueOnce(answer(`{${LONG}`));
    await expect(lookup(page)).rejects.toThrow('lookup returned non-JSON');
    expect(logServerError).toHaveBeenLastCalledWith(expect.any(SyntaxError), {
      ...LOG,
      detail: `{${LONG}`.slice(0, 500),
    });
  });
});

describe('discover', () => {
  const find = (range?: string) => discover(null, { range }, OWNER);

  it.each([
    ['today', 'Find events happening today in'],
    ['tomorrow', 'Find events happening tomorrow in'],
    ['week', 'Find events happening in the next 7 days in'],
    ['weekend', 'Find events happening this weekend'],
    ['month', 'Find events happening this weekend'],
  ])('asks about %s, naming the date', async (range, asks) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-15T19:00:00Z')); // noon in California
    fetchMock.mockResolvedValue(answer('[]'));
    expect((await find(range)).range).toBe(range);
    const [turn] = sent().contents;
    expect(turn?.role).toBe('user');
    expect(turn?.parts[0]?.text?.startsWith(`Today is Wednesday, July 15, 2026. ${asks}`)).toBe(
      true,
    );
    expect(sent().systemInstruction.parts[0]?.text).toMatch(/^You are a Bay Area local-events/);
    expect(init().headers).toEqual({ 'content-type': 'application/json' });
  });

  it('names the date in California, wherever the server runs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 7 pm in California, already the next day in UTC.
    vi.setSystemTime(new Date('2026-07-16T02:00:00Z'));
    fetchMock.mockResolvedValue(answer('[]'));
    await find('today');
    expect(sent().contents[0]?.parts[0]?.text).toMatch(/^Today is Wednesday, July 15, 2026\./);
  });

  it('asks about the weekend when no range is given', async () => {
    fetchMock.mockResolvedValue(answer('[]'));
    expect((await find()).range).toBe('weekend');
  });

  it.each([
    ['fenced', '```json\n[{"name":"Fair"}]\n```'],
    ['fenced, any case, tight', '  ```JSON[{"name":"Fair"}]```'],
    ['fenced without a language', '```\n[{"name":"Fair"}]\n```\n'],
    ['bare', '[{"name":"Fair"}]'],
  ])('reads events %s', async (_how, text) => {
    fetchMock.mockResolvedValue(answer(text));
    expect((await find()).events.map((e) => e.name)).toEqual(['Fair']);
  });

  it('keeps a fence inside the events as it is', async () => {
    fetchMock.mockResolvedValue(answer('[{"name":"a ``` b"},{"name":"```json c"}]'));
    expect((await find()).events.map((e) => e.name)).toEqual(['a ``` b', '```json c']);
  });

  it('keeps only object events, and only their text fields', async () => {
    fetchMock.mockResolvedValue(answer('[null, 5, "x", {"name": 7, "blurb": "Live jazz"}]'));
    expect((await find()).events).toEqual([
      {
        name: null,
        dateText: null,
        startDate: null,
        endDate: null,
        location: null,
        blurb: 'Live jazz',
        sourceUrl: null,
      },
    ]);
    fetchMock.mockResolvedValue(answer('{"events": []}'));
    expect((await find()).events).toEqual([]);
  });

  it('cites the sources with both a link and a title', async () => {
    fetchMock.mockResolvedValue(
      answer('[]', {
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: 'https://a.example', title: 'A' } },
            { web: { uri: 'https://b.example' } },
            { web: { title: 'C' } },
            {},
          ],
        },
      }),
    );
    expect((await find()).sources).toEqual([{ uri: 'https://a.example', title: 'A' }]);
  });

  it('has no sources when the answer cites none', async () => {
    fetchMock.mockResolvedValueOnce(answer('[]', { groundingMetadata: {} }));
    expect((await find()).sources).toEqual([]);
    fetchMock.mockResolvedValueOnce(answer('[]'));
    expect((await find()).sources).toEqual([]);
  });

  it('logs a refusal, an empty answer and one that isn’t JSON', async () => {
    fetchMock.mockResolvedValueOnce(refusal());
    await expect(find()).rejects.toThrow('gemini request failed');
    expect(logServerError).toHaveBeenLastCalledWith(new Error('gemini request failed: 429'), {
      ...LOG,
      detail: 'x'.repeat(500),
    });
    fetchMock.mockResolvedValueOnce(new Response('{}'));
    await expect(find()).rejects.toThrow('no content in gemini response');
    expect(logServerError).toHaveBeenLastCalledWith(
      new Error('no content in gemini response'),
      LOG,
    );
    fetchMock.mockResolvedValueOnce(answer(`[${LONG}`));
    await expect(find()).rejects.toThrow('gemini returned non-JSON');
    expect(logServerError).toHaveBeenLastCalledWith(expect.any(SyntaxError), {
      ...LOG,
      detail: `[${LONG}`.slice(0, 500),
    });
  });
});

describe('suggestTripActivities', () => {
  const activity = (id: string) => ({
    id,
    name: `Place ${id}`,
    category: 'hiking',
    region: 'sf',
    location: { city: 'San Francisco' },
    shortDescription: 'short',
    duration: '1-2 Hours',
  });
  const suggest = (input: Record<string, unknown>) => suggestTripActivities(null, { input }, OWNER);
  /** The ids of the catalog sent to Gemini. */
  const offered = () =>
    (JSON.parse(sent().contents[0].parts[0].text.split('Catalog:\n')[1]) as { id: string }[]).map(
      (c) => c.id,
    );

  it('refuses a prompt that is not text', async () => {
    await expect(suggest({ prompt: 5 })).rejects.toThrow('prompt is required');
  });

  it('sends the catalog without the excluded ids, ignoring anything else in the list', async () => {
    catalogActivities.mockResolvedValue(['a', 'b', 'c'].map(activity));
    fetchMock.mockResolvedValue(answer('{"suggestions":[]}'));
    const ids = Array.from({ length: 49 }, (_, i) => `x${i}`);
    await suggest({ prompt: 'hikes', excludeActivityIds: ['b', ...ids, 7, null] });
    expect(offered()).toEqual(['a', 'c']);
    expect(init().headers).toEqual({ 'content-type': 'application/json' });
    expect(sent().systemInstruction.parts[0]?.text).toMatch(/^You help plan a trip/);
  });

  it('offers at most 300 activities', async () => {
    catalogActivities.mockResolvedValue(Array.from({ length: 301 }, (_, i) => activity(`a${i}`)));
    fetchMock.mockResolvedValue(answer('{"suggestions":[]}'));
    await suggest({ prompt: 'hikes' });
    expect(offered()).toHaveLength(300);
  });

  it('says an answer with no text has none, as the other resolvers do', async () => {
    catalogActivities.mockResolvedValue([activity('a')]);
    fetchMock.mockResolvedValueOnce(new Response('{}'));
    await expect(suggest({ prompt: 'hikes' })).rejects.toThrow('no content in gemini response');
    expect(logServerError).toHaveBeenLastCalledWith(
      new Error('no content in gemini response'),
      LOG,
    );
  });

  it('logs a refusal and an answer that isn’t JSON', async () => {
    catalogActivities.mockResolvedValue([activity('a')]);
    fetchMock.mockResolvedValueOnce(refusal());
    await expect(suggest({ prompt: 'hikes' })).rejects.toThrow('gemini request failed');
    expect(logServerError).toHaveBeenLastCalledWith(new Error('gemini request failed: 429'), {
      ...LOG,
      detail: 'x'.repeat(500),
    });
    fetchMock.mockResolvedValueOnce(answer(`{${LONG}`));
    await expect(suggest({ prompt: 'hikes' })).rejects.toThrow('gemini returned non-JSON');
    expect(logServerError).toHaveBeenLastCalledWith(expect.any(SyntaxError), {
      ...LOG,
      detail: `{${LONG}`.slice(0, 500),
    });
  });
});

describe('the shape each request asks Gemini for', () => {
  type Schema = {
    type: string;
    properties?: Record<string, Schema & { enum?: string[] }>;
    items?: Schema;
    required?: string[];
    maxItems?: number;
  };
  const schemaSent = (n = 0) =>
    (sent(n) as unknown as { generationConfig: { responseJsonSchema: Schema } }).generationConfig
      .responseJsonSchema;
  const types = (schema: Schema) =>
    Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, v.type]));

  it('a draft: every field typed, the enums from their lists', async () => {
    const { CATEGORY_VALUES, PARK_TYPE_VALUES, DURATION_VALUES, DIFFICULTY_VALUES } =
      await import('./gemini.js');
    fetchMock.mockResolvedValue(answer(draft()));
    await generateActivity(null, { input: { title: 'x' } }, OWNER);
    const schema = schemaSent();
    expect(types(schema)).toEqual({
      name: 'string',
      shortDescription: 'string',
      longDescription: 'string',
      cardLine: 'string',
      cardName: 'string',
      category: 'string',
      region: 'string',
      parkType: 'string',
      city: 'string',
      lat: 'number',
      lng: 'number',
      duration: 'string',
      durationDetail: 'string',
      difficulty: 'string',
      dogFriendly: 'boolean',
      dogRulesUrl: 'string',
      hikeDistanceMiles: 'number',
      hikeElevationFeet: 'number',
      allTrailsUrl: 'string',
      cuisine: 'string',
      priceRange: 'string',
      costTier: 'string',
      hours: 'string',
      reservationUrl: 'string',
      menuUrl: 'string',
      dietary: 'array',
      notes: 'string',
      partOf: 'string',
    });
    expect(schema.properties?.dietary?.items).toEqual({ type: 'string' });
    expect(schema.properties?.category?.enum).toEqual(CATEGORY_VALUES);
    expect(schema.properties?.parkType?.enum).toEqual(PARK_TYPE_VALUES);
    expect(schema.properties?.duration?.enum).toEqual(DURATION_VALUES);
    expect(schema.properties?.difficulty?.enum).toEqual(DIFFICULTY_VALUES);
  });

  it('a lookup: three numbers', async () => {
    fetchMock.mockResolvedValue(answer('{}'));
    await alltrailsLookup(null, { input: { url: 'https://alltrails.com/trail/a' } }, OWNER);
    expect(schemaSent()).toEqual({
      type: 'object',
      properties: {
        allTrailsRating: { type: 'number' },
        hikeDistanceMiles: { type: 'number' },
        hikeElevationFeet: { type: 'number' },
      },
    });
  });

  it('events: a list of typed events, dated, with what each must have', async () => {
    fetchMock.mockResolvedValue(answer('[]'));
    await discover(null, {}, OWNER);
    const schema = schemaSent();
    expect(schema.type).toBe('array');
    expect(schema.items?.type).toBe('object');
    expect(types(schema.items!)).toEqual({
      name: 'string',
      dateText: 'string',
      startDate: 'string',
      endDate: 'string',
      location: 'string',
      blurb: 'string',
      sourceUrl: 'string',
    });
    expect(schema.items?.properties?.startDate).toMatchObject({ format: 'date' });
    expect(schema.items?.properties?.endDate).toMatchObject({ format: 'date' });
    expect(schema.items?.required).toEqual([
      'name',
      'dateText',
      'startDate',
      'location',
      'blurb',
      'sourceUrl',
    ]);
  });

  it('picks: a capped list of ids with reasons', async () => {
    catalogActivities.mockResolvedValue([
      {
        id: 'a',
        name: 'A',
        category: 'hiking',
        region: 'sf',
        location: { city: 'San Francisco' },
        shortDescription: 's',
        duration: '1-2 Hours',
      },
    ]);
    fetchMock.mockResolvedValue(answer('{"suggestions":[]}'));
    await suggestTripActivities(null, { input: { prompt: 'x' } }, OWNER);
    const schema = schemaSent();
    expect(schema).toMatchObject({ type: 'object', required: ['suggestions'] });
    const list = schema.properties?.suggestions;
    expect(list).toMatchObject({ type: 'array', maxItems: 12 });
    expect(list?.items).toMatchObject({ type: 'object', required: ['activityId', 'reason'] });
    expect(types(list!.items!)).toEqual({ activityId: 'string', reason: 'string' });
  });
});

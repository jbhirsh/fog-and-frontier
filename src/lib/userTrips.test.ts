import { describe, expect, it } from 'vitest';
import {
  addMinutesToHHMM,
  approxDurationMinutes,
  dayCount,
  dayLabel,
  defaultStartTimeForDay,
  derivedEndTime,
  formatHHMM,
  inviteLinkPath,
  memberVoteBreakdown,
  myVote,
  parseHHMM,
  sortByNetScore,
  tallyFor,
  type TripActivity,
  type TripActivitySnapshot,
  type TripMember,
  type TripVote,
} from './userTrips';

function snapshot(overrides: Partial<TripActivitySnapshot> = {}): TripActivitySnapshot {
  return {
    id: 'a',
    name: 'A',
    shortDescription: '',
    category: 'hiking',
    region: 'sf',
    location: { city: 'SF', coords: { lat: 0, lng: 0 } },
    duration: '2-3 Hours',
    coverImage: '',
    ...overrides,
  };
}

function ta(
  overrides: Partial<TripActivity> = {},
  snapshotOverrides: Partial<TripActivitySnapshot> = {},
): TripActivity {
  return {
    id: 't-a',
    trip_id: 't',
    activity_id: 'a',
    added_by_email: 'o@e.com',
    added_at: 0,
    day_index: 0,
    start_time: '09:00',
    display_order: 0,
    snapshot: snapshot(snapshotOverrides),
    ...overrides,
  };
}

describe('parseHHMM', () => {
  it('parses valid HH:MM strings', () => {
    expect(parseHHMM('00:00')).toEqual({ hours: 0, minutes: 0 });
    expect(parseHHMM('09:30')).toEqual({ hours: 9, minutes: 30 });
    expect(parseHHMM('23:59')).toEqual({ hours: 23, minutes: 59 });
  });

  it('rejects invalid strings', () => {
    expect(parseHHMM('24:00')).toBeNull();
    expect(parseHHMM('9:30')).toBeNull();
    expect(parseHHMM('not a time')).toBeNull();
    expect(parseHHMM('')).toBeNull();
  });

  it('rejects a time with anything before or after it', () => {
    expect(parseHHMM('x09:30')).toBeNull();
    expect(parseHHMM('09:305')).toBeNull();
  });
});

describe('formatHHMM', () => {
  it('formats to 12-hour clock with AM/PM', () => {
    expect(formatHHMM('00:00')).toBe('12:00 AM');
    expect(formatHHMM('09:30')).toBe('9:30 AM');
    expect(formatHHMM('12:00')).toBe('12:00 PM');
    expect(formatHHMM('13:05')).toBe('1:05 PM');
    expect(formatHHMM('23:59')).toBe('11:59 PM');
  });

  it('returns empty string for null/undefined', () => {
    expect(formatHHMM(null)).toBe('');
    expect(formatHHMM(undefined)).toBe('');
  });

  it('returns a time it cannot read as it was', () => {
    expect(formatHHMM('9am')).toBe('9am');
  });
});

describe('addMinutesToHHMM', () => {
  it('adds minutes within a day', () => {
    expect(addMinutesToHHMM('09:00', 90)).toBe('10:30');
    expect(addMinutesToHHMM('14:45', 30)).toBe('15:15');
  });

  it('wraps past midnight', () => {
    expect(addMinutesToHHMM('23:30', 60)).toBe('00:30');
  });

  it('returns a time it cannot read as it was', () => {
    expect(addMinutesToHHMM('9am', 30)).toBe('9am');
  });
});

describe('approxDurationMinutes', () => {
  it('maps each catalog duration', () => {
    expect(approxDurationMinutes(snapshot({ duration: '1-2 Hours' }))).toBe(90);
    expect(approxDurationMinutes(snapshot({ duration: '2-3 Hours' }))).toBe(150);
    expect(approxDurationMinutes(snapshot({ duration: 'Half Day' }))).toBe(240);
    expect(approxDurationMinutes(snapshot({ duration: 'Full Day' }))).toBe(480);
    expect(approxDurationMinutes(snapshot({ duration: 'Weekend' }))).toBe(1440);
    expect(approxDurationMinutes(snapshot({ duration: 'Multi-Day' }))).toBe(1440);
  });

  it('falls back to 60 for a duration it doesn’t know', () => {
    expect(
      approxDurationMinutes(
        snapshot({ duration: 'Fortnight' as TripActivitySnapshot['duration'] }),
      ),
    ).toBe(60);
  });

  it('falls back to 60 when snapshot is missing', () => {
    expect(approxDurationMinutes(null)).toBe(60);
  });
});

describe('derivedEndTime', () => {
  it('returns start + approx duration', () => {
    expect(derivedEndTime(ta({}, { duration: '2-3 Hours' }))).toBe('11:30');
  });

  it('returns null for unscheduled activities', () => {
    expect(derivedEndTime(ta({ start_time: null }))).toBeNull();
    expect(derivedEndTime(ta({ start_time: '' }))).toBeNull();
  });
});

describe('dayCount', () => {
  it('counts inclusive days', () => {
    expect(dayCount({ start_date: '2026-03-14', end_date: '2026-03-14' })).toBe(1);
    expect(dayCount({ start_date: '2026-03-14', end_date: '2026-03-16' })).toBe(3);
  });

  it('falls back to 1 for malformed dates', () => {
    expect(dayCount({ start_date: 'bogus', end_date: 'also bogus' })).toBe(1);
    expect(dayCount({ start_date: 'bogus', end_date: '2026-03-16' })).toBe(1);
    expect(dayCount({ start_date: '2026-03-14', end_date: 'bogus' })).toBe(1);
  });

  it('falls back to 1 when the end is before the start', () => {
    expect(dayCount({ start_date: '2026-03-16', end_date: '2026-03-14' })).toBe(1);
  });
});

describe('defaultStartTimeForDay', () => {
  it('defaults to 09:00 when the day is empty', () => {
    expect(defaultStartTimeForDay([])).toBe('09:00');
  });

  it('skips a start time it cannot read', () => {
    // Only the 10:00 'Full Day' counts: 18:00 + 30 = 18:30.
    const existing = [
      ta({ id: 'x', start_time: '9am' }, { duration: 'Multi-Day' }),
      ta({ id: 'y', start_time: '10:00' }, { duration: 'Full Day' }),
    ];
    expect(defaultStartTimeForDay(existing)).toBe('18:30');
  });

  it('defaults to 30 min after the latest derived end, rounded to 15 min', () => {
    // 09:00 + 150 min ('2-3 Hours') = 11:30; +30 = 12:00.
    const existing = [ta({}, { duration: '2-3 Hours' })];
    expect(defaultStartTimeForDay(existing)).toBe('12:00');
  });

  it('rounds the 30-min pad to the nearest 15 minutes', () => {
    // start 10:13, duration 60 (other) => end 11:13; +30 = 11:43 => round to 11:45.
    const existing = [
      ta(
        { start_time: '10:13' },
        // Force unknown duration via Multi-Day → 1440 min (out of range), so use 'other' indirectly:
        // We coerce a 60-min default by using a snapshot whose duration triggers the fallback branch.
        // Simulating via a snapshot with an unknown duration is awkward, so we instead use 2-3 Hours
        // (150 min) and verify 10:13 + 150 + 30 = 13:13 → rounded → 13:15.
        { duration: '2-3 Hours' },
      ),
    ];
    expect(defaultStartTimeForDay(existing)).toBe('13:15');
  });

  it('picks the latest end across multiple scheduled activities', () => {
    const existing = [
      ta(
        { start_time: '09:00' },
        { duration: '2-3 Hours' }, // ends 11:30
      ),
      ta(
        { id: 't-b', activity_id: 'b', start_time: '12:00' },
        { duration: '1-2 Hours' }, // ends 13:30
      ),
      ta(
        { id: 't-c', activity_id: 'c', start_time: '10:00' },
        { duration: '1-2 Hours' }, // ends 11:30
      ),
    ];
    // Latest end is 13:30 → +30 = 14:00.
    expect(defaultStartTimeForDay(existing)).toBe('14:00');
  });

  it('ignores unscheduled activities', () => {
    const existing = [ta({ start_time: null, day_index: null })];
    expect(defaultStartTimeForDay(existing)).toBe('09:00');
  });

  it('caps the start time at 23:45', () => {
    const existing = [ta({ start_time: '23:00' }, { duration: 'Full Day' })];
    expect(defaultStartTimeForDay(existing)).toBe('23:45');
  });
});

// ── Members + invite pure helpers ────────────────────────────────────────────

function member(
  email: string,
  display_name: string | null = null,
  overrides: Partial<TripMember> = {},
): TripMember {
  return {
    email,
    display_name,
    added_by_email: 'creator@x.com',
    added_at: 0,
    is_creator: false,
    ...overrides,
  };
}

describe('dayLabel', () => {
  it('numbers the day from one and names its date', () => {
    expect(dayLabel({ start_date: '2026-03-14' }, 2)).toBe('Day 3 · Mon, Mar 16');
  });

  it('gives only the number when the start date is malformed', () => {
    expect(dayLabel({ start_date: 'bogus' }, 2)).toBe('Day 3');
  });
});

describe('inviteLinkPath', () => {
  it('returns the correct path with encoded params', () => {
    expect(inviteLinkPath('trip-1', 'tok-abc')).toBe('/trips/trip-1?invite=tok-abc');
  });

  it('encodes special characters in tripId', () => {
    expect(inviteLinkPath('trip/with/slashes', 'tok')).toBe(
      '/trips/trip%2Fwith%2Fslashes?invite=tok',
    );
  });

  it('encodes special characters in inviteToken', () => {
    expect(inviteLinkPath('trip-1', 'tok=abc&x=1')).toBe('/trips/trip-1?invite=tok%3Dabc%26x%3D1');
  });

  it('encodes both params when both contain special characters', () => {
    expect(inviteLinkPath('a b', 'c d')).toBe('/trips/a%20b?invite=c%20d');
  });
});

describe('memberVoteBreakdown', () => {
  const ACTIVITY_ID = 'act-1';

  it('returns an upvote entry with display_name joined from members (leftTrip false)', () => {
    const votes = [vote(ACTIVITY_ID, 'alice@x.com', 1)];
    const members = [member('alice@x.com', 'Alice')];
    const result = memberVoteBreakdown(votes, members, ACTIVITY_ID);
    expect(result).toEqual([
      { email: 'alice@x.com', display_name: 'Alice', value: 1, leftTrip: false },
    ]);
  });

  it('returns a downvote entry correctly', () => {
    const votes = [vote(ACTIVITY_ID, 'bob@x.com', -1)];
    const members = [member('bob@x.com', 'Bob')];
    const result = memberVoteBreakdown(votes, members, ACTIVITY_ID);
    expect(result).toEqual([
      { email: 'bob@x.com', display_name: 'Bob', value: -1, leftTrip: false },
    ]);
  });

  it('marks a voter not in members as leftTrip true with display_name null', () => {
    const votes = [vote(ACTIVITY_ID, 'ghost@x.com', 1)];
    const result = memberVoteBreakdown(votes, [], ACTIVITY_ID);
    expect(result).toEqual([
      { email: 'ghost@x.com', display_name: null, value: 1, leftTrip: true },
    ]);
  });

  it('sorts upvotes before downvotes, then email ascending', () => {
    const votes = [
      vote(ACTIVITY_ID, 'zoe@x.com', -1),
      vote(ACTIVITY_ID, 'alice@x.com', 1),
      vote(ACTIVITY_ID, 'bob@x.com', -1),
      vote(ACTIVITY_ID, 'carol@x.com', 1),
    ];
    const members = [
      member('alice@x.com'),
      member('bob@x.com'),
      member('carol@x.com'),
      member('zoe@x.com'),
    ];
    const result = memberVoteBreakdown(votes, members, ACTIVITY_ID);
    expect(result.map((r) => r.email)).toEqual([
      'alice@x.com',
      'carol@x.com',
      'bob@x.com',
      'zoe@x.com',
    ]);
    expect(result.map((r) => r.value)).toEqual([1, 1, -1, -1]);
  });

  it('keeps the order of emails that differ only by case', () => {
    const emails = (votes: TripVote[]) =>
      memberVoteBreakdown(votes, [], ACTIVITY_ID).map((r) => r.email);
    expect(emails([vote(ACTIVITY_ID, 'Sam@x.com', 1), vote(ACTIVITY_ID, 'sam@x.com', 1)])).toEqual([
      'Sam@x.com',
      'sam@x.com',
    ]);
    expect(emails([vote(ACTIVITY_ID, 'sam@x.com', 1), vote(ACTIVITY_ID, 'Sam@x.com', 1)])).toEqual([
      'sam@x.com',
      'Sam@x.com',
    ]);
  });

  it('joins members case-insensitively', () => {
    const votes = [vote(ACTIVITY_ID, 'ALICE@X.COM', 1)];
    const members = [member('alice@x.com', 'Alice')];
    const result = memberVoteBreakdown(votes, members, ACTIVITY_ID);
    expect(result[0].display_name).toBe('Alice');
    expect(result[0].leftTrip).toBe(false);
  });

  it('returns empty array for a candidate with no votes', () => {
    const votes = [vote('other-act', 'alice@x.com', 1)];
    const result = memberVoteBreakdown(votes, [], ACTIVITY_ID);
    expect(result).toEqual([]);
  });

  it('ignores votes for other trip_activity_ids', () => {
    const votes = [vote(ACTIVITY_ID, 'alice@x.com', 1), vote('other-act', 'bob@x.com', 1)];
    const result = memberVoteBreakdown(votes, [], ACTIVITY_ID);
    expect(result).toHaveLength(1);
    expect(result[0].email).toBe('alice@x.com');
  });
});

// ── Vote aggregation helpers ──────────────────────────────────────────────────

function vote(trip_activity_id: string, member_email: string, value: -1 | 1): TripVote {
  return { trip_activity_id, member_email, value };
}

describe('tallyFor', () => {
  it('counts ups and downs and computes net', () => {
    const votes = [
      vote('a1', 'alice@x.com', 1),
      vote('a1', 'bob@x.com', 1),
      vote('a1', 'carol@x.com', -1),
    ];
    expect(tallyFor(votes, 'a1')).toEqual({ up: 2, down: 1, net: 1 });
  });

  it('returns zero tally when no votes exist for the activity', () => {
    expect(tallyFor([], 'a1')).toEqual({ up: 0, down: 0, net: 0 });
    expect(tallyFor([vote('a2', 'alice@x.com', 1)], 'a1')).toEqual({ up: 0, down: 0, net: 0 });
  });

  it('handles all-down votes correctly', () => {
    const votes = [vote('a1', 'alice@x.com', -1), vote('a1', 'bob@x.com', -1)];
    expect(tallyFor(votes, 'a1')).toEqual({ up: 0, down: 2, net: -2 });
  });

  it('counts a vote that is neither up nor down as neither', () => {
    const odd = { ...vote('a1', 'alice@x.com', 1), value: 0 } as unknown as TripVote;
    expect(tallyFor([odd, vote('a1', 'bob@x.com', -1)], 'a1')).toEqual({
      up: 0,
      down: 1,
      net: -1,
    });
  });

  it('ignores votes for other activities', () => {
    const votes = [vote('a1', 'alice@x.com', 1), vote('a2', 'bob@x.com', 1)];
    expect(tallyFor(votes, 'a1')).toEqual({ up: 1, down: 0, net: 1 });
  });
});

describe('myVote', () => {
  const votes = [vote('a1', 'alice@x.com', 1), vote('a1', 'bob@x.com', -1)];

  it("returns the caller's vote value", () => {
    expect(myVote(votes, 'a1', 'alice@x.com')).toBe(1);
    expect(myVote(votes, 'a1', 'bob@x.com')).toBe(-1);
  });

  it('returns 0 when the user has no vote (neutral)', () => {
    expect(myVote(votes, 'a1', 'carol@x.com')).toBe(0);
  });

  it('returns 0 when email is null', () => {
    expect(myVote(votes, 'a1', null)).toBe(0);
  });

  it('matches email case-insensitively', () => {
    expect(myVote(votes, 'a1', 'Alice@X.COM')).toBe(1);
    expect(myVote(votes, 'a1', 'BOB@X.COM')).toBe(-1);
  });

  it('returns 0 when there are no votes at all', () => {
    expect(myVote([], 'a1', 'alice@x.com')).toBe(0);
  });
});

describe('sortByNetScore', () => {
  function act(id: string): { id: string } {
    return { id };
  }

  it('sorts by net score descending', () => {
    const activities = [act('low'), act('mid'), act('high')];
    const votes = [
      vote('high', 'a@x.com', 1),
      vote('high', 'b@x.com', 1),
      vote('mid', 'a@x.com', 1),
      vote('low', 'a@x.com', -1),
    ];
    const result = sortByNetScore(activities, votes);
    expect(result.map((a) => a.id)).toEqual(['high', 'mid', 'low']);
  });

  it('breaks net ties by raw up-count descending', () => {
    // 'many': 3 up, 2 down → net 1; 'few': 1 up, 0 down → net 1. many wins.
    const activities = [act('few'), act('many')];
    const votes = [
      vote('many', 'a@x.com', 1),
      vote('many', 'b@x.com', 1),
      vote('many', 'c@x.com', 1),
      vote('many', 'd@x.com', -1),
      vote('many', 'e@x.com', -1),
      vote('few', 'a@x.com', 1),
    ];
    const result = sortByNetScore(activities, votes);
    expect(result.map((a) => a.id)).toEqual(['many', 'few']);
  });

  it('keeps the original order among ties below a winner', () => {
    const activities = [act('p'), act('q'), act('win'), act('r'), act('s')];
    const result = sortByNetScore(activities, [vote('win', 'a@x.com', 1)]);
    expect(result.map((a) => a.id)).toEqual(['win', 'p', 'q', 'r', 's']);
  });

  it('preserves original order on full ties (stable sort)', () => {
    const activities = [act('x'), act('y'), act('z')];
    // No votes → all 0/0/0; original order must be preserved.
    const result = sortByNetScore(activities, []);
    expect(result.map((a) => a.id)).toEqual(['x', 'y', 'z']);
  });

  it('does NOT mutate the input array', () => {
    const activities = [act('b'), act('a')];
    const votes = [vote('a', 'u@x.com', 1), vote('a', 'v@x.com', 1)];
    const original = [...activities];
    sortByNetScore(activities, votes);
    expect(activities).toEqual(original);
  });

  it('returns a new array even when order is unchanged', () => {
    const activities = [act('a')];
    const result = sortByNetScore(activities, []);
    expect(result).not.toBe(activities);
  });
});

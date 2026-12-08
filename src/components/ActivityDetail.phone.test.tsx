import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen, within } from '../test/render';
import type { Activity } from '../data/types';
import { muirWoods } from '../test/fixtures';
import { ActivityDetail } from './ActivityDetail';
import { getIcon, queryIcon, textWithIcons } from '../test/icons';

// A place's page on a phone (#293). jsdom matches no media query, so the
// rest of the detail's tests see the desktop dialog; here the phone's query
// matches.

const ownerState = vi.hoisted(() => ({ isOwner: false, email: null as string | null }));
vi.mock('../lib/useOwner', () => ({
  useOwner: () => ({ isOwner: ownerState.isOwner, isLoaded: true, email: ownerState.email }),
}));

const completedState = vi.hoisted(() => ({ completed: false, toggle: vi.fn() }));
vi.mock('../lib/userCompleted', async () => {
  const actual =
    await vi.importActual<typeof import('../lib/userCompleted')>('../lib/userCompleted');
  return { ...actual, useCompleted: () => completedState };
});

// The trip picker reads the trips list and navigates; a stand-in hands back
// its props.
const tripDialog = vi.hoisted(() => ({
  props: null as null | {
    activityIds: string[];
    onClose: () => void;
    onAdded?: (trip: { id: string; title: string }, added: number, skipped: number) => void;
  },
}));
vi.mock('./AddToTripDialog', () => ({
  AddToTripDialog: (props: NonNullable<typeof tripDialog.props>) => {
    tripDialog.props = props;
    return <div role="dialog" aria-label="Add to trip" />;
  },
}));

const PHONE_QUERY = '(max-width: 767.98px)';

// The trail's row, when it isn't a link.
const trailRow = (_: string, el: Element | null) =>
  el?.tagName === 'P' && (el.textContent ?? '').startsWith('Trail ·');

const PARK: Activity = {
  ...muirWoods,
  id: 'test-park',
  name: 'Test Redwoods Park',
  category: 'scenic',
};
const HIKE: Activity = {
  ...muirWoods,
  id: 'test-hike',
  name: 'Test Canopy Trail',
  parentId: PARK.id,
  dogFriendly: true,
  dogRulesUrl: 'https://www.parks.example/dogs',
  allTrailsRating: 4.6,
  allTrailsUrl: 'https://www.alltrails.com/trail/us/california/test',
  hikeDistanceMiles: 2.6,
  hikeElevationFeet: 1590,
  costTier: 'free',
};
const TACOS: Activity = {
  ...muirWoods,
  id: 'test-tacos',
  name: 'Trailside Tacos',
  category: 'food',
  location: { city: 'Mill Valley, CA', coords: { lat: 37.9, lng: -122.57 } },
};
const BAKERY: Activity = {
  ...muirWoods,
  id: 'test-bakery',
  name: 'Ridge Bakery',
  cardName: 'Ridge Bakery (short)',
  category: 'food',
  location: { city: 'Mill Valley, CA', coords: { lat: 37.95, lng: -122.6 } },
};
const ALL = [PARK, HIKE, TACOS, BAKERY];

function show(activity: Activity, props: Partial<Parameters<typeof ActivityDetail>[0]> = {}) {
  const onClose = vi.fn();
  const onSelectNearby = vi.fn();
  render(
    <ActivityDetail
      activity={activity}
      onClose={onClose}
      onSelectNearby={onSelectNearby}
      {...props}
    />,
    { activities: ALL },
  );
  return { onClose, onSelectNearby };
}

beforeEach(() => {
  ownerState.isOwner = false;
  ownerState.email = null;
  completedState.completed = false;
  completedState.toggle = vi.fn();
  tripDialog.props = null;
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === PHONE_QUERY,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a place’s page on a phone (#293)', () => {
  it('opens on its photo with Back and Share over it, and its name whole', async () => {
    const { onClose } = show(HIKE);
    expect(screen.getByRole('heading', { name: 'Test Canopy Trail', level: 2 })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
  });

  it('links the dog to the place’s dog rules, beside its name (#296)', () => {
    show(HIKE);
    const dog = screen.getByRole('link', {
      name: "Dogs welcome: Test Canopy Trail's dog rules (opens in a new tab)",
    });
    expect(dog).toHaveAttribute('href', 'https://www.parks.example/dogs');
    expect(dog).toHaveAttribute('target', '_blank');
    expect(dog).toHaveAttribute('rel', 'noopener noreferrer');
    expect(dog).toHaveClass('size-11');
    // Beside the name, in its row, never a line of its own.
    expect(dog.parentElement).toContainElement(screen.getByRole('heading', { level: 2 }));
  });

  it('shows the dog alone without a rules page, and nothing for a place without dogs', () => {
    show({ ...HIKE, dogRulesUrl: undefined });
    expect(screen.getByRole('img', { name: 'Dogs welcome' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Dogs welcome/ })).not.toBeInTheDocument();
  });

  it('shows no dog where dogs aren’t welcome', () => {
    show({ ...HIKE, dogFriendly: false });
    expect(screen.queryByRole('img', { name: 'Dogs welcome' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Dogs welcome/ })).not.toBeInTheDocument();
  });

  it('puts the park and town under the name, the park opening it', async () => {
    const { onSelectNearby } = show(HIKE);
    const park = screen.getByRole('button', { name: 'Test Redwoods Park' });
    expect(park.parentElement).toHaveTextContent('Test Redwoods Park · Mill Valley, CA');
    await userEvent.click(park);
    expect(onSelectNearby).toHaveBeenCalledWith(expect.objectContaining({ id: PARK.id }));
  });

  it('says the town alone for a place in no park', () => {
    show({ ...HIKE, parentId: undefined });
    // Its own line, no park before it (the park may still be nearby).
    expect(screen.getByText('Mill Valley, CA').tagName).toBe('P');
  });

  it('lays the facts on one line: kind, duration, distance, rating and cost', () => {
    show(HIKE);
    const facts = screen.getByText('Hike').closest('p')!;
    expect(textWithIcons(facts)).toMatch(/^Hike·Half Day·≈?[\d.]+ mi away·<star>Rated 4\.6·Free$/);
    expect(within(facts).getByText('Free')).toHaveClass('font-medium');
  });

  it('shows a cost that isn’t free as its tier, and leaves out what it doesn’t know', () => {
    show({ ...HIKE, costTier: '$$', allTrailsRating: undefined });
    const facts = screen.getByText('Hike').closest('p')!;
    expect(facts).toHaveTextContent(/·\$\$$/);
    expect(facts).not.toHaveTextContent('Rated');
  });

  describe('its three buttons', () => {
    it('offers a signed-out visitor directions alone', () => {
      show(HIKE);
      expect(screen.getByRole('link', { name: 'Directions' })).toHaveAttribute('target', '_blank');
      expect(screen.queryByRole('button', { name: /Trip/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Done/ })).not.toBeInTheDocument();
    });

    it('offers a signed-in account a trip, and shows it done once it is', () => {
      ownerState.email = 'friend@example.com';
      completedState.completed = true;
      show(HIKE);
      expect(screen.getByRole('button', { name: 'Trip' })).toBeInTheDocument();
      // A badge, not a toggle: only owners mark places done.
      expect(screen.queryByRole('button', { name: /Done/ })).not.toBeInTheDocument();
      expect(screen.getByText('Done').tagName).toBe('SPAN');
    });

    it('lets an owner mark it done', async () => {
      ownerState.isOwner = true;
      ownerState.email = 'owner@example.com';
      show(HIKE);
      const done = screen.getByRole('button', { name: 'Done' });
      expect(done).toHaveAttribute('aria-pressed', 'false');
      await userEvent.click(done);
      expect(completedState.toggle).toHaveBeenCalledOnce();
    });

    it('marks an owner’s done place pressed', () => {
      ownerState.isOwner = true;
      completedState.completed = true;
      show(HIKE);
      expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true');
    });
  });

  it('keeps the arrows from stepping while the trip picker is open', async () => {
    ownerState.email = 'friend@example.com';
    const onNext = vi.fn();
    show(HIKE, { sequence: { index: 1, total: 3, onPrev: () => {}, onNext } });
    await userEvent.click(screen.getByRole('button', { name: 'Trip' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(onNext).not.toHaveBeenCalled();
    act(() => tripDialog.props?.onClose());
    await userEvent.keyboard('{ArrowRight}');
    expect(onNext).toHaveBeenCalledOnce();
  });

  it('puts the trip picker away once its account is signed out', async () => {
    // Signed out in another tab, the session refetch lands here with the
    // picker up: a signed-out visitor sees no trip action (#112).
    ownerState.email = 'friend@example.com';
    const ui = <ActivityDetail activity={HIKE} onClose={() => {}} />;
    const { rerender } = render(ui, { activities: ALL });
    await userEvent.click(screen.getByRole('button', { name: 'Trip' }));
    expect(screen.getByRole('dialog', { name: 'Add to trip' })).toBeInTheDocument();
    ownerState.email = null;
    rerender(<ActivityDetail activity={HIKE} onClose={() => {}} />);
    expect(screen.queryByRole('dialog', { name: 'Add to trip' })).not.toBeInTheDocument();
  });

  it('adds it to a trip over the page, and says where it went', async () => {
    ownerState.email = 'friend@example.com';
    const { onClose } = show(HIKE);
    await userEvent.click(screen.getByRole('button', { name: 'Trip' }));
    expect(screen.getByRole('dialog', { name: 'Add to trip' })).toBeInTheDocument();
    expect(tripDialog.props?.activityIds).toEqual(['test-hike']);
    // Escape puts the picker away, not the page under it.
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Add to trip' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Trip' }));
    act(() => tripDialog.props?.onAdded?.({ id: 't1', title: 'Spring Getaway' }, 1, 0));
    expect(screen.getByRole('status')).toHaveTextContent('Added to Spring Getaway');
    act(() => tripDialog.props?.onAdded?.({ id: 't1', title: 'Spring Getaway' }, 0, 1));
    expect(screen.getByRole('status')).toHaveTextContent('Already on Spring Getaway');
    act(() => tripDialog.props?.onClose());
    expect(screen.queryByRole('dialog', { name: 'Add to trip' })).not.toBeInTheDocument();
  });

  describe('Share', () => {
    it('opens the system’s share sheet with the place’s link', async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, share });
      show(HIKE);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(share).toHaveBeenCalledWith({
        title: 'Test Canopy Trail',
        url: `${window.location.origin}/activity/test-hike`,
      });
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('says nothing when the sheet is dismissed', async () => {
      const share = vi.fn().mockRejectedValue(new DOMException('', 'AbortError'));
      vi.stubGlobal('navigator', { ...navigator, share });
      show(HIKE);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(share).toHaveBeenCalledOnce();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('copies the link when the sheet fails for another reason', async () => {
      const share = vi.fn().mockRejectedValue(new DOMException('', 'NotAllowedError'));
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText } });
      show(HIKE);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/activity/test-hike`);
      expect(screen.getByRole('status')).toHaveTextContent('Link copied');
    });

    it('copies the link when sharing throws something other than a DOMException', async () => {
      const share = vi.fn().mockRejectedValue(new Error('AbortError'));
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText } });
      show(HIKE);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(writeText).toHaveBeenCalledOnce();
    });

    it('copies the link where there’s no share sheet', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText } });
      show(HIKE);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/activity/test-hike`);
      expect(screen.getByRole('status')).toHaveTextContent('Link copied');
    });

    it('shows the link to copy when it can’t be copied', async () => {
      const writeText = vi.fn().mockRejectedValue(new Error('denied'));
      vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText } });
      show(HIKE);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(screen.getByRole('status')).toHaveTextContent(
        `Copy this link: ${window.location.origin}/activity/test-hike`,
      );
    });
  });

  it('shows three lines of the description, and More when there’s more', async () => {
    const heights = vi
      .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === 'P' && !this.className.includes('overflow-hidden') ? 0 : 200;
      });
    show(HIKE);
    const text = screen.getByText('A longer description of the redwoods loop.');
    expect(text).toHaveClass('max-h-[4.65em]', 'overflow-hidden');
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    expect(text).not.toHaveClass('overflow-hidden');
    const less = screen.getByRole('button', { name: 'Less' });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    heights.mockRestore();
  });

  it('offers no More for a description that fits', () => {
    show(HIKE);
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
  });

  it('describes it from its short description when it has no long one', () => {
    show({ ...HIKE, longDescription: undefined });
    expect(screen.getByText('Short redwoods description.')).toBeInTheDocument();
  });

  it('gives the trail a row: its numbers, and its AllTrails page', () => {
    show(HIKE);
    const row = screen.getByRole('link', { name: /On AllTrails/ });
    expect(row).toHaveTextContent('On AllTrails · 2.6 mi, 1,590 ft');
    expect(row).toHaveAttribute('href', HIKE.allTrailsUrl);
    expect(row).toHaveAttribute('target', '_blank');
  });

  it('gives a trail with no AllTrails page its numbers alone', () => {
    show({ ...HIKE, allTrailsUrl: undefined, hikeElevationFeet: undefined });
    expect(screen.queryByRole('link', { name: /AllTrails/ })).not.toBeInTheDocument();
    expect(screen.getByText(trailRow)).toHaveTextContent(/^Trail · 2\.6 mi$/);
  });

  it('has no trail row for a place that isn’t a trail', () => {
    show(TACOS);
    expect(screen.queryByRole('link', { name: /AllTrails/ })).not.toBeInTheDocument();
    expect(screen.queryByText(trailRow)).not.toBeInTheDocument();
  });

  it('lists what’s nearby by kind, nearest first, each saying where and how far', async () => {
    const { onSelectNearby } = show(HIKE);
    const nearby = screen.getByRole('region', { name: 'Nearby' });
    expect(within(nearby).getByRole('heading', { name: 'Nearby' })).toBeInTheDocument();
    expect(within(nearby).getByText(`Within 15 miles of ${HIKE.location.city}`)).toBeVisible();
    const food = within(nearby).getByRole('region', { name: /Nearby food/ });
    const rows = within(food).getAllByRole('button');
    expect(rows.map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Trailside Tacos.*Mill Valley, CA · \d+\.\d mi · /),
      expect.stringMatching(/^Ridge Bakery \(short\)/),
    ]);
    await userEvent.click(rows[0]);
    expect(onSelectNearby).toHaveBeenCalledWith(expect.objectContaining({ id: TACOS.id }));
  });

  it('lists a park’s own as rows too, each its kind’s symbol and how long it takes', async () => {
    const { onSelectNearby } = show(PARK);
    const own = screen.getByRole('region', { name: 'Hikes & stops here' });
    expect(within(own).getByRole('heading', { level: 3 })).toHaveClass('font-display');
    const rows = within(own).getAllByRole('button');
    // No town: the park's places share it.
    expect(rows.map(textWithIcons)).toEqual([
      `Test Canopy Trail<directions_walk>Hike, ${HIKE.duration}<chevron_right>`,
    ]);
    expect(getIcon('directions_walk', rows[0])).toHaveAttribute('aria-hidden', 'true');
    expect(within(rows[0]).getByText('Hike,')).toHaveClass('sr-only');
    expect(rows[0]).toHaveClass('min-h-14');
    await userEvent.click(rows[0]);
    expect(onSelectNearby).toHaveBeenCalledWith(expect.objectContaining({ id: HIKE.id }));
  });

  it('lists a place’s neighbours in its park the same way', () => {
    const sibling = { ...HIKE, id: 'test-falls', name: 'Test Falls', category: 'water' as const };
    render(<ActivityDetail activity={HIKE} onClose={() => {}} />, {
      activities: [...ALL, sibling],
    });
    const also = screen.getByRole('region', { name: 'Also in Test Redwoods Park' });
    expect(within(also).getAllByRole('button').map(textWithIcons)).toEqual([
      `Test Falls<water>Water, ${HIKE.duration}<chevron_right>`,
    ]);
  });

  it('credits the cover at the foot of the page', () => {
    show({ ...HIKE, coverCredit: 'Photo: Someone, CC BY 4.0' });
    expect(screen.getByText('Photo: Someone, CC BY 4.0')).toHaveClass('text-subtext');
  });

  it('draws its neighbours in the list as phone pages too, for a swipe', () => {
    show(HIKE, {
      sequence: {
        index: 1,
        total: 3,
        onPrev: () => {},
        onNext: () => {},
        prevActivity: TACOS,
        nextActivity: { ...HIKE, id: 'test-second', name: 'Test Second Trail' },
      },
    });
    const prev = screen.getByTestId('peek-prev');
    expect(within(prev).getByText('Trailside Tacos')).toBeInTheDocument();
    expect(queryIcon('arrow_back', prev)).not.toBeNull();
    expect(within(prev).getByText('1 of 3')).toBeInTheDocument();
    // A neighbour draws its whole page, as the page will once the step lands,
    // so nothing fills in after it: its park named as the page names it, its
    // actions, its trail. Inert, so none of it can be tapped.
    const next = screen.getByTestId('peek-next');
    expect(next).toHaveAttribute('inert');
    expect(
      within(next).getByRole('button', { name: 'Test Redwoods Park', hidden: true }),
    ).toBeInTheDocument();
    expect(within(next).getByText('Directions')).toBeInTheDocument();
    expect(within(next).getByText('On AllTrails')).toBeInTheDocument();
    // The steps stay on the page itself, between Back and Share.
    expect(screen.getByRole('navigation', { name: 'Adventure 2 of 3 in this list' })).toBeVisible();
  });
});

// Each of the page's optional parts shows only when the place has what it
// shows, and shows all of it: a part with nothing to show is left out whole,
// heading and all.
describe('a place’s optional parts on a phone', () => {
  const FULL: Activity = {
    ...TACOS,
    cuisine: 'Mexican',
    priceRange: '$$',
    hours: '11am–9pm',
    dietary: ['vegan', 'gluten-free'],
    reservationUrl: 'https://reserve.example/tacos',
    menuUrl: 'https://tacos.example/menu',
  };
  const info = () => screen.queryByText('RESTAURANT INFO')?.parentElement ?? null;

  it('shows a restaurant’s facts, its dietary tags and its links', () => {
    show(FULL);
    const box = info()!;
    expect(within(box).getByText('Mexican')).toBeInTheDocument();
    expect(within(box).getByText('$$')).toBeInTheDocument();
    expect(within(box).getByText('11am–9pm')).toBeInTheDocument();
    expect(within(box).getByText('vegan')).toBeInTheDocument();
    expect(within(box).getByText('gluten-free')).toBeInTheDocument();
    expect(within(box).getByRole('link', { name: /Reserve/ })).toHaveAttribute(
      'href',
      FULL.reservationUrl,
    );
    expect(within(box).getByRole('link', { name: /Menu \/ website/ })).toHaveAttribute(
      'href',
      FULL.menuUrl,
    );
    for (const link of within(box).getAllByRole('link')) {
      expect(getIcon('open_in_new', link).style.fontSize).toBe('16px');
    }
  });

  it.each([
    ['cuisine', { cuisine: 'Mexican' }, 'restaurant_menu'],
    ['price', { priceRange: '$$' }, 'payments'],
    ['hours', { hours: '11am–9pm' }, 'schedule'],
    ['reservation link', { reservationUrl: 'https://reserve.example/tacos' }, null],
    ['menu link', { menuUrl: 'https://tacos.example/menu' }, null],
    ['dietary tag', { dietary: ['vegan'] }, null],
  ] as const)('shows the restaurant box for its %s alone, and nothing it lacks', (_, has, icon) => {
    show({ ...TACOS, ...has } as Activity);
    const box = info()!;
    expect(box).not.toBeNull();
    for (const other of ['restaurant_menu', 'payments', 'schedule']) {
      expect(queryIcon(other, box) !== null).toBe(other === icon);
    }
    expect(within(box).queryByRole('link', { name: /Reserve/ }) !== null).toBe(
      'reservationUrl' in has,
    );
    expect(within(box).queryByRole('link', { name: /Menu \/ website/ }) !== null).toBe(
      'menuUrl' in has,
    );
    expect(within(box).queryByText('vegan') !== null).toBe('dietary' in has);
  });

  it('draws no empty rows in the box: no tags without any, no links without any', () => {
    show({ ...TACOS, cuisine: 'Mexican', dietary: [] });
    // its heading and its one line of facts, nothing else
    expect(info()!.children).toHaveLength(2);
  });

  it('leaves the restaurant box out for a place with none of its facts', () => {
    show({ ...TACOS, dietary: [] });
    expect(info()).toBeNull();
  });

  it('shows notes only when there are some', () => {
    show({ ...TACOS, notes: 'Get the al pastor.' });
    expect(screen.getByText('NOTES')).toBeInTheDocument();
    expect(screen.getByText('Get the al pastor.')).toBeInTheDocument();
  });

  it('links where it was found, its icon sized to the line', () => {
    show({ ...TACOS, sourceUrl: 'https://example.com/hikes' });
    const link = screen.getByRole('link', { name: /Where we found it/ });
    expect(link).toHaveAttribute('href', 'https://example.com/hikes');
    expect(getIcon('open_in_new', link).style.fontSize).toBe('16px');
  });

  it('leaves the notes out without any', () => {
    show(TACOS);
    expect(screen.queryByText('NOTES')).toBeNull();
  });

  it('shows the trail row for a climb alone, without a distance', () => {
    show({ ...muirWoods, hikeElevationFeet: 1590 });
    const row = screen.getByText(trailRow);
    expect(row).toHaveTextContent('1,590 ft');
    expect(row).not.toHaveTextContent('mi');
  });

  it('leaves the trail row out of a place with no trail', () => {
    show(TACOS);
    expect(screen.queryByText(trailRow)).toBeNull();
    expect(screen.queryByText('On AllTrails')).toBeNull();
    expect(screen.queryByText(/^Trail\b/)).toBeNull();
  });

  it('credits no one when the place has no contributors', () => {
    ownerState.email = 'someone@example.com';
    show({ ...TACOS, contributors: [] });
    expect(screen.queryByText(/Contributed by/)).toBeNull();
  });

  it('dims the step that can’t go further on a neighbour’s page', () => {
    show(HIKE, {
      sequence: {
        index: 1,
        total: 3,
        onPrev: () => {},
        onNext: () => {},
        prevActivity: TACOS,
        nextActivity: { ...HIKE, id: 'test-third', name: 'Test Third Trail' },
      },
    });
    const prev = screen.getByTestId('peek-prev');
    const next = screen.getByTestId('peek-next');
    const step = (page: HTMLElement, name: string) => getIcon(name, page).parentElement!;
    expect(step(prev, 'chevron_left')).toHaveClass('opacity-35');
    expect(step(prev, 'chevron_right')).not.toHaveClass('opacity-35');
    expect(step(next, 'chevron_left')).not.toHaveClass('opacity-35');
    expect(step(next, 'chevron_right')).toHaveClass('opacity-35');
    // each waits on its own side of the page
    expect(prev).toHaveClass('right-[calc(100%+16px)]');
    expect(prev).not.toHaveClass('left-[calc(100%+16px)]');
    expect(next).toHaveClass('left-[calc(100%+16px)]');
    expect(next).not.toHaveClass('right-[calc(100%+16px)]');
  });
});

// What the page keeps, and what it drops, as one activity gives way to
// another without the page remounting.
describe('a place’s page as its activity changes', () => {
  const FALLS: Activity = { ...HIKE, id: 'test-falls', name: 'Test Falls', category: 'water' };
  const WITH_FALLS = [...ALL, FALLS];

  async function copyLink() {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText } });
    await userEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.getByRole('status')).toHaveTextContent('Link copied');
  }

  it('drops the last note when another activity is handed in', async () => {
    const { rerender } = render(<ActivityDetail activity={HIKE} onClose={() => {}} />, {
      activities: ALL,
    });
    await copyLink();
    rerender(<ActivityDetail activity={TACOS} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Trailside Tacos', level: 2 })).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows the activity handed in over one a nearby tap swapped in', async () => {
    const { rerender } = render(<ActivityDetail activity={HIKE} onClose={() => {}} />, {
      activities: ALL,
    });
    const food = screen.getByRole('region', { name: /Nearby food/ });
    await userEvent.click(within(food).getByRole('button', { name: /Trailside Tacos/ }));
    expect(screen.getByRole('heading', { name: 'Trailside Tacos', level: 2 })).toBeVisible();
    rerender(<ActivityDetail activity={PARK} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Test Redwoods Park', level: 2 })).toBeVisible();
  });

  it('drops the last note when a nearby place is tapped', async () => {
    const { onSelectNearby } = show(HIKE);
    await copyLink();
    const food = screen.getByRole('region', { name: /Nearby food/ });
    await userEvent.click(within(food).getByRole('button', { name: /Trailside Tacos/ }));
    expect(onSelectNearby).toHaveBeenCalledOnce();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('moves focus to the top of the page, without jumping, on a swap in place', async () => {
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo;
    render(<ActivityDetail activity={HIKE} onClose={() => {}} />, { activities: ALL });
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    onTestFinished(() => focus.mockRestore());
    const food = screen.getByRole('region', { name: /Nearby food/ });
    await userEvent.click(within(food).getByRole('button', { name: /Trailside Tacos/ }));
    const panel = screen.getByRole('dialog', { name: 'Trailside Tacos' });
    expect(panel).toHaveFocus();
    expect(focus.mock.contexts.at(-1)).toBe(panel);
    expect(focus.mock.lastCall).toEqual([{ preventScroll: true }]);
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 0,
      behavior: 'smooth',
    });
  });

  it('opens with focus on the panel, without jumping', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    onTestFinished(() => focus.mockRestore());
    show(HIKE);
    const panel = screen.getByRole('dialog', { name: 'Test Canopy Trail' });
    expect(panel).toHaveFocus();
    expect(focus.mock.contexts.at(-1)).toBe(panel);
    expect(focus.mock.lastCall).toEqual([{ preventScroll: true }]);
  });

  it('follows a step that arrives without a remount onto its button', () => {
    const sequence = { index: 1, total: 3, onPrev: () => {}, onNext: () => {} };
    const { rerender } = render(
      <ActivityDetail activity={HIKE} onClose={() => {}} sequence={sequence} />,
      { activities: ALL },
    );
    expect(screen.getByRole('dialog', { name: 'Test Canopy Trail' })).toHaveFocus();
    rerender(
      <ActivityDetail
        activity={TACOS}
        onClose={() => {}}
        sequence={{ ...sequence, index: 2, cameBy: 'next' }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Next adventure' })).toHaveFocus();
  });

  it('opens with its animation unless told not to', () => {
    const { rerender } = render(<ActivityDetail activity={HIKE} onClose={() => {}} />, {
      activities: ALL,
    });
    const scrim = screen.getByRole('button', { name: 'Close activity details' });
    expect(scrim).toHaveClass('motion-safe:animate-scrim-in');
    expect(screen.getByRole('dialog')).toHaveClass('motion-safe:animate-sheet-in');
    rerender(<ActivityDetail activity={HIKE} onClose={() => {}} animateIn={false} />);
    expect(scrim).not.toHaveClass('motion-safe:animate-scrim-in');
    expect(screen.getByRole('dialog')).not.toHaveClass('motion-safe:animate-sheet-in');
  });

  it('names the park of the activity handed in, not the first one’s', () => {
    const { rerender } = render(<ActivityDetail activity={HIKE} onClose={() => {}} />, {
      activities: ALL,
    });
    expect(screen.getByRole('button', { name: 'Test Redwoods Park' })).toBeInTheDocument();
    rerender(<ActivityDetail activity={TACOS} onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Test Redwoods Park' })).not.toBeInTheDocument();
  });

  it('lists the hikes and stops of the activity handed in, not the first one’s', () => {
    const { rerender } = render(<ActivityDetail activity={PARK} onClose={() => {}} />, {
      activities: ALL,
    });
    expect(screen.getByRole('region', { name: 'Hikes & stops here' })).toBeInTheDocument();
    rerender(<ActivityDetail activity={TACOS} onClose={() => {}} />);
    expect(screen.queryByRole('region', { name: 'Hikes & stops here' })).not.toBeInTheDocument();
  });

  it('lists the park’s others for the activity handed in, leaving it out', () => {
    const { rerender } = render(<ActivityDetail activity={HIKE} onClose={() => {}} />, {
      activities: WITH_FALLS,
    });
    const also = () => screen.getByRole('region', { name: 'Also in Test Redwoods Park' });
    expect(
      within(also())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([expect.stringMatching(/^Test Falls/)]);
    rerender(<ActivityDetail activity={FALLS} onClose={() => {}} />);
    expect(
      within(also())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([expect.stringMatching(/^Test Canopy Trail/)]);
  });
});

describe('a swipe on a place’s page', () => {
  beforeEach(() => {
    // Reduced motion: a committed swipe acts at once, with no slide to wait out.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === PHONE_QUERY || query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  function swipeLeft(target: Element) {
    const at = (x: number) => ({ touches: [{ clientX: x, clientY: 100 }] });
    fireEvent.touchStart(target, at(300));
    for (const x of [250, 200, 100]) fireEvent.touchMove(target, at(x));
    fireEvent.touchEnd(target, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] });
  }

  it('steps to the next place', () => {
    const onNext = vi.fn();
    show(HIKE, { sequence: { index: 1, total: 3, onNext } });
    swipeLeft(screen.getByRole('dialog', { name: 'Test Canopy Trail' }));
    expect(onNext).toHaveBeenCalledWith('swipe');
  });

  it('doesn’t step while the trip picker is open', async () => {
    ownerState.email = 'friend@example.com';
    const onNext = vi.fn();
    show(HIKE, { sequence: { index: 1, total: 3, onNext } });
    const page = screen.getByRole('dialog', { name: 'Test Canopy Trail' });
    await userEvent.click(screen.getByRole('button', { name: 'Trip' }));
    swipeLeft(page);
    expect(onNext).not.toHaveBeenCalled();
  });
});

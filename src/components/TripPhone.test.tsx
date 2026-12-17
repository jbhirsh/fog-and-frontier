import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { completedHike, muirWoods } from '../test/fixtures';
import type { Trip, TripActivity, TripMember } from '../lib/userTrips';
import { TripPhone } from './TripPhone';
import { textWithIcons } from '../test/icons';

// A trip's page on a phone (#294).

// jsdom has no pointer capture, which a press on a place's handle takes.
const capture = vi.fn();
beforeEach(() => {
  capture.mockClear();
  HTMLElement.prototype.setPointerCapture = capture;
});
afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).setPointerCapture;
});

function stop(over: Partial<TripActivity> & { id: string }): TripActivity {
  return {
    trip_id: 'trip-1',
    activity_id: over.id,
    added_by_email: 'jess@example.com',
    added_at: 0,
    day_index: 0,
    start_time: '09:00',
    display_order: 0,
    snapshot: { ...muirWoods, id: over.id, name: `Place ${over.id}` },
    ...over,
  };
}

function member(email: string, display_name: string | null = null): TripMember {
  return { email, display_name, added_by_email: email, added_at: 0, is_creator: false };
}

const TRIP: Trip = {
  id: 'trip-1',
  creator_email: 'jess@example.com',
  title: 'Coast Weekend',
  description: null,
  start_date: '2026-04-11',
  end_date: '2026-04-12',
  cover_image_url: null,
  status: 'planning',
  created_at: 0,
  marked_past_at: null,
  activities: [
    stop({ id: 'late', start_time: '18:00', snapshot: { ...completedHike, name: 'Sunset Point' } }),
    stop({ id: 'early', start_time: '08:30' }),
    stop({ id: 'noon', start_time: '13:15', snapshot: null }),
    stop({ id: 'sunday', day_index: 1, start_time: '10:00' }),
    stop({ id: 'loose', day_index: null, start_time: null }),
  ],
  members: [member('jess@example.com', 'Jess'), member('tarun@example.com')],
  invites: [],
  votes: [],
};

function show(over: Partial<Parameters<typeof TripPhone>[0]> = {}) {
  const props = {
    trip: TRIP,
    isPast: false,
    isVoting: false,
    menu: <button type="button">More trip actions</button>,
    members: <p>the members strip</p>,
    onInvite: vi.fn(),
    ideas: <section>the ideas</section>,
    ideasCount: 1,
    map: <p>the map</p>,
    onOpen: vi.fn(),
    onSchedule: vi.fn(),
    onMove: vi.fn(),
    onEditTime: vi.fn(),
    onUnschedule: vi.fn(),
    onRemove: vi.fn(),
    onBrowse: vi.fn(),
    busy: false,
    ...over,
  };
  const view = render(
    <MemoryRouter>
      <TripPhone {...props} />
    </MemoryRouter>,
  );
  return { props, view };
}

const rows = () =>
  within(screen.getByRole('region', { name: 'Plan' }))
    .getAllByRole('listitem')
    .map((li) => textWithIcons(li));

describe('a trip’s page on a phone (#294)', () => {
  it('heads it with the way back, its name, dates and stage, and its menu', () => {
    show();
    expect(screen.getByRole('link', { name: /Trips/ })).toHaveAttribute('href', '/trips');
    expect(screen.getByRole('heading', { level: 1, name: 'Coast Weekend' })).toBeInTheDocument();
    expect(screen.getByText(/· Planning$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More trip actions' })).toBeInTheDocument();
  });

  it('marks the page while it’s up, so the brand’s bar steps aside', () => {
    const { view } = show();
    expect(document.documentElement).toHaveAttribute('data-own-header');
    view.unmount();
    expect(document.documentElement).not.toHaveAttribute('data-own-header');
  });

  it('says a voting or past trip’s stage', () => {
    show({ isVoting: true });
    expect(screen.getByText(/· Voting$/)).toBeInTheDocument();
    show({ isPast: true });
    expect(screen.getByText(/· Past$/)).toBeInTheDocument();
  });

  it('says when a past trip ended, once marked so', () => {
    show({ isPast: true, trip: { ...TRIP, marked_past_at: Date.UTC(2026, 10, 9, 12) } });
    expect(screen.getByText(/· Past · ended Nov 9$/)).toBeInTheDocument();
  });

  it('shows the trip’s description under its dates, and nothing without one', () => {
    show({ trip: { ...TRIP, description: 'Tide pools first, then the lighthouse.' } });
    expect(screen.getByText('Tide pools first, then the lighthouse.')).toBeInTheDocument();
    cleanup();
    const { view } = show();
    expect(view.container.querySelector('.whitespace-pre-line')).toBeNull();
  });

  it('shows the members as initials, opening the list of them, and invites', async () => {
    const { props } = show();
    const avatars = screen.getByRole('button', { name: 'Members: Jess, Tarun' });
    // Two members: no count of more.
    expect(avatars).toHaveTextContent(/^Members: Jess, TarunJT$/);
    await userEvent.click(avatars);
    const dialog = screen.getByRole('dialog', { name: 'Members' });
    expect(within(dialog).getByText('the members strip')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Invite/ }));
    expect(props.onInvite).toHaveBeenCalledOnce();
  });

  it('counts the members past three', () => {
    show({
      trip: {
        ...TRIP,
        members: ['a', 'b', 'c', 'd', 'e'].map((x) => member(`${x}@example.com`, x)),
      },
    });
    expect(screen.getByRole('button', { name: 'Members: a, b, c, d, e' })).toHaveTextContent(
      'Members: a, b, c, d, eABC+2',
    );
  });

  it('overlaps the initials, each after the first, in alternating colours', () => {
    show({
      trip: { ...TRIP, members: ['a', 'b', 'c'].map((x) => member(`${x}@example.com`, x)) },
    });
    const initials = [
      ...screen
        .getByRole('button', { name: 'Members: a, b, c' })
        .querySelectorAll('span[aria-hidden]'),
    ];
    expect(initials.map((span) => span.classList.contains('-ml-2'))).toEqual([false, true, true]);
    expect(initials.map((span) => span.classList.contains('bg-primary-fixed'))).toEqual([
      true,
      false,
      true,
    ]);
    expect(initials.map((span) => span.classList.contains('bg-secondary-fixed'))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('switches between the plan, the ideas with their count, and the map', async () => {
    show({ ideasCount: 4 });
    const show_ = within(screen.getByRole('group', { name: 'Show' }));
    expect(show_.getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(show_.getByRole('button', { name: 'Ideas · 4' }));
    expect(screen.getByText('the ideas')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Plan' })).not.toBeInTheDocument();
    await userEvent.click(show_.getByRole('button', { name: 'Map' }));
    expect(screen.getByText('the map')).toBeInTheDocument();
    expect(show_.getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows only the part chosen, and marks only its button', async () => {
    show();
    const show_ = within(screen.getByRole('group', { name: 'Show' }));
    const pressed = () =>
      show_
        .getAllByRole('button')
        .map((b) => [
          b.getAttribute('aria-pressed'),
          b.classList.contains('bg-surface-container-lowest'),
          b.classList.contains('hover:bg-surface-container'),
        ]);
    expect(pressed()).toEqual([
      ['true', true, false],
      ['false', false, true],
      ['false', false, true],
    ]);
    expect(screen.queryByText('the ideas')).not.toBeInTheDocument();
    expect(screen.queryByText('the map')).not.toBeInTheDocument();
    await userEvent.click(show_.getByRole('button', { name: 'Map' }));
    expect(pressed()).toEqual([
      ['false', false, true],
      ['false', false, true],
      ['true', true, false],
    ]);
    expect(screen.queryByText('the ideas')).not.toBeInTheDocument();
    await userEvent.click(show_.getByRole('button', { name: /Ideas/ }));
    expect(screen.queryByText('the map')).not.toBeInTheDocument();
  });

  it('opens a voting trip on its ideas, its plan saying it waits on the vote', async () => {
    show({ isVoting: true });
    expect(screen.getByText('the ideas')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(screen.getByText(/the plan comes once the trip creator finalizes voting/)).toBeVisible();
  });

  it('goes to the plan once voting closes', () => {
    const { props, view } = show({ isVoting: true });
    view.rerender(
      <MemoryRouter>
        <TripPhone {...props} isVoting={false} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('region', { name: 'Plan' })).toBeInTheDocument();
  });

  it('shows a day at a time, each by its date and how many places it holds', async () => {
    show();
    const days = within(screen.getByRole('group', { name: 'Day' }));
    const sat = days.getByRole('button', { name: 'Sat 11 3 places' });
    expect(sat).toHaveAttribute('aria-pressed', 'true');
    expect(days.getByRole('button', { name: 'Sun 12 1 place' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(rows()).toEqual([
      'Morning Place early Hike · Half Day<drag_indicator>',
      'Afternoon (deleted activity) <drag_indicator>',
      'Evening Sunset Point Scenic · 2-3 Hours<drag_indicator>',
      '<add>Add a place to Saturday',
    ]);
    await userEvent.click(days.getByRole('button', { name: 'Sun 12 1 place' }));
    expect(rows()).toEqual([
      'Morning Place sunday Hike · Half Day<drag_indicator>',
      '<add>Add a place to Sunday',
    ]);
  });

  it('says a day with nothing on it has nothing yet', () => {
    show({ trip: { ...TRIP, activities: [] } });
    expect(screen.getByRole('button', { name: 'Sun 12 Nothing yet' })).toBeInTheDocument();
  });

  it('shows each place’s time over its name, and its cover', () => {
    show();
    expect(screen.getByText('Morning')).toHaveClass('uppercase');
    const early = screen.getByRole('button', { name: 'Morning Place early Hike · Half Day' });
    expect(early.querySelector('img')).toHaveAttribute('src', expect.stringContaining('muir'));
  });

  it('opens a place from its row, but not one deleted from the catalog', async () => {
    const { props } = show();
    await userEvent.click(
      screen.getByRole('button', { name: 'Morning Place early Hike · Half Day' }),
    );
    expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'early' }));
    expect(screen.getByRole('button', { name: 'Afternoon (deleted activity)' })).toBeDisabled();
  });

  describe('a place’s handle', () => {
    it('moves it earlier or later in the day', async () => {
      const { props } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Move or change Sunset Point' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Sunset Point' }));
      expect(screen.getByRole('dialog', { name: 'Sunset Point' })).toHaveFocus();
      expect(dialog.getAllByRole('button').map((b) => textWithIcons(b))).toEqual([
        '<arrow_upward>Earlier in the day',
        '<arrow_downward>Later in the day',
        '<schedule>Change day or time…',
        '<event_busy>Take off the plan',
        '<delete>Remove from trip',
      ]);
      expect(dialog.getByRole('button', { name: /Later in the day/ })).toBeDisabled();
      await userEvent.click(dialog.getByRole('button', { name: /Earlier in the day/ }));
      expect(props.onMove).toHaveBeenCalledWith([
        { id: 'late', start_time: '13:15' },
        { id: 'noon', start_time: '18:00' },
      ]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // Focus goes back to the handle it came from.
      expect(screen.getByRole('button', { name: 'Move or change Sunset Point' })).toHaveFocus();
    });

    it('can’t move the day’s first earlier', async () => {
      const { props } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Move or change Place early' }));
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getByRole('button', { name: /Earlier/ })).toBeDisabled();
      await userEvent.click(dialog.getByRole('button', { name: /Later in the day/ }));
      expect(props.onMove).toHaveBeenCalledWith([
        { id: 'early', start_time: '13:15' },
        { id: 'noon', start_time: '08:30' },
      ]);
    });

    it.each([
      ['Change day or time…', 'onEditTime'],
      ['Take off the plan', 'onUnschedule'],
      ['Remove from trip', 'onRemove'],
    ] as const)('offers %s', async (label, handler) => {
      const { props } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Move or change Place early' }));
      await userEvent.click(screen.getByRole('button', { name: label }));
      expect(props[handler]).toHaveBeenCalledWith(expect.objectContaining({ id: 'early' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('moves the place as the trip is now, after it reloads under the sheet', async () => {
      const { props, view } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Move or change Place early' }));
      // The same trip, every place a new object, as a reload brings.
      const reloaded = { ...TRIP, activities: TRIP.activities.map((a) => ({ ...a })) };
      view.rerender(
        <MemoryRouter>
          <TripPhone {...props} trip={reloaded} />
        </MemoryRouter>,
      );
      await userEvent.click(screen.getByRole('button', { name: /Later in the day/ }));
      expect(props.onMove).toHaveBeenCalledWith([
        { id: 'early', start_time: '13:15' },
        { id: 'noon', start_time: '08:30' },
      ]);
    });

    it('closes when its place leaves the day', async () => {
      const { props, view } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Move or change Place early' }));
      const gone = { ...TRIP, activities: TRIP.activities.filter((a) => a.id !== 'early') };
      view.rerender(
        <MemoryRouter>
          <TripPhone {...props} trip={gone} />
        </MemoryRouter>,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('opens for a place deleted from the catalog', async () => {
      show();
      await userEvent.click(
        screen.getByRole('button', { name: 'Move or change (deleted activity)' }),
      );
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('opens each time it’s clicked', async () => {
      show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.click(handle, { detail: 1 });
      await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
      fireEvent.click(handle, { detail: 1 });
      expect(screen.getByRole('dialog', { name: 'Place early' })).toBeInTheDocument();
    });

    it('closes without a change from its backdrop', async () => {
      const { props } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Move or change Place early' }));
      await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(props.onMove).not.toHaveBeenCalled();
    });
  });

  describe('dragging a place by its handle', () => {
    // Saturday's rows, 76px each from 200 down; the day buttons above them,
    // Saturday from 0 to 120 across, Sunday from 130 to 250.
    function layout() {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        const box = (x: number, y: number, width: number, height: number) =>
          ({
            x,
            y,
            left: x,
            top: y,
            width,
            height,
            right: x + width,
            bottom: y + height,
          }) as DOMRect;
        if (this.matches('[data-place]')) {
          return box(0, 200 + 76 * [...this.parentElement!.children].indexOf(this), 390, 76);
        }
        const day = within(screen.getByRole('group', { name: 'Day' })).getAllByRole('button');
        const i = day.indexOf(this as HTMLElement);
        return i === -1 ? box(0, 0, 0, 0) : box(130 * i, 100, 120, 54);
      });
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    function press(name: string, moves: { x: number; y: number }[], end = 'pointerUp') {
      const handle = screen.getByRole('button', { name: `Move or change ${name}` });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      for (const at of moves) {
        fireEvent.pointerMove(handle, { clientX: at.x, clientY: at.y, pointerId: 1, buttons: 1 });
      }
      if (end === 'pointerUp') {
        fireEvent.pointerUp(handle, { pointerId: 1 });
        // A pointer's click, as a release on the handle brings.
        fireEvent.click(handle, { detail: 1 });
      } else fireEvent.pointerCancel(handle, { pointerId: 1 });
      return handle;
    }

    it('drops it further on in the day, in one write, without opening its menu', () => {
      layout();
      const { props } = show();
      press('Place early', [
        { x: 370, y: 300 },
        { x: 370, y: 398 },
      ]);
      expect(props.onMove).toHaveBeenCalledTimes(1);
      expect(props.onMove).toHaveBeenCalledWith([
        { id: 'early', start_time: '18:00' },
        { id: 'noon', start_time: '08:30' },
        { id: 'late', start_time: '13:15' },
      ]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('holds the row under the pointer while the rows it passes make room', () => {
      layout();
      show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 398, pointerId: 1, buttons: 1 });
      const items = document.querySelectorAll<HTMLElement>('[data-place]');
      expect([...items].map((li) => li.style.transform)).toEqual([
        'translateY(160px)',
        'translateY(-76px)',
        'translateY(-76px)',
      ]);
      expect([...items].map((li) => li.classList.contains('shadow-lg'))).toEqual([
        true,
        false,
        false,
      ]);
      // The press keeps the pointer, so its release comes back here.
      expect(capture).toHaveBeenCalledWith(1);
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect([...items].map((li) => li.style.transform)).toEqual(['', '', '']);
    });

    it.each([
      ['the browser cancels it', 'pointerCancel'],
      ['the handle loses the pointer', 'lostPointerCapture'],
    ] as const)('lets the row go, unsaved, when %s', (_, event) => {
      layout();
      const { props } = show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 398, pointerId: 1, buttons: 1 });
      fireEvent[event](handle, { pointerId: 1 });
      const items = document.querySelectorAll<HTMLElement>('[data-place]');
      expect([...items].map((li) => li.style.transform)).toEqual(['', '', '']);
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect(props.onMove).not.toHaveBeenCalled();
      // No click follows a cancel: the next tap is a tap.
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 2 });
      fireEvent.pointerUp(handle, { pointerId: 2 });
      fireEvent.click(handle, { detail: 1 });
      expect(screen.getByRole('dialog', { name: 'Place early' })).toBeInTheDocument();
    });

    it('is a drag from 4px, which keeps the menu shut', () => {
      layout();
      const { props } = show();
      press('Place early', [{ x: 370, y: 242 }]);
      expect(props.onMove).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('is not dragged by a mouse’s other buttons', () => {
      layout();
      const { props } = show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 2, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 398, pointerId: 1, buttons: 2 });
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect(props.onMove).not.toHaveBeenCalled();
      expect(capture).not.toHaveBeenCalled();
    });

    it('opens the menu on a click with no press before it', () => {
      show();
      fireEvent.click(screen.getByRole('button', { name: 'Move or change Place early' }), {
        detail: 1,
      });
      expect(screen.getByRole('dialog', { name: 'Place early' })).toBeInTheDocument();
    });

    it('moves it to another day dropped on that day’s button, and shows that day', () => {
      layout();
      const { props } = show();
      press('Place early', [
        { x: 300, y: 180 },
        { x: 190, y: 120 },
      ]);
      expect(props.onSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: 'early' }), 1);
      expect(props.onMove).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /^Sun 12/ })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it('marks the other day’s button it’s held over, and not its own', () => {
      layout();
      show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 60, clientY: 120, pointerId: 1, buttons: 1 });
      expect(screen.getByRole('button', { name: /^Sat 11/ })).not.toHaveClass('ring-2');
      const sunday = screen.getByRole('button', { name: /^Sun 12/ });
      // Sunday's button runs from 130 to 250 across and 100 to 154 down, edges included.
      for (const [x, y, over] of [
        [190, 120, true],
        [130, 100, true],
        [250, 154, true],
        [129, 120, false],
        [251, 120, false],
        [190, 99, false],
        [190, 155, false],
      ] as const) {
        fireEvent.pointerMove(handle, { clientX: x, clientY: y, pointerId: 1, buttons: 1 });
        if (over) expect(sunday).toHaveClass('ring-2');
        else expect(sunday).not.toHaveClass('ring-2');
      }
      // Over the day, the row is leaving: the rest of Saturday stays put.
      fireEvent.pointerMove(handle, { clientX: 190, clientY: 120, pointerId: 1, buttons: 1 });
      const items = document.querySelectorAll<HTMLElement>('[data-place]');
      expect([...items].slice(1).map((li) => li.style.transform)).toEqual(['', '']);
    });

    it('keeps following the pointer back to where it began', () => {
      layout();
      show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 398, pointerId: 1, buttons: 1 });
      // Back within the few pixels that started the drag: it's still held.
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 240, pointerId: 1, buttons: 1 });
      const items = document.querySelectorAll<HTMLElement>('[data-place]');
      expect([...items].map((li) => li.style.transform)).toEqual(['translateY(2px)', '', '']);
    });

    it('closes the day’s rows up behind a row held over another day', () => {
      layout();
      show();
      // The day's last place, up past its first and onto Sunday's button.
      const handle = screen.getByRole('button', { name: 'Move or change Sunset Point' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 390, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 250, pointerId: 1, buttons: 1 });
      const items = document.querySelectorAll<HTMLElement>('[data-place]');
      expect([...items].map((li) => li.style.transform)).toEqual([
        'translateY(76px)',
        'translateY(76px)',
        'translateY(-140px)',
      ]);
      fireEvent.pointerMove(handle, { clientX: 190, clientY: 120, pointerId: 1, buttons: 1 });
      expect([...items].map((li) => li.style.transform)).toEqual(['', '', 'translateY(-270px)']);
    });

    it('still drags after the trip lost a day', async () => {
      layout();
      const { props, view } = show();
      await userEvent.click(screen.getByRole('button', { name: 'Sun 12 1 place' }));
      const oneDay = { ...TRIP, end_date: '2026-04-11' };
      view.rerender(
        <MemoryRouter>
          <TripPhone {...props} trip={oneDay} />
        </MemoryRouter>,
      );
      press('Place early', [{ x: 370, y: 398 }]);
      expect(props.onMove).toHaveBeenCalledTimes(1);
    });

    it('lets a press go whose row the day lost before it moved', () => {
      layout();
      const { props, view } = show();
      const handle = screen.getByRole('button', { name: 'Move or change Sunset Point' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 390, pointerId: 1 });
      const fewer = { ...TRIP, activities: TRIP.activities.filter((a) => a.id !== 'early') };
      view.rerender(
        <MemoryRouter>
          <TripPhone {...props} trip={fewer} />
        </MemoryRouter>,
      );
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 250, pointerId: 1, buttons: 1 });
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect(props.onMove).not.toHaveBeenCalled();
      expect(props.onSchedule).not.toHaveBeenCalled();
    });

    it('changes nothing dropped where it began, or when the browser takes the pointer', () => {
      layout();
      const { props } = show();
      press('Place early', [
        { x: 370, y: 260 },
        { x: 370, y: 240 },
      ]);
      press('Place early', [{ x: 370, y: 398 }], 'pointerCancel');
      expect(props.onMove).not.toHaveBeenCalled();
      expect(props.onSchedule).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('opens the menu from a keyboard after a drag, whatever the pointer left behind', () => {
      layout();
      const { props } = show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 398, pointerId: 1, buttons: 1 });
      // Released with no click after it, as Safari does after a finger's drag.
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect(props.onMove).toHaveBeenCalledTimes(1);
      // Enter on the handle: a click with no pointer behind it.
      fireEvent.click(handle, { detail: 0 });
      expect(screen.getByRole('dialog', { name: 'Place early' })).toBeInTheDocument();
    });

    it('shows the dropped order until the save is done, then the trip as it reloads', () => {
      layout();
      const { props, view } = show();
      press('Place early', [{ x: 370, y: 398 }]);
      const names = () =>
        [...document.querySelectorAll('[data-place]')].map((li) =>
          within(li as HTMLElement)
            .getAllByRole('button')[1]
            .getAttribute('aria-label'),
        );
      const dropped = [
        'Move or change (deleted activity)',
        'Move or change Sunset Point',
        'Move or change Place early',
      ];
      expect(names()).toEqual(dropped);
      const again = (busy: boolean) =>
        view.rerender(
          <MemoryRouter>
            <TripPhone {...props} busy={busy} />
          </MemoryRouter>,
        );
      again(true);
      expect(names()).toEqual(dropped);
      // The save went nowhere: the reload brings the day as it was.
      again(false);
      expect(names()).toEqual([
        'Move or change Place early',
        'Move or change (deleted activity)',
        'Move or change Sunset Point',
      ]);
    });

    it('lets a drop go when the day changed under it', () => {
      layout();
      const { props, view } = show();
      const handle = screen.getByRole('button', { name: 'Move or change Place early' });
      fireEvent.pointerDown(handle, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 370, clientY: 398, pointerId: 1, buttons: 1 });
      // Someone else retimed a place on the day, and the trip reloaded.
      const retimed = {
        ...TRIP,
        activities: TRIP.activities.map((a) =>
          a.id === 'noon' ? { ...a, start_time: '07:00' } : a,
        ),
      };
      view.rerender(
        <MemoryRouter>
          <TripPhone {...props} trip={retimed} />
        </MemoryRouter>,
      );
      fireEvent.pointerUp(handle, { pointerId: 1 });
      expect(props.onMove).not.toHaveBeenCalled();
    });

    it('follows one pointer, and ends when a mouse’s button came up elsewhere', () => {
      layout();
      const { props } = show();
      const early = screen.getByRole('button', { name: 'Move or change Place early' });
      const late = screen.getByRole('button', { name: 'Move or change Sunset Point' });
      fireEvent.pointerDown(early, { button: 0, clientX: 370, clientY: 238, pointerId: 1 });
      fireEvent.pointerMove(early, { clientX: 370, clientY: 398, pointerId: 1, buttons: 1 });
      // A second finger on another handle changes nothing.
      fireEvent.pointerDown(late, { button: 0, clientX: 370, clientY: 390, pointerId: 2 });
      fireEvent.pointerMove(late, { clientX: 370, clientY: 100, pointerId: 2, buttons: 1 });
      fireEvent.pointerUp(late, { pointerId: 2 });
      expect(props.onMove).not.toHaveBeenCalled();
      expect(document.querySelector('[data-place]')).toHaveStyle({
        transform: 'translateY(160px)',
      });
      // Hovering with no button down: the press is over, and nothing moves.
      fireEvent.pointerMove(early, { clientX: 370, clientY: 398, pointerId: 1, buttons: 0 });
      fireEvent.pointerUp(early, { pointerId: 1 });
      expect(props.onMove).not.toHaveBeenCalled();
    });

    it('waits while a change is saving', () => {
      layout();
      const { props } = show({ busy: true });
      press('Place early', [{ x: 370, y: 398 }]);
      expect(props.onMove).not.toHaveBeenCalled();
    });

    it('is still a tap under a few pixels, which opens the menu', () => {
      layout();
      const { props } = show();
      press('Place early', [{ x: 372, y: 240 }]);
      expect(screen.getByRole('dialog', { name: 'Place early' })).toBeInTheDocument();
      expect(props.onMove).not.toHaveBeenCalled();
    });
  });

  it('adds one of the trip’s unplanned places to the day', async () => {
    const { props } = show();
    await userEvent.click(screen.getByRole('button', { name: /Add a place to Saturday/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add a place to Saturday' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Place loose' }));
    expect(props.onSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: 'loose' }), 0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the list of unplanned places without adding one', async () => {
    const { props } = show();
    await userEvent.click(screen.getByRole('button', { name: /Add a place to Saturday/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(props.onSchedule).not.toHaveBeenCalled();
  });

  it('goes to the catalog for another', async () => {
    const { props } = show();
    await userEvent.click(screen.getByRole('button', { name: /Add a place to Saturday/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Find another in the catalog' }));
    expect(props.onBrowse).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('goes straight to the catalog when every place is planned', async () => {
    const { props } = show({
      trip: { ...TRIP, activities: TRIP.activities.filter((a) => a.day_index !== null) },
    });
    await userEvent.click(screen.getByRole('button', { name: /Add a place to Saturday/ }));
    expect(props.onBrowse).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('holds the handles while a change saves, so a move isn’t lost', () => {
    show({ busy: true });
    for (const handle of screen.getAllByRole('button', { name: /^Move or change/ })) {
      expect(handle).toBeDisabled();
    }
  });

  it('shows what went wrong under the header', () => {
    show({ notice: <p>That didn’t go through.</p> });
    const notice = screen.getByText('That didn’t go through.');
    expect(screen.getByRole('group', { name: 'Show' }).compareDocumentPosition(notice)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('leaves a past trip’s plan as it was: no handles, nothing to add', () => {
    show({ isPast: true });
    expect(screen.queryByRole('button', { name: /^Move or change/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add a place/ })).not.toBeInTheDocument();
  });

  it('names an unplanned place without a snapshot as an activity', async () => {
    show({
      trip: {
        ...TRIP,
        activities: [...TRIP.activities, stop({ id: 'gone', day_index: null, snapshot: null })],
      },
    });
    await userEvent.click(screen.getByRole('button', { name: /Add a place to Saturday/ }));
    expect(screen.getByRole('button', { name: '(activity)' })).toBeInTheDocument();
  });

  it('keeps the chosen day within a trip that got shorter', async () => {
    const { props, view } = show();
    await userEvent.click(screen.getByRole('button', { name: 'Sun 12 1 place' }));
    view.rerender(
      <MemoryRouter>
        <TripPhone {...props} trip={{ ...TRIP, end_date: '2026-04-11' }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Sat 11 3 places' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

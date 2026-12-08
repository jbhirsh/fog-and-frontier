import { describe, expect, it } from 'vitest';
import { render, screen, within } from '../test/render';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AuthCtx, type AuthState } from '../lib/authShim';
import type { Activity } from '../data/types';
import { completedHike, dogFriendlyTidepools, muirWoods } from '../test/fixtures';

import { CuratedAdventures } from './CuratedAdventures';

// The phone's filters: one Filters button opening a sheet of them all, and a
// chip for each filter on. (CSS shows them only below md, which jsdom
// ignores, so they sit beside the wider screens' pickers here.)

const TARUN = 'tarun@example.com';

const SIGNED_IN: AuthState = {
  isLoaded: true,
  email: 'editor@example.com',
  name: null,
};
const SIGNED_OUT: AuthState = { ...SIGNED_IN, email: null };

const ACTIVITIES: Activity[] = [
  { ...muirWoods, contributors: [TARUN], parkType: 'national' },
  { ...completedHike, costTier: 'free' },
  dogFriendlyTidepools,
];

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAs(auth: AuthState, path = '/') {
  return render(
    <AuthCtx.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <CuratedAdventures />
        <Search />
      </MemoryRouter>
    </AuthCtx.Provider>,
    { activities: ACTIVITIES },
  );
}

function shown() {
  return ['Test Muir Woods', 'Test Completed Hike', 'Test Tide Pools'].filter(
    (name) => screen.queryByText(name) !== null,
  );
}

async function openSheet() {
  await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
  return within(screen.getByRole('dialog', { name: 'Filters' }));
}

describe('Curated Adventures — the phone’s Filters sheet', () => {
  it('filters the list as the sheet changes, counting what’s left', async () => {
    renderAs(SIGNED_OUT);
    const sheet = await openSheet();
    await userEvent.click(sheet.getByRole('switch', { name: 'Dogs welcome' }));
    expect(shown()).toEqual(['Test Completed Hike', 'Test Tide Pools']);
    expect(sheet.getByRole('button', { name: 'Show 2 places' })).toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Show 2 places' }));
    expect(screen.getByRole('button', { name: 'Filters, 1 on' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove filter: Dogs welcome' })).toBeInTheDocument();
  });

  it('writes Completed only and contributors to the URL, and clears both at once', async () => {
    renderAs(SIGNED_IN);
    const sheet = await openSheet();
    await userEvent.click(sheet.getByRole('switch', { name: 'Only places we’ve done' }));
    expect(screen.getByTestId('search')).toHaveTextContent('?completed=1');
    await userEvent.click(sheet.getByRole('button', { name: /^Added by/ }));
    const people = within(screen.getByRole('dialog', { name: 'Added by' }));
    await userEvent.click(people.getByRole('checkbox', { name: /Tarun/ }));
    expect(screen.getByTestId('search')).toHaveTextContent(
      `?completed=1&contributors=${encodeURIComponent(TARUN)}`,
    );
    await userEvent.click(sheet.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByTestId('search').textContent).toBe('');
    expect(shown()).toHaveLength(3);
  });

  it('shows a filter from the link as a chip that takes it off', async () => {
    renderAs(SIGNED_IN, '/?completed=1');
    expect(shown()).toEqual(['Test Completed Hike']);
    await userEvent.click(screen.getByRole('button', { name: "Remove filter: Places we've done" }));
    expect(screen.getByTestId('search').textContent).toBe('');
    expect(shown()).toHaveLength(3);
  });

  it('sets the in-memory filters too', async () => {
    renderAs(SIGNED_OUT);
    const sheet = await openSheet();
    await userEvent.click(
      within(sheet.getByRole('group', { name: 'What' })).getByRole('button', {
        name: 'Views',
      }),
    );
    expect(shown()).toEqual(['Test Completed Hike', 'Test Tide Pools']);
    await userEvent.click(
      within(sheet.getByRole('group', { name: 'How long' })).getByRole('button', {
        name: 'A few hours',
      }),
    );
    // Both are a few hours (2-3 and 1-2); neither is half a day.
    expect(shown()).toEqual(['Test Completed Hike', 'Test Tide Pools']);
    await userEvent.click(
      within(sheet.getByRole('group', { name: 'How long' })).getByRole('button', {
        name: 'Half day',
      }),
    );
    expect(shown()).toEqual([]);
    await userEvent.click(sheet.getByRole('button', { name: 'Clear all' }));
    expect(shown()).toHaveLength(3);
  });

  it('keeps one filter on while another changes', async () => {
    renderAs(SIGNED_OUT);
    const sheet = await openSheet();
    await userEvent.click(sheet.getByRole('switch', { name: 'Dogs welcome' }));
    await userEvent.click(sheet.getByRole('button', { name: /^Park type/ }));
    await userEvent.click(screen.getByRole('button', { name: 'National park' }));
    // Muir Woods is the national park, and dogs aren't welcome there.
    expect(shown()).toEqual([]);
  });

  it('offers a signed-out visitor no contributors', async () => {
    renderAs(SIGNED_OUT);
    const sheet = await openSheet();
    expect(sheet.queryByRole('button', { name: /^Added by/ })).not.toBeInTheDocument();
  });

  it('sets the distance, park type and cost too', async () => {
    renderAs(SIGNED_OUT);
    const sheet = await openSheet();
    await userEvent.click(sheet.getByRole('button', { name: /^Park type/ }));
    await userEvent.click(screen.getByRole('button', { name: 'National park' }));
    expect(shown()).toEqual(['Test Muir Woods']);
    await userEvent.click(sheet.getByRole('button', { name: 'Clear all' }));
    await userEvent.click(
      within(sheet.getByRole('group', { name: 'How much' })).getByRole('button', { name: 'Free' }),
    );
    expect(shown()).toEqual(['Test Completed Hike']);
    await userEvent.click(sheet.getByRole('button', { name: 'Clear all' }));
    // From San Jose: the tide pools are under 50 miles, Mill Valley over.
    await userEvent.click(
      within(sheet.getByRole('group', { name: 'How far' })).getByRole('button', {
        name: '50 mi',
      }),
    );
    expect(shown()).toEqual(['Test Tide Pools']);
    expect(screen.getByRole('button', { name: 'Remove filter: Within 50 mi' })).toBeInTheDocument();
  });
});

describe('Curated Adventures — filters held outside the URL', () => {
  function Where() {
    const navigate = useNavigate();
    return (
      <>
        <output data-testid="navigation">{useNavigationType()}</output>
        {/* The header's search box, which writes ?q= from outside the page. */}
        <button type="button" onClick={() => void navigate('/?q=tide', { replace: true })}>
          search for tide
        </button>
      </>
    );
  }

  function renderWithWhere() {
    return render(
      <AuthCtx.Provider value={SIGNED_OUT}>
        <MemoryRouter initialEntries={['/']}>
          <CuratedAdventures />
          <Where />
        </MemoryRouter>
      </AuthCtx.Provider>,
      { activities: ACTIVITIES },
    );
  }

  it('leaves the router alone for a filter it doesn’t write there', async () => {
    renderWithWhere();
    const sheet = await openSheet();
    await userEvent.click(sheet.getByRole('switch', { name: 'Dogs welcome' }));
    expect(shown()).toEqual(['Test Completed Hike', 'Test Tide Pools']);
    // Still the first entry, never replaced.
    expect(screen.getByTestId('navigation')).toHaveTextContent('POP');
  });

  it('follows a search the header writes once the page is up', async () => {
    renderWithWhere();
    expect(shown()).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'search for tide' }));
    expect(shown()).toEqual(['Test Tide Pools']);
  });
});

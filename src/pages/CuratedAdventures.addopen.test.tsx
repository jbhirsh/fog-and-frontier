import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '../test/render';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AuthCtx } from '../lib/authShim';
import { muirWoods } from '../test/fixtures';

// The add dialog has its own tests: here it stands in with a button that
// opens a place it found (a look-alike of what's being added).
vi.mock('../components/AddActivity', () => ({
  AddActivity: ({ onOpenActivity }: { onOpenActivity: (id: string) => void }) => (
    <div role="dialog" aria-label="Add activity">
      <button type="button" onClick={() => onOpenActivity('test-found')}>
        open the place found
      </button>
    </div>
  ),
}));

const opened = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock('../lib/activityRoute', () => ({ useOpenActivity: () => opened.fn }));

import { CuratedAdventures } from './CuratedAdventures';

type ForceOwner = { __TEST_FORCE_OWNER__?: boolean };

afterEach(() => {
  delete (window as ForceOwner).__TEST_FORCE_OWNER__;
});

describe('Curated Adventures — a place opened from the add dialog', () => {
  it('closes the dialog and opens the place', async () => {
    (window as ForceOwner).__TEST_FORCE_OWNER__ = true;
    render(
      <AuthCtx.Provider value={{ isLoaded: true, email: 'owner@example.com', name: null }}>
        <MemoryRouter>
          <CuratedAdventures />
        </MemoryRouter>
      </AuthCtx.Provider>,
      { activities: [muirWoods] },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await userEvent.click(screen.getByRole('button', { name: 'open the place found' }));
    expect(opened.fn).toHaveBeenCalledWith('test-found');
    expect(screen.queryByRole('dialog', { name: 'Add activity' })).not.toBeInTheDocument();
  });
});

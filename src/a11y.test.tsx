import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MembersStrip } from './components/MembersStrip';
import type { TripMember, TripInvite } from './lib/userTrips';

// What jsdom still scans (ci#317): visual runs axe in real WebKit on pages.spec.ts
// end states, so those aren't rescanned. The members list stays, in a tap-only
// sheet no visual state opens. jsdom skips layout rules (color-contrast).
//
// Asserts `results.violations`: vitest-axe's `toHaveNoViolations` ships type-only
// declarations and an empty runtime, incompatible with `verbatimModuleSyntax` + Vitest 4.

const CREATOR: TripMember = {
  email: 'alice@example.com',
  display_name: 'Alice',
  added_by_email: 'alice@example.com',
  added_at: 0,
  is_creator: true,
};

const MEMBER: TripMember = {
  email: 'bob@example.com',
  display_name: 'Bob',
  added_by_email: 'alice@example.com',
  added_at: 1,
  is_creator: false,
};

const INVITE: TripInvite = {
  invite_token: 'tok-123',
  invited_email: 'carol@example.com',
  invited_by_email: 'alice@example.com',
  invited_at: 2,
};

describe('accessibility smoke test', () => {
  it('MembersStrip has no axe violations', async () => {
    const { container } = render(
      <MembersStrip
        members={[CREATOR, MEMBER]}
        invites={[INVITE]}
        currentEmail="alice@example.com"
        isCreator
        onInvite={() => {}}
        onRemoveMember={() => {}}
        onRevokeInvite={() => {}}
        onLeave={() => {}}
      />,
    );
    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});

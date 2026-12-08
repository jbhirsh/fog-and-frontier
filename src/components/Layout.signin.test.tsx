import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './Layout';

// A build Vercel made, which offers sign-in (a test build doesn't), and who
// is signed in to it.
const auth = vi.hoisted(() => ({ email: null as string | null }));
vi.mock('../lib/authShim', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/authShim')>()),
  SIGN_IN_ENABLED: true,
  useAuthState: () => ({ isLoaded: true, email: auth.email, name: null }),
}));
vi.mock('./SignIn', () => ({
  SignInButton: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
}));
vi.mock('./AccountMenu', () => ({
  AccountMenu: () => <button type="button">Account</button>,
}));

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<div>page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('Layout where the build offers sign-in', () => {
  it('asks a signed-out visitor to sign in', () => {
    auth.email = null;
    renderLayout();
    const banner = within(screen.getByRole('banner'));
    expect(banner.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(banner.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument();
  });

  it('gives a signed-in account its menu instead', () => {
    auth.email = 'someone@example.com';
    renderLayout();
    const banner = within(screen.getByRole('banner'));
    expect(banner.getByRole('button', { name: 'Account' })).toBeInTheDocument();
    expect(banner.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });
});

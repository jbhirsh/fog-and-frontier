import { useState } from 'react';
import { NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { SIGN_IN_ENABLED, useAuthState } from '../lib/authShim';
import { SignInButton } from './SignIn';
import { AccountMenu } from './AccountMenu';
import { useOwner } from '../lib/useOwner';
import { useMediaQuery } from '../lib/useMediaQuery';
import { HeaderSlotContext } from '../lib/headerSlot';
import { PhoneTabBar } from './PhoneTabBar';
import { Icon } from './Icon';

function navClass({ isActive }: { isActive: boolean }) {
  // Active state also uses underline and weight, not just hue (WCAG 1.4.1). The
  // hit area is finger-height without a taller header.
  const hit = "relative before:absolute before:-inset-x-xs before:-inset-y-sm before:content-['']";
  return isActive
    ? `${hit} text-secondary font-semibold underline decoration-2 underline-offset-[6px] transition-colors`
    : `${hit} text-on-surface-variant font-medium hover:text-secondary transition-colors`;
}

function NavSeparator() {
  return (
    <span aria-hidden="true" className="text-outline-variant/70">
      |
    </span>
  );
}

export function Layout() {
  // Catalog search drives `?q=` (#4 mockup). Rendered only on "/" (below), so
  // Explore and Trips never get `?q=`.
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const q = params.get('q') ?? '';
  const showSearch = pathname === '/';
  // A tablet's tall header would bury the full-bleed map (#96), so md to lg
  // collapses it. Phone headers are one line (#289).
  const isMapView = pathname === '/' && params.get('view') === 'map';
  // Explore is an owner-only surface (#111); its route is guarded in App.tsx.
  const { isOwner } = useOwner();
  const { email } = useAuthState();
  // The whole prompt (~265px) fits only from lg; narrower (#289), one word.
  const wide = useMediaQuery('(min-width: 64rem)');
  // The page's controls (Filters, view toggle, actions) go between search and
  // nav.
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  function handleChange(next: string) {
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next) p.set('q', next);
        else p.delete('q');
        return p;
      },
      { replace: true },
    );
  }

  return (
    // Clear of the phone's tab bar (#289), which sits over the page's foot.
    <div className="flex min-h-dvh flex-col pb-(--tab-bar)">
      {/* A phone trip page (#294) has its own header, so hide the brand's
          (TripPhone marks the page). Loading and sign-in keep it. */}
      <header className="sticky top-0 z-50 border-b border-outline-variant/30 bg-surface/80 backdrop-blur-xl in-data-own-header:max-md:hidden">
        {/* One row, all 44px (#289): brand, search, controls, nav, auth.
            Below xl the catalog's search replaces the brand. Phone links are
            in the tab bar. order-* re-sequences. */}
        <div className="mx-auto flex w-full max-w-screen-2xl items-center gap-x-base py-sm px-margin md:h-20 md:gap-x-sm md:py-0 lg:gap-x-md">
          <NavLink
            to="/"
            data-lint-ok="tap-area: already on main before #397, fixed in #399"
            className={`order-1 font-display text-h2 font-bold whitespace-nowrap text-primary ${
              // The catalog row is full until xl; md-lg map has no controls, so
              // brand returns.
              showSearch ? (isMapView ? 'hidden md:max-lg:block xl:block' : 'hidden xl:block') : ''
            }`}
          >
            Fog and Frontier
          </NavLink>

          {showSearch && (
            <form
              role="search"
              aria-label="Search places"
              // The list filters while typing; submit just dismisses the phone
              // keyboard.
              onSubmit={(e) => {
                e.preventDefault();
                e.currentTarget.querySelector('input')?.blur();
              }}
              className={`order-1 min-w-0 flex-1 md:order-2 md:max-w-140 ${isMapView ? 'md:max-lg:hidden' : ''}`}
            >
              <label className="flex h-11 items-center gap-sm rounded-full border border-outline bg-surface-container-lowest pr-xs pl-gutter shadow-sm transition-all focus-within:border-primary-container focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary-container">
                <Icon name="search" className="text-outline" />
                <input
                  value={q}
                  onChange={(e) => handleChange(e.target.value)}
                  // A prompt longer than the box ends in an ellipsis.
                  className="min-w-0 grow border-none bg-transparent text-body text-ellipsis focus:outline-none"
                  placeholder={wide ? 'Search adventures, places, trails…' : 'Search'}
                  type="text"
                  aria-label="Search adventures"
                />
                <button
                  type="submit"
                  aria-label="Search"
                  className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-on-secondary transition-opacity hover:opacity-90"
                >
                  <Icon name="arrow_forward" style={{ fontSize: 20 }} />
                </button>
              </label>
            </form>
          )}

          <div
            ref={setSlot}
            className="order-2 flex shrink-0 items-center gap-x-base empty:hidden md:order-3 md:gap-x-sm"
          />

          <nav
            className={`order-4 hidden items-center gap-x-sm text-emphasis whitespace-nowrap md:ml-auto ${
              isMapView ? 'lg:flex' : 'md:flex'
            }`}
          >
            <NavLink to="/" end className={navClass}>
              Curated
            </NavLink>
            {isOwner && (
              <>
                <NavSeparator />
                <NavLink to="/explore" className={navClass}>
                  Explore
                </NavLink>
              </>
            )}
            <NavSeparator />
            <NavLink to="/trips" className={navClass}>
              Trips
            </NavLink>
          </nav>

          <div
            className={`order-3 ml-auto flex shrink-0 items-center md:order-5 ${
              // Pushed right by the nav where it shows; on the map from md
              // to lg, which has none, by itself.
              isMapView ? 'md:max-lg:ml-auto lg:ml-0' : 'md:ml-0'
            }`}
          >
            {SIGN_IN_ENABLED &&
              (email ? (
                <AccountMenu />
              ) : (
                <SignInButton className="inline-flex h-11 items-center rounded-full bg-primary px-md font-body-md text-on-primary transition-opacity hover:opacity-90">
                  Sign in
                </SignInButton>
              ))}
          </div>
        </div>
      </header>
      <main className="grow">
        <HeaderSlotContext.Provider value={slot}>
          <Outlet />
        </HeaderSlotContext.Provider>
      </main>
      <PhoneTabBar />
    </div>
  );
}

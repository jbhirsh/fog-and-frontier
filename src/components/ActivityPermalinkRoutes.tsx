import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ACTIVITY_PATH, AddressLocationContext, backgroundFor } from '../lib/activityRoute';
import { ActivityPage } from '../pages/ActivityPage';

interface Props {
  /** The app's page routes. */
  children: ReactNode;
  /** The <Routes> to render them with (the app passes Sentry's wrapper). */
  routes?: typeof Routes;
}

/**
 * An activity permalink (#86) draws detail over its opener, or the catalog if
 * opened fresh. The background page keeps its filters and scroll.
 */
export function ActivityPermalinkRoutes({ children, routes: PageRoutes = Routes }: Props) {
  const location = useLocation();
  const background = backgroundFor(location);
  return (
    <>
      <AddressLocationContext.Provider value={location}>
        <PageRoutes location={background ?? location}>{children}</PageRoutes>
      </AddressLocationContext.Provider>
      {background && (
        <Routes>
          <Route path={ACTIVITY_PATH} element={<ActivityPage />} />
        </Routes>
      )}
    </>
  );
}

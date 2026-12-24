import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DistanceOriginProvider } from './components/DistanceOriginProvider';
import { PeopleProvider } from './components/PeopleProvider';
import { DrivingMilesProvider } from './components/DrivingMilesProvider';
import { OwnerRoute } from './components/OwnerRoute';
import { ActivityPermalinkRoutes } from './components/ActivityPermalinkRoutes';
import { CuratedAdventures } from './pages/CuratedAdventures';
import { Explore } from './pages/Explore';
import { Trips } from './pages/Trips';
import { NewTrip } from './pages/NewTrip';
import { TripDetail } from './pages/TripDetail';
import { SharePage } from './pages/SharePage';
import { Sentry } from './lib/sentry';
import { ACTIVITY_PATH } from './lib/activityRoute';
import { useCatalogRefresh } from './lib/catalogRefresh';

// Wrap once at module scope so Sentry can attach route-change spans for
// pageload + navigation transactions. A no-op when initSentry didn't run
// (no DSN, e.g. local dev).
const SentryRoutes = Sentry.withSentryReactRouterV7Routing(Routes);

export default function App() {
  useCatalogRefresh();
  return (
    <BrowserRouter>
      {/* Asks location on first visit for "miles from you" (#66), else from home;
          road miles replace estimates once loaded. Permalinks (#86) open over
          the page below. */}
      <DistanceOriginProvider>
        {/* People by their first name, for whoever is signed in. */}
        <PeopleProvider>
          <DrivingMilesProvider>
            <ActivityPermalinkRoutes routes={SentryRoutes}>
              <Route element={<Layout />}>
                <Route path="/" element={<CuratedAdventures />} />
                {/* Explore is owner-only (#111): Discover is a paid owner call, so
                    non-owners would hit a dead end. */}
                <Route
                  path="/explore"
                  element={
                    <OwnerRoute>
                      <Explore />
                    </OwnerRoute>
                  }
                />
                {/* The Adventures tab is retired (#5): completed activities are now
                  the catalog's "Completed only" filter. Keep old links working. */}
                <Route path="/adventures" element={<Navigate to="/?completed=1" replace />} />
                {/* The standalone Map page is superseded by the combined split view
                  (#4 / #93). Keep the old URL working by aliasing it to Map mode. */}
                <Route path="/map" element={<Navigate to="/?view=map" replace />} />
                <Route path="/trips" element={<Trips />} />
                <Route path="/trips/new" element={<NewTrip />} />
                <Route path="/trips/:id" element={<TripDetail />} />
                {/* A shared Instagram post or reel (#6): iPhone Shortcut, Android
                    share sheet (manifest share_target) or pasted link. */}
                <Route path="/share" element={<SharePage />} />
                {/* Never rendered here (activities draw over the page in
                    ActivityPermalinkRoutes), but names the URL for Sentry. */}
                <Route path={ACTIVITY_PATH} element={null} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </ActivityPermalinkRoutes>
          </DrivingMilesProvider>
        </PeopleProvider>
      </DistanceOriginProvider>
    </BrowserRouter>
  );
}

import { useLocation, useNavigationType, type Location } from 'react-router-dom';

// Mounted at or beside a navigation target: shows path, query, state
// (`route-state`) and history action (`route-navigation`: PUSH, REPLACE, POP).
export function RouteStateProbe() {
  const location: Location<unknown> = useLocation();
  return (
    <>
      <div data-testid="route-state">{`${location.pathname}${location.search} ${JSON.stringify(location.state)}`}</div>
      <div data-testid="route-navigation">{useNavigationType()}</div>
    </>
  );
}

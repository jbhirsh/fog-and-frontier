import { useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { catalogHref, currentTab } from '../lib/tabs';
import { useOwner } from '../lib/useOwner';
import { useTyping } from '../lib/useTyping';
import { Icon } from './Icon';
import type { IconName } from '../lib/iconPaths';

const TAB = 'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-subtext transition-colors';
const ON = 'font-semibold text-primary';
const OFF = 'font-medium text-on-surface-variant hover:text-primary';

// A set box, so the tabs stay equal.
function TabIcon({ name }: { name: IconName }) {
  return <Icon name={name} className="size-6 overflow-hidden" style={{ fontSize: 24 }} />;
}

/**
 * Phone tabs (#289): Places, Map (replacing Show/Hide map), Explore (owners,
 * #111), Trips, Add or Suggest (#73) signed in. Above home indicator, hidden
 * md+. Tabs keep search and filters. Hidden with keyboard up, else iPhone floats it.
 */
export function PhoneTabBar() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { isOwner, email } = useOwner();
  const typing = useTyping();
  // Content keeping clear of the bar (page foot, list sheet) moves down with
  // it.
  useEffect(() => {
    if (!typing) return;
    document.documentElement.dataset.typing = '';
    return () => {
      delete document.documentElement.dataset.typing;
    };
  }, [typing]);
  // The catalog's params only mean anything on the catalog.
  const catalogParams = pathname === '/' ? params : new URLSearchParams();
  const tab = currentTab(pathname, params.get('view'));
  const link = (name: string) => ({
    className: `${TAB} ${tab === name ? ON : OFF}`,
    'aria-current': tab === name ? ('page' as const) : undefined,
  });

  return (
    <nav
      aria-label="Main"
      className={`fixed inset-x-0 bottom-0 z-45 border-t border-outline-variant/40 bg-surface-container-lowest/95 px-base pb-[env(safe-area-inset-bottom)] backdrop-blur-xl ${typing ? 'hidden' : 'flex md:hidden'}`}
    >
      <Link to={catalogHref(catalogParams, null)} {...link('places')}>
        <TabIcon name="format_list_bulleted" />
        Places
      </Link>
      <Link to={catalogHref(catalogParams, 'map')} {...link('map')}>
        <TabIcon name="map" />
        Map
      </Link>
      {isOwner && (
        <Link to="/explore" {...link('explore')}>
          <TabIcon name="explore" />
          Explore
        </Link>
      )}
      <Link to="/trips" {...link('trips')}>
        <TabIcon name="luggage" />
        Trips
      </Link>
      {/* The catalog opens its add or suggest dialog on this (#73). */}
      {(isOwner || email) && (
        <button
          type="button"
          onClick={() => void navigate(catalogHref(catalogParams, null), { state: { add: true } })}
          className={`${TAB} ${OFF}`}
          data-lint-ok="centred: already on main before #397, fixed in #399"
        >
          <TabIcon name={isOwner ? 'add_circle' : 'lightbulb'} />
          {isOwner ? 'Add' : 'Suggest'}
        </button>
      )}
    </nav>
  );
}

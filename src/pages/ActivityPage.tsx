import { useEffect, useRef, useState } from 'react';
import { NavigationType, useLocation, useNavigationType, useParams, type Location } from 'react-router-dom';
import { ActivityDetail } from '../components/ActivityDetail';
import {
  listPosition,
  type ListPosition,
  readActivityState,
  useCloseActivity,
  useOpenActivity,
  useShowContributor,
} from '../lib/activityRoute';
import { useUserActivities } from '../lib/userActivities';
import { useFocusTrap, useReturnFocus } from '../lib/focusTrap';
import type { Activity } from '../data/types';
import { Icon } from '../components/Icon';

/**
 * /activity/:id (#86), drawn over the opening page or catalog, looked up in the
 * loaded catalog. Nothing until loaded; unknown ids get "not found"; a failed
 * load says so, since the link may be fine.
 */
export function ActivityPage() {
  const { id } = useParams();
  const { activities, loading, error } = useUserActivities();
  const open = useOpenActivity();
  const close = useCloseActivity();
  const showContributor = useShowContributor();
  // Closing hands focus back to the card or pin that opened it (#258). The
  // page stays mounted while it steps between activities, so that's the
  // opener of the first one.
  useReturnFocus();
  // The page stays mounted across Back, Forward and nearby picks. Only the
  // first activity animates (#63), not on return.
  const [openedWith, setOpenedWith] = useState(id);
  if (openedWith !== undefined && id !== openedWith) setOpenedWith(undefined);

  // Stepping the opening list (#64) opens one deeper: Back retraces, close
  // leaves all. Deleted ids are skipped.
  const location: Location<unknown> = useLocation();
  const [stepped, setStepped] = useState<{ to: string; by: 'prev' | 'next'; swiped: boolean }>();
  const list = readActivityState(location.state)?.list?.filter((listed) => activities.some((a) => a.id === listed));
  const position = listPosition(list, id ?? '');
  const step = (to: string, by: 'prev' | 'next', swiped: boolean) => {
    setStepped({ to, by, swiped });
    open(to);
  };
  // Focus and slide follow only onto the pushed entry, not later Back or
  // Forward.
  const navigation = useNavigationType();
  const arrived = navigation === NavigationType.Push && stepped?.to === id ? stepped : undefined;

  const activity = activities.find((a) => a.id === id);
  if (activity) {
    return (
      // Keyed so nothing (an open edit form, the scroll) carries over when
      // Back or Forward moves between activities.
      <ActivityDetail
        key={activity.id}
        activity={activity}
        onClose={close}
        onSelectNearby={(a) => open(a.id)}
        showUploads={!!activity.completed}
        animateIn={activity.id === openedWith}
        sequence={position ? sequenceOf(position, activities, step, arrived?.by, arrived?.swiped) : undefined}
        onShowContributor={showContributor}
      />
    );
  }
  if (loading) return null;
  const animate = id === openedWith;
  return error ? (
    <Missing title="Couldn't load this activity" message={error} onClose={close} animate={animate} />
  ) : (
    <Missing
      title="Activity not found"
      message="This link may be out of date, or the activity was removed from the catalog."
      onClose={close}
      animate={animate}
    />
  );
}

function sequenceOf(
  { index, total, prev, next }: ListPosition,
  activities: readonly Activity[],
  step: (to: string, by: 'prev' | 'next', swiped: boolean) => void,
  cameBy: 'prev' | 'next' | undefined,
  swiped: boolean | undefined,
) {
  return {
    index,
    total,
    onPrev: prev ? (how?: 'swipe') => step(prev, 'prev', how === 'swipe') : undefined,
    onNext: next ? (how?: 'swipe') => step(next, 'next', how === 'swipe') : undefined,
    // The neighbours, for the previews that ride beside a swipe.
    prevActivity: activities.find((a) => a.id === prev),
    nextActivity: activities.find((a) => a.id === next),
    cameBy,
    swiped: swiped === true,
  };
}

function Missing({
  title,
  message,
  onClose,
  animate,
}: {
  title: string;
  message: string;
  onClose: () => void;
  /** Off when it replaces a detail already on screen, like the detail's own. */
  animate: boolean;
}) {
  const action = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useFocusTrap(dialog);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Like the detail: the page behind stays put, and focus starts in here.
  useEffect(() => {
    action.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  return (
    <div className="fixed inset-0 z-1000 flex items-center justify-center px-margin">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className={`absolute inset-0 cursor-default bg-on-surface/60 backdrop-blur-sm ${animate ? 'motion-safe:animate-scrim-in' : ''}`}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-missing-title"
        className={`relative w-full max-w-2xl rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-lg text-center shadow-xl ${animate ? 'motion-safe:animate-dialog-in' : ''}`}
      >
        <Icon name="wrong_location" className="text-icon-xl text-on-surface-variant" />
        <h2 id="activity-missing-title" className="mt-sm font-headline-md text-h2 text-on-surface">
          {title}
        </h2>
        <p className="mt-xs font-body-md text-on-surface-variant">{message}</p>
        <button
          ref={action}
          type="button"
          onClick={onClose}
          className="mt-md rounded-full bg-primary px-md py-sm font-body-md text-on-primary hover:opacity-90"
        >
          Browse adventures
        </button>
      </div>
    </div>
  );
}

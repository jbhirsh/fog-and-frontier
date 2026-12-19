import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { kindLabel } from '../lib/activityLabels';
import { authorLabel } from '../lib/activityReviews';
import { formatDateRange } from '../lib/dateRange';
import {
  dayName,
  dayOrder,
  moveInDay,
  moveWithinDay,
  placesCount,
  shortDayLabel,
  timeOfDay,
} from '../lib/tripDays';
import { DRAG_SLOP, dropIndex, rowShift, type RowBox } from '../lib/rowDrag';
import { dayCount, type Trip, type TripActivity } from '../lib/userTrips';
import { CoverImage } from './CoverImage';
import { ModalShell } from './ModalShell';
import { Icon } from './Icon';
import type { IconName } from '../lib/iconPaths';

// A trip's page on a phone (#294): a short header, Plan / Ideas / Map as
// one control, and the plan a day at a time, each place a compact row.
// TripDetail keeps the trip's state and its dialogs, and hands this the
// parts it shares with the desktop page (the menu, the members, the ideas,
// the map) as they are. A place's handle drags it to another place in the
// day, or onto another day's button; a tap on it opens what can be done to
// it, the same moves among them, for a keyboard or a screen reader.

export type TripTab = 'plan' | 'ideas' | 'map';

interface Props {
  trip: Trip;
  isPast: boolean;
  isVoting: boolean;
  /** The ••• menu, Edit trip among its items. */
  menu: ReactNode;
  /** The members, with the creator's controls, shown from the avatars. */
  members: ReactNode;
  onInvite: () => void;
  /** The candidates while voting, else the places on no day yet. */
  ideas: ReactNode;
  ideasCount: number;
  map: ReactNode;
  onOpen: (a: TripActivity) => void;
  /** Puts a place on a day, at the time that follows what's there (dropped on a day's button too). */
  onSchedule: (a: TripActivity, dayIndex: number) => void;
  /** New start times for places on a day, from moving one a step or dragging it. */
  onMove: (times: { id: string; start_time: string }[]) => void;
  /** The day and time picker. */
  onEditTime: (a: TripActivity) => void;
  onUnschedule: (a: TripActivity) => void;
  onRemove: (a: TripActivity) => void;
  /** The catalog, picking places for this trip. */
  onBrowse: () => void;
  /** A change is saving: the handles wait for it, so a move isn't lost. */
  busy: boolean;
  /** What went wrong last, shown under the header where it's seen. */
  notice?: ReactNode;
}

const SEGMENT = 'h-9.5 rounded-[11px] text-emphasis whitespace-nowrap transition-colors';
const SEGMENT_ON = 'bg-surface-container-lowest font-semibold text-primary shadow-sm';
const SEGMENT_OFF = 'font-medium text-on-surface hover:bg-surface-container';

export function TripPhone(props: Props) {
  const { trip, isPast, isVoting, menu, members, onInvite, ideas, ideasCount, map, notice } = props;
  // Voting opens on the ideas being voted on; a plan on its days.
  const [tab, setTab] = useState<TripTab>(isVoting ? 'ideas' : 'plan');
  const [prevVoting, setPrevVoting] = useState(isVoting);
  if (prevVoting !== isVoting) {
    setPrevVoting(isVoting);
    setTab(isVoting ? 'ideas' : 'plan');
  }
  const [membersOpen, setMembersOpen] = useState(false);
  // A past trip says when it ended, when someone marked it so.
  const status = isPast
    ? trip.marked_past_at
      ? `Past · ended ${new Date(trip.marked_past_at).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        })}`
      : 'Past'
    : isVoting
      ? 'Voting'
      : 'Planning';
  // This header stands in for the brand's bar, which Layout hides while
  // the page is marked.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.ownHeader = '';
    return () => {
      delete root.dataset.ownHeader;
    };
  }, []);

  return (
    <>
      {/* White across a phone, a bar at the top of the screen; on a wider
          screen, in the page's column, it would be a white box ending
          above the days, so it takes the page's own colour there. */}
      <header className="space-y-sm bg-surface-container-lowest pt-xs px-margin pb-sm md:bg-transparent md:px-gutter">
        <div className="flex items-center justify-between">
          <Link
            to="/trips"
            className="-ml-1.5 inline-flex min-h-11 items-center gap-1 text-body font-medium text-primary"
          >
            <Icon name="chevron_left" className="size-5 overflow-hidden text-[20px]" />
            Trips
          </Link>
          {menu}
        </div>
        <div className="space-y-xs">
          <h1 className="font-display text-h2 leading-tight font-bold text-primary" data-lint-input>
            {trip.title}
          </h1>
          <p className="text-emphasis text-on-surface-variant">
            {formatDateRange(trip.start_date, trip.end_date)} · {status}
          </p>
          {trip.description && (
            <p className="pt-xs text-body whitespace-pre-line text-on-surface">
              {trip.description}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-sm">
          <Avatars trip={trip} onOpen={() => setMembersOpen(true)} />
          <button
            type="button"
            onClick={onInvite}
            data-lint-ok="tap-area: already on main before #397, fixed in #399"
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest px-sm text-emphasis font-medium text-primary hover:bg-surface-container-low"
          >
            <Icon name="person_add" className="size-4 overflow-hidden text-[16px]" />
            Invite
          </button>
        </div>
        <div
          role="group"
          aria-label="Show"
          className="grid grid-cols-3 gap-1 rounded-[14px] bg-surface-container-low p-[3px]"
        >
          {(
            [
              ['plan', 'Plan'],
              ['ideas', `Ideas · ${ideasCount}`],
              ['map', 'Map'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
              data-lint-ok="tap-area: already on main before #397, fixed in #399"
              className={`${SEGMENT} ${tab === value ? SEGMENT_ON : SEGMENT_OFF}`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {notice}

      {tab === 'plan' &&
        (isVoting ? (
          <p className="mx-gutter my-md rounded-xl bg-primary-fixed/50 px-md py-sm text-emphasis text-on-surface">
            Voting is open: the plan comes once the trip creator finalizes voting. Vote on the
            ideas.
          </p>
        ) : (
          <Days {...props} />
        ))}
      {tab === 'ideas' && <div className="[&>section]:py-sm">{ideas}</div>}
      {tab === 'map' && <div className="py-sm px-margin md:px-gutter">{map}</div>}

      {membersOpen && (
        <ModalShell title="Members" onCancel={() => setMembersOpen(false)}>
          {members}
        </ModalShell>
      )}
    </>
  );
}

/** The members as overlapping initials, opening the list of them. */
function Avatars({ trip, onOpen }: { trip: Trip; onOpen: () => void }) {
  const names = trip.members.map((m) => m.display_name ?? authorLabel(m.email));
  const shown = names.slice(0, 3);
  const more = names.length - shown.length;
  return (
    <button type="button" onClick={onOpen} className="flex min-h-11 items-center">
      <span className="sr-only">{`Members: ${names.join(', ')}`}</span>
      {shown.map((name, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`inline-flex size-8 items-center justify-center rounded-full border-2 border-surface-container-lowest text-emphasis font-semibold ${
            i === 0 ? '' : '-ml-2'
          } ${i % 2 === 0 ? 'bg-primary-fixed text-on-primary-fixed' : 'bg-secondary-fixed text-on-secondary-fixed'}`}
        >
          {name.charAt(0).toUpperCase()}
        </span>
      ))}
      {more > 0 && (
        <span
          aria-hidden="true"
          className="-ml-2 inline-flex size-8 items-center justify-center rounded-full border-2 border-surface-container-lowest bg-surface-container text-subtext font-semibold text-on-surface-variant"
        >
          +{more}
        </span>
      )}
    </button>
  );
}

/** The days as buttons, and the one chosen as rows. */
function Days({
  trip,
  isPast,
  onOpen,
  onSchedule,
  onMove,
  onEditTime,
  onUnschedule,
  onRemove,
  onBrowse,
  busy,
}: Props) {
  const total = dayCount(trip);
  const [chosen, setChosen] = useState(0);
  const day = Math.min(chosen, total - 1);
  const onDay = (i: number) => dayOrder(trip.activities.filter((a) => a.day_index === i));
  const places = onDay(day);
  const unscheduled = trip.activities.filter((a) => a.day_index === null);
  // By id, looked up in the day as it is now: the trip reloads under an
  // open sheet (votes, other members), and its places come back as new
  // objects. Gone from the day, the sheet goes with it.
  const [actingId, setActingId] = useState<string | null>(null);
  const acting = places.find((p) => p.id === actingId);
  const actingIndex = places.findIndex((p) => p.id === actingId);
  const [adding, setAdding] = useState(false);
  const { list, dayButtons, held, handle, shift, shown } = useRowDrag({
    places,
    day,
    busy,
    onMove,
    onToDay: (a, i) => {
      onSchedule(a, i);
      setChosen(i);
    },
  });

  return (
    <section aria-label="Plan" className="pt-xs pb-md">
      <div
        role="group"
        aria-label="Day"
        // Above a held row, so the day it would drop on shows under the finger.
        className={`flex scrollbar-none gap-base overflow-x-auto px-margin pb-xs md:px-gutter ${
          held ? 'relative z-20' : ''
        }`}
      >
        {Array.from({ length: total }, (_, i) => {
          const on = i === day;
          // A place held over another day's button drops there.
          const target = held?.overDay === i;
          return (
            <button
              key={i}
              ref={(el) => {
                dayButtons.current[i] = el;
              }}
              type="button"
              aria-pressed={on}
              onClick={() => setChosen(i)}
              className={`flex h-13.5 min-w-[calc((100%-2*var(--spacing-base))/3)] flex-1 flex-col items-center justify-center gap-px rounded-[14px] px-sm text-body leading-6 font-semibold ${
                on ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface'
              } ${target ? 'ring-2 ring-secondary ring-inset' : ''}`}
            >
              {/* Spaced for a screen reader; a flex column drops it. */}
              {shortDayLabel(trip, i)}{' '}
              <span
                className={`text-subtext font-normal ${on ? 'text-on-primary/80' : 'text-on-surface-variant'}`}
              >
                {placesCount(onDay(i).length)}
              </span>
            </button>
          );
        })}
      </div>
      <ol ref={list} className="pt-xs px-margin md:px-gutter">
        {shown.map((a, k) => (
          <PlaceRow
            key={a.id}
            activity={a}
            onOpen={() => onOpen(a)}
            handle={isPast ? undefined : { ...handle(k), onActions: () => setActingId(a.id) }}
            held={held?.from === k}
            shift={shift(k)}
            busy={busy}
          />
        ))}
        {!isPast && (
          <li className="pt-sm">
            <button
              type="button"
              onClick={() => (unscheduled.length > 0 ? setAdding(true) : onBrowse())}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed border-outline-variant text-body font-medium text-primary hover:bg-surface-container-low"
            >
              <Icon name="add" className="size-4.5 shrink-0 overflow-hidden text-[18px]" />
              Add a place to {dayName(trip, day)}
            </button>
          </li>
        )}
      </ol>

      {acting && (
        <PlaceActions
          activity={acting}
          canEarlier={actingIndex > 0}
          canLater={actingIndex < places.length - 1}
          onClose={() => setActingId(null)}
          onMove={(by) => onMove(moveWithinDay(places, actingIndex, by))}
          onEditTime={() => onEditTime(acting)}
          onUnschedule={() => onUnschedule(acting)}
          onRemove={() => onRemove(acting)}
        />
      )}
      {adding && (
        <ModalShell
          title={`Add a place to ${dayName(trip, day)}`}
          onCancel={() => setAdding(false)}
        >
          <ul className="-my-xs">
            {unscheduled.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    onSchedule(a, day);
                  }}
                  className="flex min-h-12 w-full items-center border-b border-outline-variant/40 text-left text-body text-on-surface hover:bg-surface-container-low"
                >
                  {a.snapshot?.name ?? '(activity)'}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              onBrowse();
            }}
            className="min-h-11 text-body font-semibold text-primary underline underline-offset-4"
          >
            Find another in the catalog
          </button>
        </ModalShell>
      )}
    </section>
  );
}

interface Held {
  from: number;
  /** Where it would drop in the day. */
  to: number;
  /** How far it has moved, in px. */
  dy: number;
  height: number;
  /** The other day whose button it's over, where it would drop instead. */
  overDay: number | null;
}

/** The pointer's handlers for a place's handle. */
type HandleEvents = Pick<
  ComponentProps<'button'>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'
> & {
  /** True when the click ends a drag rather than a tap: the menu stays shut. */
  dragged: () => boolean;
};

/** A day's places and their times, to tell when the day changed under a drag. */
const dayKey = (places: readonly TripActivity[]) =>
  places.map((p) => `${p.id}@${p.start_time}`).join(' ');

/**
 * Dragging a place by its handle: past the slop a press is a drag, which
 * holds the row under the pointer while the rows it passes step aside, and
 * drops it there (moveInDay's times, saved as one write, the rows shown in
 * their new order until the save is done) or on another day's button
 * (onToDay). Under the slop it stays a tap, which opens the menu. One
 * pointer at a time, none while a change is saving, and a drop is let go
 * if the day changed under it (the trip reloads while it's open).
 */
function useRowDrag({
  places,
  day,
  busy,
  onMove,
  onToDay,
}: {
  places: TripActivity[];
  day: number;
  busy: boolean;
  onMove: (times: { id: string; start_time: string }[]) => void;
  onToDay: (a: TripActivity, dayIndex: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const dayButtons = useRef<(HTMLButtonElement | null)[]>([]);
  // The press under way: its pointer, where it began, the day as it was,
  // the rows' boxes once it's a drag, and where it's held now (what a
  // release drops, whether or not React has drawn the last move yet).
  const press = useRef<{
    pointerId: number;
    from: number;
    x: number;
    y: number;
    key: string;
    rows: RowBox[] | null;
    held: Held | null;
  } | null>(null);
  const dragged = useRef(false);
  const [held, setHeld] = useState<Held | null>(null);
  // The order a drop gave the day, shown until the save that follows is done.
  const [dropped, setDropped] = useState<{ key: string; order: string[] } | null>(null);
  const [prevBusy, setPrevBusy] = useState(busy);
  if (prevBusy !== busy) {
    setPrevBusy(busy);
    if (!busy) setDropped(null);
  }
  const key = dayKey(places);
  const shown =
    dropped?.key === key
      ? dropped.order.flatMap((id) => places.filter((p) => p.id === id))
      : places;

  function overDay(x: number, y: number): number | null {
    const i = dayButtons.current.findIndex((el) => {
      const r = el?.getBoundingClientRect();
      return r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    return i === -1 || i === day ? null : i;
  }

  function end(pointerId: number, drop: boolean) {
    const p = press.current;
    if (!p || p.pointerId !== pointerId) return;
    press.current = null;
    const at = p.held;
    if (!at) return;
    // A release is followed by a click, which this keeps from opening the menu.
    dragged.current = drop;
    setHeld(null);
    if (!drop || p.key !== key) return;
    if (at.overDay !== null) onToDay(places[at.from], at.overDay);
    else if (at.to !== at.from) {
      const order = places.map((place) => place.id);
      const [moved] = order.splice(at.from, 1);
      order.splice(at.to, 0, moved);
      setDropped({ key, order });
      onMove(moveInDay(places, at.from, at.to));
    }
  }

  const handle = (from: number): HandleEvents => ({
    onPointerDown: (e) => {
      if (e.button !== 0 || busy || press.current) return;
      dragged.current = false;
      // Held from the start, so the release comes back here wherever it is.
      e.currentTarget.setPointerCapture(e.pointerId);
      press.current = {
        pointerId: e.pointerId,
        from,
        x: e.clientX,
        y: e.clientY,
        key,
        rows: null,
        held: null,
      };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const p = press.current;
      if (!p || p.pointerId !== e.pointerId) return;
      // A mouse whose button came up where this didn't hear it.
      if (e.buttons === 0) return end(e.pointerId, false);
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.rows) {
        if (Math.hypot(dx, dy) < DRAG_SLOP) return;
        // The list is drawn: the handle pressed is in it.
        p.rows = [...list.current!.querySelectorAll('[data-place]')].map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, height: r.height };
        });
      }
      p.held = {
        from: p.from,
        to: dropIndex(p.rows, p.from, dy),
        dy,
        height: p.rows[p.from]?.height ?? 0,
        overDay: overDay(e.clientX, e.clientY),
      };
      setHeld(p.held);
    },
    onPointerUp: (e) => end(e.pointerId, true),
    onPointerCancel: (e) => end(e.pointerId, false),
    onLostPointerCapture: (e) => end(e.pointerId, false),
    dragged: () => {
      const was = dragged.current;
      dragged.current = false;
      return was;
    },
  });

  // Over another day, the row is on its way there: the day's rows close up.
  const shift = (k: number): number => {
    if (!held) return 0;
    if (k === held.from) return held.dy;
    return held.overDay === null ? rowShift(k, held.from, held.to, held.height) : 0;
  };

  return { list, dayButtons, held, handle, shift, shown };
}

/** A place on the day: its photo, when, name, and kind · duration; a handle to move it. */
function PlaceRow({
  activity,
  onOpen,
  handle,
  held,
  shift,
  busy,
}: {
  activity: TripActivity;
  onOpen: () => void;
  /** The handle's pointer and its menu; omitted on a past trip, which can't change. */
  handle?: HandleEvents & { onActions: () => void };
  /** Its handle is being dragged: the row is lifted and follows the pointer. */
  held?: boolean;
  /** How far it's moved while a row is dragged, in px. */
  shift?: number;
  busy?: boolean;
}) {
  const snapshot = activity.snapshot;
  const name = snapshot?.name ?? '(deleted activity)';
  const when = timeOfDay(activity.start_time);
  return (
    <li
      data-place
      style={shift ? { transform: `translateY(${shift}px)` } : undefined}
      className={`relative flex items-center gap-sm border-b border-outline-variant/40 py-2.5 ${
        held
          ? 'z-10 rounded-[14px] bg-surface-container-lowest shadow-lg'
          : 'transition-transform duration-150 motion-reduce:transition-none'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        disabled={!snapshot}
        className="flex min-w-0 flex-1 items-center gap-sm text-left"
      >
        <span className="size-14 shrink-0 overflow-hidden rounded-[10px] bg-surface-variant">
          {snapshot && (
            <CoverImage
              src={snapshot.coverImage}
              alt=""
              category={snapshot.category}
              sizes="56px"
              glyphSize={24}
              className="size-full object-cover"
            />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          {when && (
            <span className="text-subtext font-semibold tracking-[0.02em] text-secondary uppercase">
              {when}
            </span>
          )}{' '}
          <span className="text-body leading-snug font-semibold text-on-surface">{name}</span>{' '}
          {snapshot && (
            <span className="text-emphasis text-on-surface-variant">
              {kindLabel(snapshot.category)} · {snapshot.duration}
            </span>
          )}
        </span>
      </button>
      {handle && <Handle events={handle} name={name} held={held} busy={busy} />}
    </li>
  );
}

/** A place's handle: dragged, it moves the place; tapped, it opens what can be done to it. */
function Handle({
  events,
  name,
  held,
  busy,
}: {
  events: HandleEvents & { onActions: () => void };
  name: string;
  held?: boolean;
  busy?: boolean;
}) {
  const { dragged, onActions, ...pointer } = events;
  return (
    <button
      type="button"
      {...pointer}
      // A keyboard's click (no pointer, detail 0) always opens the menu.
      onClick={(e) => {
        if (e.detail === 0 || !dragged()) onActions();
      }}
      disabled={busy}
      aria-haspopup="dialog"
      aria-label={`Move or change ${name}`}
      className={`inline-flex size-11 shrink-0 touch-none items-center justify-center rounded-full text-outline hover:bg-surface-container-low disabled:opacity-40 ${
        held ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      <Icon name="drag_indicator" className="size-5 overflow-hidden text-[20px]" />
    </button>
  );
}

/** What can be done to a place on the day, from its handle: by touch or by keyboard. */
function PlaceActions({
  activity,
  canEarlier,
  canLater,
  onClose,
  onMove,
  onEditTime,
  onUnschedule,
  onRemove,
}: {
  activity: TripActivity;
  canEarlier: boolean;
  canLater: boolean;
  onClose: () => void;
  onMove: (by: -1 | 1) => void;
  onEditTime: () => void;
  onUnschedule: () => void;
  onRemove: () => void;
}) {
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const item =
    'flex min-h-12 w-full items-center gap-sm border-b border-outline-variant/40 text-left text-body disabled:cursor-not-allowed disabled:opacity-50';
  const icon = (name: IconName) => (
    <Icon name={name} className="size-5 overflow-hidden text-[20px] text-on-surface-variant" />
  );
  return (
    <ModalShell title={activity.snapshot?.name ?? '(activity)'} onCancel={onClose}>
      <div className="-my-xs">
        <button
          type="button"
          disabled={!canEarlier}
          onClick={act(() => onMove(-1))}
          className={`${item} text-on-surface`}
        >
          {icon('arrow_upward')}
          Earlier in the day
        </button>
        <button
          type="button"
          disabled={!canLater}
          onClick={act(() => onMove(1))}
          className={`${item} text-on-surface`}
        >
          {icon('arrow_downward')}
          Later in the day
        </button>
        <button type="button" onClick={act(onEditTime)} className={`${item} text-on-surface`}>
          {icon('schedule')}
          Change day or time…
        </button>
        <button type="button" onClick={act(onUnschedule)} className={`${item} text-on-surface`}>
          {icon('event_busy')}
          Take off the plan
        </button>
        <button type="button" onClick={act(onRemove)} className={`${item} text-error`}>
          {icon('delete')}
          Remove from trip
        </button>
      </div>
    </ModalShell>
  );
}

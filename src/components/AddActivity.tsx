import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Activity, Category, CostTier, Difficulty, Duration, ParkType, PriceRange } from '../data/types';
import { saveUserActivity } from '../lib/userActivities';
import { suggestUserActivity } from '../lib/suggestions';
import { checkDuplicates, unacknowledgedHigh, type DuplicateMatch } from '../lib/duplicates';
import { appCodeOf } from '../lib/gqlError';
import { hasUsableCoords } from '../lib/nearbyActivities';
import { COST_TIERS, costLabel } from '../lib/cost';
import { useOwner } from '../lib/useOwner';
import { useReturnFocus } from '../lib/focusTrap';
import { fetchUsers } from '../lib/userTrips';
import { ContributorsField } from './ContributorsField';
import { RegionPicker } from './RegionPicker';
import { PartOfSelect } from './PartOfSelect';
import { DuplicateNotice } from './DuplicateNotice';
import { lookupAllTrails } from '../lib/alltrails';
import { sentenceCase } from '../lib/activityLabels';
import { generateActivity, type GeneratedFields } from '../lib/generateActivity';
import { CARD_LINE_MAX, CARD_NAME_MAX, cardCopyProblem, needsCardName } from '../lib/cardCopy';
import { CardCopyField } from './CardCopyField';
import { TrailPicker, type TrailOption } from './TrailPicker';
import { Icon } from './Icon';

interface Props {
  onClose: () => void;
  // Edit mode (#49): skips the generate step, seeds the review form, and
  // upserts the same id.
  editActivity?: Activity;
  // Called with the saved activity right before onClose so the parent can
  // refresh any cached copy (e.g. ActivityDetail's displayed activity).
  onSaved?: (activity: Activity) => void;
  // Opens a saved activity's detail; offered when a new one looks like it
  // (#17). Without it the warning just names the look-alike.
  onOpenActivity?: (id: string) => void;
  // A non-owner's suggestion (#73): drafted (capped daily), then sent for owner
  // review. No AllTrails refresh (owner-only) or crediting: the suggester is
  // credited on acceptance.
  suggest?: boolean;
  // A place from a shared Instagram post (#6): prefills title and notes and
  // drafts immediately.
  seed?: { title: string; notes: string };
  // The shared post's link (#6), kept as sourceUrl so the catalog links back to
  // the reel.
  source?: string;
}

const CATEGORIES: Category[] = [
  'hiking',
  'cycling',
  'water',
  'food',
  'culture',
  'scenic',
  'climbing',
  'camping',
  'other',
];
const DURATIONS: Duration[] = ['1-2 Hours', '2-3 Hours', 'Half Day', 'Full Day', 'Weekend', 'Multi-Day'];
const DIFFICULTIES: Difficulty[] = ['easy', 'moderate', 'advanced'];
const PARK_TYPES: ParkType[] = ['national', 'state', 'regional', 'county', 'city', 'private', 'none'];
const PRICE_RANGES: PriceRange[] = ['$', '$$', '$$$', '$$$$'];

// Refreshes rating, distance and elevation when the AllTrails URL is new or
// changed; cleared drops them. No `previousUrl` (create) looks up any URL. A URL
// still at `knownUrl`, with all three draft numbers (#6), skips the paid lookup.
async function refreshTrailDetails(
  draft: Activity,
  previousUrl: string | undefined,
  knownUrl?: string,
): Promise<Activity> {
  const next = (draft.allTrailsUrl ?? '').trim();
  const prev = (previousUrl ?? '').trim();
  if (next === prev) return draft;
  const known =
    next === knownUrl &&
    draft.allTrailsRating !== undefined &&
    draft.hikeDistanceMiles !== undefined &&
    draft.hikeElevationFeet !== undefined;
  if (known) return { ...draft, allTrailsUrl: next };
  if (!next) {
    return {
      ...draft,
      allTrailsUrl: undefined,
      allTrailsRating: undefined,
      hikeDistanceMiles: undefined,
      hikeElevationFeet: undefined,
    };
  }
  const fresh = await lookupAllTrails(next);
  return {
    ...draft,
    allTrailsUrl: next,
    allTrailsRating: fresh.allTrailsRating,
    hikeDistanceMiles: fresh.hikeDistanceMiles,
    hikeElevationFeet: fresh.hikeElevationFeet,
  };
}

// A draft with the picked trail's link and search numbers. Missing numbers are
// cleared: the draft's were another trail's, or a guess.
function withTrailNumbers(draft: Activity, trail: TrailOption): Activity {
  return {
    ...draft,
    allTrailsUrl: trail.url,
    allTrailsRating: trail.rating,
    hikeDistanceMiles: trail.miles,
    hikeElevationFeet: trail.feet,
  };
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      // The runs are one dash each by now.
      .replace(/^-|-$/g, '')
      .slice(0, 48) || `activity-${Math.random().toString(36).slice(2, 8)}`
  );
}

export function AddActivity({ onClose, editActivity, onSaved, onOpenActivity, suggest = false, seed, source }: Props) {
  // Focus returns to the opener on close, not the top of the page.
  useReturnFocus();
  const titleInputRef = useRef<HTMLInputElement>(null);
  const mode: 'create' | 'edit' = editActivity ? 'edit' : 'create';
  const [step, setStep] = useState<'form' | 'generating' | 'review' | 'sent'>(
    editActivity ? 'review' : seed?.title ? 'generating' : 'form',
  );
  const [title, setTitle] = useState(seed?.title ?? '');
  const [notes, setNotes] = useState(seed?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  // Today's AI drafts are used up (#260): offer filling in by hand.
  const [draftsUsed, setDraftsUsed] = useState(false);
  const [draft, setDraft] = useState<Activity | null>(editActivity ?? null);
  // The trails the draft's AllTrails search found (#6), and the one whose
  // numbers it holds.
  const [trailOptions, setTrailOptions] = useState<TrailOption[]>([]);
  const [numbersFor, setNumbersFor] = useState<string>();
  // A suggestion held back for what it lacks: said until it lacks nothing,
  // following the fields as they're filled in.
  const [heldBack, setHeldBack] = useState(false);
  const lacking = heldBack && draft ? missingForSuggestion(draft) : [];
  const held = lacking.length > 0 ? `Add ${listOf(lacking)} before sending.` : null;
  const [saving, setSaving] = useState(false);
  const { email } = useOwner();
  // The accounts the review step can credit (#9). If they can't be loaded,
  // the picker just has no one to offer; the credited chips still show.
  const [users, setUsers] = useState<string[]>([]);
  useEffect(() => {
    if (step !== 'review' || suggest) return;
    let live = true;
    fetchUsers()
      .then((list) => {
        if (live) setUsers(list.map((u) => u.email));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [step, suggest]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    // Restore the previous overflow, so closing over another modal (the editor
    // over ActivityDetail) keeps its scroll lock.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    titleInputRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  async function generate() {
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    setError(null);
    setTrailOptions([]);
    setNumbersFor(undefined);
    setStep('generating');
    try {
      const g: GeneratedFields = await generateActivity(title.trim(), notes.trim());
      const activity: Activity = {
        id: slugify(g.name || title),
        name: g.name,
        shortDescription: g.shortDescription,
        longDescription: g.longDescription,
        cardLine: g.cardLine,
        cardName: g.cardName,
        category: g.category,
        region: g.region ?? UNCHOSEN,
        parkType: g.parkType,
        location: { city: g.city, coords: { lat: g.lat, lng: g.lng } },
        duration: g.duration,
        durationDetail: g.durationDetail,
        difficulty: g.difficulty,
        dogFriendly: g.dogFriendly,
        dogRulesUrl: g.dogRulesUrl,
        hikeDistanceMiles: g.hikeDistanceMiles,
        hikeElevationFeet: g.hikeElevationFeet,
        allTrailsUrl: g.allTrailsUrl,
        cuisine: g.cuisine,
        priceRange: g.priceRange,
        costTier: g.costTier,
        hours: g.hours,
        reservationUrl: g.reservationUrl,
        menuUrl: g.menuUrl,
        dietary: g.dietary,
        sourceUrl: source,
        notes: g.notes,
        // No match → no cover: CoverImage renders the category glyph. A stock
        // landscape stand-in reads as a wrong photo of the place (#36).
        coverImage: g.coverImage ?? '',
        coverCredit: g.coverCredit,
        // Whoever adds it is credited (#9), and can add the others who
        // suggested it in the review step.
        contributors: email && !suggest ? [email] : undefined,
        // The saved park Gemini placed it in (#269); the owners decide that,
        // so a suggestion doesn't carry one.
        parentId: suggest ? undefined : g.parentId,
      };
      // The picked trail's page numbers beat Gemini's; where absent, Gemini's
      // stand.
      const picked = g.allTrailsOptions?.find((o) => o.url === g.allTrailsUrl);
      const numbered: Activity = {
        ...activity,
        allTrailsRating: picked?.rating ?? activity.allTrailsRating,
        hikeDistanceMiles: picked?.miles ?? activity.hikeDistanceMiles,
        hikeElevationFeet: picked?.feet ?? activity.hikeElevationFeet,
      };
      setDraft(numbered);
      setTrailOptions(g.allTrailsOptions ?? []);
      // Known only when its page gave all three; a gap Gemini filled is a guess.
      const complete = picked?.rating !== undefined && picked.miles !== undefined && picked.feet !== undefined;
      setNumbersFor(complete ? picked.url : undefined);
      setStep('review');
      void lookAlikes(numbered);
    } catch (e) {
      if (suggest && appCodeOf(e) === 'assist_limit') {
        setDraftsUsed(true);
      } else {
        setError(e instanceof Error ? e.message : 'Failed to generate');
      }
      setStep('form');
    }
  }

  // A seeded place (#6) drafts once on open, on the next tick. A development
  // remount cancels it.
  const draftSeed = useEffectEvent(() => void generate());
  const seeded = Boolean(seed?.title);
  useEffect(() => {
    if (!seeded) return;
    const start = setTimeout(draftSeed, 0);
    return () => clearTimeout(start);
  }, [seeded]);

  // Filling a suggestion by hand (#260): no draft spent, nothing guessed. Menus
  // start on "Choose" (UNCHOSEN). No pin until dropped (0, 0 means none), so no
  // look-alike check before.
  function fillByHand() {
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    setError(null);
    setMatches([]);
    setDraft({
      id: slugify(title),
      name: title.trim(),
      shortDescription: '',
      category: UNCHOSEN,
      region: UNCHOSEN,
      location: { city: '', coords: { lat: 0, lng: 0 } },
      duration: UNCHOSEN,
      coverImage: '',
      sourceUrl: source,
      notes: notes.trim() || undefined,
    });
    setStep('review');
  }

  // Look-alike check (#17): on review open, name or pin changes (newest wins),
  // and save. A high match holds saving until "Save anyway" for the matches
  // shown; new ones hold again.
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const checks = useRef(0);
  const recheck = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(recheck.current), []);
  async function lookAlikes(activity: Activity): Promise<DuplicateMatch[]> {
    const mine = ++checks.current;
    let found: DuplicateMatch[] = [];
    try {
      found = await checkDuplicates(activity);
    } catch {
      // Unanswered: the server still refuses a high match on save.
    }
    if (mine === checks.current) setMatches(found);
    return found;
  }
  function changeDraft(next: Activity) {
    const was = draft;
    setDraft(next);
    if (
      mode === 'create' &&
      was &&
      (!suggest || hasUsableCoords(next)) &&
      (next.name !== was.name ||
        next.location.coords.lat !== was.location.coords.lat ||
        next.location.coords.lng !== was.location.coords.lng)
    ) {
      clearTimeout(recheck.current);
      recheck.current = setTimeout(() => void lookAlikes(next), 400);
    }
  }
  function backToForm() {
    // What the review step said was about the review step.
    setError(null);
    setTrailOptions([]);
    setNumbersFor(undefined);
    setHeldBack(false);
    clearTimeout(recheck.current);
    checks.current += 1; // drop any answer still on its way
    setMatches([]);
    setStep('form');
  }

  async function save(acknowledged: readonly string[] = []) {
    if (!draft) return;
    // Suggestions can be hand-filled (#260) and owners can't edit them first.
    // Require what card and pin need.
    if (suggest && missingForSuggestion(draft).length > 0) {
      setError(null);
      setHeldBack(true);
      return;
    }
    // Gemini may name an unlisted region (#274), leaving none; the server would
    // refuse.
    if (!draft.region) {
      setError('Choose a region before saving.');
      return;
    }
    // Cards show it whole (#295), and the server agrees. New places need a
    // line. Ones saved before #295 get it from backfill, so edits don't ask.
    const cardProblem =
      cardCopyProblem(draft) ??
      (mode === 'create' && !draft.cardLine?.trim() ? 'Add a card line before saving.' : null);
    if (cardProblem) {
      setError(cardProblem);
      return;
    }
    setSaving(true);
    setError(null);
    let finalDraft = draft;
    try {
      if (!suggest) {
        finalDraft = await refreshTrailDetails(draft, editActivity?.allTrailsUrl, numbersFor);
      }
      if (mode === 'create') {
        const found = await lookAlikes(finalDraft);
        if (unacknowledgedHigh(found, acknowledged).length > 0) {
          setError(
            acknowledged.length > 0
              ? `Another saved activity looks like this one too. Check it before ${suggest ? 'sending' : 'saving'}.`
              : `This looks like one already saved. Open it, or choose ${suggest ? 'Send' : 'Save'} anyway if it's a different place.`,
          );
          setSaving(false);
          return;
        }
        const allowDuplicate = found.some((m) => m.confidence === 'high');
        if (suggest) {
          await suggestUserActivity(finalDraft, { allowDuplicate });
          setSaving(false);
          setStep('sent');
          return;
        }
        // The id follows the current name. The server takes the next free one
        // and returns it.
        const id = await saveUserActivity(
          { ...finalDraft, id: slugify(finalDraft.name) },
          { create: true, allowDuplicate },
        );
        finalDraft = { ...finalDraft, id };
      } else {
        await saveUserActivity(finalDraft);
      }
      onSaved?.(finalDraft);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : suggest ? 'Failed to send' : 'Failed to save');
      setSaving(false);
      // The server found a look-alike the check missed: show it.
      if (appCodeOf(e) === 'duplicate') void lookAlikes(finalDraft);
    }
  }

  return (
    <div className="fixed inset-0 z-1000 flex items-end justify-center p-0 md:items-center md:p-md">
      <button
        type="button"
        aria-label="Cancel adding activity"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-on-surface/60 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'edit' ? 'Edit activity' : suggest ? 'Suggest activity' : 'Add activity'}
        className="relative max-h-[95dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-surface-container-lowest shadow-2xl md:rounded-xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-outline-variant/30 bg-surface-container-lowest p-md">
          <h2 className="font-display text-h2 text-primary">
            {mode === 'edit'
              ? 'Edit activity'
              : step === 'sent'
                ? 'Suggestion sent'
                : step === 'review'
                  ? suggest
                    ? 'Review & send'
                    : 'Review & save'
                  : suggest
                    ? 'Suggest activity'
                    : 'Add activity'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            // Pulled out 10px padding plus the glyph's 4.5px, so × aligns with
            // the fields. The focus ring is inside, where the panel can't clip
            // it.
            className="mr-[-14.5px] flex size-11 items-center justify-center rounded-full transition-colors hover:bg-surface-variant focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:ring-inset"
          >
            <Icon name="close" />
          </button>
        </div>

        {step === 'form' && (
          <FormStep
            title={title}
            notes={notes}
            error={error}
            titleInputRef={titleInputRef}
            onChangeTitle={setTitle}
            onChangeNotes={setNotes}
            onSubmit={() => (draftsUsed ? fillByHand() : void generate())}
            onFillByHand={suggest ? fillByHand : undefined}
            draftsUsed={draftsUsed}
            onCancel={onClose}
            suggest={suggest}
          />
        )}

        {step === 'generating' && <GeneratingStep title={title} />}

        {step === 'review' && draft && (
          <ReviewStep
            draft={draft}
            error={error ?? held}
            saving={saving}
            mode={mode}
            suggest={suggest}
            users={users}
            trailOptions={trailOptions}
            onChooseTrail={(trail) => {
              changeDraft(withTrailNumbers(draft, trail));
              setNumbersFor(trail.url);
            }}
            onChange={changeDraft}
            onBack={mode === 'edit' ? onClose : backToForm}
            onSave={() => void save()}
            matches={matches}
            onOpenActivity={onOpenActivity}
            onSaveAnyway={() => void save(unacknowledgedHigh(matches, []).map((m) => m.id))}
          />
        )}

        {step === 'sent' && <SentStep onDone={onClose} />}
      </div>
    </div>
  );
}

/**
 * A menu a hand-filled suggestion leaves unset (#260): no guess is fair, and
 * owners can't change it first. Shown as "Choose", never sent.
 */
const UNCHOSEN = '' as never;

/** What a suggestion still lacks before it can go to the owners (#260). */
function missingForSuggestion(a: Activity): string[] {
  const missing: string[] = [];
  if (!a.name.trim()) missing.push('a name');
  if (!a.shortDescription.trim()) missing.push('a short description');
  if (!a.cardLine?.trim()) missing.push('a card line');
  if (!a.category) missing.push('a category');
  if (!a.region) missing.push('a region');
  if (!a.duration) missing.push('a duration');
  if (!a.location.city.trim()) missing.push('a city');
  if (!hasUsableCoords(a)) missing.push('a pin on the map');
  return missing;
}

/** "a, b and c". */
function listOf(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function SentStep({ onDone }: { onDone: () => void }) {
  // Send is gone: keep focus in the dialog, on a button reading the outcome. A
  // status rendered with text isn't reliably announced.
  const done = useRef<HTMLButtonElement>(null);
  const sentId = useId();
  useEffect(() => done.current!.focus(), []);
  return (
    <div className="space-y-md px-md pt-xl pb-[calc(var(--spacing-xl)+env(safe-area-inset-bottom))] text-center">
      {/* The glyph has 4px empty left and 1.3px right, drawing it 1.3px
          right of center. Shift it back by half the difference. */}
      <Icon
        name="mark_email_read"
        className="text-primary"
        style={{ fontSize: 48, transform: 'translateX(-0.028em)' }}
      />
      <p id={sentId} className="font-body-lg text-on-surface">
        Sent to the owners for review.
      </p>
      <p id={`${sentId}-next`} className="mx-auto max-w-112 font-body-md text-on-surface-variant">
        If they add it, it joins the catalog with you credited for it.
      </p>
      <button
        ref={done}
        type="button"
        onClick={onDone}
        aria-describedby={`${sentId} ${sentId}-next`}
        className="rounded-full bg-primary px-md py-sm font-body-md text-on-primary hover:opacity-90"
      >
        Done
      </button>
    </div>
  );
}

function FormStep({
  title,
  notes,
  error,
  titleInputRef,
  onChangeTitle,
  onChangeNotes,
  onSubmit,
  onFillByHand,
  draftsUsed,
  onCancel,
  suggest,
}: {
  title: string;
  notes: string;
  error: string | null;
  titleInputRef: React.RefObject<HTMLInputElement | null>;
  onChangeTitle: (v: string) => void;
  onChangeNotes: (v: string) => void;
  onSubmit: () => void;
  /** A suggestion's way to skip the draft and fill the details in (#260). */
  onFillByHand?: () => void;
  /** Today's drafts are used up: filling in by hand is the way on. */
  draftsUsed: boolean;
  onCancel: () => void;
  suggest: boolean;
}) {
  // After a failed draft or Back, the pressed button is gone, so place focus.
  // Drafts used up: the replacement, which says why. Other failures: Generate,
  // reading the error. From review: the title.
  const byHand = useRef<HTMLButtonElement>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const usedId = useId();
  const errorId = useId();
  const failed = useRef(error !== null);
  useEffect(() => {
    if (draftsUsed) byHand.current!.focus();
    else if (failed.current) generateButton.current!.focus();
    else titleInputRef.current!.focus();
  }, [draftsUsed, titleInputRef]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="space-y-md p-md pb-[calc(var(--spacing-md)+env(safe-area-inset-bottom))]"
    >
      <p className="font-body-md text-on-surface-variant">
        {suggest
          ? "Give it a title and any notes or up to five links. Gemini will research the rest (up to five a day), or you can fill it in yourself. You'll review it before it goes to the owners."
          : "Give it a title and any notes or links you have. Gemini will research the rest — you'll get to review before saving."}
      </p>

      <Field label="Title">
        <input
          type="text"
          // A suggestion's draft is bounded on the server (#73).
          maxLength={suggest ? 200 : undefined}
          value={title}
          onChange={(e) => onChangeTitle(e.target.value)}
          ref={titleInputRef}
          placeholder="e.g. Año Nuevo elephant seal walk"
          className="w-full rounded-md border border-outline bg-surface-container-low p-sm focus:border-primary focus:outline-none"
        />
      </Field>

      <Field label="Notes / links (optional)">
        <textarea
          value={notes}
          onChange={(e) => onChangeNotes(e.target.value)}
          maxLength={suggest ? 2000 : undefined}
          rows={5}
          placeholder="Anything specific you know about it — links, who recommended it, what you want to do there."
          className={inputCls}
        />
      </Field>

      {draftsUsed && (
        <p id={usedId} role="status" className="rounded-lg bg-surface-container-low p-sm font-body-md text-on-surface">
          You&apos;ve used today&apos;s AI drafts. You can still fill in the details yourself.
        </p>
      )}

      {error && (
        <div id={errorId} className="font-body-md text-error">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-sm pt-sm">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full px-md py-sm text-on-surface-variant transition-colors hover:bg-surface-variant"
        >
          Cancel
        </button>
        {draftsUsed ? (
          <button
            ref={byHand}
            type="submit"
            aria-describedby={usedId}
            className="rounded-full bg-primary px-md py-sm font-body-md text-on-primary transition-opacity hover:opacity-90"
          >
            Fill in by hand
          </button>
        ) : (
          <button
            ref={generateButton}
            type="submit"
            aria-describedby={error ? errorId : undefined}
            className="flex items-center gap-xs rounded-full bg-primary px-md py-sm font-body-md text-on-primary transition-opacity hover:opacity-90"
          >
            <Icon name="auto_awesome" className="text-icon-md" />
            Generate
          </button>
        )}
      </div>

      {/* Someone who already knows the place needn't spend a draft. */}
      {onFillByHand && !draftsUsed && (
        <p className="text-right font-body-sm text-on-surface-variant">
          Know the details already?{' '}
          <button type="button" onClick={onFillByHand} className="min-h-11 font-semibold text-primary underline">
            Fill them in yourself
          </button>
        </p>
      )}
    </form>
  );
}

function GeneratingStep({ title }: { title: string }) {
  return (
    <div className="space-y-md px-md pt-xl pb-[calc(var(--spacing-xl)+env(safe-area-inset-bottom))] text-center">
      <div className="mx-auto size-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      <div className="font-body-lg text-on-surface">
        Researching{' '}
        <span className="font-bold" data-lint-input>
          {title}
        </span>
        …
      </div>
      <p className="mx-auto max-w-112 font-body-md text-on-surface-variant">
        Gemini is pulling together a description, location, duration, photo, and trail details. This usually takes a few
        seconds.
      </p>
    </div>
  );
}

function ReviewStep({
  draft,
  error,
  saving,
  mode,
  suggest,
  users,
  trailOptions,
  onChooseTrail,
  onChange,
  onBack,
  onSave,
  matches,
  onOpenActivity,
  onSaveAnyway,
}: {
  draft: Activity;
  error: string | null;
  saving: boolean;
  mode: 'create' | 'edit';
  suggest: boolean;
  users: readonly string[];
  trailOptions: readonly TrailOption[];
  onChooseTrail: (trail: TrailOption) => void;
  onChange: (a: Activity) => void;
  onBack: () => void;
  onSave: () => void;
  matches: readonly DuplicateMatch[];
  onOpenActivity?: (id: string) => void;
  onSaveAnyway: () => void;
}) {
  function patch<K extends keyof Activity>(key: K, value: Activity[K]) {
    onChange({ ...draft, [key]: value });
  }
  // The pin's coordinates are the map's (LocationPicker); only the city is typed.
  function patchCity(city: string) {
    onChange({ ...draft, location: { ...draft.location, city } });
  }

  return (
    <div className="space-y-md p-md">
      {draft.coverImage && (
        <div className="aspect-video overflow-hidden rounded-lg bg-surface-variant">
          <img
            src={draft.coverImage}
            alt={draft.name}
            className="size-full object-cover"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        </div>
      )}

      <Field label="Name">
        <input type="text" value={draft.name} onChange={(e) => patch('name', e.target.value)} className={inputCls} />
      </Field>

      {/* Only a name too long for a card asks for a short one (#295). An
          existing one shows, so it can be cleared. */}
      {(needsCardName(draft.name) || draft.cardName) && (
        <CardCopyField
          label="Card name"
          hint="A shorter name for cards and the map, shown whole."
          value={draft.cardName ?? ''}
          max={CARD_NAME_MAX}
          onChange={(v) => patch('cardName', v || undefined)}
          className={inputCls}
        />
      )}

      <Field label="Short description">
        {/* Full height, so it's all readable; one line hid most drafts.
            Still one paragraph: line breaks read as spaces. */}
        <textarea
          value={draft.shortDescription}
          onChange={(e) => patch('shortDescription', e.target.value.replace(/\s*\n\s*/g, ' '))}
          rows={2}
          className={`${inputCls} field-sizing-content resize-none`}
        />
      </Field>

      <CardCopyField
        label="Card line"
        hint="What a phone's card says under the name, shown whole."
        value={draft.cardLine ?? ''}
        max={CARD_LINE_MAX}
        onChange={(v) => patch('cardLine', v || undefined)}
        className={inputCls}
      />

      <Field label="Long description">
        <textarea
          value={draft.longDescription ?? ''}
          onChange={(e) => patch('longDescription', e.target.value)}
          rows={4}
          className={inputCls}
        />
      </Field>

      {/* The credit belongs to the looked-up image: a hand-pasted URL
          replaces it, so the now-wrong attribution goes with it. */}
      <Field label="Cover image URL">
        <input
          type="url"
          value={draft.coverImage}
          onChange={(e) => onChange({ ...draft, coverImage: e.target.value, coverCredit: undefined })}
          className={inputCls}
        />
      </Field>

      <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
        <Field label="Category">
          <select
            value={draft.category}
            onChange={(e) => patch('category', e.target.value as Category)}
            className={selectCls}
          >
            {!draft.category && (
              <option value="" disabled>
                Choose
              </option>
            )}
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {sentenceCase(c)}
              </option>
            ))}
          </select>
        </Field>
        <RegionPicker
          label="Region"
          value={draft.region}
          onChange={(region) => patch('region', region)}
          className={inputCls}
        />
        <Field label="Duration">
          <select
            value={draft.duration}
            onChange={(e) => patch('duration', e.target.value as Duration)}
            className={selectCls}
          >
            {!draft.duration && (
              <option value="" disabled>
                Choose
              </option>
            )}
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Duration detail">
          <input
            type="text"
            value={draft.durationDetail ?? ''}
            placeholder="e.g. ~1.5h drive each way; quick summit walk"
            onChange={(e) => patch('durationDetail', e.target.value || undefined)}
            className={inputCls}
          />
        </Field>
        <Field label="Difficulty">
          <select
            value={draft.difficulty ?? ''}
            onChange={(e) => patch('difficulty', (e.target.value || undefined) as Difficulty | undefined)}
            className={selectCls}
          >
            <option value="">—</option>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {sentenceCase(d)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Park type (optional)">
          <select
            value={draft.parkType ?? ''}
            onChange={(e) => patch('parkType', (e.target.value || undefined) as ParkType | undefined)}
            className={selectCls}
          >
            {/* The empty option is the sole "not in a park" representation;
                exclude the literal 'none' so there aren't two ways to say it. */}
            <option value="">— Not in a park —</option>
            {PARK_TYPES.filter((p) => p !== 'none').map((p) => (
              <option key={p} value={p}>
                {sentenceCase(p)}
              </option>
            ))}
          </select>
        </Field>
        {/* Which park it's part of (#269): the owners decide, so suggestions don't ask. */}
        {!suggest && (
          <Field label="Part of (optional)">
            <PartOfSelect activity={draft} className={selectCls} onChange={(parentId) => patch('parentId', parentId)} />
          </Field>
        )}
        <Field label="City">
          <input
            type="text"
            value={draft.location.city}
            onChange={(e) => patchCity(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Dog friendly">
          <select
            value={draft.dogFriendly ? 'yes' : 'no'}
            // No dogs, no dog rules page (#296): its field goes, and so
            // does what it held.
            onChange={(e) => {
              const yes = e.target.value === 'yes';
              onChange({
                ...draft,
                dogFriendly: yes,
                dogRulesUrl: yes ? draft.dogRulesUrl : undefined,
              });
            }}
            className={selectCls}
          >
            <option value="no">No</option>
            <option value="yes">Yes</option>
          </select>
        </Field>
        {/* What it costs one person (#85); "—" leaves it unknown. */}
        <Field label="Cost per person">
          <select
            value={draft.costTier ?? ''}
            onChange={(e) => patch('costTier', (e.target.value || undefined) as CostTier | undefined)}
            className={selectCls}
          >
            <option value="">—</option>
            {COST_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {costLabel(tier)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="space-y-xs">
        <Field label="AllTrails URL">
          <input
            type="url"
            value={draft.allTrailsUrl ?? ''}
            placeholder="https://www.alltrails.com/trail/…"
            onChange={(e) => patch('allTrailsUrl', e.target.value || undefined)}
            className={inputCls}
          />
        </Field>
        <TrailPicker url={draft.allTrailsUrl} options={trailOptions} onChoose={onChooseTrail} />
        {/* AllTrails numbers are fetched on save when the URL changes, with
            no manual inputs. Suggestions aren't saved, so promise no
            refresh. */}
        {!suggest && (
          <p className="font-body-sm text-on-surface-variant">
            On save, rating, distance, and elevation will be refreshed from AllTrails when the URL changes.
          </p>
        )}
      </div>

      {/* Restaurant fields — only relevant for food spots (#76). Kept out of
          the way for every other category. All optional. */}
      {draft.category === 'food' && (
        <div className="space-y-md rounded-lg border border-outline-variant/40 p-md">
          <div className="font-label-caps label-caps text-on-surface-variant">RESTAURANT DETAILS</div>
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <Field label="Cuisine">
              <input
                type="text"
                value={draft.cuisine ?? ''}
                placeholder="e.g. Coastal Californian"
                onChange={(e) => patch('cuisine', e.target.value || undefined)}
                className={inputCls}
              />
            </Field>
            <Field label="Price range">
              <select
                value={draft.priceRange ?? ''}
                onChange={(e) => patch('priceRange', (e.target.value || undefined) as PriceRange | undefined)}
                className={selectCls}
              >
                <option value="">—</option>
                {PRICE_RANGES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Hours">
              <input
                type="text"
                value={draft.hours ?? ''}
                placeholder="e.g. Thu–Mon 11am–8pm"
                onChange={(e) => patch('hours', e.target.value || undefined)}
                className={inputCls}
              />
            </Field>
            <Field label="Dietary options (comma-separated)">
              <input
                type="text"
                value={draft.dietary?.join(', ') ?? ''}
                placeholder="e.g. vegetarian, vegan, gluten-free"
                onChange={(e) => {
                  const list = e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  patch('dietary', list.length ? list : undefined);
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Reservation URL">
              <input
                type="url"
                value={draft.reservationUrl ?? ''}
                placeholder="https://resy.com/…"
                onChange={(e) => patch('reservationUrl', e.target.value || undefined)}
                className={inputCls}
              />
            </Field>
            <Field label="Menu / website URL">
              <input
                type="url"
                value={draft.menuUrl ?? ''}
                placeholder="https://…"
                onChange={(e) => patch('menuUrl', e.target.value || undefined)}
                className={inputCls}
              />
            </Field>
          </div>
        </div>
      )}

      <Field label="Pin location (drag or tap to reposition)">
        <LocationPicker
          lat={draft.location.coords.lat}
          lng={draft.location.coords.lng}
          onChange={(lat, lng) => {
            onChange({
              ...draft,
              location: {
                ...draft.location,
                coords: { lat, lng },
              },
            });
          }}
        />
      </Field>

      {/* Dog-welcoming places only (#296): the page saying where dogs may
          go, linked from the place. */}
      {draft.dogFriendly && (
        <Field label="Dog rules page (optional)">
          <input
            type="url"
            value={draft.dogRulesUrl ?? ''}
            placeholder="https://www.parks.ca.gov/…"
            onChange={(e) => patch('dogRulesUrl', e.target.value.trim() || undefined)}
            className={inputCls}
          />
        </Field>
      )}

      <Field label="Where you found it (optional)">
        <input
          type="url"
          value={draft.sourceUrl ?? ''}
          placeholder="https://www.instagram.com/reel/…"
          onChange={(e) => patch('sourceUrl', e.target.value.trim() || undefined)}
          className={inputCls}
        />
      </Field>

      {/* Completion notes are owned by the completion log (#5) — don't let
          edits overwrite them. The original value still round-trips because
          we patch a copy of the existing activity. */}
      {mode === 'create' && (
        <Field label="Notes">
          <textarea
            value={draft.notes ?? ''}
            onChange={(e) => patch('notes', e.target.value)}
            rows={2}
            className={inputCls}
          />
        </Field>
      )}

      {!suggest && (
        <ContributorsField
          value={draft.contributors ?? []}
          users={users}
          onChange={(next) => patch('contributors', next)}
        />
      )}

      <DuplicateNotice
        matches={matches}
        onOpenActivity={onOpenActivity}
        onSaveAnyway={onSaveAnyway}
        saving={saving}
        anywayLabel={suggest ? 'Send anyway' : 'Save anyway'}
      />

      {error && <div className="font-body-md text-error">{error}</div>}

      {/* Pinned to the dialog's bottom, so Save stays reachable above the
          iPhone's home indicator. */}
      <div className="sticky bottom-0 z-10 -mx-md -mb-md flex justify-between gap-sm border-t border-outline-variant/30 bg-surface-container-lowest px-md pt-sm pb-[calc(var(--spacing-sm)+env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={onBack}
          disabled={saving}
          // A text button: pulled out by its padding so its label, not its
          // hover fill, starts at the content's edge. Its focus ring is drawn
          // inside, since outside it would be clipped by the scrolling panel.
          className="-ml-md rounded-full px-md py-sm text-on-surface-variant transition-colors hover:bg-surface-variant focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:ring-inset disabled:opacity-50"
        >
          {mode === 'edit' ? 'Cancel' : 'Back'}
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          aria-busy={saving}
          className="grid rounded-full bg-primary px-md py-sm font-body-md text-on-primary hover:opacity-90 disabled:opacity-50"
        >
          {/* Both labels share a grid cell, so the wider sets the width and
              swapping doesn't shift layout. */}
          <span
            aria-hidden={saving}
            className={`col-start-1 row-start-1 flex items-center justify-center gap-xs ${saving ? 'invisible' : ''}`}
          >
            {suggest ? 'Send suggestion' : 'Save activity'}
          </span>
          <span
            aria-hidden={!saving}
            className={`col-start-1 row-start-1 flex items-center justify-center gap-xs ${saving ? '' : 'invisible'}`}
          >
            <span
              className="size-4 animate-spin rounded-full border-2 border-on-primary border-t-transparent"
              aria-hidden="true"
            />
            {suggest ? 'Sending' : 'Saving'}
          </span>
        </button>
      </div>
    </div>
  );
}

const inputCls =
  'w-full bg-surface-container-low rounded-md px-sm py-sm border border-outline focus:border-primary focus:outline-none';

// A select matching the text inputs. The native one indents ~3.5px more, is 2px
// shorter, and its arrow ignores padding. So it gets the filter pills' caret.
const selectCls = `${inputCls} appearance-none pr-10 select-caret`;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-xs block font-body-sm text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}

const pickerIcon = L.divIcon({
  html: `<div style="
    width: 28px; height: 28px;
    background: #0ea5e9;
    border: 2px solid white;
    border-radius: 50% 50% 50% 0;
    transform: rotate(-45deg);
    box-shadow: 0 2px 6px rgba(0,0,0,0.35);
  "></div><span class="sr-only">Activity location</span>`,
  className: '',
  iconSize: [28, 28],
  iconAnchor: [14, 28],
});

function LocationPicker({
  lat,
  lng,
  onChange,
}: {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
}) {
  // The dragged marker, read on dragend (Leaflet types the event's target any).
  const marker = useRef<L.Marker>(null);
  const valid = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  const center: [number, number] = valid ? [lat, lng] : [37.2872, -121.95];

  return (
    <div className="space-y-xs">
      {/* `isolate` traps Leaflet's pane z-indices (tiles at 200, controls at
          1000) inside the map, so the dialog's sticky title (z-10) stays on
          top when the map scrolls under it. */}
      <div
        className="relative isolate overflow-hidden rounded-md border border-outline-variant"
        style={{ height: '280px' }}
      >
        <MapContainer center={center} zoom={valid ? 11 : 8} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <RecenterOnChange lat={lat} lng={lng} />
          <ClickToPlace onPlace={onChange} />
          {valid && (
            <Marker
              ref={marker}
              position={[lat, lng]}
              icon={pickerIcon}
              draggable
              eventHandlers={{
                dragend: () => {
                  const p = marker.current?.getLatLng();
                  if (p) onChange(p.lat, p.lng);
                },
              }}
            />
          )}
        </MapContainer>
      </div>
      <div className="font-body-sm text-on-surface-variant">
        {valid
          ? `${lat.toFixed(5)}, ${lng.toFixed(5)} — drag the pin or tap the map to adjust.`
          : 'Tap the map to drop a pin.'}
      </div>
    </div>
  );
}

function RecenterOnChange({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  const lastRef = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (lat === 0 && lng === 0) return;
    const last = lastRef.current;
    if (last && Math.abs(last.lat - lat) < 1e-6 && Math.abs(last.lng - lng) < 1e-6) {
      return;
    }
    const c = map.getCenter();
    if (Math.abs(c.lat - lat) > 0.5 || Math.abs(c.lng - lng) > 0.5) {
      map.setView([lat, lng], Math.max(map.getZoom(), 11));
    }
    lastRef.current = { lat, lng };
  }, [lat, lng, map]);
  return null;
}

function ClickToPlace({ onPlace }: { onPlace: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onPlace(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

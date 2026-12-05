import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, type Location } from 'react-router-dom';
import { useOwner } from '../lib/useOwner';
import { createTrip, type CreateTripInput } from '../lib/userTrips';
import { TripIdeas } from '../components/TripIdeas';
import { startingActivityIds } from '../lib/tripIdeas';

// The most activities a trip can start with (api/_trips.ts enforces it).
const MAX_INITIAL_ACTIVITIES = 50;

type LocationState = {
  initial_activity_ids?: string[];
} | null;

export function NewTrip() {
  const navigate = useNavigate();
  // Router state is whatever a link put there: unknown until narrowed.
  const location: Location<unknown> = useLocation();
  const { isOwner, isLoaded } = useOwner();
  const initialActivityIds = (location.state as LocationState)?.initial_activity_ids ?? [];

  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [openVotingFirst, setOpenVotingFirst] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Trip ideas ticked on this form (#78), on top of any brought in.
  const [picked, setPicked] = useState<string[]>([]);
  const startCount = startingActivityIds(initialActivityIds, picked).length;

  if (!isLoaded) {
    return (
      <section className="py-xl px-margin text-center text-on-surface-variant">Loading…</section>
    );
  }

  if (!isOwner) {
    return (
      <section className="mx-auto max-w-2xl space-y-md py-xl px-margin text-center">
        <h1 className="font-display text-h1 text-primary">New trip</h1>
        <p className="font-body-lg text-on-surface-variant">
          Sign in with an owner account to create trips.
        </p>
        <Link to="/trips" className="text-primary underline">
          Back to trips
        </Link>
      </section>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (!startDate || !endDate) {
      setError('Start and end date are required.');
      return;
    }
    if (endDate < startDate) {
      setError('End date must be on or after start date.');
      return;
    }

    setSubmitting(true);
    try {
      const body: CreateTripInput = {
        title: title.trim(),
        start_date: startDate,
        end_date: endDate,
      };
      const trimmedDescription = description.trim();
      if (trimmedDescription) body.description = trimmedDescription;
      const trimmedCover = coverImageUrl.trim();
      if (trimmedCover) body.cover_image_url = trimmedCover;
      const startWith = startingActivityIds(initialActivityIds, picked);
      if (startWith.length > 0) {
        body.initial_activity_ids = startWith;
      }
      if (openVotingFirst) body.status = 'voting';
      const trip = await createTrip(body);
      void navigate(`/trips/${trip.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create trip.');
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl space-y-md py-md px-margin md:space-y-lg md:py-xl">
      <div className="space-y-xs">
        <Link to="/trips" className="text-emphasis text-on-surface-variant underline">
          ← Trips
        </Link>
        <h1 className="font-display text-h1 text-primary md:leading-[1.1] md:font-bold md:tracking-[-0.02em]">
          New trip
        </h1>
        {startCount > 0 && (
          <p className="font-body-md text-on-surface-variant">
            {startCount} activit
            {startCount === 1 ? 'y' : 'ies'} will be added to the Unscheduled list once the trip is
            created.
          </p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          void onSubmit(e);
        }}
        className="space-y-md"
      >
        <Field label="Title" htmlFor="trip-title" required>
          <input
            id="trip-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-md py-sm font-body-md focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 focus:outline-none"
            placeholder="Weekend on the coast"
          />
        </Field>

        <div className="grid grid-cols-1 gap-md md:grid-cols-2">
          <Field label="Start date" htmlFor="trip-start" required>
            <input
              id="trip-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
              className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-md py-sm font-body-md focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 focus:outline-none"
            />
          </Field>
          <Field label="End date" htmlFor="trip-end" required>
            <input
              id="trip-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
              min={startDate || undefined}
              className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-md py-sm font-body-md focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 focus:outline-none"
            />
          </Field>
        </div>

        <Field label="Description" htmlFor="trip-description">
          <textarea
            id="trip-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-md py-sm font-body-md focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 focus:outline-none"
            placeholder="Optional"
          />
        </Field>

        <TripIdeas
          seeded={initialActivityIds}
          picked={picked}
          onChange={setPicked}
          max={MAX_INITIAL_ACTIVITIES}
        />

        <Field label="Cover image URL" htmlFor="trip-cover">
          <input
            id="trip-cover"
            type="url"
            value={coverImageUrl}
            onChange={(e) => setCoverImageUrl(e.target.value)}
            className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-md py-sm font-body-md focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 focus:outline-none"
            placeholder="https://…"
          />
        </Field>

        <div className="flex items-start gap-sm rounded-lg bg-surface-container-low px-md py-sm">
          <input
            id="trip-open-voting"
            type="checkbox"
            checked={openVotingFirst}
            onChange={(e) => setOpenVotingFirst(e.target.checked)}
            className="mt-1 accent-primary"
          />
          <label htmlFor="trip-open-voting" className="cursor-pointer space-y-xs">
            <span className="block font-body-md text-on-surface">Open voting first</span>
            <span className="block font-body-md text-emphasis leading-5 text-on-surface-variant">
              Collect up/down votes on candidates before scheduling. You can finalize voting later
              to move into the itinerary. Leave off to skip straight to planning.
            </span>
          </label>
        </div>

        {error && (
          <div className="rounded-lg bg-error-container px-md py-sm font-body-md text-on-error-container">
            {error}
          </div>
        )}

        <div className="flex items-center gap-md">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-xs rounded-full bg-primary px-md py-sm font-body-md text-on-primary transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Creating…' : 'Create trip'}
          </button>
          <Link to="/trips" className="font-body-md text-on-surface-variant hover:text-on-surface">
            Cancel
          </Link>
        </div>
      </form>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block space-y-xs">
      <span className="font-body-md text-on-surface-variant">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      {children}
    </label>
  );
}

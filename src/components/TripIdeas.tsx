import { useId, useState } from 'react';
import { suggestTripActivities, type TripIdea } from '../lib/tripIdeas';
import { sentenceCase } from '../lib/activityLabels';

interface Props {
  /** Activities the trip already starts with; never suggested again. */
  seeded: readonly string[];
  /** The ideas picked so far, in order. */
  picked: readonly string[];
  onChange: (picked: string[]) => void;
  /** How many activities a new trip can start with in all (the server's cap). */
  max: number;
}

// AI trip ideas (#78): Gemini picks catalog activities with reasons. Only
// ticked ones are added. Asking again keeps ticks and repeats nothing ticked or
// already in the trip.
export function TripIdeas({ seeded, picked, onChange, max }: Props) {
  const promptId = useId();
  const [prompt, setPrompt] = useState('');
  const [ideas, setIdeas] = useState<TripIdea[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  // Set when asking again found nothing new beyond what's ticked.
  const [nothingNew, setNothingNew] = useState(false);
  const full = seeded.length + picked.length >= max;
  // Brought in at the cap already: nothing an idea could join, so no call.
  const startsFull = seeded.length >= max;

  async function suggest() {
    setLoading(true);
    setError(false);
    setNothingNew(false);
    try {
      // Ticks are locked while this runs, so `picked` is still current.
      const fresh = await suggestTripActivities(prompt.trim(), [...seeded, ...picked]);
      const kept = (ideas ?? []).filter((i) => picked.includes(i.activityId));
      setIdeas([...kept, ...fresh]);
      setNothingNew(kept.length > 0 && fresh.length === 0);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  function toggle(id: string) {
    onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  }

  return (
    // Styled like the form: the "Open voting first" surface and inputs. A
    // heading, not a notched legend (floated legends flow as blocks).
    <fieldset className="space-y-sm rounded-lg bg-surface-container-low p-md">
      <legend className="float-left w-full font-body-md text-on-surface">Trip ideas</legend>
      <label htmlFor={promptId} className="clear-left block font-body-md text-on-surface-variant">
        What are you in the mood for?
      </label>
      <textarea
        id={promptId}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="e.g. a chill dog-friendly weekend near the coast, with a couple of good food stops"
        className="block w-full rounded-lg border border-outline bg-surface-container-lowest px-md py-sm font-body-md focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 focus:outline-none"
      />
      <button
        type="button"
        onClick={() => void suggest()}
        disabled={!prompt.trim() || loading || startsFull}
        className="rounded-full border border-primary px-md py-sm font-body-md text-primary disabled:opacity-50"
      >
        {loading ? 'Finding ideas…' : 'Suggest activities'}
      </button>
      {startsFull && (
        <p className="font-body-sm text-on-surface-variant">
          This trip already starts with {max} activities, the most it can.
        </p>
      )}
      {error && (
        <p role="alert" className="font-body-sm text-error">
          Couldn&apos;t get ideas. Try again in a moment.
        </p>
      )}
      <div role="status" aria-live="polite" aria-busy={loading}>
        {ideas?.length === 0 && (
          <p className="font-body-sm text-on-surface-variant">No close matches. Try rephrasing.</p>
        )}
        {nothingNew && (
          <p className="font-body-sm text-on-surface-variant">No new ideas beyond the ones ticked. Try rephrasing.</p>
        )}
        {ideas && ideas.length > 0 && <p className="sr-only">{ideas.length} ideas</p>}
      </div>
      {ideas && (
        <ul className="space-y-xs" aria-busy={loading}>
          {ideas.map((idea) => {
            const checked = picked.includes(idea.activityId);
            return (
              <li
                key={idea.activityId}
                // Bled by padding, aligning the checkbox with text above with
                // hover room.
                className="-mx-sm flex items-start gap-sm rounded-md px-sm py-xs hover:bg-surface-container"
              >
                {/* As tall as the name's line (24px), so the checkbox
                    centres on that line rather than on a guessed margin. */}
                <span className="flex h-6 shrink-0 items-center">
                  <input
                    id={`${promptId}-${idea.activityId}`}
                    type="checkbox"
                    checked={checked}
                    disabled={loading || (!checked && full)}
                    aria-describedby={`${promptId}-${idea.activityId}-why`}
                    onChange={() => toggle(idea.activityId)}
                    className="accent-primary"
                  />
                </span>
                <div>
                  <label htmlFor={`${promptId}-${idea.activityId}`}>
                    <span className="font-body-md text-on-surface">{idea.name}</span>{' '}
                    <span className="font-body-sm text-on-surface-variant">
                      {`· ${idea.city} · ${sentenceCase(idea.category)}`}
                    </span>
                  </label>
                  <p id={`${promptId}-${idea.activityId}-why`} className="font-body-sm text-on-surface-variant">
                    {idea.reason}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {full && (
        <p className="font-body-sm text-on-surface-variant">
          A new trip can start with {max} activities; untick one to pick another.
        </p>
      )}
    </fieldset>
  );
}

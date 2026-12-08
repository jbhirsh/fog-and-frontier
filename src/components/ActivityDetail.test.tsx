import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '../test/render';
import { tabbables } from '../lib/focusTrap';
import userEvent from '@testing-library/user-event';
import type { Activity } from '../data/types';
import { ActivityDetail } from './ActivityDetail';
import { completedHike, muirWoods } from '../test/fixtures';
import { getIcon, queryIcon, textWithIcons } from '../test/icons';
// One of the activities the catalog started with, before owners could add
// their own: delete and edit must work on it the same as on one they added.
function builtInActivity(): Activity {
  return {
    id: 'mt-diablo-summit',
    name: 'Mt. Diablo Summit',
    shortDescription: 'Drive (or hike) to a 3,849-ft peak.',
    category: 'scenic',
    region: 'east-bay',
    parkType: 'state',
    location: { city: 'Clayton', coords: { lat: 37.8817, lng: -121.9142 } },
    duration: 'Half Day',
    difficulty: 'easy',
    dogFriendly: true,
    coverImage: 'https://upload.wikimedia.org/wikipedia/commons/8/87/Mount_Diablo_Summit.JPG',
  };
}

const ownerState = vi.hoisted(() => ({ isOwner: true }));

vi.mock('../lib/useOwner', () => ({
  useOwner: () => ({
    isOwner: ownerState.isOwner,
    isLoaded: true,
    email: 'owner@example.com',
  }),
}));

// Owner photos (#19) come from the API; the hook has its own tests. Here a
// stand-in hands back whatever each test sets.
const photoState = vi.hoisted(() => ({
  photos: [] as { id: string; activityId: string; url: string; createdAt: string }[],
  loading: false,
  loadError: null as string | null,
  uploading: false,
  saveError: null as string | null,
  addPhotos: vi.fn(),
  removePhoto: vi.fn(),
  clearSaveError: vi.fn(),
  calls: [] as [string, boolean][],
}));

vi.mock('../lib/userPhotos', async () => {
  const actual = await vi.importActual<typeof import('../lib/userPhotos')>('../lib/userPhotos');
  return {
    ...actual,
    useActivityPhotos: (activityId: string, isOwner: boolean) => {
      photoState.calls.push([activityId, isOwner]);
      return photoState;
    },
  };
});

const deleteSpy = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('../lib/userActivities', async () => {
  const actual =
    await vi.importActual<typeof import('../lib/userActivities')>('../lib/userActivities');
  return { ...actual, deleteUserActivity: deleteSpy };
});

// AddActivity pulls in react-leaflet, which doesn't render under jsdom. Stub
// it with a marker that exposes the props the edit flow cares about so we
// can assert pre-population and exercise Save/Cancel without booting Leaflet.
const addActivityProps = vi.hoisted(() => ({
  current: null as null | {
    onClose: () => void;
    editActivity?: Activity;
    onSaved?: (a: Activity) => void;
  },
}));

vi.mock('./AddActivity', () => ({
  AddActivity: (props: {
    onClose: () => void;
    editActivity?: Activity;
    onSaved?: (a: Activity) => void;
  }) => {
    addActivityProps.current = props;
    return (
      <div
        data-testid="add-activity-modal"
        data-edit-id={props.editActivity?.id ?? ''}
        data-edit-name={props.editActivity?.name ?? ''}
      >
        <button type="button" onClick={props.onClose}>
          stub-cancel
        </button>
        <button
          type="button"
          onClick={() => {
            if (!props.editActivity) return;
            const updated: Activity = {
              ...props.editActivity,
              name: 'Updated name',
              shortDescription: 'Updated short.',
            };
            props.onSaved?.(updated);
            props.onClose();
          }}
        >
          stub-save
        </button>
      </div>
    );
  },
}));

beforeEach(() => {
  ownerState.isOwner = true;
  deleteSpy.mockClear();
  addActivityProps.current = null;
});

describe('ActivityDetail', () => {
  it('renders the activity name, description, and stats', () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Test Muir Woods' })).toBeInTheDocument();
    expect(screen.getByText('A longer description of the redwoods loop.')).toBeInTheDocument();
    expect(screen.getAllByText('Half Day').length).toBeGreaterThan(0);
  });

  it('credits contributors in the stats only when the activity carries them (#9)', () => {
    const { rerender } = render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    expect(screen.queryByText(/Contributed by/)).not.toBeInTheDocument();
    rerender(
      <ActivityDetail
        activity={{ ...muirWoods, contributors: ['tarun@example.com'] }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('Contributed by Tarun')).toBeInTheDocument();
  });

  it('makes each contributor a button that shows their picks, when it can (#9)', async () => {
    const onShowContributor = vi.fn();
    render(
      <ActivityDetail
        activity={{ ...muirWoods, contributors: ['tarun@example.com', 'jess@example.com'] }}
        onClose={() => {}}
        onShowContributor={onShowContributor}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: "Show Jess's picks" }));
    expect(onShowContributor).toHaveBeenCalledWith('jess@example.com');
    expect(screen.getByRole('button', { name: "Show Tarun's picks" })).toHaveTextContent('Tarun');
  });

  it('names every contributor as plain text without a way to show them', () => {
    render(
      <ActivityDetail
        activity={{ ...muirWoods, contributors: ['a@x.com', 'b@x.com', 'c@x.com'] }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('Contributed by A, B, C')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /picks/ })).not.toBeInTheDocument();
  });

  it('shows what it costs only when that is known (#85)', () => {
    const { rerender } = render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    expect(screen.queryByText(/^Free$|^\$+$/)).not.toBeInTheDocument();
    rerender(<ActivityDetail activity={{ ...muirWoods, costTier: '$$' }} onClose={() => {}} />);
    expect(screen.getByText('$$')).toBeInTheDocument();
    rerender(<ActivityDetail activity={{ ...muirWoods, costTier: 'free' }} onClose={() => {}} />);
    expect(screen.getByText('Free')).toBeInTheDocument();
  });

  it('links back to where it was found, for every visitor (#6)', () => {
    ownerState.isOwner = false;
    const reel = 'https://www.instagram.com/reel/Ddl9QKSv0D7/';
    const { rerender } = render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    expect(
      screen.queryByRole('link', { name: /Seen on Instagram|Where we found it/ }),
    ).not.toBeInTheDocument();
    rerender(<ActivityDetail activity={{ ...muirWoods, sourceUrl: reel }} onClose={() => {}} />);
    const link = screen.getByRole('link', { name: /Seen on Instagram/ });
    expect(link).toHaveAttribute('href', reel);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    rerender(
      <ActivityDetail
        activity={{ ...muirWoods, sourceUrl: 'https://example.com/hikes' }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('link', { name: /Where we found it/ })).toHaveAttribute(
      'href',
      'https://example.com/hikes',
    );
  });

  it('falls back to the short description when no long one is provided', () => {
    const a = { ...muirWoods, longDescription: undefined };
    render(<ActivityDetail activity={a} onClose={() => {}} />);
    expect(screen.getByText('Short redwoods description.')).toBeInTheDocument();
  });

  it('shows the category glyph when the hero cover fails to load (#120)', () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    fireEvent.error(screen.getByRole('img', { name: 'Test Muir Woods' }));
    const hero = screen.getByRole('img', { name: 'Test Muir Woods' });
    expect(hero.tagName).toBe('DIV');
    expect(queryIcon('directions_walk', hero)).not.toBeNull();
  });

  it('credits a Commons cover under the hero (#36)', () => {
    const credit = 'Photo: Jo, CC BY-SA 4.0, via Wikimedia Commons';
    render(<ActivityDetail activity={{ ...muirWoods, coverCredit: credit }} onClose={() => {}} />);
    expect(screen.getByText(credit)).toBeInTheDocument();
  });

  it('shows no credit line for a cover without one', () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    expect(screen.queryByText(/via Wikimedia Commons/)).not.toBeInTheDocument();
  });

  it('shows Done and the notes for completed activities', () => {
    render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Beautiful sunset.')).toBeInTheDocument();
  });

  describe('owner reviews (issue #184)', () => {
    const jessReview = {
      activityId: completedHike.id,
      authorEmail: 'owner@example.com',
      rating: 4,
      note: 'The ridge was worth it.',
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
    };

    it('shows the reviews section on a completed activity', async () => {
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />, {
        reviews: [jessReview],
      });
      expect(await screen.findByRole('heading', { name: 'Reviews' })).toBeInTheDocument();
      expect(screen.getByText('The ridge was worth it.')).toBeInTheDocument();
    });

    it('drops an open review draft when a nearby activity is selected', async () => {
      const user = userEvent.setup();
      // jsdom doesn't implement Element.scrollTo, which selectNearby calls to
      // return the dialog to the top.
      Object.defineProperty(Element.prototype, 'scrollTo', {
        value: vi.fn(),
        writable: true,
        configurable: true,
      });
      const nearbyCompleted = {
        ...muirWoods,
        id: 'test-nearby-completed',
        name: 'Nearby Completed Loop',
        completed: true,
      };
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />, {
        activities: [completedHike, nearbyCompleted],
        reviews: [jessReview],
      });
      await user.click(await screen.findByRole('button', { name: /edit review/i }));
      expect(screen.getByRole('textbox')).toHaveValue('The ridge was worth it.');

      await user.click(screen.getByRole('button', { name: /Nearby Completed Loop/ }));
      // The draft belonged to the previous activity — it must not carry over
      // and get saved onto this one.
      await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
      expect(screen.queryByText('The ridge was worth it.')).not.toBeInTheDocument();
    });

    it('does not show reviews on an activity we have not done yet', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByRole('heading', { name: 'Reviews' })).not.toBeInTheDocument();
    });
  });

  describe('nearby, grouped by category (issue #65)', () => {
    // Offsets due north of muirWoods; 0.01° of latitude is ~0.69 mi.
    const near = (
      id: string,
      name: string,
      category: Activity['category'],
      hundredths: number,
    ): Activity => ({
      ...muirWoods,
      id,
      name,
      category,
      location: {
        city: 'Mill Valley, CA',
        coords: {
          lat: muirWoods.location.coords.lat + hundredths / 100,
          lng: muirWoods.location.coords.lng,
        },
      },
    });

    const lunch = near('n-lunch', 'Trailside Tacos', 'food', 6);
    const hikes = [1, 2, 3, 4].map((n) => near(`n-hike-${n}`, `Ridge Hike ${n}`, 'hiking', n));
    const vista = near('n-vista', 'Overlook Vista', 'scenic', 5);
    const faraway = near('n-far', 'Faraway Diner', 'food', 40);

    function stubScrollTo() {
      // jsdom doesn't implement Element.scrollTo, which selectNearby calls.
      Object.defineProperty(Element.prototype, 'scrollTo', {
        value: vi.fn(),
        writable: true,
        configurable: true,
      });
    }

    it('renders one labelled group per category, food first for a hike', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />, {
        activities: [muirWoods, ...hikes, vista, lunch, faraway],
      });
      // Nearby, holding one region per kind.
      const nearby = screen.getByRole('region', { name: 'Nearby' });
      expect(within(nearby).getAllByRole('region')).toHaveLength(3);
      // Each heading leads with its category's map-pin glyph (CATEGORY_ICON).
      expect(screen.getAllByRole('heading', { level: 4 }).map(textWithIcons)).toEqual([
        '<restaurant>Nearby food',
        '<directions_walk>Nearby hikes',
        '<landscape>Nearby scenic spots',
      ]);

      const food = screen.getByRole('region', { name: 'Nearby food' });
      expect(within(food).getByRole('button', { name: /Trailside Tacos/ })).toBeInTheDocument();
      // Out of range, so absent even though it's food.
      expect(screen.queryByText('Faraway Diner')).not.toBeInTheDocument();

      // Per-category cap: the three nearest hikes, nearest first; the fourth
      // is dropped without crowding out food or the vista.
      const hikeGroup = screen.getByRole('region', { name: 'Nearby hikes' });
      const names = within(hikeGroup)
        .getAllByRole('button')
        .map((b) => b.textContent ?? '');
      expect(names).toHaveLength(3);
      expect(names.map((name, i) => name.startsWith(`Ridge Hike ${i + 1}`))).toEqual([
        true,
        true,
        true,
      ]);
      expect(
        within(screen.getByRole('region', { name: 'Nearby scenic spots' })).getByRole('button', {
          name: /Overlook Vista/,
        }),
      ).toBeInTheDocument();

      // The open activity never lists itself.
      expect(screen.queryByRole('button', { name: /Test Muir Woods/ })).not.toBeInTheDocument();
    });

    it('swaps the detail to a nearby activity on tap and regroups around it', async () => {
      const user = userEvent.setup();
      stubScrollTo();
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />, {
        activities: [muirWoods, lunch, vista],
      });
      await user.click(screen.getByRole('button', { name: /Trailside Tacos/ }));

      expect(screen.getByRole('dialog', { name: 'Trailside Tacos' })).toBeInTheDocument();
      // Now centred on the restaurant: it drops out of its own list, the hike
      // it was reached from appears, and food no longer leads (the open
      // activity is food), so groups go by nearest member.
      expect(screen.queryByRole('region', { name: 'Nearby food' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('heading', { level: 4 }).map(textWithIcons)).toEqual([
        '<landscape>Nearby scenic spots',
        '<directions_walk>Nearby hikes',
      ]);
      expect(
        within(screen.getByRole('region', { name: 'Nearby hikes' })).getByRole('button', {
          name: /Test Muir Woods/,
        }),
      ).toBeInTheDocument();
    });

    it('keeps focus in the panel when a nearby tap swaps in place (#258)', async () => {
      const user = userEvent.setup();
      stubScrollTo();
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />, {
        activities: [muirWoods, lunch],
      });
      await user.click(screen.getByRole('button', { name: /Trailside Tacos/ }));
      // The tapped button left with Muir Woods' nearby list; focus didn't.
      expect(screen.getByRole('dialog', { name: 'Trailside Tacos' })).toHaveFocus();
    });

    it('hands a nearby tap to onSelectNearby instead of swapping in place', async () => {
      const user = userEvent.setup();
      stubScrollTo();
      const onSelectNearby = vi.fn();
      render(
        <ActivityDetail activity={muirWoods} onClose={() => {}} onSelectNearby={onSelectNearby} />,
        { activities: [muirWoods, lunch] },
      );
      await user.click(screen.getByRole('button', { name: /Trailside Tacos/ }));
      expect(onSelectNearby).toHaveBeenCalledWith(lunch);
      // The route decides what opens next (#86); until it does, the detail
      // stays put.
      expect(screen.getByRole('dialog', { name: 'Test Muir Woods' })).toBeInTheDocument();
    });

    it('hides the section when nothing is within range', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />, {
        activities: [muirWoods, faraway],
      });
      expect(
        screen.queryByRole('heading', { name: /Nearby — do at the same time/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
    });
  });

  describe('non-owner presentation (issue #67)', () => {
    it('hides the Mark-as-completed toggle for non-owners', () => {
      ownerState.isOwner = false;
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByRole('button', { name: /mark as completed/i })).not.toBeInTheDocument();
    });

    it('keeps the completed status as a read-only badge for non-owners', () => {
      ownerState.isOwner = false;
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      // Status is preserved (a read), but it is not an interactive control.
      expect(screen.getByText('Done').tagName).toBe('SPAN');
      expect(screen.queryByRole('button', { name: /done|completed/i })).not.toBeInTheDocument();
    });
  });

  describe('Your Photos (owner-only, #19)', () => {
    beforeEach(() => {
      photoState.photos = [];
      photoState.loading = false;
      photoState.loadError = null;
      photoState.uploading = false;
      photoState.saveError = null;
      photoState.addPhotos.mockReset();
      photoState.removePhoto.mockReset();
      photoState.clearSaveError.mockReset();
      photoState.calls = [];
    });

    const two = [
      { id: 'p1', activityId: completedHike.id, url: 'https://blob.test/p1', createdAt: '' },
      { id: 'p2', activityId: completedHike.id, url: 'https://blob.test/p2', createdAt: '' },
    ];

    it('asks for photos only as an owner, and only when the section shows', () => {
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(photoState.calls.at(-1)).toEqual([completedHike.id, true]);
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(photoState.calls.at(-1)).toEqual([muirWoods.id, false]);
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} showUploads />);
      expect(photoState.calls.at(-1)).toEqual([muirWoods.id, true]);
      ownerState.isOwner = false;
      render(<ActivityDetail activity={completedHike} onClose={() => {}} showUploads />);
      expect(photoState.calls.at(-1)).toEqual([completedHike.id, false]);
    });

    it('shows the section to owners on a completed activity, or in upload mode', () => {
      const { unmount } = render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByRole('heading', { name: 'Your Photos' })).toBeInTheDocument();
      unmount();
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} showUploads />);
      expect(screen.getByRole('heading', { name: 'Your Photos' })).toBeInTheDocument();
    });

    it('leaves it out for an activity not done yet, outside upload mode', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByRole('heading', { name: 'Your Photos' })).not.toBeInTheDocument();
      expect(screen.queryByText('Add photos')).not.toBeInTheDocument();
    });

    it('hides the whole section, photos included, from non-owners', () => {
      ownerState.isOwner = false;
      photoState.photos = two;
      render(<ActivityDetail activity={completedHike} onClose={() => {}} showUploads />);
      expect(screen.queryByRole('heading', { name: 'Your Photos' })).not.toBeInTheDocument();
      expect(screen.queryByAltText('Test Completed Hike 1')).not.toBeInTheDocument();
      expect(screen.queryByText('Add photos')).not.toBeInTheDocument();
      expect(screen.queryByText(/No photos yet/)).not.toBeInTheDocument();
    });

    it('invites an upload from the empty state', () => {
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByText('No photos yet — upload some from this trip.')).toBeInTheDocument();
      expect(screen.getByText('Add photos')).toBeInTheDocument();
    });

    it('sizes the Add photos and Remove icons alike', () => {
      photoState.photos = two;
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(getIcon('add_a_photo').style.fontSize).toBe('18px');
      const [remove] = screen.getAllByRole('button', { name: 'Remove photo' });
      expect(getIcon('delete', remove).style.fontSize).toBe('18px');
    });

    it('shows each photo from its link, with a Remove button', async () => {
      photoState.photos = two;
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByAltText('Test Completed Hike 1')).toHaveAttribute(
        'src',
        'https://blob.test/p1',
      );
      expect(screen.getByAltText('Test Completed Hike 2')).toHaveAttribute(
        'src',
        'https://blob.test/p2',
      );
      const remove = screen.getAllByRole('button', { name: 'Remove photo' });
      expect(remove).toHaveLength(2);
      await userEvent.click(remove[1]);
      expect(photoState.removePhoto).toHaveBeenCalledWith('p2');
      expect(screen.queryByText(/No photos yet/)).not.toBeInTheDocument();
    });

    it('hands chosen files to the upload, and clears the picker', async () => {
      const { container } = render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      expect(input).toHaveAttribute('accept', 'image/*');
      expect(input).toHaveAttribute('multiple');
      const file = new File(['x'], 'pic.heic', { type: 'image/heic' });
      await userEvent.upload(input, file);
      expect(photoState.addPhotos).toHaveBeenCalledTimes(1);
      expect(Array.from(photoState.addPhotos.mock.calls[0][0] as FileList)).toEqual([file]);
      expect(input.value).toBe('');
    });

    it('ignores an empty pick', () => {
      const { container } = render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [] } });
      expect(photoState.addPhotos).not.toHaveBeenCalled();
    });

    it('shows progress while uploading, and takes no more files', () => {
      photoState.uploading = true;
      const { container } = render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByText('Uploading…')).toBeInTheDocument();
      expect(screen.queryByText('Add photos')).not.toBeInTheDocument();
      expect(container.querySelector('input[type="file"]')).toBeDisabled();
    });

    it('stops offering uploads once the activity is full', () => {
      photoState.photos = Array.from({ length: 20 }, (_, i) => ({
        ...two[0],
        id: `p${i}`,
      }));
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.queryByText('Add photos')).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Remove photo' })).toHaveLength(20);
    });

    it('offers uploads while there is room for one more', () => {
      photoState.photos = Array.from({ length: 19 }, (_, i) => ({ ...two[0], id: `p${i}` }));
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByText('Add photos')).toBeInTheDocument();
    });

    it('shows nothing in place of the photos while they load', () => {
      photoState.loading = true;
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByRole('heading', { name: 'Your Photos' })).toBeInTheDocument();
      expect(screen.queryByText(/No photos yet/)).not.toBeInTheDocument();
    });

    it('says when the photos can’t load', () => {
      photoState.loadError = "Couldn't load your photos. Try again in a moment.";
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your photos");
      expect(screen.queryByText(/No photos yet/)).not.toBeInTheDocument();
    });

    it('shows a failed upload, which can be dismissed', async () => {
      photoState.saveError = "Couldn't upload that photo. Try again.";
      render(<ActivityDetail activity={completedHike} onClose={() => {}} />);
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't upload that photo");
      await userEvent.click(screen.getByLabelText('Dismiss error'));
      expect(photoState.clearSaveError).toHaveBeenCalled();
    });
  });

  it('calls onClose when Escape is pressed', () => {
    const onClose = vi.fn();
    render(<ActivityDetail activity={muirWoods} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('the arrow keys', () => {
    const steps = () => ({ index: 1, total: 3, onPrev: vi.fn(), onNext: vi.fn() });

    it('step once per press, never on a held key', () => {
      const sequence = steps();
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} sequence={sequence} />);
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      fireEvent.keyDown(window, { key: 'ArrowRight', repeat: true });
      fireEvent.keyDown(window, { key: 'ArrowLeft' });
      expect(sequence.onNext).toHaveBeenCalledOnce();
      expect(sequence.onPrev).toHaveBeenCalledOnce();
    });

    it('leave the list alone, and Escape the page, while the edit form is up', async () => {
      const sequence = steps();
      const onClose = vi.fn();
      render(<ActivityDetail activity={muirWoods} onClose={onClose} sequence={sequence} />);
      await userEvent.click(screen.getByRole('button', { name: /edit activity/i }));
      await screen.findByTestId('add-activity-modal');
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      fireEvent.keyDown(window, { key: 'ArrowLeft' });
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(sequence.onNext).not.toHaveBeenCalled();
      expect(sequence.onPrev).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  it('calls onClose when Back is clicked', async () => {
    const onClose = vi.fn();
    render(<ActivityDetail activity={muirWoods} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows AllTrails rating, distance, elevation, and link when present', () => {
    render(
      <ActivityDetail
        activity={{
          ...muirWoods,
          allTrailsUrl: 'https://www.alltrails.com/trail/test',
          allTrailsRating: 4.6,
          hikeDistanceMiles: 3.2,
          hikeElevationFeet: 600,
          durationDetail: '3.2 mi loop, ~2h',
        }}
        onClose={() => {}}
      />,
    );
    // The rating among the facts, the trail's numbers on its row.
    expect(screen.getByText(/4\.6/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /On AllTrails/ });
    expect(link).toHaveTextContent('On AllTrails · 3.2 mi, 600 ft');
    expect(link).toHaveAttribute('href', 'https://www.alltrails.com/trail/test');
  });

  it('omits the trail-details panel when no hike fields are present', () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    expect(screen.queryByText('TRAIL DETAILS')).not.toBeInTheDocument();
  });

  describe('get directions (issue #87)', () => {
    function stubUserAgent(ua: string) {
      const spy = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
      onTestFinished(() => spy.mockRestore());
    }

    it('links to Google Maps directions in a new tab on non-Apple devices', () => {
      stubUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0');
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      const link = screen.getByRole('link', { name: 'Directions' });
      expect(link).toHaveAttribute(
        'href',
        'https://www.google.com/maps/dir/?api=1&destination=37.8917%2C-122.5719',
      );
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('links to Apple Maps on Apple devices', () => {
      stubUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Safari/604.1');
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.getByRole('link', { name: 'Directions' })).toHaveAttribute(
        'href',
        'https://maps.apple.com/?daddr=37.8917%2C-122.5719',
      );
    });

    it('is shown to non-owners too (a read, not owner-gated)', () => {
      ownerState.isOwner = false;
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.getByRole('link', { name: 'Directions' })).toBeInTheDocument();
    });

    it('is absent when the activity has no usable coordinates', () => {
      render(
        <ActivityDetail
          activity={{
            ...muirWoods,
            location: {
              ...muirWoods.location,
              coords: { lat: Number.NaN, lng: Number.NaN },
            },
          }}
          onClose={() => {}}
        />,
      );
      expect(screen.queryByRole('link', { name: /Get directions/ })).not.toBeInTheDocument();
    });
  });

  it('calls onClose when the backdrop is clicked', () => {
    const onClose = vi.fn();
    render(<ActivityDetail activity={muirWoods} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Close activity details'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('delete', () => {
    it('shows a Delete button on user-added activities', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.getByRole('button', { name: /delete activity/i })).toBeInTheDocument();
    });

    it('draws its focus ring inside, since it sits pulled out to the panel edge', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.getByRole('button', { name: /delete activity/i })).toHaveClass(
        '-mr-md',
        'focus-visible:ring-2',
        'focus-visible:ring-inset',
      );
    });

    it('shows a Delete button on built-in activities too', () => {
      const builtIn = builtInActivity();
      render(<ActivityDetail activity={builtIn} onClose={() => {}} />);
      expect(screen.getByRole('button', { name: /delete activity/i })).toBeInTheDocument();
    });

    it.each([
      ['user-added', muirWoods],
      ['built-in seed', builtInActivity()],
    ])(
      'confirms, calls deleteUserActivity, and closes when an owner confirms (%s)',
      async (_label, activity) => {
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
        const onClose = vi.fn();
        render(<ActivityDetail activity={activity} onClose={onClose} />);

        await userEvent.click(screen.getByRole('button', { name: /delete activity/i }));

        expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining(activity.name));
        expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('for everyone'));
        await waitFor(() => {
          expect(deleteSpy).toHaveBeenCalledWith(activity.id);
        });
        expect(onClose).toHaveBeenCalledTimes(1);

        confirmSpy.mockRestore();
      },
    );

    it('closes before the delete goes out, so a permalink never shows not found', async () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const onClose = vi.fn();
      render(<ActivityDetail activity={muirWoods} onClose={onClose} />);
      await userEvent.click(screen.getByRole('button', { name: /delete activity/i }));
      await waitFor(() => expect(deleteSpy).toHaveBeenCalled());
      expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(
        deleteSpy.mock.invocationCallOrder.at(-1)!,
      );
      confirmSpy.mockRestore();
    });

    it('does nothing when the owner cancels the confirm dialog', async () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const onClose = vi.fn();
      render(<ActivityDetail activity={muirWoods} onClose={onClose} />);

      await userEvent.click(screen.getByRole('button', { name: /delete activity/i }));

      expect(deleteSpy).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();

      confirmSpy.mockRestore();
    });

    it('does not render the Delete button for non-owners', () => {
      ownerState.isOwner = false;
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByRole('button', { name: /delete activity/i })).not.toBeInTheDocument();
    });
  });

  describe('edit', () => {
    it.each([
      ['user-added', muirWoods],
      ['built-in seed', builtInActivity()],
    ])('shows an Edit button on %s activities', (_label, activity) => {
      render(<ActivityDetail activity={activity} onClose={() => {}} />);
      expect(screen.getByRole('button', { name: /edit activity/i })).toBeInTheDocument();
    });

    it('sizes the Edit and Delete icons to their small caps', () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      const edit = screen.getByRole('button', { name: /edit activity/i });
      const del = screen.getByRole('button', { name: /delete activity/i });
      expect(getIcon('edit', edit).style.fontSize).toBe('14px');
      expect(getIcon('delete', del).style.fontSize).toBe('14px');
    });

    it('does not render the Edit button for non-owners', () => {
      ownerState.isOwner = false;
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByRole('button', { name: /edit activity/i })).not.toBeInTheDocument();
    });

    it('opens the edit form pre-populated with the activity when an owner clicks Edit', async () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);

      await userEvent.click(screen.getByRole('button', { name: /edit activity/i }));

      const modal = await screen.findByTestId('add-activity-modal');
      expect(modal).toHaveAttribute('data-edit-id', muirWoods.id);
      expect(modal).toHaveAttribute('data-edit-name', muirWoods.name);
      expect(addActivityProps.current?.editActivity).toEqual(muirWoods);
    });

    it('updates the displayed activity after Save and closes only the edit form', async () => {
      const onClose = vi.fn();
      render(<ActivityDetail activity={muirWoods} onClose={onClose} />);

      await userEvent.click(screen.getByRole('button', { name: /edit activity/i }));
      await userEvent.click(await screen.findByRole('button', { name: 'stub-save' }));

      await waitFor(() => {
        expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
      });
      // Detail modal stays open showing the updated name; outer onClose
      // is not called.
      expect(screen.getByRole('heading', { name: 'Updated name' })).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('cancel discards changes and returns to the unchanged detail view', async () => {
      render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);

      await userEvent.click(screen.getByRole('button', { name: /edit activity/i }));
      await userEvent.click(await screen.findByRole('button', { name: 'stub-cancel' }));

      await waitFor(() => {
        expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('heading', { name: muirWoods.name })).toBeInTheDocument();
    });

    it('puts the edit form away once its owner is signed out, and keeps it away', async () => {
      // Signed out in another tab, the session refetch lands here with the
      // form up: a non-owner sees no owner write (#67).
      const { rerender } = render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      await userEvent.click(screen.getByRole('button', { name: /edit activity/i }));
      await screen.findByTestId('add-activity-modal');
      ownerState.isOwner = false;
      rerender(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /edit activity/i })).not.toBeInTheDocument();
      // Edit went with it: the detail keeps focus, not the page under it.
      expect(screen.getByRole('dialog', { name: muirWoods.name })).toHaveFocus();
      // Signed back in, the form doesn't spring back unasked.
      ownerState.isOwner = true;
      rerender(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
      expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /edit activity/i })).toBeInTheDocument();
    });
  });
});

describe('ActivityDetail — focus around the edit form (#258)', () => {
  it('hands focus back to Edit when the form closes with focus in it', async () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    const edit = screen.getByRole('button', { name: /EDIT ACTIVITY/ });
    // Cancelled from inside the form: the button pressed goes with it.
    await userEvent.click(edit);
    await userEvent.click(screen.getByRole('button', { name: 'stub-cancel' }));
    expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
    expect(edit).toHaveFocus();

    // Saved: the same.
    await userEvent.click(edit);
    await userEvent.click(screen.getByRole('button', { name: 'stub-save' }));
    expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
    expect(edit).toHaveFocus();

    // And the trap is back on: Tab from the detail's last control wraps
    // within it rather than leaving for the page.
    const panel = screen.getByRole('dialog');
    tabbables(panel).at(-1)!.focus();
    await userEvent.tab();
    expect(panel).toContainElement(document.activeElement as HTMLElement);
  });

  it('leaves focus be when it stayed in the detail', async () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /EDIT ACTIVITY/ }));
    const close = screen.getByRole('button', { name: 'Back' });
    close.focus();
    act(() => addActivityProps.current?.onClose());
    expect(screen.queryByTestId('add-activity-modal')).not.toBeInTheDocument();
    expect(close).toHaveFocus();
  });

  it('hands focus back to Edit without scrolling the page to it', async () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    const edit = screen.getByRole('button', { name: /EDIT ACTIVITY/ });
    await userEvent.click(edit);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    onTestFinished(() => focus.mockRestore());
    await userEvent.click(screen.getByRole('button', { name: 'stub-cancel' }));
    expect(edit).toHaveFocus();
    const calls = focus.mock.contexts.flatMap((el, i) =>
      el === edit ? [focus.mock.calls[i]] : [],
    );
    expect(calls).toEqual([[{ preventScroll: true }]]);
  });

  it('never passes focus through Edit as it opens', () => {
    const focused: EventTarget[] = [];
    const onFocus = (e: FocusEvent) => focused.push(e.target!);
    document.addEventListener('focusin', onFocus);
    onTestFinished(() => document.removeEventListener('focusin', onFocus));
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    // The panel alone: Edit never had it, even for a moment.
    expect(focused).toEqual([screen.getByRole('dialog', { name: muirWoods.name })]);
  });

  it("doesn't take focus when the form was never opened", () => {
    render(<ActivityDetail activity={muirWoods} onClose={() => {}} />);
    // It starts on the panel, not on Edit.
    expect(screen.getByRole('dialog', { name: muirWoods.name })).toHaveFocus();
  });
});

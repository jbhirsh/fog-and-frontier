import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Activity } from '../data/types';
import { glyphBleed } from '../lib/iconMetrics';
import { muirWoods } from '../test/fixtures';
import { getIcon } from '../test/icons';
import { render } from '../test/render';
import { ClampedText, ParkPlaces, PhoneActions, PhoneHeading } from './PlacePhone';

// The phone's pieces on their own; ActivityDetail.phone.test.tsx shows them
// laid out together.

afterEach(() => {
  vi.restoreAllMocks();
});

/** The facts line under the heading, each fact by its text. */
function facts(): string[] {
  const line = screen.getByText('Hike').closest('p')!;
  return [...line.children].map((fact) => fact.textContent ?? '');
}

describe('PhoneHeading', () => {
  it('leaves out the facts a place hasn’t got, with no dot for them', () => {
    render(<PhoneHeading activity={{ ...muirWoods, costTier: undefined }} park={undefined} />);
    // No rating and no cost: kind, duration and distance alone.
    expect(facts()).toHaveLength(3);
    expect(facts()[0]).toBe('Hike');
    expect(facts()[1]).toBe('·Half Day');
  });

  it('colours a free place’s cost green, and no other', () => {
    const { unmount } = render(
      <PhoneHeading activity={{ ...muirWoods, costTier: 'free' }} park={undefined} />,
    );
    expect(screen.getByText('Free')).toHaveClass('text-[#1b6b3a]');
    unmount();
    render(<PhoneHeading activity={{ ...muirWoods, costTier: '$$' }} park={undefined} />);
    expect(screen.getByText('$$')).not.toHaveClass('text-[#1b6b3a]');
  });
});

describe('PhoneActions', () => {
  it('draws each action’s icon', () => {
    render(<PhoneActions activity={muirWoods} onTrip={() => {}} />);
    getIcon('directions', screen.getByRole('link', { name: 'Directions' }));
    getIcon('add', screen.getByRole('button', { name: 'Trip' }));
  });
});

describe('ClampedText', () => {
  /** A paragraph overflows its three lines by `over`px once it holds more than 20 characters. */
  function measure(over: number) {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.textContent ?? '').length > 20 ? 100 + over : 100;
    });
  }

  it('offers More only past a pixel’s rounding', () => {
    measure(1);
    const { unmount } = render(<ClampedText text="A description long enough to cut" />);
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
    unmount();
    measure(2);
    render(<ClampedText text="A description long enough to cut" />);
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('measures again for new text', () => {
    measure(50);
    const { rerender } = render(<ClampedText text="Short" />);
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
    rerender(<ClampedText text="A description long enough to cut" />);
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('measures again once closed', async () => {
    measure(50);
    render(<ClampedText text="A description long enough to cut" />);
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(screen.getByRole('button', { name: 'Less' }));
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });
});

describe('ParkPlaces', () => {
  it('marks each place with its kind’s symbol, at the row’s size', () => {
    const places: Activity[] = [muirWoods];
    render(<ParkPlaces heading="Hikes & stops here" activities={places} onSelect={() => {}} />);
    const symbol = getIcon('directions_walk', screen.getByRole('region'));
    expect(symbol.style.fontSize).toBe('16px');
    // Its side bearing pulled in, so it lines up with the text under it.
    expect(symbol.style.marginLeft).toBe(glyphBleed('directions_walk'));
  });
});

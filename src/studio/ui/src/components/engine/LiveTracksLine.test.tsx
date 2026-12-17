// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../primitives/Tooltip';
import { LiveTracksLine } from './LiveTracksStatus';
import type { LiveTracks } from './useLiveTracks';

vi.mock('../../hooks/useToasts', () => ({ useToasts: () => ({ notify: vi.fn() }) }));

afterEach(cleanup);

const live = (over: Partial<LiveTracks> = {}) =>
  ({
    reason: '',
    message: '',
    readAt: Date.now(),
    busy: false,
    refreshing: false,
    following: false,
    stale: false,
    error: '',
    source: 'live',
    recheck: vi.fn(),
    ...over,
  }) as unknown as LiveTracks;

// The status line and the read-again icon are one row wherever the tracks are shown without the Engine panel's header (#3415).
describe('LiveTracksLine', () => {
  it('draws the status and the read-again icon in one row', () => {
    render(
      <TooltipProvider>
        <LiveTracksLine live={live()} />
      </TooltipProvider>,
    );
    expect(screen.getByRole('status').textContent).toMatch(/REAPER’s tracks now/);
    expect(screen.getByRole('button', { name: 'Read the tracks from REAPER again' })).toBeTruthy();
  });

  it('says a failed read after a good one is old', () => {
    render(
      <TooltipProvider>
        <LiveTracksLine live={live({ stale: true, error: 'REAPER did not answer' })} />
      </TooltipProvider>,
    );
    expect(screen.getByRole('status').textContent).toMatch(/Can’t tell whether these are REAPER’s tracks now/);
  });

  // #4303: a read after a failed one is in flight, not another failure; the line says so in the same slot and keeps the tracks.
  it('says it is refreshing, not that REAPER did not answer, while a pressed read runs after a failed one', () => {
    render(
      <TooltipProvider>
        <LiveTracksLine live={live({ stale: true, busy: true, refreshing: true, error: 'REAPER did not answer' })} />
      </TooltipProvider>,
    );
    const text = screen.getByRole('status').textContent ?? '';
    expect(text).toMatch(/Refreshing the tracks/);
    expect(text).not.toMatch(/did not answer/);
  });

  // The failure's toast stands until it is dismissed or the read is pressed; the timer's own re-read must not turn the line against it.
  it('keeps saying REAPER did not answer while the timer re-reads after a failure, so the line and the toast agree', () => {
    render(
      <TooltipProvider>
        <LiveTracksLine live={live({ stale: true, busy: true, refreshing: false, error: 'REAPER did not answer' })} />
      </TooltipProvider>,
    );
    expect(screen.getByRole('status').textContent).toMatch(/Can’t tell whether these are REAPER’s tracks now/);
  });

  // #4303: the tracks of the last run stand in until a read answers; the line says how old they are and that they are being checked.
  it('draws a copy of the last run as "Last read <age> · refreshing" until it is proved current', () => {
    const { rerender } = render(
      <TooltipProvider>
        <LiveTracksLine live={live({ readAt: null, copy: { at: Date.now() - 125_000, confirmedAt: null } })} />
      </TooltipProvider>,
    );
    expect(screen.getByText('Last read 2 min ago · refreshing')).toBeTruthy();
    expect(screen.getByRole('status').textContent).not.toMatch(/not been read/);
    rerender(
      <TooltipProvider>
        <LiveTracksLine live={live({ readAt: null, copy: { at: Date.now() - 125_000, confirmedAt: Date.now() - 3_000 } })} />
      </TooltipProvider>,
    );
    // A stamp check that proved the copy current made it no newer: the age is still the last real read's, not the check's.
    expect(screen.getByText('Unchanged since the last read 2 min ago')).toBeTruthy();
    expect(screen.queryByText(/REAPER now/)).toBeNull();
  });

  it('says a copy whose refresh failed was last read then and could not be refreshed, in one line, not "not read yet"', () => {
    render(
      <TooltipProvider>
        <LiveTracksLine live={live({ readAt: null, error: 'REAPER went away', copy: { at: Date.now() - 125_000, confirmedAt: null } })} />
      </TooltipProvider>,
    );
    expect(screen.getByText('Last read 2 min ago · not refreshed')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/could not be refreshed: REAPER went away/);
    expect(screen.queryByText('Tracks not read yet')).toBeNull();
  });

  it('a copy read in the future (the clock was set back) reads as just read, not as a negative age', () => {
    render(
      <TooltipProvider>
        <LiveTracksLine live={live({ readAt: null, copy: { at: Date.now() + 3_600_000, confirmedAt: null } })} />
      </TooltipProvider>,
    );
    expect(screen.getByText(/^Last read \d+ s ago · refreshing$/)).toBeTruthy();
  });
});

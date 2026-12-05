// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StatTile } from './StatTile';

afterEach(cleanup);

describe('StatTile', () => {
  it('renders the label and value', () => {
    render(<StatTile label="Text present" value="84%" />);
    expect(screen.getByText('Text present')).toBeTruthy();
    expect(screen.getByText('84%')).toBeTruthy();
  });

  it('renders the hint when given, and omits it otherwise', () => {
    const { rerender } = render(<StatTile label="Paragraphs" value="9 of 12" hint="fully read" />);
    expect(screen.getByText('fully read')).toBeTruthy();
    rerender(<StatTile label="Paragraphs" value="9 of 12" />);
    expect(screen.queryByText('fully read')).toBeNull();
  });

  it('renders the unit next to the value, and omits it otherwise', () => {
    const { rerender, container } = render(<StatTile label="Pace" value="118" unit="/min" />);
    expect(screen.getByText('/min')).toBeTruthy();
    rerender(<StatTile label="Pace" value="118" />);
    expect(container.textContent).not.toContain('/min');
  });

  // The mock's `.kpi` (app.css:106-108, 427): the Production KPI value is 30 px, its unit 16 px and its sub line 13 px.
  it('draws the kpi size at 30 px with a 16 px unit and a 13 px hint, and the default smaller', () => {
    const { unmount } = render(<StatTile label="Recording" value="4:37" unit="left" hint="of 9:26 est." size="kpi" />);
    expect(screen.getByText('4:37').parentElement?.className).toContain('text-[1.875rem]');
    expect(screen.getByText('left').className).toContain('text-base');
    expect(screen.getByText('of 9:26 est.').className).toContain('text-[0.8125rem]');
    unmount();
    render(<StatTile label="Recording" value="4:37" />);
    expect(screen.getByText('4:37').parentElement?.className).toContain('text-[1.375rem]');
  });

  it('defaults to neutral tone: the value carries no tone colour', () => {
    render(<StatTile label="Paragraphs" value="9 of 12" />);
    expect(screen.getByText('9 of 12').style.color).toBe('');
  });

  it.each([
    ['success', 'var(--ok-text)'],
    ['warning', 'var(--warn-text)'],
    ['danger', 'var(--danger-text)'],
    ['info', 'var(--info-text)'],
  ] as const)('tints the value %s with its tone colour', (tone, color) => {
    render(<StatTile label="Delivery check" value="7 of 12" tone={tone} />);
    expect(screen.getByText('7 of 12').style.color).toBe(color);
  });

  it('draws no meter without a progress value', () => {
    render(<StatTile label="Text present" value="84%" />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('draws a progress bar named after the label when given a progress value', () => {
    render(<StatTile label="Finished audio" value="6.2 of 9 h" progress={0.42} />);
    const bar = screen.getByRole('progressbar', { name: 'Finished audio' });
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
  });

  it('draws the progress bar thin and ok-toned (mock B01), not the full-width default', () => {
    const { container } = render(<StatTile label="Finished audio" value="6.2 of 9 h" progress={0.42} />);
    const track = container.querySelector('.progressbar') as HTMLElement;
    expect(track.className).toContain('h-2');
    expect((track.firstElementChild as HTMLElement).className).toContain('bg-[var(--ok)]');
  });

  it('sizes the value at the measured Plex Mono 22 px, weight 500 (mock B01)', () => {
    render(<StatTile label="Text present" value="84%" />);
    const value = screen.getByText('84%').parentElement as HTMLElement;
    expect(value.className).toContain('text-[1.375rem]');
    expect(value.className).toContain('font-medium');
  });

  it('keeps a value on one line unless the caller lets it wrap', () => {
    render(<StatTile label="A" value="Dec 31, 2027" />);
    expect(screen.getByText('Dec 31, 2027').className).toContain('whitespace-nowrap');
    cleanup();
    render(<StatTile label="A" value="Dec 31, 2027" wrapValue />);
    expect(screen.getByText('Dec 31, 2027').className).not.toContain('whitespace-nowrap');
  });

  // #3380: an icon label is clipped to its tile, so the whole label is its title.
  it('gives a clipped icon label its whole text as a title', () => {
    render(<StatTile label="Narration voice samples used" value="4" icon="problem" />);
    expect(screen.getByText('Narration voice samples used').getAttribute('title')).toBe('Narration voice samples used');
  });
});

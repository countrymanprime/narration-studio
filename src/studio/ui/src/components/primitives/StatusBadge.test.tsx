// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Badge, Dot, StatusBadge, badgeClass, type StatusTone } from './StatusBadge';

afterEach(cleanup);

// Every tone the badge offers, each with its own fill/text pair. Colour resolution (light,
// dark and booth) is the atlas's job (StatusBadge.stories.tsx) and paletteContrast.test.ts's; this test only pins which
// token each tone reaches for, so a future edit that silently drops a tone or repoints one fails here first.
const TONE_TOKENS: Record<StatusTone, { fill: string; text: string; line: string }> = {
  neutral: { fill: 'var(--surface-2)', text: 'var(--text-muted)', line: 'var(--border)' },
  info: { fill: 'var(--info-soft)', text: 'var(--info-text)', line: 'var(--info)' },
  progress: { fill: 'var(--accent-soft)', text: 'var(--accent-strong)', line: 'var(--accent)' },
  accent: { fill: 'var(--accent-soft)', text: 'var(--accent-strong)', line: 'var(--accent)' },
  success: { fill: 'var(--ok-soft)', text: 'var(--ok-text)', line: 'var(--ok)' },
  warning: { fill: 'var(--warn-soft)', text: 'var(--warn-text)', line: 'var(--warn)' },
  danger: { fill: 'var(--danger-soft)', text: 'var(--danger-text)', line: 'var(--danger)' },
  org: { fill: 'var(--org-soft)', text: 'var(--org-text)', line: 'var(--org)' },
};

describe('StatusBadge', () => {
  describe.each(Object.entries(TONE_TOKENS))('tone=%s', (tone, { fill, text, line }) => {
    it("draws the chip in its tone's fill and text tokens", () => {
      render(<StatusBadge tone={tone as StatusTone} label="On track" />);
      const chip = screen.getByText('On track');
      expect(chip.style.background).toBe(fill);
      expect(chip.style.color).toBe(text);
    });

    it("draws the outline look hollow, in the tone's line and text", () => {
      render(<StatusBadge tone={tone as StatusTone} label="Changed" look="outline" />);
      const chip = screen.getByText('Changed');
      // `background: transparent` reads back as `none` in jsdom 31; the colour it sets is what the outline look means.
      expect(chip.style.backgroundColor).toBe('transparent');
      expect(chip.style.backgroundImage).not.toMatch(/gradient|url/);
      expect(chip.style.borderColor).toBe(line);
      expect(chip.style.color).toBe(text);
    });

    it("draws the dashed look as the soft fill with a dashed border in the tone's line", () => {
      render(<StatusBadge tone={tone as StatusTone} label="Suggested" look="dashed" />);
      const chip = screen.getByText('Suggested');
      expect(chip.style.background).toBe(fill);
      expect(chip.style.borderStyle).toBe('dashed');
      expect(chip.style.borderColor).toBe(line);
    });

    it("draws the dot in the tone's text token, named for a screen reader, with no visible text", () => {
      render(<StatusBadge tone={tone as StatusTone} label="On track" variant="dot" />);
      const dot = screen.getByRole('img', { name: 'On track' });
      expect(dot.style.background).toBe(text);
      expect(dot.textContent).toBe('');
    });
  });

  // XSE2-7: a neutral pill on a --surface-2 card was only its padding, its label a stray caption set in from the text under it.
  it('keeps a --border rim on the neutral soft pill, and no rim on a tinted one', () => {
    render(<StatusBadge tone="neutral" label="Not running" />);
    expect(screen.getByText('Not running').style.borderColor).toBe('var(--border)');
    render(<StatusBadge tone="success" label="Linked" />);
    expect(screen.getByText('Linked').style.borderColor).toBe('transparent');
  });

  it('defaults to the chip variant', () => {
    render(<StatusBadge tone="neutral" label="Not started" />);
    expect(screen.getByText('Not started')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('renders an optional icon as decorative, alongside the label', () => {
    render(<StatusBadge tone="danger" label="REC · P&R" icon={<svg data-testid="badge-icon" />} />);
    const chip = screen.getByText('REC · P&R', { exact: false });
    const icon = screen.getByTestId('badge-icon');
    expect(icon.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(chip).toBeTruthy();
  });

  it('the dot variant ignores an icon: no room for one in a dense list', () => {
    render(<StatusBadge tone="success" label="Pickup" icon={<svg data-testid="badge-icon" />} variant="dot" />);
    expect(screen.queryByTestId('badge-icon')).toBeNull();
  });

  // docs/design/design-system.md: the three shapes the benchmark mocks draw. jsdom has no layout, so the sizes are pinned by class here and
  // measured by the atlas (StatusBadge.stories.tsx's MeasuredShapes).
  it("is a 22 px, fully rounded pill in the label's own case by default", () => {
    render(<StatusBadge tone="danger" label="Pickup" />);
    const chip = screen.getByText('Pickup');
    expect(chip.className).toContain('min-h-[1.375rem]');
    expect(chip.className).toContain('rounded-full');
    expect(chip.className).not.toContain('uppercase');
  });

  it('draws the tag shape at 16 px, on the tag radius, in capitals', () => {
    render(<StatusBadge tone="danger" label="Misread" shape="tag" />);
    const tag = screen.getByText('Misread');
    expect(tag.className).toContain('min-h-4');
    expect(tag.className).toContain('rounded-[var(--radius-tag)]');
    expect(tag.className).toContain('uppercase');
  });

  // The research mock's `.cell` (app.css:121): a 24 px block, Plex Mono 500 at 12 px, on a 4 px radius, its label centred.
  it("draws the board cell at 24 px, centred, on a 4 px radius, in Plex Mono at 12 px and the label's own case", () => {
    render(<StatusBadge tone="danger" label="3 open" shape="cell" />);
    const cell = screen.getByText('3 open');
    expect(cell.className).toContain('h-6');
    expect(cell.className).toContain('min-w-[3.25rem]');
    expect(cell.className).toContain('justify-center');
    expect(cell.className).toContain('rounded-[0.25rem]');
    expect(cell.className).toContain('text-xs');
    expect(cell.className).toContain('font-medium');
    expect(cell.className).toContain('IBM_Plex_Mono');
    expect(cell.className).not.toContain('Barlow');
    // A label longer than the cell is clipped inside it, never drawn over the next column.
    expect(cell.className).toContain('overflow-hidden');
    expect(cell.className).not.toContain('uppercase');
  });

  it('keeps Barlow Condensed on every other shape', () => {
    for (const shape of ['pill', 'tag', 'booth'] as const) expect(badgeClass(shape)).toContain('Barlow_Condensed');
  });

  it('draws the booth tag at 26 px', () => {
    expect(badgeClass('booth')).toContain('min-h-[1.625rem]');
  });

  it('is a button when it opens something, and says so by role', async () => {
    const open = vi.fn();
    render(<StatusBadge tone="accent" label="2 chapters have a suggestion" onClick={open} />);
    await userEvent.click(screen.getByRole('button', { name: '2 chapters have a suggestion' }));
    expect(open).toHaveBeenCalledOnce();
  });

  it('is not a button without an onClick', () => {
    render(<StatusBadge tone="neutral" label="Muted" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Badge', () => {
  it("draws a caller's own colours (an entity kind) in THE badge's shape", () => {
    render(<Badge label="Place" colors={{ fill: 'var(--place-soft)', text: 'var(--place-text)', line: 'var(--place)' }} />);
    const badge = screen.getByText('Place');
    expect(badge.style.background).toBe('var(--place-soft)');
    expect(badge.className).toBe(badgeClass('pill'));
  });
});

describe('StatusBadge as an icon', () => {
  it('is an image named by its words, in its tone, with the words in a tooltip', async () => {
    const user = userEvent.setup();
    render(<StatusBadge tone="danger" variant="icon" label="Track missing" icon={<svg data-testid="glyph" />} />);
    const mark = screen.getByRole('img', { name: 'Track missing' });
    expect(mark.style.color).toBe('var(--danger-text)');
    expect(mark.getAttribute('tabindex')).toBe('0');
    expect(screen.getByTestId('glyph')).toBeTruthy();
    expect(screen.queryByText('Track missing')).toBeNull();
    await user.hover(mark);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Track missing');
  });
});

describe('Dot', () => {
  it('is decoration without a label', () => {
    const { container } = render(<Dot color="var(--character)" />);
    const dot = container.firstElementChild as HTMLElement;
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    expect(dot.style.background).toBe('var(--character)');
  });

  it('is a named mark with a label', () => {
    render(<Dot color="var(--ok)" label="Linked" />);
    expect(screen.getByRole('img', { name: 'Linked' })).toBeTruthy();
  });
});

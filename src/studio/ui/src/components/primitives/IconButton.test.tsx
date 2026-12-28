// @vitest-environment jsdom
import { KeymapContext } from '../../input/commandKey';
import { keymapFromBindings } from '../../input/keymap';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { TooltipTarget } from './Tooltip';

afterEach(cleanup);

describe('IconButton held off with a reason', () => {
  it('says the reason to assistive technology and lets the screen answer a press with it', () => {
    const onClick = vi.fn();
    const onGatedPress = vi.fn();
    render(<IconButton label="Play" disabledReason="Reading tracks…" onGatedPress={onGatedPress} onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Play' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-description')).toBe('Reading tracks…');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(onGatedPress).toHaveBeenCalledTimes(1);
  });

  it('has no description when it is on, and a pending press is no refusal', () => {
    const onGatedPress = vi.fn();
    const { rerender } = render(<IconButton label="Play" disabledReason="" onGatedPress={onGatedPress} />);
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-description')).toBeNull();
    rerender(<IconButton label="Play" pending onGatedPress={onGatedPress} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onGatedPress).not.toHaveBeenCalled();
  });
});

describe('IconButton', () => {
  it('is a button named by its label, and never submits a form by accident', () => {
    render(
      <form onSubmit={(event) => event.preventDefault()}>
        <IconButton label="Edit this entry">i</IconButton>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Edit this entry' });
    expect(button.getAttribute('type')).toBe('button');
  });

  it('draws the accent tint while pressed or expanded, and not otherwise', () => {
    render(
      <>
        <IconButton label="On" aria-pressed={true} />
        <IconButton label="Open" aria-expanded={true} />
        <IconButton label="Off" aria-pressed={false} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'On' }).className).toContain('aria-pressed:bg-[var(--accent-soft)]');
    expect(screen.getByRole('button', { name: 'Open' }).className).toContain('aria-expanded:bg-[var(--accent-soft)]');
    expect(screen.getByRole('button', { name: 'Off' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('reports a click and ignores one when disabled', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <IconButton label="Remove" onClick={onClick}>
        x
      </IconButton>,
    );
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <IconButton label="Remove" onClick={onClick} disabled>
        x
      </IconButton>,
    );
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('forwards the ref and standard attributes so a library part can render as it', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <IconButton label="Close" ref={ref} aria-expanded="false" data-probe="yes">
        x
      </IconButton>,
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Close' }));
    expect(ref.current?.getAttribute('aria-expanded')).toBe('false');
    expect(ref.current?.getAttribute('data-probe')).toBe('yes');
  });

  it('keeps the disabled reason reachable through a hint wrapper', () => {
    render(
      <TooltipTarget text="No manuscript source is available">
        <IconButton label="Jump to manuscript" disabled>
          x
        </IconButton>
      </TooltipTarget>,
    );
    // The wrapper becomes the tab stop and carries the reason, because a disabled button takes no focus.
    expect(screen.getByRole('group', { name: 'No manuscript source is available' })).toBeTruthy();
  });

  it('a disabledReason keeps the button itself focusable and hoverable, unlike disabled (D6, WCAG 1.4.13)', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <TooltipTarget text="No pronunciation exists for this name yet.">
        <IconButton label="Play preview" disabledReason="No pronunciation exists for this name yet." onClick={onClick}>
          x
        </IconButton>
      </TooltipTarget>,
    );
    const button = screen.getByRole('button', { name: 'Play preview' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
    // The tooltip is on the button itself, not a wrapper - there is no separate reachable group.
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('gives each variant its own look, exclusively', () => {
    render(
      <>
        <IconButton label="a">x</IconButton>
        <IconButton label="b" variant="primary">
          x
        </IconButton>
        <IconButton label="c" variant="danger">
          x
        </IconButton>
      </>,
    );
    expect(screen.getByRole('button', { name: 'a' }).className).toContain('text-[var(--text-muted)]');
    expect(screen.getByRole('button', { name: 'a' }).className).not.toContain('bg-[var(--accent)]');
    expect(screen.getByRole('button', { name: 'b' }).className).toContain('bg-[var(--accent)]');
    expect(screen.getByRole('button', { name: 'c' }).className).toContain('text-[var(--danger-text)]');
  });

  it('icon-button-from-an-action: derives its name, icon and hint from the catalogue', async () => {
    const user = userEvent.setup();
    render(<IconButton action="markDone" />);
    const button = screen.getByRole('button', { name: 'Mark done' });
    expect(button.querySelector('svg')?.getAttribute('data-icon')).toBe('circle-check');
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveProperty('textContent', 'Mark done');
  });

  it('a hint says more than the label in its tooltip and leaves the name short', async () => {
    render(<IconButton action="confirmTrack" label="Use this track for Chapter 4" hint="links “Ch 4” (a single track)" />);
    const button = screen.getByRole('button', { name: 'Use this track for Chapter 4' });
    await userEvent.hover(button);
    expect((await screen.findByRole('tooltip')).textContent).toBe('links “Ch 4” (a single track)');
  });

  it('puts the shortcut in the hint and in aria-keyshortcuts, not in the name', async () => {
    const user = userEvent.setup();
    render(<IconButton action="undo" />);
    const button = screen.getByRole('button', { name: 'Undo' });
    expect(button.getAttribute('aria-keyshortcuts')).toBe('Control+Z');
    await user.tab();
    expect((await screen.findByRole('tooltip')).textContent).toBe('Undo (Ctrl+Z)');
  });

  it.each([
    ['given another key', ['Alt+KeyU'], 'Undo (Alt+U)', 'Alt+U'],
    ['with its key taken away', [], 'Undo', null],
  ])('names the key its command has now, %s', async (_case, keys, hint, aria) => {
    const user = userEvent.setup();
    const keymap = keymapFromBindings({ 'undo.last': keys });
    render(
      <KeymapContext.Provider value={keymap}>
        <IconButton action="undo" />
      </KeymapContext.Provider>,
    );
    const button = screen.getByRole('button', { name: 'Undo' });
    expect(button.getAttribute('aria-keyshortcuts')).toBe(aria);
    await user.tab();
    expect((await screen.findByRole('tooltip')).textContent).toBe(hint);
  });

  it('a label still works and wins when both are given; children win the icon', async () => {
    const user = userEvent.setup();
    render(
      <IconButton action="markDone" label="Keep take 2">
        <span data-probe="kid" />
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Keep take 2' });
    expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull();
    expect(button.querySelector('[data-probe="kid"]')).not.toBeNull();
    await user.tab();
    expect((await screen.findByRole('tooltip')).textContent).toBe('Keep take 2');
  });

  it('a label-only button draws no hint of its own', () => {
    render(<IconButton label="Edit">x</IconButton>);
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit' }).closest('span')).toBeNull();
  });

  it('an action button keeps the press, the ref and the disabled behaviour', async () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    const user = userEvent.setup();
    const { rerender } = render(<IconButton action="delete" variant="danger" onClick={onClick} ref={ref} />);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Delete' }));
    rerender(<IconButton action="delete" disabledReason="Nothing to delete" onClick={onClick} />);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('lane is 44 px wide and stretches to its row, with a larger icon, for the end of a lane it pages', () => {
    render(<IconButton action="scrollWaveBack" size="lane" />);
    const cls = screen.getByRole('button', { name: 'Scroll the waveform back' }).className;
    expect(cls).toContain('w-11');
    expect(cls).toContain('self-stretch');
    expect(cls).toContain('text-lg');
    expect(cls).not.toMatch(/(^|\s)size-/);
  });
  it('holds its size in a flex row instead of shrinking to its icon', () => {
    render(<IconButton label="Close">x</IconButton>);
    expect(screen.getByRole('button', { name: 'Close' }).className).toContain('[:where(&)]:flex-none');
  });

  it("draws the record disc in the record colour on the outlined look, the mock's .ibtn.rec (SBX-24)", () => {
    render(<IconButton action="record" />);
    const icon = screen.getByRole('button', { name: 'Record my own clip' }).querySelector('svg');
    expect(icon?.parentElement?.className).toContain('text-[var(--rec-text)]');
  });

  it("leaves the record disc in the variant's colour on a filled button", () => {
    render(<IconButton action="record" variant="primary" />);
    const icon = screen.getByRole('button', { name: 'Record my own clip' }).querySelector('svg');
    expect(icon?.parentElement?.className).not.toContain('--rec-text');
  });

  it("leaves an untinted action in the variant's colour", () => {
    render(<IconButton action="play" />);
    const icon = screen.getByRole('button', { name: 'Play' }).querySelector('svg');
    expect(icon?.parentElement?.className).not.toContain('--rec-text');
  });
});

describe('a held key (#4124)', () => {
  it('a repeated Enter or Space keydown is prevented (the press counts once), the first one is not, and the caller still hears both', () => {
    const onKey = vi.fn();
    render(<IconButton label="Play" onKeyDown={onKey} />);
    const button = screen.getByRole('button');
    for (const key of ['Enter', ' ']) {
      expect(fireEvent.keyDown(button, { key, repeat: false })).toBe(true);
      expect(fireEvent.keyDown(button, { key, repeat: true })).toBe(false);
    }
    expect(fireEvent.keyDown(button, { key: 'ArrowRight', repeat: true })).toBe(true);
    expect(onKey).toHaveBeenCalledTimes(5);
  });
});

describe('repeats (#4124)', () => {
  it('a button that steps, zooms or scrolls takes every repeat of a held Enter or Space', () => {
    const onKey = vi.fn();
    render(<IconButton label="Zoom in" repeats onKeyDown={onKey} />);
    const button = screen.getByRole('button');
    for (const key of ['Enter', ' ']) expect(fireEvent.keyDown(button, { key, repeat: true })).toBe(true);
    expect(onKey).toHaveBeenCalledTimes(2);
  });
});

// #3925: a caller that passes `disabled` with `pending` took the pointer off the button all the same.
describe('a button both pending and disabled', () => {
  it('stays enabled for the pointer and focus, and still presses nothing', () => {
    const onClick = vi.fn();
    render(
      <>
        <IconButton label="Retry" pending disabled onClick={onClick} />
        <Button pending disabled onClick={onClick}>
          Save
        </Button>
      </>,
    );
    for (const button of screen.getAllByRole<HTMLButtonElement>('button')) {
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(button);
    }
    expect(onClick).not.toHaveBeenCalled();
  });
});

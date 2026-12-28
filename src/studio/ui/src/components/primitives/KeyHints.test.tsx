// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { KeyHints, PageFooterProvider } from './KeyHints';

afterEach(cleanup);

const hints = [
  { keys: ['↑', '↓'], label: 'Notes' },
  { keys: ['Ctrl', 'Z'], label: 'Undo', id: 'undo' },
  { keys: ['Space'], label: 'Play' },
];

describe('KeyHints, a hint that is off', () => {
  it('strikes only its words, keeps the caps whole, and says why to a pointer and a screen reader', () => {
    render(
      <KeyHints
        hints={[
          { keys: ['Num', '-'], label: 'Voice', id: 'v', off: true, offReason: 'A cold read needs no voice' },
          { keys: ['R'], label: 'Roll', id: 'r' },
        ]}
      />,
    );
    const off = document.getElementById('v') as HTMLElement;
    expect(off.getAttribute('data-off')).toBe('');
    expect(off.getAttribute('title')).toBe('A cold read needs no voice');
    expect(within(off).getByText('Voice').className).toContain('line-through');
    expect(off.querySelector('kbd')?.className ?? '').not.toContain('line-through');
    expect(off.textContent).toContain('(A cold read needs no voice)');
    const on = document.getElementById('r') as HTMLElement;
    expect(on.hasAttribute('data-off')).toBe(false);
    expect(on.getAttribute('title')).toBeNull();
    expect(within(on).getByText('Roll').className).not.toContain('line-through');
  });
});

describe('KeyHints', () => {
  it('footer-is-a-note-region', () => {
    render(<KeyHints hints={hints} />);
    const foot = screen.getByRole('note', { name: 'Keyboard shortcuts' });
    expect(within(foot).getByText('Notes')).toBeTruthy();
    expect(foot.querySelectorAll('kbd')).toHaveLength(5);
    expect(foot.querySelector('kbd[data-key="ArrowUp"]')).not.toBeNull();
    expect(within(foot).getByText('Ctrl').tagName).toBe('KBD');
    expect(foot.querySelector('#undo')?.textContent).toContain('Undo');
    // each hint reads chord, then label
    const hint = foot.querySelector('#undo')!;
    expect(hint.lastChild?.textContent).toBe('Undo');
    expect(hint.firstElementChild?.querySelectorAll('kbd')).toHaveLength(2);
  });

  it('footer-has-its-own-tone-and-line', () => {
    render(<KeyHints hints={hints} />);
    const cls = screen.getByRole('note').className;
    expect(cls).toContain('border-t');
    expect(cls).toMatch(/bg-\[color-mix\(in_srgb,var\(--text\)_5%,var\(--bg\)\)\]/);
    // Left-aligned: a wrapped second line starts under the first, not as a centred orphan.
    expect(cls).toContain('justify-start');
    expect(cls).not.toContain('justify-center');
  });

  it('renders extra children after the hints', () => {
    render(
      <KeyHints hints={hints}>
        <span>extra</span>
      </KeyHints>,
    );
    expect(screen.getByText('extra')).toBeTruthy();
  });

  // XED-25: a toast covered the right end of the shell's key-hint footer.
  it('in the shell footer, is not drawn below 860 px, a touch width (R3PF-17); drawn where it stands, it stays', () => {
    render(<KeyHints hints={[{ keys: ['Space'], label: 'Play' }]} />);
    expect(screen.getByRole('note').className).not.toContain('max-[860px]:hidden');
    cleanup();
    const footer = document.createElement('footer');
    document.body.append(footer);
    render(
      <PageFooterProvider value={footer}>
        <KeyHints hints={[{ keys: ['Space'], label: 'Play' }]} />
      </PageFooterProvider>,
    );
    expect(footer.querySelector('[role="note"]')?.className).toContain('max-[860px]:hidden');
    cleanup();
    footer.remove();
  });

  it("in the shell's page footer, makes the toasts keep clear of it; drawn where it stands, leaves that to its own footer", () => {
    document.documentElement.style.removeProperty('--toast-clear');
    render(<KeyHints hints={[{ keys: ['Space'], label: 'Play' }]} />);
    expect(document.documentElement.style.getPropertyValue('--toast-clear')).toBe('');
    cleanup();
    const footer = document.createElement('footer');
    document.body.append(footer);
    const view = render(
      <PageFooterProvider value={footer}>
        <KeyHints hints={[{ keys: ['Space'], label: 'Play' }]} />
      </PageFooterProvider>,
    );
    expect(document.documentElement.style.getPropertyValue('--toast-clear')).not.toBe('');
    view.unmount();
    expect(document.documentElement.style.getPropertyValue('--toast-clear')).toBe('');
    footer.remove();
  });
});

describe('KeyHints, a hint with other ways and a pinned hint', () => {
  it('draws the other ways to the action behind "or", and a pinned hint is drawn first so it keeps the first row', () => {
    render(
      <KeyHints
        hints={[
          { keys: ['Space'], also: [['Enter'], ['Num Enter']], label: 'Record / stop', id: 'rec' },
          { keys: ['Esc'], label: 'Exit', id: 'exit', pin: true },
        ]}
      />,
    );
    const rec = document.getElementById('rec') as HTMLElement;
    expect(within(rec).getAllByRole('img', { name: 'Enter' }).length).toBeGreaterThan(0);
    expect(within(rec).getAllByRole('img', { name: 'Num Enter' }).length).toBeGreaterThan(0);
    expect(within(rec).getAllByText('or')).toHaveLength(2);
    // Listed first in the document too, so a screen reader and the screen agree.
    expect(rec.compareDocumentPosition(document.getElementById('exit') as HTMLElement) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});

describe('KeyHints, a control that has the keyboard (#4833)', () => {
  it('stands the held entry in the hint’s place, drops a null one, and goes back when the keyboard leaves', () => {
    render(
      <>
        <KeyHints
          hints={[
            { keys: ['←', '→'], label: 'Word', id: 'w', held: { 'range-edge': { keys: ['←', '→'], label: 'Edge' } } },
            { keys: ['↑', '↓'], label: 'Notes', id: 'n', held: { 'range-edge': null } },
            { keys: [], label: 'Unbound', id: 'u', held: { 'range-edge': { keys: ['E'], label: 'Stands' } } },
          ]}
        />
        <div tabIndex={0} data-key-strip="range-edge" data-testid="handle" />
      </>,
    );
    const strip = () => screen.getByRole('note').textContent;
    expect(strip()).toContain('Word');
    expect(strip()).not.toContain('Unbound');
    act(() => screen.getByTestId('handle').focus());
    expect(strip()).toContain('Edge');
    expect(strip()).toContain('Stands');
    expect(strip()).not.toContain('Notes');
    act(() => screen.getByTestId('handle').blur());
    expect(strip()).toContain('Word');
    expect(strip()).toContain('Notes');
    expect(strip()).not.toContain('Stands');
  });
});

// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { KEY_GLYPHS, KeyAlternatives, KeyCap, KeyChord, canonicalKey, glyphOf, keyName } from './KeyCap';

afterEach(cleanup);

const caps = (container: HTMLElement) => [...container.querySelectorAll('kbd')];

describe('KeyCap', () => {
  it('arrows-enter-esc-tab-backspace-are-glyphs-with-names', () => {
    const { container } = render(<KeyChord keys={['↑', '↓', '←', '→', 'Enter', 'Tab', 'Backspace']} />);
    const all = caps(container);
    expect(all).toHaveLength(7);
    for (const cap of all) {
      expect(cap.querySelector('svg')).not.toBeNull();
      const name = cap.querySelector('.sr-only')?.textContent;
      expect(name).toBeTruthy();
      expect(cap.getAttribute('title')).toBe(name);
    }
    expect(all.map((cap) => cap.querySelector('.sr-only')?.textContent)).toEqual([
      'Up arrow',
      'Down arrow',
      'Left arrow',
      'Right arrow',
      'Enter',
      'Tab',
      'Backspace',
    ]);
  });

  it('esc-is-a-text-cap: Esc reads "Esc" in every strip and question, not an x', () => {
    const { container } = render(<KeyChord keys={['Esc']} />);
    const [cap] = caps(container);
    expect(cap.textContent).toBe('Esc');
    expect(cap.querySelector('svg')).toBeNull();
  });

  it('space-and-right-click-are-drawn', () => {
    const { container } = render(<KeyChord keys={['Space', 'Right-click']} />);
    const [space, click] = caps(container);
    expect(space.getAttribute('data-key')).toBe('Space');
    expect(space.querySelector('svg')).not.toBeNull();
    expect(space.querySelector('.sr-only')?.textContent).toBe('Space');
    expect(click.getAttribute('data-key')).toBe('RightClick');
    expect(click.querySelector('svg path[fill="currentColor"]')).not.toBeNull();
    expect(click.querySelector('.sr-only')?.textContent).toBe('Right-click');
  });

  it('other-keys-stay-text', () => {
    const keys = ['R', 'Ctrl', 'Shift', 'Alt', 'F11', 'Page Up'];
    const { container } = render(<KeyChord keys={keys} />);
    expect(caps(container).map((cap) => cap.textContent)).toEqual(keys);
    for (const cap of caps(container)) expect(cap.querySelector('svg')).toBeNull();
  });

  it('other-spellings-resolve', () => {
    expect(canonicalKey('↑')).toBe('ArrowUp');
    expect(canonicalKey('Up')).toBe('ArrowUp');
    expect(canonicalKey('Esc')).toBe(canonicalKey('Escape'));
    expect(glyphOf('Return')).toBe(KEY_GLYPHS.Enter);
    expect(glyphOf('↵')).toBe(KEY_GLYPHS.Enter);
    expect(glyphOf('Right-click')).toBe(KEY_GLYPHS.RightClick);
    expect(keyName('→')).toBe('Right arrow');
    expect(keyName('Q')).toBe('Q');
  });

  it('draws the 18 px cap by default and the 23 px cap for size md', () => {
    const { container } = render(
      <>
        <KeyCap k="Enter" />
        <KeyCap k="Enter" size="md" />
      </>,
    );
    const [small, medium] = caps(container);
    expect(small.className).toContain('h-[1.125rem]');
    expect(medium.className).toContain('h-[1.4375rem]');
  });

  // The one spacing of an "or" (designer review of f1578a213, B2): the "or" carries its own margin on both sides and the chord span adds no gap of its own, so a row that holds the alternatives
  // decides nothing about it (the strip, a key line and the sheet are measured alike in `key-alternatives-gap.spec.ts`).
  it('KeyAlternatives gives each "or" one margin on both sides and no gap beside it', () => {
    const { container } = render(<KeyAlternatives chords={[['Space'], ['Enter'], ['Num Enter']]} leadingOr />);
    const ors = [...container.querySelectorAll('span')].filter((el) => el.children.length === 0 && el.textContent === 'or');
    expect(ors).toHaveLength(3);
    for (const or of ors) {
      expect(or.className).toContain('mx-1.5');
      expect(or.parentElement?.className).not.toMatch(/\bgap-/);
    }
  });

  it('KeyAlternatives draws each chord as one named image that never breaks inside itself, behind "or", at the size asked', () => {
    const { container } = render(<KeyAlternatives chords={[['Space'], ['Num Enter']]} size="md" />);
    const chords = Array.from(container.querySelectorAll('[role="img"][aria-label]')).filter((node) =>
      node.parentElement?.className.includes('whitespace-nowrap'),
    );
    expect(chords.map((node) => node.getAttribute('aria-label'))).toEqual(['Space', 'Num Enter']);
    expect(container.textContent).toContain('or');
    expect(container.querySelector('kbd')?.className).toContain('h-[1.4375rem]');
    expect(container.querySelector('[aria-hidden]')?.textContent ?? '').not.toBe('or');
  });
});

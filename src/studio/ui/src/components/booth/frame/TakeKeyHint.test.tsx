// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { gesture } from '../../../input/gestures';
import { defaultKeymap } from '../../../input/keymap';
import { takeKeyChords } from '../../../input/hints';
import { RecordControl } from '../record/RecordControl';
import { TakeKeyHint } from './TakeKeyHint';

afterEach(cleanup);

const control = { recording: false, disabled: false, reason: '', toggle: async () => true };

describe('the take key a popup names (Text settings, Record options)', () => {
  it("draws the narrator's own take keys: Space, Enter and Num Enter by default", () => {
    const { container } = render(<TakeKeyHint />);
    expect(container.textContent).toContain('Still starts or stops the take');
    const names = [...container.querySelectorAll('[role="img"], kbd')].map((node) => node.getAttribute('aria-label') ?? node.textContent);
    expect(names.join(' ')).toMatch(/Space/);
    expect(names.join(' ')).toMatch(/Enter/);
    expect(names.join(' ')).toMatch(/Num Enter/);
  });

  it('follows a rebound key: F8 shows and Space does not', () => {
    const keymap = { ...defaultKeymap(), 'reading.toggle': [gesture('keyboard', 'F8', [])] };
    const { container } = render(<TakeKeyHint keymap={keymap} />);
    expect(container.textContent).toContain('F8');
    expect(container.textContent).not.toContain('Space');
    expect(container.querySelector('[aria-label*="Space"]')).toBeNull();
  });

  it('draws nothing when the take has no key', () => {
    const { container } = render(<TakeKeyHint keymap={{ ...defaultKeymap(), 'reading.toggle': [] }} />);
    expect(container.textContent).toBe('');
  });
});

describe("Record's tooltip names the same keys", () => {
  it('lists every default key, Num Enter included', async () => {
    render(<RecordControl control={control} takeKeys={takeKeyChords(defaultKeymap())} />);
    await userEvent.setup().hover(screen.getByRole('button', { name: 'Record' }));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Record (Space or Enter or Num Enter)');
  });

  it('says a rebound key as its cap, not as an ARIA spelling', async () => {
    const keymap = { ...defaultKeymap(), 'reading.toggle': [gesture('keyboard', 'F8', []), gesture('keyboard', 'NumpadAdd', ['Ctrl'])] };
    render(<RecordControl control={{ ...control, recording: true }} takeKeys={takeKeyChords(keymap)} />);
    await userEvent.setup().hover(screen.getByRole('button', { name: 'Stop' }));
    const tip = (await screen.findByRole('tooltip')).textContent ?? '';
    expect(tip.startsWith('Stop (F8 or Ctrl+')).toBe(true);
    expect(tip).not.toContain('Plus');
  });
});

describe("Record's cold-read tooltip names the narrator's keys too", () => {
  it('says the bound key, not a fixed Space', async () => {
    const keymap = { ...defaultKeymap(), 'reading.toggle': [gesture('keyboard', 'F8', [])] };
    render(<RecordControl control={control} cold={{ mode: true, on: false }} takeKeys={takeKeyChords(keymap)} />);
    await userEvent.setup().hover(screen.getByRole('button', { name: 'Cold read' }));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Start a cold read (F8). Nothing is recorded.');
  });
});

describe('a key bound twice is named once (B37)', () => {
  it('takeKeyChords drops the duplicate, so no line says "Space or Space"', () => {
    const keymap = {
      ...defaultKeymap(),
      'reading.toggle': [gesture('keyboard', 'Space', []), gesture('keyboard', 'Space', []), gesture('keyboard', 'Enter', [])],
    };
    expect(takeKeyChords(keymap)).toEqual([['Space'], ['Enter']]);
  });
});

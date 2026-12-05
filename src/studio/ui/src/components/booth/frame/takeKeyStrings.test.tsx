// @vitest-environment jsdom
// Class guard (#4209, B33): every Booth string that names a take key or a pick key is built from the narrator's keymap, so none names a key that is not bound. Three keymaps: the default,
// F8 only (Enter is no take key, so Enter picks) and Space plus a pedal.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { gesture } from '../../../input/gestures';
import { pickKeysOf, takeKeyChords } from '../../../input/hints';
import { defaultKeymap, type Keymap } from '../../../input/keymap';
import { stopRecordingSpec } from '../leave/stopRecordingSpec';
import { RecordControl } from '../record/RecordControl';
import { TakeKeyHint } from './TakeKeyHint';

afterEach(cleanup);

const withTake = (...gestures: ReturnType<typeof gesture>[]): Keymap => ({ ...defaultKeymap(), 'reading.toggle': gestures });

const KEYMAPS: { name: string; keymap: Keymap; named: string[]; unnamed: string[]; pick: string[]; spokenKeys: string }[] = [
  {
    name: 'default',
    keymap: defaultKeymap(),
    named: ['Space', 'Enter', 'Num Enter'],
    unnamed: ['F8'],
    pick: ['Shift', 'Enter'],
    spokenKeys: 'Space, Enter or Num Enter',
  },
  { name: 'F8 only', keymap: withTake(gesture('keyboard', 'F8')), named: ['F8'], unnamed: ['Space', 'Enter'], pick: ['Enter'], spokenKeys: 'F8' },
  {
    name: 'Space plus a pedal',
    keymap: withTake(gesture('keyboard', 'Space'), gesture('midi', 'note:60')),
    named: ['Space', 'note:60'],
    unnamed: ['F8', 'Enter'],
    pick: ['Enter'],
    spokenKeys: 'Space',
  },
];

describe.each(KEYMAPS)('under the $name keymap', ({ keymap, named, unnamed, pick, spokenKeys }) => {
  it('the popover line names the bound take keys and no other', () => {
    const { container } = render(<TakeKeyHint keymap={keymap} />);
    const text = [container.textContent, ...[...container.querySelectorAll('[aria-label]')].map((node) => node.getAttribute('aria-label'))].join(' ');
    for (const key of named) expect(text).toContain(key);
    for (const key of unnamed) expect(text).not.toContain(key);
  });

  it("Record's tooltip names the bound take keys and no other", async () => {
    render(<RecordControl control={{ recording: false, disabled: false, reason: '', toggle: async () => true }} takeKeys={takeKeyChords(keymap)} />);
    await userEvent.setup().hover(screen.getByRole('button', { name: 'Record' }));
    const tip = (await screen.findByRole('tooltip')).textContent ?? '';
    for (const key of named) expect(tip).toContain(key);
    for (const key of unnamed) expect(tip).not.toContain(key);
  });

  it('the pick lines say Shift+Enter only where Enter is a take key, and Enter where it picks', () => {
    expect(pickKeysOf(keymap)).toEqual(pick);
  });

  it("the question's spoken line names the bound keys, and a rebound key only generically", () => {
    const spoken = stopRecordingSpec(
      'REAPER',
      true,
      false,
      'Script',
      false,
      takeKeyChords(keymap).filter((chord) => !chord[0].startsWith('midi') && !chord[0].startsWith('note')),
    ).keyHint?.spoken;
    expect(spoken).toBeDefined();
    expect(spoken).toContain(spokenKeys);
    expect(spoken).not.toContain('F8 always');
  });
});

describe('Num Enter alone (B36)', () => {
  it('leaves a plain Enter to pick, so the pick lines name Enter', () => {
    expect(pickKeysOf(withTake(gesture('keyboard', 'NumpadEnter')))).toEqual(['Enter']);
  });
});

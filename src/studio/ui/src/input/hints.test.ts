import { describe, expect, it } from 'vitest';
import { COMMAND_CATALOG, findCommand } from './commands.catalog';
import { gesture, type Gesture } from './gestures';
import { COLD_READ_NO_VOICE_REASON, ariaKeyShortcuts, codeLabel, FOOTER_SPECS, footerHints, gestureAriaShortcut, gestureKeys, nonKeyHints } from './hints';
import { defaultKeymap } from './keymap';

describe('codeLabel', () => {
  it('strips the Key/Digit prefix a letter or number code carries', () => {
    expect(codeLabel('KeyR')).toBe('R');
    expect(codeLabel('Digit7')).toBe('7');
  });

  it('names an arrow, bracket, page and browser-navigation code', () => {
    expect(codeLabel('ArrowLeft')).toBe('←');
    expect(codeLabel('BracketRight')).toBe(']');
    expect(codeLabel('PageDown')).toBe('Page Down');
    expect(codeLabel('BrowserForward')).toBe('Browser Forward');
  });

  it('names the zoom keys a narrator reads on the cap', () => {
    expect(codeLabel('Equal')).toBe('=');
    expect(codeLabel('NumpadAdd')).toBe('Num +');
    expect(codeLabel('ContextMenu')).toBe('Menu');
    expect(codeLabel('Numpad0')).toBe('Num 0');
  });

  it('falls back to the raw code for one it does not know', () => {
    expect(codeLabel('F13')).toBe('F13');
  });
});

describe('gestureKeys', () => {
  it("puts a keyboard gesture's modifiers before its key", () => {
    expect(gestureKeys(gesture('keyboard', 'KeyS', ['Ctrl']))).toEqual(['Ctrl', 'S']);
  });

  it('falls back to the serialised gesture for a source with no key caps (MIDI, HID)', () => {
    expect(gestureKeys(gesture('midi', 'cc/1/64'))).toEqual(['midi:cc/1/64']);
  });
});

describe('footerHints', () => {
  const proofHint = (keys: ReturnType<typeof defaultKeymap>, id: string) => footerHints('proof', keys).find((hint) => hint.id === `hint-${id}`);

  it('keeps a place for Window and Edge when Chapter has no key, drawn only while a slider has the keyboard (#4833)', () => {
    const none = { ...defaultKeymap(), 'proof.chapter.next': [], 'proof.chapter.prev': [] };
    expect(proofHint(none, 'proof.chapter.prev')).toMatchObject({ keys: [], held: { window: { keys: ['←', '→'], label: 'Window' } } });
  });

  it('shows the Notes keys a slider does not take, and the one that is left (#4833, #4857)', () => {
    const base = defaultKeymap();
    expect(proofHint(base, 'proof.note.prev')?.held?.window).toEqual({ keys: ['K', 'J'], label: 'Notes' });
    const arrowsOnly = { ...base, 'proof.note.next': base['proof.note.next']!.slice(0, 1) };
    expect(proofHint(arrowsOnly, 'proof.note.prev')?.held?.window).toEqual({ keys: ['K'], label: 'Notes' });
    const neither = { ...arrowsOnly, 'proof.note.prev': base['proof.note.prev']!.slice(0, 1) };
    expect(proofHint(neither, 'proof.note.prev')?.held).toEqual({ window: null, 'window-edge': null });
  });

  const keymap = defaultKeymap(COMMAND_CATALOG, false);

  it('footer-specs-name-real-commands: every id in every spec is a catalogue row', () => {
    for (const [surface, spec] of Object.entries(FOOTER_SPECS)) {
      for (const id of spec.flatMap((hint) => [hint.id, ...(hint.with ?? [])])) expect(findCommand(id), `${surface} footer names "${id}"`).toBeDefined();
    }
  });

  it('footer-spec-is-the-mocks: the Booth footer follows the mock, from the keymap, with pickups off', () => {
    expect(footerHints('booth', keymap)).toEqual([
      { keys: ['Space'], also: [['Enter'], ['Num Enter']], label: 'Record / stop', id: 'hint-reading.toggle' },
      { keys: ['↑', '↓'], label: 'Phrase', id: 'hint-booth.phrase.prev' },
      { keys: ['←', '→'], label: 'Word', id: 'hint-booth.word.prev' },
      { keys: ['B'], label: 'Bookmark', id: 'hint-bookmark.here' },
      { keys: ['Alt', '[', ']'], label: 'Bookmarks', id: 'hint-bookmark.prev' },
      { keys: ['F11'], label: 'Full screen', id: 'hint-booth.fullscreen' },
      { keys: ['Shift', 'Enter'], label: 'Press the focused control', id: 'hint-booth.focused.press' },
      { keys: ['Shift', '/'], label: 'Shortcuts', id: 'hint-help.shortcuts' },
      { keys: ['Esc'], label: 'Exit to Script', id: 'hint-booth.exit', pin: true },
    ]);
  });

  it('roll-again-shows-only-during-a-take: R is Record before a take, so its hint is listed only while one runs', () => {
    const labels = (active: ReadonlySet<'take'>) => footerHints('booth', keymap, undefined, undefined, active).map((hint) => hint.label);
    expect(labels(new Set())).not.toContain('Roll again');
    expect(labels(new Set(['take' as const]))).toContain('Roll again');
  });

  it('the-footer-does-not-grow: the Booth footer lists no Ctrl+Alt+Space row, so it keeps the room it had (the key is in the shortcut sheet and Settings)', () => {
    expect(footerHints('booth', keymap).map((hint) => hint.id)).not.toContain('hint-booth.mode.switch');
  });

  it('the-voice-hints-are-struck-in-a-cold-read: with voice folders the voice hints are listed, off (with a reason) while the cold read condition holds, and not otherwise', () => {
    const folders = new Set(['voiceFolders' as const]);
    const cold = new Set(['voiceFolders' as const, 'coldRead' as const]);
    const voice = (active: ReadonlySet<'voiceFolders' | 'coldRead'>) =>
      footerHints('booth', keymap, undefined, undefined, active).filter((hint) => hint.id?.startsWith('hint-booth.voice'));
    expect(voice(folders).map((hint) => hint.label)).toEqual(['Narrator', 'Voice', 'Voices']);
    expect(voice(folders).every((hint) => !hint.off)).toBe(true);
    expect(voice(cold).map((hint) => hint.label)).toEqual(['Narrator', 'Voice', 'Voices']);
    expect(voice(cold).every((hint) => hint.off === true && hint.offReason === COLD_READ_NO_VOICE_REASON)).toBe(true);
    // The take key is labelled for what it does there (#4210); the other hints stay as they were, and a cold read with no voice folders adds nothing.
    expect(footerHints('booth', keymap, undefined, undefined, new Set(['coldRead' as const]))).toEqual(
      footerHints('booth', keymap).map((hint) => (hint.id === 'hint-reading.toggle' ? { ...hint, label: 'Cold read / stop' } : hint)),
    );
  });

  it('the-record-and-roll-hints-are-struck-for-a-take-the-DAW-started (#3666): Space and R cannot stop or roll it from here, and the tooltip says where', () => {
    const held = footerHints('booth', keymap, undefined, undefined, new Set(['take' as const, 'takeInDaw' as const]), 'REAPER');
    for (const id of ['hint-reading.toggle', 'hint-booth.roll']) {
      expect(held.find((hint) => hint.id === id)).toMatchObject({ off: true, offReason: 'This take was started in REAPER, so it stops and rolls there' });
    }
    // The DAW is named as the page words it, not typed here.
    expect(
      footerHints('booth', keymap, undefined, undefined, new Set(['takeInDaw' as const]), 'Audacity').find((hint) => hint.id === 'hint-reading.toggle'),
    ).toMatchObject({
      offReason: 'This take was started in Audacity, so it stops and rolls there',
    });
    expect(footerHints('booth', keymap).filter((hint) => hint.off)).toEqual([]);
  });

  it('the Narrator hint alone is struck when the Narrator track is marked as not a voice (#3581)', () => {
    const struck = footerHints('booth', keymap, undefined, undefined, new Set(['voiceFolders' as const, 'narratorOff' as const])).filter((hint) => hint.off);
    expect(struck).toMatchObject([{ id: 'hint-booth.voice.0', offReason: 'The Narrator track is turned off as not a voice' }]);
  });

  it('the voice hints are struck for a take REAPER started too, as their keys refuse it (#3666)', () => {
    const held = footerHints('booth', keymap, undefined, undefined, new Set(['voiceFolders' as const, 'takeInDaw' as const]), 'REAPER');
    const voice = held.filter((hint) => hint.id?.startsWith('hint-booth.voice'));
    expect(voice).toHaveLength(3);
    // Num . still opens the list during a followed take (only picking a voice is refused), so its hint is not struck through.
    for (const hint of voice.filter((each) => each.label !== 'Voices'))
      expect(hint).toMatchObject({ off: true, offReason: 'This take was started in REAPER, so the voice is changed there' });
    expect(voice.find((hint) => hint.label === 'Voices')?.off).toBeUndefined();
    // A cold read says its own reason, and wins when both hold: it is the first condition listed.
    const both = footerHints('booth', keymap, undefined, undefined, new Set(['voiceFolders' as const, 'takeInDaw' as const, 'coldRead' as const]));
    expect(both.find((hint) => hint.id === 'hint-booth.voice.0')).toMatchObject({ offReason: COLD_READ_NO_VOICE_REASON });
  });

  it('the-bookmark-keys-list-in-the-footer: B, and the previous and next keys as one chord that names a shared modifier once', () => {
    const hints = footerHints('booth', keymap);
    expect(hints.find((hint) => hint.label === 'Bookmark')?.keys).toEqual(['B']);
    expect(hints.find((hint) => hint.label === 'Bookmarks')?.keys).toEqual(['Alt', '[', ']']);
    const plain = { ...keymap, 'bookmark.prev': [gesture('keyboard', 'BracketLeft')], 'bookmark.next': [gesture('keyboard', 'BracketRight')] };
    expect(footerHints('booth', plain).find((hint) => hint.label === 'Bookmarks')?.keys).toEqual(['[', ']']);
  });

  it('the-pickup-hint-is-conditional: "Next pickup" shows only while a pickup session is active', () => {
    expect(footerHints('booth', keymap).map((hint) => hint.label)).not.toContain('Next pickup');
    const withPickups = footerHints('booth', keymap, undefined, undefined, new Set(['pickupSession' as const]));
    expect(withPickups.map((hint) => hint.label)).toContain('Next pickup');
    expect(withPickups.find((hint) => hint.label === 'Next pickup')?.keys).toEqual(['N']);
  });

  it('the-exit-hint-names-Pickups-in-a-pickup-session: Esc goes back there, not to the Script (#4455)', () => {
    const exit = footerHints('booth', keymap, undefined, undefined, new Set(['pickupSession' as const])).find((hint) => hint.id === 'hint-booth.exit');
    expect(exit?.label).toBe('Exit to Pickups');
  });

  it('non-key-hints-are-extra: an extra hint follows the hint it names and carries no command id', () => {
    const spec = [
      { id: 'booth.roll', label: 'Roll' },
      { id: 'booth.exit', label: 'Exit' },
    ];
    expect(footerHints('booth', keymap, spec, [{ after: 'booth.roll', keys: ['Right-click'], label: 'Mark start' }])).toEqual([
      { keys: ['R'], label: 'Roll', id: 'hint-booth.roll' },
      { keys: ['Right-click'], label: 'Mark start' },
      { keys: ['Esc'], label: 'Exit', id: 'hint-booth.exit' },
    ]);
  });

  it("remapped-keys-show-in-the-footer: the cap follows the narrator's keymap", () => {
    const remapped = { ...keymap, 'booth.roll': [gesture('keyboard', 'KeyG', ['Ctrl'])], 'booth.fullscreen': [gesture('keyboard', 'KeyF', ['Ctrl'])] };
    const hints = footerHints('booth', remapped, undefined, undefined, new Set(['take' as const]));
    expect(hints.find((hint) => hint.id === 'hint-booth.roll')?.keys).toEqual(['Ctrl', 'G']);
    expect(hints.find((hint) => hint.id === 'hint-booth.fullscreen')?.keys).toEqual(['Ctrl', 'F']);
  });

  it('unbound-command-drops-out-of-a-footer: a command with no gesture is omitted, not drawn empty', () => {
    const unbound = { ...keymap, 'reading.toggle': [], 'booth.phrase.next': [] };
    const labels = footerHints('booth', unbound).map((hint) => hint.label);
    expect(labels).not.toContain('Record / stop');
    expect(labels).toContain('Word');
    // One key of a pair taken away: the other is still listed under the same word (#4857).
    expect(footerHints('booth', unbound).find((hint) => hint.label === 'Phrase')?.keys).toEqual(
      footerHints('booth', keymap)
        .find((hint) => hint.label === 'Phrase')
        ?.keys.slice(0, -1),
    );
    const neither = { ...unbound, 'booth.phrase.prev': [] };
    expect(footerHints('booth', neither).map((hint) => hint.label)).not.toContain('Phrase');
  });

  it('a spec naming an id that is not in the catalogue is caught by the catalogue check', () => {
    const spec = [{ id: 'no.such.command', label: 'Nope' }];
    expect(spec.filter(({ id }) => !findCommand(id))).toHaveLength(1);
    expect(footerHints('booth', keymap, spec, [])).toEqual([]);
  });
});

describe('nonKeyHints', () => {
  it('every non-key hint follows a command the catalogue has', () => {
    for (const surface of Object.keys(FOOTER_SPECS) as (keyof typeof FOOTER_SPECS)[]) {
      for (const hint of nonKeyHints(surface)) expect(findCommand(hint.after), `${surface} hint "${hint.label}" follows "${hint.after}"`).toBeDefined();
    }
  });

  it('lists the Booth right-click and no hint for a surface with none', () => {
    expect(nonKeyHints('booth')).toEqual([]);
    expect(nonKeyHints('proof')).toEqual([]);
  });

  it('ariaKeyShortcuts names keys by their ARIA values: Control, Enter for the numpad, / and [, a letter by itself, and nothing for a pedal', () => {
    const key = (code: string, modifiers: string[] = []) => ({ source: 'keyboard', code, modifiers }) as unknown as Gesture;
    expect(ariaKeyShortcuts([key('Space'), key('Enter'), key('NumpadEnter')])).toBe('Space Enter');
    expect(ariaKeyShortcuts([key('KeyK', ['Ctrl']), key('Slash', ['Shift']), key('BracketLeft', ['Alt']), key('Digit5')])).toBe('Control+K Shift+/ Alt+[ 5');
    expect(ariaKeyShortcuts([{ source: 'midi', code: 'midi:note:60', modifiers: [] } as unknown as Gesture])).toBeUndefined();
    expect(ariaKeyShortcuts([key('Numpad5'), key('Quote'), key('Backquote'), key('NumpadAdd')])).toBe("5 ' ` Plus");
    expect(ariaKeyShortcuts([])).toBeUndefined();
  });
});

// TypeScript review of #4253: `aria-keyshortcuts` was built from the drawn caps, so a rebound Undo gave "Control+Page Up" (two shortcuts) or "Num +".
describe('gestureAriaShortcut', () => {
  it.each([
    [gesture('keyboard', 'KeyZ', ['Ctrl']), 'Control+Z'],
    [gesture('keyboard', 'PageUp', ['Ctrl']), 'Control+PageUp'],
    [gesture('keyboard', 'NumpadAdd', ['Ctrl', 'Shift']), 'Control+Shift+Plus'],
    [gesture('keyboard', 'Digit0', ['Meta']), 'Meta+0'],
    [gesture('keyboard', 'F6'), 'F6'],
    [gesture('midi', 'note-60'), ''],
  ])('%o is %s', (g, expected) => {
    expect(gestureAriaShortcut(g)).toBe(expected);
  });

  it('no default of the catalog gives a value with a space or a cap name', () => {
    for (const row of COMMAND_CATALOG)
      for (const def of row.defaults) {
        if (def.source !== 'keyboard') continue;
        const value = gestureAriaShortcut(
          gesture(
            'keyboard',
            def.code,
            def.modifiers.map((m) => (m === 'Mod' ? 'Ctrl' : m)),
          ),
        );
        expect(value, row.id).not.toMatch(/\s|Num |Page Up|Page Down/);
      }
  });
});

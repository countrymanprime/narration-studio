// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHAPTER_OPEN_ANYWAY, CHAPTER_STOP_LABEL, SWITCH_PROJECT, TAKE_KEY_LINE, stopRecordingSpec } from './stopRecordingSpec';

// #3555 / #3550: the words of the question a narrator reads when leaving the Booth during a take.
describe('stopRecordingSpec', () => {
  it('says the take is saved when it stops a take that records', () => {
    expect(stopRecordingSpec('REAPER', true, false, 'Script').body).toBe('REAPER is recording. Leaving the Booth for Script stops it and saves the take.');
    expect(stopRecordingSpec('REAPER', true).body).toBe('REAPER is recording. Leaving the Booth stops it and saves the take.');
  });

  it("claims no save when the end is not known: the quiet DAW's question only says it tries", () => {
    expect(stopRecordingSpec('REAPER', true, false, 'Script', true).body).toBe('REAPER may still be recording. Leaving tries to stop the take.');
  });

  it('names no page when the move does not know its page (Back, Forward)', () => {
    expect(stopRecordingSpec('REAPER', true, false, undefined).title).toBe('Stop recording?');
    expect(stopRecordingSpec('REAPER', true, false, undefined, true).title).toBe('Leave the Booth?');
  });

  it('a take REAPER started: leaving says to stop it in REAPER; another chapter is not leaving the Booth (A1)', () => {
    expect(stopRecordingSpec('REAPER', false, false, 'Script')).toMatchObject({ title: 'Leave the Booth?', confirmLabel: 'Leave', cancelLabel: 'Stay' });
    const chapter = stopRecordingSpec('REAPER', false, false, 'Booth');
    expect(chapter).toMatchObject({ title: 'Open another chapter?', confirmLabel: 'Open', cancelLabel: 'Stay' });
    expect(chapter.body).toBe(
      'REAPER is recording and keeps recording after you open another chapter. The app did not start this take, so it will not stop it; stop it in REAPER.',
    );
  });

  it('a take REAPER started whose end is not confirmed is not said to be recording (QA A3)', () => {
    expect(stopRecordingSpec('REAPER', false, false, 'Script', true).body).toBe(
      'REAPER may still be recording, and keeps recording after you leave if it is. The app did not start this take, so it will not stop it; stop it in REAPER.',
    );
  });

  it('a chapter question opens a chapter: its stop says so, and staying hands focus back to the picker', () => {
    for (const unconfirmed of [false, true]) {
      const spec = stopRecordingSpec('REAPER', true, false, 'Booth', unconfirmed);
      expect(spec.confirmLabel).toBe(CHAPTER_STOP_LABEL);
      expect(CHAPTER_STOP_LABEL).toBe('Stop and open');
      expect(CHAPTER_OPEN_ANYWAY).toBe('Open anyway');
      const picker = document.createElement('button');
      picker.setAttribute('data-chapter-picker', '');
      document.body.append(picker);
      expect(spec.returnFocus?.()).toBe(picker);
      picker.remove();
    }
  });

  it('a chapter question asked while a take is only starting says it opens, in its title too', () => {
    expect(stopRecordingSpec('REAPER', true, true, 'Booth').title).toBe('Open while a take is starting?');
    expect(stopRecordingSpec('REAPER', true, true, 'Script').title).toBe('Leave while a take is starting?');
  });

  it('with no picker on the page the focus to hand back is null, not an error: the dialog then falls to <main>', () => {
    document.querySelectorAll('[data-chapter-picker]').forEach((el) => el.remove());
    expect(() => stopRecordingSpec('REAPER', true, false, 'Booth').returnFocus?.()).not.toThrow();
    expect(stopRecordingSpec('REAPER', true, false, 'Booth').returnFocus?.()).toBeNull();
  });

  it('every other exit keeps Stop and leave and has no focus to hand back', () => {
    for (const unconfirmed of [false, true]) {
      const spec = stopRecordingSpec('REAPER', true, false, 'Script', unconfirmed);
      expect(spec.confirmLabel).toBe('Stop and leave');
      expect(spec.returnFocus).toBeUndefined();
    }
  });

  // Class guard (#4175): the take key answers a question by stopping the take, so only the question about a take the app runs and can stop may say so. Every other variant keeps
  // Enter and its safe button (a question whose confirm leaves with the DAW still recording must never be answered by a pedal).
  it("the running take's question names the take keys in a key hint, and no other branch does", () => {
    const keys = [['Space'], ['Enter']];
    expect(stopRecordingSpec('REAPER', true, false, 'Script', false, keys).keyHint).toEqual({
      keys: ['Space'],
      also: [['Enter']],
      action: 'Stops the take and stays, unless a button has focus: then Enter and Space press it.',
      spoken: 'The take keys are Space or Enter. They stop the take and stay in the Booth, unless a button has focus: then Enter and Space press it.',
    });
    expect(stopRecordingSpec('REAPER', true, false, 'Script').keyHint).toBeUndefined();
    expect(stopRecordingSpec('REAPER', false, false, 'Script', false, keys).keyHint).toBeUndefined();
    expect(stopRecordingSpec('REAPER', true, true, 'Script', false, keys).keyHint).toBeUndefined();
    expect(stopRecordingSpec('REAPER', true, false, 'Script', true, keys).keyHint).toBeUndefined();
  });

  it("every branch but the running take's has no stopsTake (the refusal question sets it false, the host reads it as a truth value)", () => {
    expect(stopRecordingSpec('REAPER', false, false, 'Script').stopsTake).toBeUndefined();
    expect(stopRecordingSpec('REAPER', false, false, 'Booth', true).stopsTake).toBeUndefined();
    expect(stopRecordingSpec('REAPER', true, true, 'Script').stopsTake).toBeUndefined();
    expect(stopRecordingSpec('REAPER', true, false, 'Script', true).stopsTake).toBeUndefined();
    expect(stopRecordingSpec('REAPER', true, false, 'Script').stopsTake).toBe(true);
  });

  it('only the running take\'s "Stop recording?" has stopsTake, whichever way the exit goes', () => {
    const variants: Array<[string, ReturnType<typeof stopRecordingSpec>]> = [];
    for (const destination of [undefined, 'Script', 'Booth']) {
      for (const startedByApp of [true, false]) {
        for (const startPending of [false, true]) {
          for (const endUnconfirmed of [false, true]) {
            variants.push([
              `${destination} app=${startedByApp} pending=${startPending} unconfirmed=${endUnconfirmed}`,
              stopRecordingSpec('REAPER', startedByApp, startPending, destination, endUnconfirmed),
            ]);
          }
        }
      }
    }
    const stopping = variants.filter(([, spec]) => spec.stopsTake);
    for (const [name, spec] of variants) {
      if (spec.stopsTake) expect(spec.title, name).toBe('Stop recording?');
      else expect(spec.safeDefault, name).toBe(true);
    }
    expect(stopping.length).toBeGreaterThan(0);
    expect(stopping.every(([name]) => name.includes('app=true pending=false unconfirmed=false'))).toBe(true);
  });

  // The line is built from the keys the narrator has bound: only the bound ones of Enter, Num Enter and Space are said to press a focused button, and "always stops" is said only of a bound
  // chord, a rebound key or a pedal. Four keymaps: the default, F8 only, Space plus a pedal, and Alt+R (a chord).
  it.each([
    {
      name: 'the default keys',
      keys: [['Space'], ['Enter'], ['Num Enter']],
      action: TAKE_KEY_LINE,
      spoken:
        'The take keys are Space, Enter or Num Enter. They stop the take and stay in the Booth, unless a button has focus: then Enter, Num Enter and Space press it.',
    },
    {
      name: 'F8 only',
      keys: [['F8']],
      action: 'Stops the take and stays. A rebound key, a chord you bound or a MIDI or HID pedal always stops.',
      spoken: 'The take key is F8. It stops the take and stays in the Booth. A rebound key, a chord you bound or a MIDI or HID pedal always stops.',
    },
    {
      name: 'Space plus a pedal',
      keys: [['Space'], ['midi:note:60']],
      action:
        'Stops the take and stays, unless a button has focus: then Space presses it. A rebound key, a chord you bound or a MIDI or HID pedal always stops.',
      spoken:
        'The take keys are Space or a MIDI or HID pedal. They stop the take and stay in the Booth, unless a button has focus: then Space presses it. A rebound key, a chord you bound or a MIDI or HID pedal always stops.',
    },
    {
      name: 'Alt+R, a chord',
      keys: [['Alt', 'R']],
      action: 'Stops the take and stays. A rebound key, a chord you bound or a MIDI or HID pedal always stops.',
      spoken: 'The take key is Alt + R. It stops the take and stays in the Booth. A rebound key, a chord you bound or a MIDI or HID pedal always stops.',
    },
  ])('the keys line under $name says only what is true of them', ({ keys, action, spoken }) => {
    const hint = stopRecordingSpec('REAPER', true, false, 'Script', false, keys).keyHint!;
    expect(hint.action).toBe(action);
    expect(hint.spoken).toBe(spoken);
    // No chord that is not bound is said to stop, and no key that is not bound is said to press a button.
    expect(hint.action).not.toMatch(/Ctrl, Alt or Shift/);
    if (!keys.some((chord) => chord.join() === 'Enter')) expect(hint.action).not.toMatch(/Enter,|Enter and|then Enter/);
  });

  it('the guide quotes the keys line exactly as the question draws it', () => {
    const guide = readFileSync(join(process.cwd(), '../../../docs/guides/using-the-app/booth.md'), 'utf8');
    expect(guide).toContain(`"${TAKE_KEY_LINE}"`);
  });
});

// #4099: "Switch project" is not leaving the Booth for a page, and the question says what the narrator asked for.
describe('stopRecordingSpec for a switch of project', () => {
  it('says switching project stops the take', () => {
    expect(stopRecordingSpec('REAPER', true, false, SWITCH_PROJECT).body).toBe('REAPER is recording. Switching project stops it and saves the take.');
    expect(stopRecordingSpec('REAPER', true, true, SWITCH_PROJECT).body).toBe('REAPER is starting a take. Switching project stops it once it has started.');
    expect(stopRecordingSpec('REAPER', true, false, SWITCH_PROJECT, true)).toMatchObject({
      title: 'Switch project?',
      body: 'REAPER may still be recording. Switching project tries to stop the take.',
    });
  });
});

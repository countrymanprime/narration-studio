import { describe, expect, it } from 'vitest';
import { readsDone } from './useListeningMic';

const none = { graceOver: false, settingsLoaded: false, devicesLoading: false, dawRecords: false, answered: false, appRecords: false, recorderRead: false };

// A start is refused while the microphone's reads are out (a chapter just opened), and the refusal ends by itself (R4-1).
describe('readsDone: when a start stops being refused for a microphone that is not read yet', () => {
  it('waits for the saved choice first', () => {
    expect(readsDone(none)).toBe(false);
    expect(readsDone({ ...none, settingsLoaded: true })).toBe(true);
  });

  it("also waits for the speech listener's devices, and a devices read that never answers is given up with the grace", () => {
    expect(readsDone({ ...none, settingsLoaded: true, devicesLoading: true })).toBe(false);
    expect(readsDone({ ...none, settingsLoaded: true, devicesLoading: true, graceOver: true })).toBe(true);
  });

  it("with a DAW, also waits for the DAW's input (an answer or a failure)", () => {
    expect(readsDone({ ...none, settingsLoaded: true, dawRecords: true })).toBe(false);
    expect(readsDone({ ...none, settingsLoaded: true, dawRecords: true, answered: true })).toBe(true);
  });

  it("with the built-in recorder, also waits for the recorder's state and list", () => {
    expect(readsDone({ ...none, settingsLoaded: true, appRecords: true })).toBe(false);
    expect(readsDone({ ...none, settingsLoaded: true, appRecords: true, recorderRead: true })).toBe(true);
  });

  it('past the grace every read that has not answered counts as read, whichever it is: the refusal can never be stuck', () => {
    expect(readsDone({ ...none, graceOver: true })).toBe(true);
    expect(readsDone({ ...none, graceOver: true, devicesLoading: true, dawRecords: true, appRecords: true })).toBe(true);
  });
});

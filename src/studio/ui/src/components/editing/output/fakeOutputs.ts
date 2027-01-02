import { vi } from 'vitest';

/** Stands in for this computer's outputs in a test: `answer` is what the next reads find. Undo with `vi.unstubAllGlobals()`. */
export function fakeOutputs(labels: string[] | 'never' | 'refused' = []) {
  const state = { answer: labels };
  const media = Object.assign(new EventTarget(), {
    enumerateDevices: vi.fn(async () => {
      if (state.answer === 'never') return new Promise<never>(() => {});
      if (state.answer === 'refused') throw new Error('NotAllowedError');
      return state.answer.map((label) => ({ kind: 'audiooutput', deviceId: label, label }));
    }),
  });
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: media });
  (HTMLMediaElement.prototype as unknown as { setSinkId: unknown }).setSinkId = () => Promise.resolve();
  return { state, media };
}

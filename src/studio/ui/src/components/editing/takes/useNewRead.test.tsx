// @vitest-environment jsdom
// Use the new read… (#5114): the question, the move as one history entry, and the way back.
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import { createJournal } from '../../../studio/journal/createJournal';
import { retakePassage } from './takeFixtures';
import { newReadQuestion, useNewRead } from './useNewRead';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const plan = { result: { ok: true, changed: false, message: '', undoSteps: 0 }, paragraph: 12, lastParagraph: 12, stopsAt: '', shift: 1.4 };

describe('the question before a retake takes the old read’s place', () => {
  it('names the paragraphs, how far later audio moves and where a short retake stops', () => {
    expect(newReadQuestion(plan)).toEqual({
      title: 'Use the new read of ¶ 12?',
      body: 'It goes in place of the old read, and later audio moves 1.4 s later. The old read goes to the muted Cuts track and can be put back.',
    });
    const short = newReadQuestion({ ...plan, lastParagraph: 14, shift: -2, stopsAt: 'rabbit-hole' });
    expect(short.title).toBe('Use the new read of ¶ 12 to 14?');
    expect(short.body).toContain('later audio moves 2.0 s earlier. The new read stops at ‘rabbit-hole’, so it replaces only the words up to there.');
    expect(newReadQuestion({ ...plan, shift: 0 }).body).toContain('later audio stays where it is');
  });
});

function mount(answer: boolean) {
  const api = createMockApi();
  const use = vi.spyOn(api, 'dawUseRetake');
  vi.spyOn(overlay, 'confirm').mockResolvedValue(answer);
  const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => {});
  const changed = vi.fn();
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
  const hook = renderHook(() => useNewRead(journal, changed), { wrapper: ({ children }) => <ApiProvider api={api}>{children}</ApiProvider> });
  const passage = retakePassage();
  const press = () => act(() => hook.result.current(passage, passage.takes[1]!));
  const twice = () => act(() => Promise.all([1, 2].map(() => hook.result.current(passage, passage.takes[1]!))).then(() => {}));
  return { press, twice, use, toastUndo, changed, passage };
}

describe('Use the new read…', () => {
  it('moves the retake only once the narrator says so, then offers Undo', async () => {
    const no = mount(false);
    await no.press();
    expect(no.use).not.toHaveBeenCalled();
    cleanup();
    const yes = mount(true);
    await yes.press();
    expect(yes.use).toHaveBeenCalledWith(retakePassage().chapterId, 'f1');
    expect(yes.changed).toHaveBeenCalled();
    expect(yes.toastUndo.mock.calls[0]![0]).toBe('Used the new read. The old read is on the Cuts track.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks once however often it is pressed, and leaves the keyboard on the line, not the page', async () => {
    const chip = document.body.appendChild(document.createElement('div'));
    chip.innerHTML = '<div role="textbox" tabindex="0" aria-label="Script with what was heard"></div>';
    const yes = mount(true);
    await yes.twice();
    expect(overlay.confirm).toHaveBeenCalledTimes(1);
    expect(yes.use).toHaveBeenCalledTimes(1);
    // A line with one take in its place is left with nothing to set side by side: the script takes the keyboard.
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Script with what was heard');
    chip.remove();
  });
});

// @vitest-environment jsdom
// Use the new read… (#5114): the question, the move as one history entry, and the way back.
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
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

function mount(answer: boolean, api = createMockApi(), last: 'this' | 'other' = 'this') {
  const use = vi.spyOn(api, 'dawUseRetake');
  vi.spyOn(overlay, 'confirm').mockResolvedValue(answer);
  const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => {});
  const changed = vi.fn();
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => last });
  const hook = renderHook(() => useNewRead(journal, changed), { wrapper: ({ children }) => <ApiProvider api={api}>{children}</ApiProvider> });
  const passage = retakePassage();
  const press = () => act(() => hook.result.current(passage, passage.takes[1]!));
  const twice = () => act(() => Promise.all([1, 2].map(() => hook.result.current(passage, passage.takes[1]!))).then(() => {}));
  const undo = () => act(() => toastUndo.mock.calls.at(-1)![1]() as Promise<unknown>);
  return { press, twice, undo, use, toastUndo, changed, passage, api, journal };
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

describe('a retake that cannot be used', () => {
  it('says the host’s refusal of the plan and asks nothing', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'retakePlan').mockResolvedValue({ ...plan, result: { ...plan.result, ok: false, refused: 'Several voices.' } });
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const m = mount(true, api);
    await m.press();
    expect(toast).toHaveBeenCalledWith('Several voices.', { tone: 'error' });
    expect(overlay.confirm).not.toHaveBeenCalled();
  });

  it('says a move the DAW refused, and offers no Undo', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'dawUseRetake').mockResolvedValue({
      result: { ok: false, changed: false, message: 'Recording.', undoSteps: 0, refused: 'Recording.' },
      findingId: 'f1',
    });
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const m = mount(true, api);
    await m.press();
    expect(toast).toHaveBeenCalledWith('Recording.', { tone: 'error' });
    expect(m.toastUndo).not.toHaveBeenCalled();
  });
});

describe('Undo of a new read', () => {
  it('takes the move back in the DAW, then opens the note again', async () => {
    const m = mount(true);
    const forget = vi.spyOn(m.api, 'retakeForget');
    await m.press();
    await m.undo();
    expect(forget).toHaveBeenCalledWith(retakePassage().chapterId, 'f1');
  });

  it('opens no note while the DAW has not taken the move back', async () => {
    const m = mount(true, createMockApi(), 'other');
    const forget = vi.spyOn(m.api, 'retakeForget');
    await m.press();
    await m.undo();
    expect(forget).not.toHaveBeenCalled();
  });

  it('asks the DAW once, however often the note then fails to open', async () => {
    const m = mount(true);
    const forget = vi.spyOn(m.api, 'retakeForget').mockRejectedValueOnce(new Error('locked'));
    await m.press();
    const changes = m.changed.mock.calls.length;
    await m.undo();
    await m.undo();
    expect(forget).toHaveBeenCalledTimes(2);
    expect(m.changed.mock.calls.length).toBe(changes + 1);
  });
});

describe('the keyboard around a new read', () => {
  const page = () => {
    const host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = '<div role="textbox" tabindex="0" aria-label="Script with what was heard"></div><button>Elsewhere</button>';
    return { elsewhere: host.querySelector('button')!, remove: () => host.remove() };
  };

  it('stays where a narrator who went on put it while the DAW worked', async () => {
    const here = page();
    const api = createMockApi();
    const use = api.dawUseRetake.bind(api);
    vi.spyOn(api, 'dawUseRetake').mockImplementation(async (...args) => {
      fireEvent.pointerDown(here.elsewhere);
      here.elsewhere.focus();
      return use(...args);
    });
    await mount(true, api).press();
    expect(document.activeElement).toBe(here.elsewhere);
    here.remove();
  });

  it('is not taken by an Undo from a narrator who is somewhere', async () => {
    const here = page();
    const m = mount(true);
    await m.press();
    here.elsewhere.focus();
    await m.undo();
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(document.activeElement).toBe(here.elsewhere);
    here.remove();
  });

  it('goes to the line when the closing question gave it back to the button that then leaves', async () => {
    const here = page();
    const button = document.body.appendChild(document.createElement('button'));
    button.setAttribute('data-tuse', 'after:f1');
    const api = createMockApi();
    const use = api.dawUseRetake.bind(api);
    vi.spyOn(api, 'dawUseRetake').mockImplementation(async (...args) => {
      // No press of the narrator's: the dialog handing the focus back.
      button.focus();
      return use(...args);
    });
    await mount(true, api).press();
    button.remove();
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Script with what was heard');
    here.remove();
  });
});

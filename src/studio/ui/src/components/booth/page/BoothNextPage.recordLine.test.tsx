// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoothPunch } from '../../../api/contracts/voiceTracks';
import { createOverlayService } from '../../../overlay/overlayService';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { ANSWER_FRESH_MS, LOOKUP_MS, LOOKUP_SETTLE_MS } from '../roll/useRoll';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

// #5061 (second part of #5045): beside Record, before the press, a few words say where the take will go when it will not simply go on.

afterEach(() => {
  cleanup();
  forgetAppTake();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const FOUND: BoothPunch = { outcome: 'found', start: 12, end: 15 };
const AFTER = 'New take, after the last audio';

type Options = { setup?: 'reaper' | 'builtin' | 'reaper-off'; recorded?: boolean; punch?: () => Promise<BoothPunch> };

async function booth({ setup = 'reaper', recorded = true, punch = async () => FOUND }: Options = {}) {
  const boothPunchTarget = vi.fn(punch);
  const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
  const api = pageApi({ passageMapRecordRun: async () => [], teleprompterStop: async () => {}, boothPunchTarget, boothVoiceSet } as never);
  const chapters = api.manuscriptChapters.bind(api);
  api.manuscriptChapters = async () => {
    const list = await chapters();
    return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: recorded ? 60 : 0, recordedThrough: undefined })) };
  };
  const daw = dawFor(setup);
  const recordStart = vi.spyOn(daw, 'recordStart');
  const overlay = createOverlayService();
  const journal = newJournal();
  render(
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
  const tick = (ms = 0) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
  const press = async (key: string, code = key) => {
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key, code }));
    await tick();
  };
  const line = () => document.getElementById('brec-place')?.textContent ?? null;
  const record = () => screen.getByRole('button', { name: /^Record$/ });
  const said = () => overlay.getSnapshot().toasts.map((item) => item.text);
  const inFront = () =>
    overlay
      .getSnapshot()
      .toasts.filter((item) => item.answer)
      .map((item) => item.text);
  const click = async (word: number) => {
    skipStartGuard();
    await act(async () => void fireEvent.click(document.querySelector(`[data-booth-text] [data-paragraph]:not([data-heading]) [data-word="${word}"]`)!));
    await tick(LOOKUP_SETTLE_MS + 50);
  };
  return { boothPunchTarget, boothVoiceSet, recordStart, journal, click, press, tick, line, record, said, inFront };
}

describe('the line beside Record (#5061)', () => {
  it('says nothing while Record simply goes on', async () => {
    const page = await booth();
    await page.tick(LOOKUP_SETTLE_MS + 50);
    expect(page.line()).toBeNull();
    expect(page.boothPunchTarget).not.toHaveBeenCalled();
  });

  it('says which paragraph is recorded over, as part of Record’s description, and the press uses that answer', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const page = await booth();
    await page.press('ArrowDown');
    await waitFor(() => expect(page.line()).toBe('Records over ¶ 1'));
    expect(page.record().getAttribute('aria-describedby')).toBe('brec-place');
    await page.press(' ', 'Space');
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 12));
    expect(page.boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.said()).toEqual([]);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.line()).toBeNull();
  });

  it('asks once however many moves come before it has settled', async () => {
    const page = await booth();
    for (let i = 0; i < 4; i++) await page.press('ArrowRight');
    await waitFor(() => expect(page.line()).not.toBeNull());
    expect(page.boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the place cannot be told', { outcome: 'refused', reason: 'no_alignment' } as const],
    ['nothing was recorded there', { outcome: 'never_recorded' } as const],
  ])('says the take goes after the audio where %s, and the press does that with no word more', async (_name, answer) => {
    const page = await booth({ punch: async () => answer });
    await page.press('ArrowDown');
    await waitFor(() => expect(page.line()).toBe(AFTER));
    await page.press(' ', 'Space');
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 'end'));
    expect(page.said()).toEqual([]);
  });

  it('gives a lookup one second, and a press then does what the line says', async () => {
    const page = await booth({ punch: () => new Promise(() => {}) });
    await page.press('ArrowDown');
    await page.tick(LOOKUP_SETTLE_MS + 50);
    expect(page.line()).toBeNull();
    await waitFor(() => expect(page.line()).toBe(AFTER), { timeout: LOOKUP_MS * 2 });
    await page.press(' ', 'Space');
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 'end'));
    expect(page.said()).toEqual([]);
  });

  it('a press before the answer is in waits one second, then records after the audio and says so', async () => {
    const page = await booth({ punch: () => new Promise(() => {}) });
    await page.press('ArrowDown');
    await page.press(' ', 'Space');
    expect(page.recordStart).not.toHaveBeenCalled();
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 'end'), { timeout: LOOKUP_MS * 2 });
    expect(page.said()).toEqual(['Recording a new take of ¶ 1, after the last audio.']);
    // It stands in front of what the last take left, "Take saved" and its Undo included.
    expect(page.inFront()).toEqual(page.said());
  });

  // #5078: REAPER set to trim, or a track on fixed lanes, would not keep the old audio, so the press records after it and the line says so.
  it('says New take where the DAW would not keep the old audio, and the press records after the last audio', async () => {
    const page = await booth({ punch: async () => ({ ...FOUND, notKept: true }) });
    await page.press('ArrowDown');
    await waitFor(() => expect(page.line()).toBe(AFTER));
    await page.press(' ', 'Space');
    await screen.findByRole('button', { name: /^Stop$/ });
    expect(page.recordStart).not.toHaveBeenCalledWith('c1', expect.any(Number));
  });

  it('treats a place the DAW would not keep as no place for a press that beats the line', async () => {
    const page = await booth({ punch: async () => ({ ...FOUND, notKept: true }) });
    await page.press('ArrowDown');
    expect(page.line()).toBeNull();
    await page.press(' ', 'Space');
    await screen.findByRole('button', { name: /^Stop$/ });
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 'end'));
    expect(page.boothVoiceSet).not.toHaveBeenCalled();
    expect(page.said()).toContain('Recording a new take of ¶ 1, after the last audio.');
  });

  it('asks again when the window comes back, since the DAW’s items may have moved', async () => {
    let answer: BoothPunch = FOUND;
    const page = await booth({ punch: async () => answer });
    await page.press('ArrowDown');
    await waitFor(() => expect(page.line()).toBe('Records over ¶ 1'));
    answer = { outcome: 'never_recorded' };
    await act(async () => void fireEvent.focus(window));
    await waitFor(() => expect(page.line()).toBe(AFTER));
  });

  // A pedal or a macro may press Record while the narrator works in the DAW, where the items may have moved since the line asked.
  it.each([
    ['the window is not in focus', false, 0],
    ['the answer is old', true, ANSWER_FRESH_MS + 100],
  ])('a press asks again where %s, and records where the items are now', async (_name, focused, wait) => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(focused);
    let answer: BoothPunch = FOUND;
    const page = await booth({ punch: async () => answer });
    await page.press('ArrowDown');
    await waitFor(() => expect(page.line()).toBe('Records over ¶ 1'));
    answer = { outcome: 'found', start: 40, end: 45 };
    await page.tick(wait);
    await page.press(' ', 'Space');
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 40));
  });

  it('asks again about the same word after a take, and after a change in the history', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const page = await booth();
    const asked = () => page.boothPunchTarget.mock.calls.length;
    await page.click(3);
    await page.press(' ', 'Space');
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    skipStartGuard();
    await page.press(' ', 'Space');
    await waitFor(() => expect(page.record()).toBeTruthy());
    await page.click(5);
    let before = asked();
    await page.click(3);
    expect(asked(), 'after the take').toBe(before + 1);
    await page.click(5);
    // Any change in the journal may have moved the DAW's items back.
    await act(
      async () =>
        void (await page.journal.act({
          label: 'A change',
          touches: [],
          run: async () => ({ ok: true, value: null }),
          undo: async () => ({ ok: true, value: null }),
        })),
    );
    await page.tick(LOOKUP_SETTLE_MS + 50);
    before = asked();
    await page.click(3);
    expect(asked(), 'after a change in the history').toBe(before + 1);
  });

  it('says New take on the built-in recorder, once a start is chosen', async () => {
    const page = await booth({ setup: 'builtin' });
    expect(page.line()).toBeNull();
    await page.press('ArrowDown');
    await waitFor(() => expect(page.line()).toBe('New take'));
    expect(page.boothPunchTarget).not.toHaveBeenCalled();
  });

  it('says nothing for a chapter with no audio', async () => {
    const page = await booth({ recorded: false });
    await page.press('ArrowDown');
    await page.tick(LOOKUP_SETTLE_MS + 50);
    expect(page.line()).toBeNull();
  });
});

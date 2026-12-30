// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoothPunch } from '../../../api/contracts/voiceTracks';
import { createOverlayService } from '../../../overlay/overlayService';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { LOOKUP_MS, LOOKUP_SETTLE_MS } from '../roll/useRoll';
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
  const api = pageApi({ passageMapRecordRun: async () => [], teleprompterStop: async () => {}, boothPunchTarget } as never);
  const chapters = api.manuscriptChapters.bind(api);
  api.manuscriptChapters = async () => {
    const list = await chapters();
    return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: recorded ? 60 : 0, recordedThrough: undefined })) };
  };
  const daw = dawFor(setup);
  const recordStart = vi.spyOn(daw, 'recordStart');
  const overlay = createOverlayService();
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay}>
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
  return { boothPunchTarget, recordStart, press, tick, line, record, said };
}

describe('the line beside Record (#5061)', () => {
  it('says nothing while Record simply goes on', async () => {
    const page = await booth();
    await page.tick(LOOKUP_SETTLE_MS + 50);
    expect(page.line()).toBeNull();
    expect(page.boothPunchTarget).not.toHaveBeenCalled();
  });

  it('says which paragraph is recorded over, as part of Record’s description, and the press uses that answer', async () => {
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

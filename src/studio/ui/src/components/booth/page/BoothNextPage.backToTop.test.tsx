// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockDawClient } from '../../../ports/daw';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createOverlayService } from '../../../overlay/overlayService';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BACK_TO_TOP, TOP_ALREADY } from '../toastSentences';
import { NOT_WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

// #5039: "there should be a way to go back to the top of a chapter if i need to rerecord". One press takes the reading to the chapter's first
// word and chooses it, starts nothing, and says what Record does next.

afterEach(() => {
  cleanup();
  forgetAppTake();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

type Options = { setup?: 'reaper' | 'builtin' | 'reaper-off' | 'audacity'; recorded?: boolean; asks?: boolean };

async function booth({ setup = 'reaper', recorded = false, asks = false }: Options = {}) {
  const api = pageApi({ passageMapRecordRun: async () => [], teleprompterStop: async () => {} } as never);
  if (recorded) {
    const chapters = api.manuscriptChapters.bind(api);
    api.manuscriptChapters = async () => {
      const list = await chapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: 60 })) };
    };
  }
  // A punch that replaces audio: the same setup, its punch marked destructive.
  const punch = { level: 'experimental' as const, available: true, destructive: true };
  const daw = asks
    ? createMockDawClient(
        { ...DAW_SETUPS[setup], capabilities: { ...DAW_SETUPS[setup].capabilities, punch } },
        { chapterIds: ['c1'], candidateIds: [], findingIds: [] },
      )
    : dawFor(setup);
  const recordStart = vi.spyOn(daw, 'recordStart');
  const overlay = createOverlayService();
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
  const press = async (init: KeyboardEventInit) => {
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, init));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
  };
  const home = () => press({ key: 'Home', code: 'Home' });
  const current = () => document.querySelector('[data-booth-text] [data-state="cur"]')?.getAttribute('data-unit');
  const toast = (text: string) => overlay.getSnapshot().toasts.find((item) => item.text === text);
  const said = () => overlay.getSnapshot().toasts.map((item) => item.text);
  const line = () => document.getElementById('brec-place')?.textContent ?? null;
  // The button is drawn with the keys (#5144).
  const showKeys = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
  return { showKeys, api, daw, recordStart, overlay, press, home, current, toast, said, line };
}

// The floating button and the menus say the same words.
const TOP_BUTTON = BACK_TO_TOP;
const down = { key: 'ArrowDown', code: 'ArrowDown' };

describe('Back to the top (#5039)', () => {
  it.each(['button', 'Home'] as const)('the %s takes the reading to the first word and starts no take', async (way) => {
    const page = await booth();
    const top = page.current();
    await page.press(down);
    await page.press(down);
    expect(page.current()).not.toBe(top);
    if (way === 'Home') await page.home();
    else {
      await page.showKeys();
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: TOP_BUTTON })));
    }
    expect(page.current()).toBe(top);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('says nothing in a message: what Record does next is the line beside Record (#5061)', async () => {
    const page = await booth({ recorded: true });
    await page.press(down);
    await page.home();
    await page.home();
    expect(page.said()).toEqual([]);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('says nothing for a chapter with nothing recorded, and answers a press already at the top', async () => {
    const page = await booth();
    await page.press(down);
    await page.home();
    expect(page.toast(TOP_ALREADY)).toBeUndefined();
    await page.home();
    expect(page.toast(TOP_ALREADY)).toBeDefined();
    expect(page.line()).toBeNull();
  });

  // #5043: the notice is about the narrator's last move, so the punch-and-roll press takes it away as Record does.
  it('takes its notice away on the punch-and-roll press', async () => {
    const page = await booth();
    await page.press(down);
    await page.home();
    await page.home();
    expect(page.toast(TOP_ALREADY)).toBeDefined();
    // A start the DAW has not answered: a take that began would take the notice away by itself.
    page.recordStart.mockImplementation(() => new Promise(() => {}));
    await page.press({ key: 'r', code: 'KeyR' });
    expect(page.toast(TOP_ALREADY)).toBeUndefined();
  });

  it('greys its right-click row during a take', async () => {
    const page = await booth({ recorded: true });
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    const word = document.querySelector('[data-booth-text] [data-word]')!;
    await act(async () => void fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 }));
    expect(screen.getByRole('menuitem', { name: new RegExp(BACK_TO_TOP) }).getAttribute('aria-disabled')).toBe('true');
  });

  it('is not drawn during a take, over words being read; Home says why once and the reading stays', async () => {
    const page = await booth({ recorded: true });
    await page.press(down);
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    const during = page.current();
    expect(screen.queryByRole('button', { name: TOP_BUTTON })).toBeNull();
    await page.home();
    await page.home();
    expect(page.current()).toBe(during);
    expect(page.overlay.getSnapshot().toasts.filter((item) => item.text === NOT_WHILE_RECORDING)).toHaveLength(1);
    // The reason is about the take, so it goes with it.
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    expect(page.toast(NOT_WHILE_RECORDING)).toBeUndefined();
  });
});

describe('Record after Back to the top (#5039)', () => {
  it("asks the host for the heading's first word, the top of the chapter", async () => {
    const page = await booth({ recorded: true });
    const asked = vi.spyOn(page.api, 'boothPunchTarget');
    await page.home();
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(asked.mock.calls[0]!.slice(1, 3)).toEqual(['chapter-heading-title', 0]);
  });

  it('records over the start, as the line said before the press', async () => {
    const page = await booth({ recorded: true });
    vi.spyOn(page.api, 'boothPunchTarget').mockResolvedValue({ outcome: 'found', reason: 'chapter_start', start: 0, end: 5 });
    await page.home();
    await waitFor(() => expect(page.line()).toBe('Records over, from the top'));
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledWith('c1', 0));
    expect(page.said()).toEqual([]);
  });

  it('never takes the start of the audio for the words before a chosen one that nobody recorded', async () => {
    const page = await booth({ recorded: true });
    const asked = vi
      .spyOn(page.api, 'boothPunchTarget')
      .mockImplementation(async (_chapter, _paragraph, fromWord) =>
        fromWord === 0 ? { outcome: 'found', reason: 'chapter_start', start: 0, end: 1 } : { outcome: 'never_recorded' },
      );
    const later = document.querySelector('[data-booth-text] [data-paragraph]:not([data-heading]) [data-word="3"]')!;
    skipStartGuard();
    await act(async () => void fireEvent.click(later));
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(page.recordStart).toHaveBeenCalled());
    expect(asked).toHaveBeenCalledTimes(2);
    expect(page.recordStart).not.toHaveBeenCalledWith('c1', 0);
  });

  it('names its key on the button', async () => {
    const page = await booth();
    expect(screen.queryByRole('button', { name: TOP_BUTTON })).toBeNull();
    await page.showKeys();
    expect(screen.getByRole('button', { name: TOP_BUTTON }).getAttribute('aria-keyshortcuts')).toBe('Home');
  });
});

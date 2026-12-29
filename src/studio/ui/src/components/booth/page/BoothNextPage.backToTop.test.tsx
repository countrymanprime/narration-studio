// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nameFor } from '../../../icons.catalog';
import { createMockDawClient } from '../../../ports/daw';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createOverlayService } from '../../../overlay/overlayService';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BACK_TO_TOP, TOP_NEW_TAKE, TOP_ALREADY, TOP_APPENDS, TOP_ASKS, TOP_KEEPS_AUDIO, TOP_NEEDS_CHECK, TOP_ONLY, TOP_REFUSED } from '../toastSentences';
import { RECORDING_OVER_FROM_START } from '../roll/useRoll';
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
  return { api, daw, recordStart, overlay, press, home, current, toast };
}

// The button is the catalogue's action, so its name is the catalogue's; the menus say BACK_TO_TOP.
const TOP_BUTTON = nameFor('backToTop');
const down = { key: 'ArrowDown', code: 'ArrowDown' };

describe('Back to the top (#5039)', () => {
  it.each(['button', 'Home'] as const)('the %s takes the reading to the first word and starts no take', async (way) => {
    const page = await booth();
    const top = page.current();
    await page.press(down);
    await page.press(down);
    expect(page.current()).not.toBe(top);
    if (way === 'Home') await page.home();
    else await act(async () => void fireEvent.click(screen.getByRole('button', { name: TOP_BUTTON })));
    expect(page.current()).toBe(top);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('says what Record does next where the chapter has audio, and Go back puts the reading and the unchosen start back', async () => {
    const page = await booth({ recorded: true });
    await page.press(down);
    await page.press(down);
    const before = page.current();
    await page.home();
    // Pressed again at the top, the way back is still the one from before the first press.
    await page.home();
    const notice = page.toast(TOP_KEEPS_AUDIO);
    expect(notice?.action?.label).toBe('Go back');
    await act(async () => void notice!.action!.onAction());
    expect(page.current()).toBe(before);
    expect(page.toast(TOP_KEEPS_AUDIO)).toBeUndefined();
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('says nothing for a chapter with nothing recorded, and answers a press already at the top', async () => {
    const page = await booth();
    await page.press(down);
    await page.home();
    expect(page.toast(TOP_ALREADY)).toBeUndefined();
    await page.home();
    expect(page.toast(TOP_ALREADY)).toBeDefined();
    expect(page.toast(TOP_KEEPS_AUDIO)).toBeUndefined();
    expect(page.toast(TOP_NEW_TAKE)).toBeUndefined();
  });

  it('where the recorder cannot punch in, says Record makes a new take', async () => {
    const page = await booth({ setup: 'builtin', recorded: true });
    await page.home();
    expect(page.toast(TOP_NEW_TAKE)).toBeDefined();
  });

  it.each([
    ['refused', { outcome: 'refused' as const, message: 'No check.' }, TOP_REFUSED],
    ['never_recorded', { outcome: 'never_recorded' as const }, TOP_APPENDS],
    ['stale', { outcome: 'refused' as const, reason: 'stale', message: 'Old check.' }, TOP_NEEDS_CHECK],
  ])('promises no start over audio where the host answers %s', async (_name, answer, sentence) => {
    const page = await booth({ recorded: true });
    vi.spyOn(page.api, 'boothPunchTarget').mockResolvedValue(answer);
    await page.home();
    expect(page.toast(sentence)).toBeDefined();
    expect(page.toast(TOP_KEEPS_AUDIO)).toBeUndefined();
  });

  it('says nothing late: a move made while the host is still answering keeps the notice away', async () => {
    const page = await booth({ recorded: true });
    let answer = (_: { outcome: 'never_recorded' }) => {};
    vi.spyOn(page.api, 'boothPunchTarget').mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await page.home();
    await page.press(down);
    await act(async () => answer({ outcome: 'never_recorded' }));
    expect(page.toast(TOP_APPENDS)).toBeUndefined();
  });

  it('says Record asks where the punch replaces audio', async () => {
    const page = await booth({ recorded: true, asks: true });
    await page.home();
    expect(page.toast(TOP_ASKS)).toBeDefined();
  });

  it('claims nothing about the audio while the DAW is off', async () => {
    const page = await booth({ setup: 'reaper-off', recorded: true });
    await page.press(down);
    await page.home();
    expect(page.toast(TOP_ONLY)?.action?.label).toBe('Go back');
    expect(page.toast(TOP_APPENDS)).toBeUndefined();
  });

  it('offers no Go back once the narrator has moved to the top themselves, and keeps none from before', async () => {
    const page = await booth({ recorded: true });
    await page.press(down);
    await page.home();
    await page.press(down);
    await page.press({ key: 'ArrowUp', code: 'ArrowUp' });
    await page.home();
    expect(page.toast(TOP_KEEPS_AUDIO)).toBeDefined();
    expect(page.toast(TOP_KEEPS_AUDIO)?.action).toBeUndefined();
  });

  it('greys its right-click row during a take', async () => {
    const page = await booth({ recorded: true });
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    const word = document.querySelector('[data-booth-text] [data-word]')!;
    await act(async () => void fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 }));
    expect(screen.getByRole('menuitem', { name: new RegExp(BACK_TO_TOP) }).getAttribute('aria-disabled')).toBe('true');
  });

  it('a move after it takes the notice away, and so does a take', async () => {
    const page = await booth({ recorded: true });
    await page.home();
    await page.press(down);
    expect(page.toast(TOP_KEEPS_AUDIO)).toBeUndefined();
    await page.home();
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.toast(TOP_KEEPS_AUDIO)).toBeUndefined();
  });

  it('is off during a take: the button gives the reason, Home says it once and the reading stays', async () => {
    const page = await booth({ recorded: true });
    await page.press(down);
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    const during = page.current();
    expect(screen.getByRole('button', { name: TOP_BUTTON }).getAttribute('aria-disabled')).toBe('true');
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

  it('records over the start with the line that says so', async () => {
    const page = await booth({ recorded: true });
    vi.spyOn(page.api, 'boothPunchTarget').mockResolvedValue({ outcome: 'found', reason: 'chapter_start', start: 0, end: 5 });
    await page.home();
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(page.toast(RECORDING_OVER_FROM_START)).toBeDefined());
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
    expect(page.toast(RECORDING_OVER_FROM_START)).toBeUndefined();
  });

  it('takes the notice away at the press on Record, so a refusal and its button are not behind it', async () => {
    const page = await booth({ recorded: true });
    vi.spyOn(page.api, 'boothPunchTarget').mockResolvedValue({ outcome: 'refused', reason: 'no_alignment', message: 'No check.' });
    await page.home();
    expect(page.toast(TOP_NEEDS_CHECK)).toBeDefined();
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(page.toast('No check.')).toBeDefined());
    expect(page.toast(TOP_NEEDS_CHECK)).toBeUndefined();
  });

  it('names its key on the button', async () => {
    await booth();
    expect(screen.getByRole('button', { name: TOP_BUTTON }).getAttribute('aria-keyshortcuts')).toBe('Home');
  });

  it('offers Go back on a chapter that opened at the top with nothing chosen, and puts "nothing chosen" back', async () => {
    const page = await booth({ recorded: true });
    const asked = vi.spyOn(page.api, 'boothPunchTarget');
    await page.home();
    const back = page.toast(TOP_KEEPS_AUDIO)?.action;
    expect(back?.label).toBe('Go back');
    await act(async () => void back!.onAction());
    asked.mockClear();
    await page.press({ key: ' ', code: 'Space' });
    await waitFor(() => expect(page.recordStart).toHaveBeenCalled());
    // No start is chosen again, so Record looks nothing up and takes from the end.
    expect(asked).not.toHaveBeenCalled();
  });
});

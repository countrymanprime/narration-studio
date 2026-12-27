// @vitest-environment jsdom
// Where the Booth opens a chapter (#2251): an explicit target, else the word after the recording ends, else where the narrator left that
// chapter, else its top; and the top bar and the chapter list say how far each chapter is recorded.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import type { ManuscriptChapter, RecordedThrough } from '../../../api/contracts/manuscript';
import { createOverlayService } from '../../../overlay/overlayService';
import type { ManuscriptChapterList, NarrationApi, TeleprompterState } from '../../../types';
import { forgetAppTake } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, CHAPTERS, dawFor, newJournal, pageApi } from './testPage';
import { chaptersOf } from '../../../api/chaptersOf';

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

const through = (over: Partial<RecordedThrough> = {}): RecordedThrough => ({
  paragraphId: 'p2',
  word: 3,
  percent: 45,
  complete: false,
  source: 'booth',
  confident: true,
  ...over,
});

const withRecorded = (recorded: Record<string, RecordedThrough>, seconds: Record<string, number> = {}): ManuscriptChapter[] =>
  CHAPTERS.map((chapter) =>
    recorded[chapter.id]
      ? { ...chapter, recordedThrough: recorded[chapter.id], ...(seconds[chapter.id] === undefined ? {} : { recordedSeconds: seconds[chapter.id] }) }
      : chapter,
  );

function renderPage({ search = '?chapter=c1', api = pageApi() }: { search?: string; api?: NarrationApi } = {}) {
  return render(
    <BoothHost api={api} daw={dawFor('reaper')} journal={newJournal()} overlay={createOverlayService()} search={search}>
      <BoothNextPage hasManuscript navigate={vi.fn()} projectFolder="/proj" />
    </BoothHost>,
  );
}
const reading = () => document.querySelector('[data-current]')?.textContent;
/** The word "Queen" of the sentence “Off with her head,” said the Queen. (the text has other Queens). */
const queenOfP2 = () =>
  [...document.querySelectorAll<HTMLElement>('[data-word]')].find(
    (el) => el.textContent?.startsWith('Queen') && el.closest('[data-unit]')?.textContent?.includes('said'),
  )!;
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

describe('switching chapters and coming back', () => {
  it('opens a chapter where the narrator left it after switching chapters, leaving the Booth and coming back on another chapter', async () => {
    const user = userEvent.setup();
    // In chapter one, the narrator reads to "walked" (paragraph three) and moves to chapter two.
    const first = renderPage();
    await waitFor(() => expect(document.body.textContent).toContain('She turned and walked away.'));
    act(() => void screen.getByText('walked').click());
    await waitFor(() => expect(reading()).toBe('walked'));
    await user.click(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    act(() => void screen.getByText('day').click());
    await settle();
    // They leave the Booth, come back in on chapter two, and change to chapter one.
    first.unmount();
    renderPage({ search: '?chapter=c2' });
    await waitFor(() => expect(reading()).toBe('day'));
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    await waitFor(() => expect(document.body.textContent).toContain('She turned and walked away.'));
    await waitFor(() => expect(reading()).toBe('walked'));
  });

  it('opens a chapter never visited with nothing recorded at its top', async () => {
    renderPage({ search: '?chapter=c2' });
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    await settle();
    // The top is the chapter's heading, the first line the Booth reads (#2517).
    expect(reading()).toBe('Chapter');
    expect(screen.queryByRole('group', { name: /^Recorded/ })).toBeNull();
  });
});

describe('a chapter with a recording', () => {
  it('opens a half-recorded chapter on the word after the recording ends, over the place last read to', async () => {
    window.localStorage.setItem('narration.booth.chapterPlaces./proj', JSON.stringify({ c1: { paragraphId: 'p3', word: 3, at: 1 } }));
    renderPage({ api: pageApi({ manuscriptChapters: async () => chaptersOf(withRecorded({ c1: through() })) }) });
    // p2: “Off with her head,” said the Queen. The recording ends on "head,”"; the reading opens on "said".
    await waitFor(() => expect(reading()).toBe('said'));
    const chip = screen.getByRole('group', { name: 'Recorded through ““Off with her head,”” (45%)' });
    expect(chip.textContent).toBe('Recorded 45%');
    // The progress chips carry no percent of their own beside the Recorded chip's (#3970).
    expect(document.querySelector('#bprog')?.textContent).not.toMatch(/%/);
    // The Booth opens on the resume point itself, so there is no "Resume at" chip to offer it back (#3858).
    expect(screen.queryByRole('button', { name: /Resume at/ })).toBeNull();
    // The chip says how far it is recorded; no green rail runs down the page beside the text (owner report, #2251).
    expect(document.querySelector('[data-recorded-extent], [data-recorded-rail]')).toBeNull();
  });

  it('lets a link to a line win over the recording', async () => {
    renderPage({ search: '?chapter=c1&para=p3&at=9', api: pageApi({ manuscriptChapters: async () => chaptersOf(withRecorded({ c1: through() })) }) });
    await waitFor(() => expect(reading()).toBe('turned'));
    await settle();
    expect(reading()).toBe('turned');
  });

  it('says Complete for a chapter recorded to the end, and opens it where the narrator left it', async () => {
    window.localStorage.setItem('narration.booth.chapterPlaces./proj', JSON.stringify({ c1: { paragraphId: 'p1', word: 2, at: 1 } }));
    renderPage({
      api: pageApi({ manuscriptChapters: async () => chaptersOf(withRecorded({ c1: through({ paragraphId: 'p3', word: 9, percent: 100, complete: true }) })) }),
    });
    await waitFor(() => expect(screen.getByRole('group', { name: 'Recorded: complete' }).textContent).toBe('Complete'));
    await waitFor(() => expect(reading()).toBe('was'));
  });

  it('reads the position, not the work left, in a chapter recorded to the end (#2633)', async () => {
    renderPage({
      api: pageApi({ manuscriptChapters: async () => chaptersOf(withRecorded({ c1: through({ paragraphId: 'p3', word: 9, percent: 100, complete: true }) })) }),
    });
    await waitFor(() => expect(screen.getByRole('group', { name: 'Recorded: complete' }).textContent).toBe('Complete'));
    await waitFor(() => expect(screen.getByText(/^At ¶ 1 of 3$/)).toBeTruthy());
    expect(document.body.textContent).not.toMatch(/of audio left/);
  });

  it('says about for a chapter known only by its track’s length', async () => {
    renderPage({
      api: pageApi({ manuscriptChapters: async () => chaptersOf(withRecorded({ c1: through({ source: 'daw', confident: false, percent: 30 }) })) }),
    });
    await waitFor(() => expect(screen.getByRole('group', { name: /^Recorded through about/ }).textContent).toBe('Recorded ~30%'));
  });

  it('lists each chapter’s completion in the chapter picker', async () => {
    const user = userEvent.setup();
    renderPage({
      api: pageApi({
        manuscriptChapters: async () => chaptersOf(withRecorded({ c1: through(), c2: through({ paragraphId: 'q1', word: 6, percent: 100, complete: true }) })),
      }),
    });
    await waitFor(() => expect(document.body.textContent).toContain('She turned and walked away.'));
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.querySelector('[data-chapter-detail]')?.textContent)).toEqual(['45%', 'Complete']);
  });

  // The host as the Booth sees it while a take is made: `recorded` is how far the chapters are recorded now, and a read made while `held`
  // is set waits for `release` and answers with what was recorded when it was asked. Which call asks is of no matter (the shell and other
  // panels read the chapters too).
  function takeHost() {
    const subscribers = new Set<(state: TeleprompterState) => void>();
    const host = {
      recorded: through(),
      seconds: undefined as number | undefined,
      held: false,
      stale: [] as Array<() => void>,
    };
    const api = pageApi({
      subscribeTeleprompterState: (on: (state: TeleprompterState) => void) => {
        subscribers.add(on);
        return () => subscribers.delete(on);
      },
      manuscriptChapters: () => {
        const answer = withRecorded({ c1: host.recorded }, host.seconds === undefined ? {} : { c1: host.seconds });
        return host.held
          ? new Promise<ManuscriptChapterList>((resolve) => host.stale.push(() => resolve(chaptersOf(answer))))
          : Promise.resolve(chaptersOf(answer));
      },
    } as Partial<NarrationApi>);
    const push = (state: Partial<TeleprompterState>) =>
      act(() => subscribers.forEach((on) => on({ phase: 'running', message: '', engine: 'whisper', chapter: 'c1', script: null, position: null, ...state })));
    // A take: listening starts, then ends. The page has to be listening for the host's state first, or the take goes by unseen.
    const take = async () => {
      await waitFor(() => expect(subscribers.size).toBeGreaterThan(0));
      await push({});
      await push({ phase: 'stopped' });
    };
    return { api, host, take };
  }
  const chip = () => screen.getByRole('group', { name: /^Recorded through/ }).textContent;

  it('reads how far the chapters are recorded again when a take’s listening ends', async () => {
    const { api, host, take } = takeHost();
    renderPage({ api });
    await waitFor(() => expect(chip()).toBe('Recorded 45%'));
    host.recorded = through({ paragraphId: 'p3', word: 3, percent: 80 });
    await take();
    await waitFor(() => expect(chip()).toBe('Recorded 80%'));
  });

  it('keeps the newest reading of how far the chapters are recorded when an older read answers last', async () => {
    const { api, host, take } = takeHost();
    renderPage({ api });
    await waitFor(() => expect(chip()).toBe('Recorded 45%'));
    // The first take's read is slow; a second take's read answers before it does.
    host.held = true;
    host.recorded = through({ paragraphId: 'p3', word: 1, percent: 60 });
    await take();
    await waitFor(() => expect(host.stale).toHaveLength(1));
    host.held = false;
    host.recorded = through({ paragraphId: 'p3', word: 3, percent: 80 });
    await take();
    await waitFor(() => expect(chip()).toBe('Recorded 80%'));
    await act(async () => host.stale.forEach((release) => release()));
    await settle();
    expect(chip()).toBe('Recorded 80%');
  });

  // T1 (qa delta): the chapter's `recordedThrough` and its audio come from ONE read, so after the FIRST take of a chapter (the host still at 0% with 12 s on the track) the chip
  // and the chapter list read 1% as Production does, not 0%: the refresh after a take replaces the audio with the through, never keeping the first read's audio.
  it('reads 1% in the chip and the chapter list after the first take of a chapter (host 0 with audio on the track)', async () => {
    const user = userEvent.setup();
    const { api, host, take } = takeHost();
    host.recorded = through({ percent: 0 });
    host.seconds = 0;
    renderPage({ api });
    await waitFor(() => expect(chip()).toBe('Recorded 0%'));
    host.seconds = 12;
    await take();
    await waitFor(() => expect(chip()).toBe('Recorded 1%'));
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(items[0]!.querySelector('[data-chapter-detail]')?.textContent).toBe('1%');
  });

  // A host 100 that is not complete (mock-only) reads 99 on every Booth printer, as Production does.
  it('reads 99% in the chip and the chapter list for a host 100 that is not complete', async () => {
    const user = userEvent.setup();
    const { api, host } = takeHost();
    host.recorded = through({ percent: 100, complete: false });
    renderPage({ api });
    await waitFor(() => expect(chip()).toBe('Recorded 99%'));
    await user.click(screen.getByRole('button', { name: /Change chapter/ }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(items[0]!.querySelector('[data-chapter-detail]')?.textContent).toBe('99%');
  });
});

// One rule for where a take starts (#3858): a place the narrator chose wins; else where the recording ends; else the beginning. Record starts from the
// cursor, and a lookup of the place is made only for a place that was chosen.
const firstWord = () => screen.getAllByText('Chapter', { selector: '[data-booth-text] *' })[0]!;

describe('where Record starts, by entry and by how much of the chapter is recorded (#3858)', () => {
  const FOUND = { outcome: 'found' as const, start: 12, end: 20 };
  const punchApi = (recorded: Record<string, RecordedThrough> = {}) => {
    const boothPunchTarget = vi.fn(async (): Promise<{ outcome: 'found' | 'never_recorded'; start?: number; end?: number }> => FOUND);
    const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' as const }));
    const api = pageApi({ manuscriptChapters: async () => chaptersOf(withRecorded(recorded)), boothPunchTarget, boothVoiceSet } as Partial<NarrationApi>);
    return { api, boothPunchTarget };
  };
  const record = async () => {
    await userEvent.keyboard(' ');
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
  };

  // The cursor already sits on the first word when the chapter opens, so choosing it again must not depend on the reading moving.
  it('a first word chosen before leaving is still looked up by Record after coming back (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi();
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('Chapter'));
    act(() => void screen.getByText('walked').click());
    act(() => void firstWord().click());
    await waitFor(() => expect(reading()).toBe('Chapter'));
    cleanup();

    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('Chapter'));
    // The reading shows the first word before the chapter is placed; the choice is made a task later.
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));
    await userEvent.keyboard(' ');
    await waitFor(() => expect(boothPunchTarget).toHaveBeenCalledTimes(1));
  });

  it('partly recorded, opened at the resume point: Record continues with no lookup', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    await record();
    expect(boothPunchTarget).not.toHaveBeenCalled();
  });

  it('partly recorded, then a click elsewhere: Record looks that place up', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => void screen.getByText('walked').click());
    await waitFor(() => expect(reading()).toBe('walked'));
    await record();
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('a click in the middle of a sentence: Record looks up from that word, not from the start of the sentence (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => void screen.getByText('walked').click()); // "She turned and walked away.": the fourth word of paragraph p3
    await waitFor(() => expect(reading()).toBe('walked'));
    await record();
    const [chapter, paragraph, from, to] = (boothPunchTarget.mock.calls as unknown[][])[0] ?? [];
    // The chosen word alone is asked for: where the host puts the end of the sentence never matters.
    expect([chapter, paragraph, from, to]).toEqual(['c1', 'p3', 3, 3]);
  });

  it('opened on the resume point, a click on a later word of the same sentence chooses it: Record looks up from that word (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => void queenOfP2().click()); // “Off with her head,” said the Queen.: word 6 of paragraph p2
    await waitFor(() => expect(reading()).toMatch(/^Queen/));
    await record();
    expect((boothPunchTarget.mock.calls as unknown[][])[0]?.slice(0, 3)).toEqual(['c1', 'p2', 6]);
  });

  it('a word step inside the sentence the reading opened on chooses that word too (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(reading()).toBe('the'));
    await record();
    expect((boothPunchTarget.mock.calls as unknown[][])[0]?.slice(0, 3)).toEqual(['c1', 'p2', 5]);
  });

  it('a chosen word whose rest of the sentence was never heard goes right after the last word heard before it, not to the end of the chapter (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    boothPunchTarget
      .mockImplementationOnce(async () => ({ outcome: 'never_recorded' as const }))
      .mockImplementationOnce(async () => ({ ...FOUND, start: 12, end: 15 }));
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => void queenOfP2().click());
    await waitFor(() => expect(reading()).toMatch(/^Queen/));
    await record();
    const calls = boothPunchTarget.mock.calls as unknown[][];
    expect(calls[0]?.slice(0, 4)).toEqual(['c1', 'p2', 6, 6]);
    // The second ask is for the words before the chosen one in the same sentence.
    expect(calls[1]?.slice(0, 4)).toEqual(['c1', 'p2', 0, 5]);
  });

  it('a chosen first word of a paragraph that was never heard has nothing before it: one ask, the take goes on from the end of the audio (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    boothPunchTarget.mockImplementation(async () => ({ outcome: 'never_recorded' as const }));
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => void screen.getByText('She').click()); // "She turned and walked away.": word 0 of paragraph p3
    await waitFor(() => expect(reading()).toBe('She'));
    await record();
    const calls = boothPunchTarget.mock.calls as unknown[][];
    expect(calls).toHaveLength(1);
    expect(calls[0]?.slice(0, 4)).toEqual(['c1', 'p3', 0, 0]);
  });

  it('a click and Record in one task: the lookup is for the clicked word, not the one the render last saw (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => {
      queenOfP2().click();
      fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    });
    await waitFor(() => expect(boothPunchTarget).toHaveBeenCalled());
    expect((boothPunchTarget.mock.calls as unknown[][])[0]?.slice(0, 4)).toEqual(['c1', 'p2', 6, 6]);
  });

  it('partly recorded, a click elsewhere and then back to the resume point: an explicit entry wins, so Record looks that place up (#3858)', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('said'));
    act(() => void screen.getByText('walked').click());
    await waitFor(() => expect(reading()).toBe('walked'));
    act(() => void screen.getByText('said').click());
    await waitFor(() => expect(reading()).toBe('said'));
    await record();
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    // The lookup is for the phrase the reading is on (the resume point, paragraph p2), not any phrase.
    expect((boothPunchTarget.mock.calls as unknown[][])[0]?.slice(0, 2)).toEqual(['c1', 'p2']);
  });

  it('nothing recorded, opened at the beginning: Record starts there with no lookup', async () => {
    const { api, boothPunchTarget } = punchApi();
    renderPage({ search: '?chapter=c2', api });
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    await settle();
    expect(reading()).toBe('Chapter');
    await record();
    expect(boothPunchTarget).not.toHaveBeenCalled();
  });

  it('nothing recorded, then a click: Record looks the clicked place up', async () => {
    const { api, boothPunchTarget } = punchApi();
    renderPage({ search: '?chapter=c2', api });
    await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    act(() => void screen.getByText('day').click());
    await waitFor(() => expect(reading()).toBe('day'));
    await record();
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('a complete chapter opened at the place it was left: that place counts as chosen, so Record looks it up', async () => {
    window.localStorage.setItem('narration.booth.chapterPlaces./proj', JSON.stringify({ c1: { paragraphId: 'p3', word: 3, at: 1 } }));
    const { api, boothPunchTarget } = punchApi({ c1: through({ complete: true, percent: 100 }) });
    renderPage({ api });
    await waitFor(() => expect(document.body.textContent).toContain('She turned and walked away.'));
    await waitFor(() => expect(reading()).not.toBe('Chapter'));
    await settle();
    boothPunchTarget.mockClear();
    await record();
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('a complete chapter never left anywhere opens at the top: Record starts there with no lookup', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through({ complete: true, percent: 100 }) });
    renderPage({ api });
    await waitFor(() => expect(reading()).toBe('Chapter'));
    await settle();
    await record();
    expect(boothPunchTarget).not.toHaveBeenCalled();
  });

  it('a link to a line (Record from here) wins over the recording: Record looks that line up', async () => {
    const { api, boothPunchTarget } = punchApi({ c1: through() });
    renderPage({ search: '?chapter=c1&para=p3&at=9', api });
    await waitFor(() => expect(reading()).not.toBe('said'));
    await settle();
    // Opening at the line moves the DAW to where it was recorded (its own lookup); Record then looks the same place up once more.
    boothPunchTarget.mockClear();
    await record();
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });
});

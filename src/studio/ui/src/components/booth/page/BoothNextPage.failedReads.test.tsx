// @vitest-environment jsdom
// A read that failed as the Booth opened comes back with one press of Retry, without leaving the Booth, and nothing on the page moves during a take (#4879).
//
//   each read fails once     'a failed read of … is said, and the page's Retry brings it back'
//   all of them fail         'one Retry reads all that failed, the voices' names included'
//   fails again              'a Retry that fails again stays, with the keyboard on it'
//   fails before a take      'a Retry there when a take starts stays put, off, and what is read meanwhile is drawn when the take ends'
//   fails during a take      'a read that fails during a take says so, and adds its Retry, only when the take ends', 'a read that fails while a take is starting …'
//   samples fail too         'voice samples that fail during a take as well …'
//   text cut again           'Record still looks up the chosen word …', 'the reading and the chosen start stay on the word they were on', 'and after a take …'
//   credits                  'credits that could not be read …', 'credits read again with no text …', 'credits left out of the list …'
//   the pickups, the voice   'the pickups of a session …', 'the voice the chapter records on …', and one Retry for them and the Story Bible
//   huge, long, RTL          not tested: the button and its sentence hold no project text but the host's reason, which the toast cuts
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chaptersOf } from '../../../api/chaptersOf';
import { createMockApi } from '../../../api/mockApi';
import { WIRE_CHAPTERS } from '../../../api/mockFixtures';
import { overlay } from '../../../overlay/overlayService';
import type { PickupItem } from '../../../api/contracts/pickups';
import type { GuideDialogueCue, NarrationApi } from '../../../types';
import { ChapterTrackStateProvider } from '../../chapterTracks/ChapterTrackState';
import { VoiceSetupProvider } from '../../engine/voiceLayout';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, CHAPTERS, creditsChapter, dawFor, newJournal, pageApi } from './testPage';

const clearToasts = () => act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
beforeEach(() => forgetAppTake());
afterEach(() => {
  clearToasts();
  cleanup();
  window.localStorage.clear();
});

const CUE = {
  id: 'cue-1',
  chapterId: 'c1',
  paragraphId: 'p2',
  quote_start: 0,
  quote_end: 20,
  quote_text: '“Off with her head,”',
  speaker_entity_id: 'e-queen',
  speaker_source: 'tag',
  evidence: {},
  corrected: false,
} as GuideDialogueCue;

const TYPES = createMockApi().guideTypes;
const good = pageApi({ guideDialogueCues: async () => [CUE], guideTypes: TYPES });
type Read = 'guideEntities' | 'guideTypes' | 'guideDialogueCues';

/** The page's api, whose named reads fail while `down.now` is set. */
function failing(...reads: Read[]) {
  const down = { now: true };
  const asked = Object.fromEntries(
    reads.map((read) => [
      read,
      vi.fn(async () => {
        if (down.now) throw new Error('database is locked');
        return good[read]() as never;
      }),
    ]),
  ) as Record<Read, ReturnType<typeof vi.fn>>;
  return { down, asked, api: { ...good, ...asked } as NarrationApi };
}

function open(api: NarrationApi, search = '?chapter=c1', journal = newJournal(), daw = dawFor('reaper')) {
  render(
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay} search={search}>
      <BoothNextPage hasManuscript navigate={vi.fn()} />
    </BoothHost>,
  );
  return { daw };
}
const again = () => screen.queryByRole('button', { name: 'Read again what could not be read' });
const shownAgain = () => screen.findByRole('button', { name: 'Read again what could not be read' });
const messages = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The Story Bible could not be read.'));
/** The names drawn in their type's colour. */
const names = () => [...document.querySelectorAll('[data-booth-text] [data-word][style]')].map((el) => [el.textContent, el.getAttribute('style')]);
const tints = () => names().length;
const speaker = () => document.querySelector('[data-booth-text] [aria-label="Speaker Queen. Change speaker"]');
/** A DAW that refuses every start: the press ends with no take. A refused lookup no longer does that, it records from the end (#5045). */
const refusingDaw = (chapterIds?: readonly string[]) => ({
  ...dawFor('reaper', chapterIds),
  recordStart: async () => ({ ok: false, changed: false, undoSteps: 0, message: 'Disk full.', refused: 'Disk full.' }),
});
/** The page with nothing missing: the Queen speaks her line and the names carry their colour. */
const whole = () => ({
  speaker: speaker()?.getAttribute('style'),
  names: names(),
  text: document.querySelector('[data-booth-text]')?.textContent,
});
const space = () =>
  act(() => {
    skipStartGuard();
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
  });

describe('a read of the Story Bible that failed as the Booth opened', () => {
  it.each<Read>(['guideEntities', 'guideTypes', 'guideDialogueCues'])('of %s is said, and the page’s Retry brings it back', async (read) => {
    open(good);
    await waitFor(() => expect(speaker()).not.toBeNull());
    const complete = whole();
    expect(complete.names.map(([name]) => name)).toEqual(['Garden', 'Queen.']);
    cleanup();

    const { api, down, asked } = failing(read);
    open(api);
    const button = await shownAgain();
    expect(messages()).toHaveLength(1);
    expect(messages()[0].text).toContain('Database is locked.');
    expect(whole()).not.toEqual(complete);
    // The message goes after a while; the button does not.
    clearToasts();
    expect(again()).toBe(button);
    down.now = false;
    const before = asked[read].mock.calls.length;
    fireEvent.click(button);
    await waitFor(() => expect(again()).toBeNull());
    expect(asked[read]).toHaveBeenCalledTimes(before + 1);
    expect(whole()).toEqual(complete);
    await waitFor(() => expect(messages()).toHaveLength(0));
  });

  it('says the host’s own sentence once when it is the same one', async () => {
    open({ ...good, guideEntities: () => Promise.reject(new Error('The Story Bible could not be read.')) } as NarrationApi);
    await shownAgain();
    expect(messages().map((toast) => toast.text)).toEqual(['The Story Bible could not be read.']);
  });

  it('says in the side panel that the names could not be read, not that there are none', async () => {
    const { api, down } = failing('guideEntities');
    open(api);
    const button = await shownAgain();
    expect(screen.getAllByText('The names could not be read.').length).toBeGreaterThan(0);
    expect(screen.queryByText('No one is named in this chapter yet.')).toBeNull();
    down.now = false;
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByText('The names could not be read.')).toBeNull());
  });

  it('a Retry that fails again stays, with the keyboard on it, and says it again', async () => {
    const { api, asked } = failing('guideEntities', 'guideDialogueCues');
    open(api);
    const button = await shownAgain();
    clearToasts();
    button.focus();
    const before = asked.guideEntities.mock.calls.length;
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    // Busy, it sends nothing more.
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
    expect(asked.guideEntities).toHaveBeenCalledTimes(before + 1);
    expect(again()).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(messages()).toHaveLength(1);
  });

  it('one Retry reads all that failed, the voices’ names included', async () => {
    const chapterId = WIRE_CHAPTERS[0].id;
    const folders = createMockApi({}, { voiceFolders: true });
    const down = { now: true };
    const guard =
      <T,>(real: () => Promise<T>) =>
      async () => {
        if (down.now) throw new Error('database is locked');
        return real();
      };
    const api = {
      ...folders,
      guideEntities: guard(folders.guideEntities),
      guideTypes: guard(folders.guideTypes),
      guideDialogueCues: guard(folders.guideDialogueCues),
    } as NarrationApi;
    render(
      <BoothHost api={api} daw={dawFor('reaper')} journal={newJournal()} overlay={overlay} search={`?chapter=${chapterId}`}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()}>
            <BoothNextPage hasManuscript projectFolder="C:/Projects/Alice" navigate={vi.fn()} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </BoothHost>,
    );
    const button = await shownAgain();
    await waitFor(() => expect(document.querySelector('#bvoice')?.textContent).toMatch(/Narrator/));
    // One message for the page's names and the voices', since they are one read.
    expect(overlay.getSnapshot().toasts.filter((toast) => /database is locked/i.test(toast.text))).toHaveLength(1);
    down.now = false;
    fireEvent.click(button);
    await waitFor(() => expect(again()).toBeNull());
    fireEvent.click(document.querySelector('#bvoice')!);
    expect((await screen.findAllByText('White Rabbit')).length).toBeGreaterThan(0);
  });
});

const recordable = () => waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Record$/ }).disabled).toBe(false));
const word = (text: string) => [...document.querySelectorAll<HTMLElement>('[data-booth-text] [data-word]')].find((el) => el.textContent === text)!;
const currentWord = () => document.querySelector('[data-booth-text] [data-current]')?.textContent;

describe('who speaks arrives and cuts the text into more sentences', () => {
  const failingWithPunch = () => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'found' as const, start: 12, end: 20 }));
    const { api, down } = failing('guideDialogueCues');
    return { api: { ...api, boothPunchTarget } as unknown as NarrationApi, down, boothPunchTarget };
  };
  const units = () => document.querySelectorAll('[data-booth-text] [data-unit]').length;

  it('the reading and the chosen start stay on the word they were on', async () => {
    const { api, down, boothPunchTarget } = failingWithPunch();
    open(api);
    const button = await shownAgain();
    await recordable();
    fireEvent.click(word('roses'));
    expect(currentWord()).toBe('roses');
    const before = units();
    down.now = false;
    fireEvent.click(button);
    await waitFor(() => expect(speaker()).not.toBeNull());
    expect(units()).toBeGreaterThan(before);
    expect(currentWord()).toBe('roses');
    space();
    await waitFor(() => expect(boothPunchTarget).toHaveBeenCalled());
    expect(boothPunchTarget.mock.calls[0]).toEqual(['c1', 'p3', 6, 6]);
  });

  it('and after a take that was running when it was read', async () => {
    const { api, down, boothPunchTarget } = failingWithPunch();
    open(api);
    await shownAgain();
    await recordable();
    fireEvent.click(word('roses'));
    const retry = messages()[0].action!.onAction;
    space();
    await screen.findByRole('button', { name: /^Stop$/ });
    expect(boothPunchTarget.mock.calls).toEqual([['c1', 'p3', 6, 6]]);
    down.now = false;
    await act(async () => {
      retry();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const during = currentWord();
    space();
    await waitFor(() => expect(speaker()).not.toBeNull());
    expect(currentWord()).toBe(during);
    await recordable();
    // The word chosen next is the one the next take records on.
    fireEvent.click(word('watched'));
    space();
    await waitFor(() => expect(boothPunchTarget).toHaveBeenCalledTimes(2));
    expect(boothPunchTarget.mock.calls[1]).toEqual(['c1', 'p3', 7, 7]);
  });
});

describe('the cues are read again and cut the text elsewhere', () => {
  it('Record still looks up the chosen word when its sentence keeps its number and starts later', async () => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'found' as const, start: 12, end: 20 }));
    // Read again, the first quote is gone (one sentence fewer) and one inside the chosen sentence is new (one more): "watched" now opens its sentence.
    const later = { ...CUE, id: 'cue-2', paragraphId: 'p3', quote_start: 28, quote_end: 37, quote_text: 'The roses' } as GuideDialogueCue;
    let cues = [CUE];
    const journal = newJournal();
    open({ ...good, guideDialogueCues: async () => cues, boothPunchTarget } as unknown as NarrationApi, undefined, journal);
    await waitFor(() => expect(speaker()).not.toBeNull());
    await recordable();
    const unitOf = (text: string) => word(text).closest('[data-unit]')!.getAttribute('data-unit');
    fireEvent.click(word('watched'));
    const number = unitOf('watched');
    cues = [later];
    await act(async () => {
      await journal.act({
        label: 'x',
        touches: [],
        run: async () => ({ ok: true as const, value: null }),
        undo: async () => ({ ok: true as const, value: null }),
      });
    });
    await waitFor(() => expect(unitOf('roses')).not.toBe(unitOf('watched')));
    expect(unitOf('watched')).toBe(number);
    expect(currentWord()).toBe('watched');
    space();
    await waitFor(() => expect(boothPunchTarget).toHaveBeenCalled());
    expect(boothPunchTarget.mock.calls[0]).toEqual(['c1', 'p3', 7, 7]);
  });
});

describe('during a take nothing on the page comes or goes', () => {
  const stopTake = async () => {
    space();
    await screen.findByRole('button', { name: /^Record$/ });
  };
  const startTake = async () => {
    await recordable();
    space();
    await screen.findByRole('button', { name: /^Stop$/ });
  };

  it('a Retry there when a take starts stays put, off, and what is read meanwhile is drawn when the take ends', async () => {
    const { api, down } = failing('guideEntities', 'guideDialogueCues');
    open(api);
    const button = await shownAgain();
    const retry = messages()[0].action!.onAction;
    await startTake();
    expect(again()).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    down.now = false;
    // The message's own Retry can still be pressed; its answer waits.
    await act(async () => {
      retry();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(speaker()).toBeNull();
    expect(tints()).toBe(0);
    expect(again()).toBe(button);
    await stopTake();
    await waitFor(() => expect(speaker()).not.toBeNull());
    expect(tints()).toBeGreaterThan(0);
    expect(again()).toBeNull();
  });

  it('a read that fails during a take says so, and adds its Retry, only when the take ends', async () => {
    let refuse: (reason: Error) => void = () => {};
    const slow = { ...good, guideEntities: () => new Promise<never>((_, reject) => (refuse = reject)) } as NarrationApi;
    open(slow);
    await screen.findByText('Nobody', { exact: false });
    await startTake();
    await act(async () => refuse(new Error('database is locked')));
    expect(messages()).toHaveLength(0);
    expect(again()).toBeNull();
    // Every message as it comes, so one said in front of "Take saved" for a moment is seen.
    const said: string[] = [];
    const stopWatching = overlay.subscribe(() => overlay.getSnapshot().toasts.forEach((toast) => said.includes(toast.text) || said.push(toast.text)));
    await stopTake();
    await shownAgain();
    await waitFor(() => expect(messages()).toHaveLength(1));
    stopWatching();
    expect(said.findIndex((text) => text.startsWith('Take saved'))).toBeGreaterThanOrEqual(0);
    expect(said.findIndex((text) => text.startsWith('Take saved'))).toBeLessThan(said.findIndex((text) => text.startsWith('The Story Bible')));
    // An error would take the place of "Take saved" where only one message fits.
    expect(messages()[0].tone).toBe('info');
    expect(messages()[0].action?.label).toBe('Retry');
  });

  it('voice samples that fail during a take as well are said behind "Take saved" too, once each', async () => {
    const refuse: ((reason: Error) => void)[] = [];
    const slow = () => new Promise<never>((_, reject) => refuse.push(reject));
    open({ ...good, guideEntities: slow, voiceSamplesList: slow } as unknown as NarrationApi);
    await screen.findByText('Nobody', { exact: false });
    await startTake();
    await act(async () => refuse.forEach((answer) => answer(new Error('database is locked'))));
    const failures = () => overlay.getSnapshot().toasts.filter((toast) => /database is locked/i.test(toast.text));
    expect(failures()).toHaveLength(0);
    const said: string[] = [];
    const stopWatching = overlay.subscribe(() => overlay.getSnapshot().toasts.forEach((toast) => said.includes(toast.text) || said.push(toast.text)));
    await stopTake();
    await waitFor(() => expect(failures()).toHaveLength(2));
    stopWatching();
    const saved = said.findIndex((text) => text.startsWith('Take saved'));
    expect(saved).toBeGreaterThanOrEqual(0);
    expect(said.findIndex((text) => /database is locked/i.test(text))).toBeGreaterThan(saved);
    expect(failures().map((toast) => [toast.tone, toast.action?.label])).toEqual([
      ['info', 'Retry'],
      ['info', 'Retry'],
    ]);
  });

  it('a read that failed during a take and then worked says nothing when it ends', async () => {
    const answers: { refuse: (reason: Error) => void }[] = [];
    let works = false;
    const journal = newJournal();
    const api = {
      ...good,
      guideDialogueCues: () => (works ? good.guideDialogueCues() : new Promise<never>((_, reject) => answers.push({ refuse: reject }))),
    } as NarrationApi;
    open(api, undefined, journal);
    await screen.findByText('Nobody', { exact: false });
    await startTake();
    await act(async () => answers.forEach(({ refuse }) => refuse(new Error('database is locked'))));
    works = true;
    // A change in the journal reads the cues again.
    await act(async () => {
      await journal.act({
        label: 'x',
        touches: [],
        run: async () => ({ ok: true as const, value: null }),
        undo: async () => ({ ok: true as const, value: null }),
      });
      await journal.undoLast();
    });
    await stopTake();
    await waitFor(() => expect(speaker()).not.toBeNull());
    expect(messages()).toHaveLength(0);
    expect(again()).toBeNull();
  });

  it('a read that fails while a take is starting says nothing until the start is over', async () => {
    let refuse: (reason: Error) => void = () => {};
    let answer: (value: { outcome: 'refused'; message: string }) => void = () => {};
    open(
      {
        ...good,
        guideEntities: () => new Promise<never>((_, reject) => (refuse = reject)),
        boothPunchTarget: () => new Promise((resolve) => (answer = resolve)),
      } as unknown as NarrationApi,
      undefined,
      undefined,
      refusingDaw(),
    );
    await recordable();
    fireEvent.click(word('roses'));
    space();
    await act(async () => refuse(new Error('database is locked')));
    expect(messages()).toHaveLength(0);
    expect(again()).toBeNull();
    await act(async () => answer({ outcome: 'refused', message: 'Check the recording again.' }));
    await shownAgain();
    expect(messages()).toHaveLength(1);
  });

  it('a take started before the names answered does not say there are none', async () => {
    let answer = () => {};
    open({ ...good, guideEntities: () => new Promise((resolve) => (answer = () => void good.guideEntities().then(resolve))) } as NarrationApi);
    await screen.findByText('Nobody', { exact: false });
    const claims = () => [screen.queryByText('No one is named in this chapter yet.'), screen.queryByText('No marked words ahead.')];
    expect(claims()).toEqual([null, null]);
    await startTake();
    await act(async () => {
      answer();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(claims()).toEqual([null, null]);
    expect(screen.getAllByText('Reading the names…')).toHaveLength(2);
    await stopTake();
    await waitFor(() => expect(screen.queryByText('Reading the names…')).toBeNull());
  });
});

describe('a pickup session whose lines were not read', () => {
  const pickup = (id: string, paragraphId: string) =>
    ({ id, chapterId: 'c1', paragraphId, time: 65, script: `Line ${id}`, source: 'you', done: false, included: true }) as PickupItem;
  const SEARCH = '?chapter=c1&pickups=a,b';
  function session(over: Partial<NarrationApi> = {}) {
    const down = { now: true };
    const pickupsList = vi.fn(async () => {
      if (down.now) throw new Error('the pickups file is locked');
      return { pickups: [pickup('a', 'p2'), pickup('b', 'p3')], leftOut: [] };
    });
    return { down, pickupsList, api: { ...good, ...over, pickupsList } as unknown as NarrationApi };
  }
  const said = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The pickups could not be read: '));
  const notRead = () => screen.queryByText('The pickups could not be read.');
  const lines = () => document.querySelectorAll('[data-pj]').length;
  /** The effects of what was just drawn have run: one of them would move the reading. */
  const effects = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  it('says so, not that none are left, and keeps the page’s Retry until they are', async () => {
    const { api, down, pickupsList } = session();
    open(api, SEARCH);
    const button = await shownAgain();
    expect(notRead()).not.toBeNull();
    expect(screen.queryByText('Nothing left in this session.')).toBeNull();
    await waitFor(() => expect(said()).toHaveLength(1));
    clearToasts();
    expect(again()).toBe(button);
    button.focus();
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
    expect(pickupsList).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(button);
    await waitFor(() => expect(said()).toHaveLength(1));
    down.now = false;
    document.querySelector('main')!.tabIndex = -1;
    fireEvent.click(button);
    await waitFor(() => expect(lines()).toBe(2));
    expect(again()).toBeNull();
    expect(notRead()).toBeNull();
    // An effect takes the message down once the lines are drawn, and another moves the reading.
    await waitFor(() => expect(said()).toHaveLength(0));
    expect(document.activeElement).not.toBe(document.body);
    // Nobody had moved: the session starts at its first line.
    await waitFor(() => expect(document.querySelector('[data-booth-text] [data-current]')?.closest('[data-unit]')?.textContent).toContain('Off'));
  });

  it('the message’s Retry and the page’s are one read', async () => {
    const { api, pickupsList } = session();
    open(api, SEARCH);
    const button = await shownAgain();
    let refuse = () => {};
    pickupsList.mockImplementation(() => new Promise((_, reject) => (refuse = () => reject(new Error('the pickups file is locked')))));
    await waitFor(() => expect(said()).toHaveLength(1));
    act(() => said()[0].action!.onAction());
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(pickupsList).toHaveBeenCalledTimes(2);
    await act(async () => refuse());
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('lines read late do not take the narrator from the place chosen since', async () => {
    const { api, down } = session();
    open(api, SEARCH);
    const button = await shownAgain();
    fireEvent.click(word('roses'));
    down.now = false;
    fireEvent.click(button);
    await waitFor(() => expect(lines()).toBe(2));
    await effects();
    expect(currentWord()).toBe('roses');
  });

  it.each(['answers', 'fails, and is then read'])('a slow first read that %s does not either, nor does it after a take', async (how) => {
    const { api, down, pickupsList } = session();
    const list = pickupsList.getMockImplementation()!;
    let settle = () => {};
    pickupsList.mockImplementationOnce(() => new Promise((resolve, reject) => (settle = () => void list().then(resolve, reject))));
    down.now = how !== 'answers';
    open(api, SEARCH);
    await recordable();
    fireEvent.click(word('roses'));
    await act(async () => settle());
    if (down.now) {
      const button = await shownAgain();
      down.now = false;
      fireEvent.click(button);
    }
    await waitFor(() => expect(lines()).toBe(2));
    await effects();
    expect(currentWord()).toBe('roses');
  });

  it.each(['before the text', 'late'])('lines read %s leave the reading at the place the address names', async (when) => {
    const { api, down, pickupsList } = session();
    const list = pickupsList.getMockImplementation()!;
    down.now = false;
    const held: Partial<Record<'text' | 'lines', () => void>> = {};
    if (when === 'late') pickupsList.mockImplementationOnce(() => new Promise((resolve) => (held.lines = () => void list().then(resolve))));
    const manuscriptParagraphs: NarrationApi['manuscriptParagraphs'] = (...args) =>
      when === 'late'
        ? good.manuscriptParagraphs(...args)
        : new Promise((resolve) => (held.text = () => void good.manuscriptParagraphs(...args).then(resolve)));
    open({ ...api, manuscriptParagraphs }, '?chapter=c1&para=p3&at=32&pickups=a,b');
    if (when !== 'late') {
      await waitFor(() => expect(lines()).toBe(2));
      await act(async () => held.text?.());
    }
    await waitFor(() => expect(currentWord()).toBe('roses'));
    await act(async () => held.lines?.());
    await waitFor(() => expect(lines()).toBe(2));
    await effects();
    expect(currentWord()).toBe('roses');
  });

  it('lines read while a take ran do not move the reading once it ends', async () => {
    const { api, down, pickupsList } = session();
    const list = pickupsList.getMockImplementation()!;
    down.now = false;
    let settle = () => {};
    pickupsList.mockImplementationOnce(() => new Promise((resolve) => (settle = () => void list().then(resolve))));
    open(api, SEARCH);
    await recordable();
    const before = currentWord();
    space();
    await screen.findByRole('button', { name: /^Stop$/ });
    await act(async () => settle());
    space();
    await waitFor(() => expect(lines()).toBe(2));
    await effects();
    expect(currentWord()).toBe(before);
  });

  it('the Retry reads the Story Bible too, and is busy only while all that is missing is being read', async () => {
    const bible = failing('guideEntities');
    let answer = () => {};
    const { api, pickupsList } = session({ guideEntities: bible.api.guideEntities });
    open(api, SEARCH);
    const button = await shownAgain();
    await waitFor(() => expect(messages()).toHaveLength(1));
    const list = pickupsList.getMockImplementation()!;
    pickupsList.mockImplementation(() => new Promise((_, reject) => (answer = () => reject(new Error('the pickups file is locked')))));
    await waitFor(() => expect(said()).toHaveLength(1));
    act(() => said()[0].action!.onAction());
    // The Story Bible is not being read: a press still reads it, and does not ask for the pickups again.
    expect(button.getAttribute('aria-busy')).toBeNull();
    const asked = bible.asked.guideEntities.mock.calls.length;
    bible.down.now = false;
    fireEvent.click(button);
    expect(pickupsList).toHaveBeenCalledTimes(2);
    expect(bible.asked.guideEntities).toHaveBeenCalledTimes(asked + 1);
    await waitFor(() => expect(tints()).toBeGreaterThan(0));
    expect(again()).toBe(button);
    await act(async () => answer());
    pickupsList.mockImplementation(list);
    expect(again()).toBe(button);
    expect(notRead()).not.toBeNull();
  });

  it('during a take nothing comes or goes, and the message waits behind "Take saved"', async () => {
    const answers: { refuse: (reason: Error) => void }[] = [];
    const { api, pickupsList, down } = session();
    const list = pickupsList.getMockImplementation()!;
    pickupsList.mockImplementation(() => new Promise((_, reject) => answers.push({ refuse: reject })));
    open(api, SEARCH);
    await recordable();
    space();
    await screen.findByRole('button', { name: /^Stop$/ });
    await act(async () => answers.forEach(({ refuse }) => refuse(new Error('the pickups file is locked'))));
    expect(again()).toBeNull();
    expect(notRead()).toBeNull();
    expect(said()).toHaveLength(0);
    space();
    const button = await shownAgain();
    await waitFor(() => expect(said().map((toast) => toast.tone)).toEqual(['info']));
    expect(notRead()).not.toBeNull();
    // A take started with the Retry there leaves it, off, and lines read meanwhile are drawn once it ends.
    pickupsList.mockImplementation(list);
    down.now = false;
    const retry = said()[0].action!.onAction;
    await recordable();
    space();
    await screen.findByRole('button', { name: /^Stop$/ });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await act(async () => {
      retry();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect([lines(), again()]).toEqual([0, button]);
    space();
    await waitFor(() => expect(lines()).toBe(2));
    expect(again()).toBeNull();
  });
});

describe('the voice the chapter records on was not read', () => {
  it('names no voice, keeps the page’s Retry, and names the host’s voice once it is read', async () => {
    const chapterId = WIRE_CHAPTERS[0].id;
    const folders = createMockApi({}, { voiceFolders: true });
    await folders.boothVoiceSet(chapterId, '{V01CE-RABB1T}');
    const down = { now: true };
    const boothVoiceGet = async (id: string) => {
      if (down.now) throw new Error('REAPER did not answer');
      return folders.boothVoiceGet(id);
    };
    render(
      <BoothHost
        api={{ ...folders, boothVoiceGet } as NarrationApi}
        daw={dawFor('reaper')}
        journal={newJournal()}
        overlay={overlay}
        search={`?chapter=${chapterId}`}
      >
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()}>
            <BoothNextPage hasManuscript projectFolder="C:/Projects/Alice" navigate={vi.fn()} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </BoothHost>,
    );
    const button = await shownAgain();
    const control = () => document.querySelector('#bvoice')?.textContent;
    expect(control()).toContain('Voice not read');
    expect(control()).not.toContain('Narrator');
    const said = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The voice this chapter records on could not be read: '));
    await waitFor(() => expect(said()).toHaveLength(1));
    clearToasts();
    expect(again()).toBe(button);
    down.now = false;
    fireEvent.click(button);
    await waitFor(() => expect(again()).toBeNull());
    expect(control()).toContain('White Rabbit');
    await waitFor(() => expect(said()).toHaveLength(0));
  });

  it('during a take the control keeps its face and nothing is said until it has ended', async () => {
    const chapterId = WIRE_CHAPTERS[0].id;
    const folders = createMockApi({}, { voiceFolders: true });
    let refuse = () => {};
    const boothVoiceGet = () => new Promise<never>((_, reject) => (refuse = () => reject(new Error('REAPER did not answer'))));
    render(
      <BoothHost
        api={{ ...folders, boothVoiceGet, teleprompterStart: good.teleprompterStart, teleprompterState: good.teleprompterState } as NarrationApi}
        daw={dawFor('reaper', [chapterId])}
        journal={newJournal()}
        overlay={overlay}
        search={`?chapter=${chapterId}`}
      >
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()}>
            <BoothNextPage hasManuscript projectFolder="C:/Projects/Alice" navigate={vi.fn()} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </BoothHost>,
    );
    await waitFor(() => expect(document.querySelector('#bvoice')?.textContent).toContain('Narrator'));
    const control = () => document.querySelector('#bvoice')?.textContent;
    const said = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The voice this chapter records on could not be read: '));
    await recordable();
    space();
    await screen.findByRole('button', { name: /^Stop$/ });
    await act(async () => refuse());
    expect(control()).toContain('Narrator');
    expect(said()).toHaveLength(0);
    expect(again()).toBeNull();
    space();
    await shownAgain();
    expect(control()).toContain('Voice not read');
    // Behind "Take saved", not an error in its place.
    await waitFor(() => expect(said().map((toast) => toast.tone)).toEqual(['info']));
  });

  it('while a take is starting nothing is said until the start is over', async () => {
    const chapterId = WIRE_CHAPTERS[0].id;
    const folders = createMockApi({}, { voiceFolders: true });
    let refuse = () => {};
    let answer: (value: { outcome: 'refused'; message: string }) => void = () => {};
    const api = {
      ...folders,
      boothVoiceGet: () => new Promise<never>((_, reject) => (refuse = () => reject(new Error('REAPER did not answer')))),
      boothPunchTarget: () => new Promise((resolve) => (answer = resolve)),
    } as unknown as NarrationApi;
    render(
      <BoothHost api={api} daw={refusingDaw([chapterId])} journal={newJournal()} overlay={overlay} search={`?chapter=${chapterId}`}>
        <VoiceSetupProvider projectFolder="C:/Projects/Alice">
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()}>
            <BoothNextPage hasManuscript projectFolder="C:/Projects/Alice" navigate={vi.fn()} />
          </ChapterTrackStateProvider>
        </VoiceSetupProvider>
      </BoothHost>,
    );
    await waitFor(() => expect(document.querySelector('#bvoice')?.textContent).toContain('Narrator'));
    const said = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The voice this chapter records on could not be read: '));
    await recordable();
    fireEvent.click(document.querySelectorAll('[data-booth-text] [data-word]')[20]);
    space();
    await act(async () => refuse());
    expect(said()).toHaveLength(0);
    expect(again()).toBeNull();
    await act(async () => answer({ outcome: 'refused', message: 'Check the recording again.' }));
    await shownAgain();
    await waitFor(() => expect(said()).toHaveLength(1));
  });
});

describe('credits that could not be read', () => {
  const template = { id: 'o', kind: 'opening' as const, name: 'Opening', body: '[Title]' };
  const SET_UP = 'Set up credits in Settings';
  const credits = (read: 'creditsTemplates' | 'creditsPreview', answer: { words: number; text: string }) => {
    const down = { now: true };
    const guard =
      <T,>(name: string, value: T) =>
      async () => {
        if (name === read && down.now) throw new Error('database is locked');
        return value;
      };
    const api = {
      ...good,
      manuscriptChapters: async () => chaptersOf([creditsChapter('opening'), ...CHAPTERS]),
      creditsTemplates: guard('creditsTemplates', [template]),
      creditsPreview: guard('creditsPreview', { ...answer, unresolved: [] }),
    } as unknown as NarrationApi;
    return { api, down };
  };

  it.each(['creditsTemplates', 'creditsPreview'] as const)(
    '(%s) say so with a Retry that stays until they are, and never offer to set them up',
    async (read) => {
      const { api, down } = credits(read, { words: 3, text: 'This is Alice.' });
      open(api, '?chapter=credits-opening');
      await screen.findByRole('heading', { name: 'The credits could not be read' });
      expect(screen.getByText('Database is locked.').getAttribute('role')).toBe('alert');
      expect(screen.queryByRole('button', { name: SET_UP })).toBeNull();
      const button = screen.getByRole('button', { name: 'Retry' });
      button.focus();
      fireEvent.click(button);
      expect(button.getAttribute('aria-busy')).toBe('true');
      await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
      expect(document.activeElement).toBe(button);
      // The shell's <main> takes focus from a script.
      document.querySelector('main')!.tabIndex = -1;
      down.now = false;
      fireEvent.click(button);
      await waitFor(() => expect(document.querySelector('[data-booth-text]')?.textContent).toContain('This is Alice.'));
      expect(screen.queryByRole('heading', { name: 'The credits could not be read' })).toBeNull();
      expect(document.activeElement).not.toBe(document.body);
    },
  );

  it('read again with no text are the ones to set up', async () => {
    const { api, down } = credits('creditsTemplates', { words: 0, text: '' });
    open(api, '?chapter=credits-opening');
    const button = await screen.findByRole('button', { name: 'Retry' });
    down.now = false;
    fireEvent.click(button);
    await screen.findByRole('button', { name: SET_UP });
  });

  it('and are not in the list are not said to be missing either', async () => {
    const { api, down } = credits('creditsTemplates', { words: 3, text: 'This is Alice.' });
    let listed = false;
    open(
      { ...api, manuscriptChapters: async () => chaptersOf(listed ? [creditsChapter('opening'), ...CHAPTERS] : CHAPTERS) } as NarrationApi,
      '?chapter=credits-opening',
    );
    const button = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByRole('button', { name: SET_UP })).toBeNull();
    down.now = false;
    listed = true;
    fireEvent.click(button);
    await waitFor(() => expect(document.querySelector('[data-booth-text]')?.textContent).toContain('This is Alice.'));
  });

  it('are not said to be missing while the list is read more slowly than they are', async () => {
    const { api, down } = credits('creditsTemplates', { words: 3, text: 'This is Alice.' });
    let slow = false;
    let answerList = () => {};
    const manuscriptChapters = () =>
      slow
        ? new Promise((resolve) => (answerList = () => resolve(chaptersOf([creditsChapter('opening'), ...CHAPTERS]))))
        : Promise.resolve(chaptersOf(CHAPTERS));
    open({ ...api, manuscriptChapters } as NarrationApi, '?chapter=credits-opening');
    const button = await screen.findByRole('button', { name: 'Retry' });
    down.now = false;
    slow = true;
    fireEvent.click(button);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(screen.queryByRole('button', { name: SET_UP })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await act(async () => answerList());
    await waitFor(() => expect(document.querySelector('[data-booth-text]')?.textContent).toContain('This is Alice.'));
  });
});

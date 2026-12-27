// @vitest-environment jsdom
// A read that failed as the Booth opened comes back with one press of Retry, without leaving the Booth, and nothing on the page moves during a take (#4879).
//
//   each read fails once     'a failed read of … is said, and the page's Retry brings it back'
//   all of them fail         'one Retry reads all that failed, the voices' names included'
//   fails again              'a Retry that fails again stays, with the keyboard on it'
//   fails before a take      'a Retry there when a take starts stays put, off, and what is read meanwhile is drawn when the take ends'
//   fails during a take      'a read that fails during a take adds its Retry only when the take ends'
//   credits                  'credits that could not be read …', 'credits read again with no text …', 'credits left out of the list …'
//   huge, long, RTL          not tested: the button and its sentence hold no project text but the host's reason, which the toast cuts
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chaptersOf } from '../../../api/chaptersOf';
import { createMockApi } from '../../../api/mockApi';
import { WIRE_CHAPTERS } from '../../../api/mockFixtures';
import { overlay } from '../../../overlay/overlayService';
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

function open(api: NarrationApi, search = '?chapter=c1') {
  const daw = dawFor('reaper');
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay} search={search}>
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
    expect(messages()).toHaveLength(0);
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

describe('during a take nothing on the page comes or goes', () => {
  const stopTake = async () => {
    space();
    await screen.findByRole('button', { name: /^Record$/ });
  };
  const startTake = async () => {
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Record$/ }).disabled).toBe(false));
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

  it('a read that fails during a take adds its Retry only when the take ends', async () => {
    let refuse: (reason: Error) => void = () => {};
    const slow = { ...good, guideEntities: () => new Promise<never>((_, reject) => (refuse = reject)) } as NarrationApi;
    open(slow);
    await screen.findByText('Nobody', { exact: false });
    await startTake();
    await act(async () => refuse(new Error('database is locked')));
    expect(messages()).toHaveLength(1);
    expect(again()).toBeNull();
    await stopTake();
    await shownAgain();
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
});

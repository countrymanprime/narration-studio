// @vitest-environment jsdom
import type { EditCut } from '../../api/contracts/editCuts';
import type { Finding } from '../../api/contracts/findings';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { OWN_STEP } from './ownStep';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { USER_MESSAGE, WireError } from '../../api/wire/WireError';
import type { DawCapabilities } from '../../api/contracts/daw';
import { DAW_SETUPS, type DawSetupId } from '../../fixtures/daw';
import { resetOpenOnce } from '../connection/useOpenOnce';
import { providedCommands } from '../../input/commandProviders';
import { contextItemsFor } from '../../registries/context';
import { overlay } from '../../overlay/overlayService';
import { createJournal, type Journal } from '../../studio/journal/createJournal';
import { useStoreHandle } from '../../studio/StudioProvider';
import { createMockDawClient, type DawClient } from '../../ports/daw';
import type { ManuscriptChapter, NarrationApi } from '../../types';
import { clock } from '../../clock';
import { mockGuides } from '../../api/mockGuides';
import { useSelectionActions } from './bar/selectionActions';
import { drawSections } from './drawer/drawerSections';
import { useFlagActions } from './flags/flagActions';
import { EditingPage, type EditingPageProps } from './EditingPage';
import { useTakeControls } from './takes/takeControls';
import { saveEditingCursor } from './script/editingPlace';
import { CHAPTERS_WITH_CREDITS, dawFor, EditingHost, FINDING, newJournal, noAudioApi, pageApi } from './page/testPage';
import { buildDoc } from './model';
import { finding } from './cleanup/cleanupFixtures';
import { HEADING_LABELS, styledChapters, type HeadingStyle } from '../script/page/chapters/chapterFixtures';
import { chaptersOf } from '../../api/chaptersOf';

class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
}
const audios: FakeAudio[] = [];

/** The width every element measures, so the page root is wide or narrow. */
let width = 1440;

beforeEach(() => {
  resetOpenOnce();
  audios.length = 0;
  width = 1440;
  vi.stubGlobal(
    'Audio',
    class extends FakeAudio {
      constructor() {
        super();
        audios.push(this);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width,
    height: 800,
    top: 0,
    left: 0,
    right: width,
    bottom: 800,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }));
});
afterEach(() => {
  cleanup();
  act(() => {
    overlay.getSnapshot().dialogs.forEach((d) => (d.kind === 'confirm' ? d.answer(false) : d.close()));
    overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id));
  });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * `pageApi` over a host a test can move to another project: the chapter list is stamped with `host.folder` when its read starts, as the host stamps the
 * project it reads from (#4040). A test sets `host.folder` at the moment its host switches, before the page or the store hears of it.
 */
function switchableApi(folder: string, overrides: Partial<NarrationApi> = {}): { api: NarrationApi; host: { folder: string } } {
  const host = { folder };
  return { api: pageApi({ projectFolder: () => host.folder, ...overrides }), host };
}

type Options = Partial<EditingPageProps> & { setup?: DawSetupId; daw?: DawClient; api?: Partial<NarrationApi> & { heard?: boolean } };

/** The DAW dialog waits this long after the app opens before it opens by itself; the page tests that are not about it never see it. */
const NEVER = 1_000_000_000;

function mount({ setup = 'reaper', daw, api = {}, journal = newJournal(), ...props }: Options & { journal?: Journal } = {}) {
  const view = render(
    <EditingHost api={pageApi({ projectFolder: props.projectFolder, ...api })} daw={daw ?? dawFor(setup)} journal={journal}>
      <EditingPage hasManuscript dawConnectGraceMs={NEVER} {...props} />
    </EditingHost>,
  );
  return view;
}

// `hidden`: a connection dialog that opened by itself hides the page behind it from the accessibility tree, and the script is still what is being waited for.
const script = () => screen.findByRole('textbox', { name: 'Script with what was heard', hidden: true });
const cursorKey = () => screen.getByRole('textbox', { name: 'Script with what was heard' }).getAttribute('aria-activedescendant');
const word = (key: string) => document.querySelector<HTMLElement>(`[data-k="${key}"]`)!;
const codeOf = (key: string): string => (key.length === 1 ? `Key${key.toUpperCase()}` : key);
/** A key pressed with nothing focused, as the narrator reading on would. */
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key, code: codeOf(key), ...init });
  });
const drawerButton = () => screen.getByRole('button', { name: 'Clean up and effects' });

/** What App does with each bootstrap: tells the store which project the app is on, in the same commit as the page's new folder prop. */
function AppTellsStore({ folder }: { folder: string }) {
  const store = useStoreHandle();
  useEffect(() => store.setProject(folder), [store, folder]);
  return null;
}

/** Keeps the keys shown, as a press of the Keys button does (#5144). */
const showKeys = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
const keysText = () => document.querySelector('[data-keys-layer]')?.textContent ?? '';

describe('EditingPage', () => {
  it('shows in the chapter menu how far a chapter is now recorded, without being opened again', async () => {
    let percent = 20;
    mount({
      api: {
        manuscriptChapters: async () =>
          chaptersOf(
            CHAPTERS_WITH_CREDITS.map((c) => ({
              ...c,
              recordedSeconds: 60,
              recordedThrough: { paragraphId: 'p1', word: 0, percent, complete: false, confident: true, source: 'daw' as const },
            })),
          ),
      },
    });
    await script();
    fireEvent.click(screen.getByRole('button', { name: /Change chapter/ }));
    expect((await screen.findByRole('menu')).textContent).toContain('20%');
    percent = 45;
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(screen.getByRole('menu').textContent).toContain('45%'));
  });

  it('the-page-is-the-script', async () => {
    mount();
    await script();
    expect(screen.getByRole('heading', { level: 1, name: 'Editing' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Chapter' })).toBeTruthy();
    expect(screen.getByRole('group', { name: /What is marked\. Flagged by the small model/ })).toBeTruthy();
    expect(screen.getByRole('toolbar', { name: 'Playback and selection' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keys' })).toBeTruthy();
    // The transport says its keys, which is also how their labels find the buttons (#5144).
    expect(screen.getByRole('button', { name: 'Play from here' }).getAttribute('aria-keyshortcuts')).toBe('Space');
    expect(word('p1:3').textContent).toContain('quiet');
    expect(document.querySelector('#drawer')).toBeNull();
    expect(document.querySelector('#timeline')).toBeNull();
  });

  // #2820: the DAW tools menu is in the header, where a chapter is finished: its structure entries open the same dialogs as the Engine panel.
  it('offers the DAW tools in the header, with the structure entries', async () => {
    const user = userEvent.setup();
    mount();
    await script();
    const header = screen.getByRole('heading', { level: 1, name: 'Editing' }).closest('header')!;
    await user.click(within(header as HTMLElement).getByRole('button', { name: 'DAW tools' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Structure')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Create chapter regions/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Prepare chapter render/ })).toBeTruthy();
  });

  it('opens a chapter where the cursor was left, after leaving the page and after stepping away and back (#4090)', async () => {
    const user = userEvent.setup();
    mount({ projectFolder: '/place' });
    await script();
    await user.click(word('p1:3'));
    await waitFor(() => expect(cursorKey()).toBeTruthy());
    const left = cursorKey();
    cleanup();
    mount({ projectFolder: '/place' });
    await script();
    expect(cursorKey()).toBe(left);
    // A step to the next chapter and back.
    press('ArrowDown', { altKey: true });
    await screen.findByText('This chapter has no text yet.');
    press('ArrowUp', { altKey: true });
    await script();
    expect(cursorKey()).toBe(left);
    // A link that names a place this chapter does not have still wins: nothing is restored under it.
    cleanup();
    mount({ projectFolder: '/place', chapterId: 'c1', passageId: 'nowhere' });
    await script();
    expect(cursorKey()).toBeNull();
    // Another project's chapter with the same id opens at its top.
    cleanup();
    mount({ projectFolder: '/other' });
    await script();
    expect(cursorKey()).toBeNull();
  });

  it('opens at the top when the word that was kept is no longer in the text (#4090)', async () => {
    saveEditingCursor('/gone', 'c1', 'p9:99');
    mount({ projectFolder: '/gone' });
    await script();
    expect(cursorKey()).toBeNull();
  });

  it('no-manuscript-and-no-text-states', async () => {
    mount({ hasManuscript: false });
    expect(screen.getByText(/This project has no manuscript yet/)).toBeTruthy();
    // The page keeps its level-one heading, as the loaded page's header has it (axe's page-has-heading-one).
    expect(screen.getByRole('heading', { level: 1, name: 'Editing' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Script editor' })).toBeNull();
    cleanup();
    mount({ chapterId: 'c2' });
    expect(await screen.findByText('This chapter has no text yet.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('the DAW goes to the chapter that opens, once, and nowhere when the setting is off', async () => {
    const dawGoToChapter = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ chapterId: 'c1', api: { dawGoToChapter } });
    await script();
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledExactlyOnceWith('c1', 'start', 0));
    cleanup();
    const off = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const settingOff = {
      Booth: [
        {
          key: 'follow_chapter_in_daw',
          label: 'x',
          kind: 'bool',
          choices: [],
          value: 'false',
          isSet: true,
          effectiveValue: 'false',
          effectiveSource: 'repo default',
        },
      ],
    };
    mount({ chapterId: 'c1', api: { dawGoToChapter: off, settingsForScope: async () => settingOff as never } });
    await script();
    await act(async () => {});
    expect(off).not.toHaveBeenCalled();
  });

  it('stepping to another chapter sends the DAW there once', async () => {
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ api: { dawGoToChapter } });
    await script();
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await screen.findByText('This chapter has no text yet.');
    await act(async () => {});
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(dawGoToChapter.mock.calls.map((call) => call[0])).toEqual(['c1', 'c2']);
  });

  it('opens on the chapter the narrator was last on in this project, and sends the DAW there (a restart, #3428 A12)', async () => {
    window.localStorage.setItem('narration.proof.lastChapter./proj', 'c2');
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ projectFolder: '/proj', api: { dawGoToChapter } });
    await screen.findByText('This chapter has no text yet.');
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledExactlyOnceWith('c2', 'start', 0));
    cleanup();
    // A chapter the book no longer has, and another project, open the first chapter as before.
    window.localStorage.setItem('narration.proof.lastChapter./proj', 'gone');
    const first = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ projectFolder: '/proj', api: { dawGoToChapter: first } });
    await script();
    await waitFor(() => expect(first).toHaveBeenCalledExactlyOnceWith('c1', 'start', 0));
    window.localStorage.clear();
  });

  it('puts the DAW back on the chapter when the window regains focus and the narrator selected something else', async () => {
    const dawGoToChapter = vi.fn(async (_chapterId: string, _where: string, _seconds: number) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const dawPlace = vi.fn(async () => ({ ok: true, message: '', chapterId: 'c9', selected: 1, cursor: 7 }));
    mount({ chapterId: 'c1', api: { dawGoToChapter, dawPlace } });
    await script();
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledTimes(1));
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(dawGoToChapter).toHaveBeenLastCalledWith('c1', 'at', 7));
    expect(dawGoToChapter).toHaveBeenCalledTimes(2);
  });

  it("shares the project's last chapter with every chapter page: opens on the one Proof or the Booth left, and what it shows becomes it", async () => {
    window.localStorage.setItem('narration.proof.lastChapter./proj', 'c2');
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ projectFolder: '/proj', api: { dawGoToChapter } });
    await screen.findByText('This chapter has no text yet.');
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledExactlyOnceWith('c2', 'start', 0));
    expect(window.localStorage.getItem('narration.proof.lastChapter./proj')).toBe('c2');
    window.localStorage.clear();
  });

  it('an address wins over the remembered chapter, and a bad address opens the first chapter and sends the DAW there', async () => {
    window.localStorage.setItem('narration.proof.lastChapter./proj', 'c2');
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ projectFolder: '/proj', chapterId: 'nope', api: { dawGoToChapter } });
    await script();
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledExactlyOnceWith('c1', 'start', 0));
    window.localStorage.clear();
  });

  it('a remembered value that is not a chapter of the book opens the first chapter', async () => {
    window.localStorage.setItem('narration.proof.lastChapter./proj', '{"x":[1');
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ projectFolder: '/proj', api: { dawGoToChapter } });
    await script();
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledExactlyOnceWith('c1', 'start', 0));
    window.localStorage.clear();
  });

  it('reads the chapter list once for the page and everything beside it, and again when the project folder changes', async () => {
    const { api, host } = switchableApi('/a');
    const read = vi.spyOn(api, 'manuscriptChapters');
    const tree = (projectFolder: string) => (
      <EditingHost api={api} daw={dawFor('reaper')} journal={newJournal()}>
        <AppTellsStore folder={projectFolder} />
        <EditingPage hasManuscript dawConnectGraceMs={NEVER} projectFolder={projectFolder} chapterId="c2" />
      </EditingHost>
    );
    const view = render(tree('/a'));
    await screen.findByText('This chapter has no text yet.');
    expect(read).toHaveBeenCalledTimes(1);
    host.folder = '/b';
    view.rerender(tree('/b'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    window.localStorage.clear();
  });

  describe('the chapter list it read is the shared one, for its project (#3658, #3998)', () => {
    const chapterOf = (id: string, title: string, index: number) =>
      ({ id, title, index, wordCount: 10, status: 'not_started', contentKind: 'narration' }) as ManuscriptChapter;
    const storeRef: { current: ReturnType<typeof useStoreHandle> | null } = { current: null };
    function Probe() {
      storeRef.current = useStoreHandle();
      return null;
    }
    const treeFor = (api: NarrationApi, projectFolder: string, chapterId?: string) => (
      <EditingHost api={api} daw={dawFor('reaper')} journal={newJournal()}>
        <Probe />
        <AppTellsStore folder={projectFolder} />
        <EditingPage hasManuscript dawConnectGraceMs={NEVER} projectFolder={projectFolder} chapterId={chapterId} />
      </EditingHost>
    );

    it('keeps the chapter on screen, and the saved one, when the store later lists it differently (a re-split)', async () => {
      let list = [chapterOf('c1', 'Chapter One', 0), chapterOf('c2', 'Chapter Two', 1)];
      const api = pageApi({ projectFolder: '/p', manuscriptChapters: async () => chaptersOf(list) });
      window.localStorage.setItem('narration.proof.lastChapter./p', 'c1'); // the narrator's own earlier pick
      render(treeFor(api, '/p', 'c1'));
      await screen.findByRole('button', { name: /Change chapter/ });
      list = [chapterOf('c1a', 'Chapter One (part 1)', 0), chapterOf('c1b', 'Chapter One (part 2)', 1), chapterOf('c2', 'Chapter Two', 2)];
      await act(async () => storeRef.current!.load('chapters'));
      await act(async () => {});
      expect(screen.queryByText('Chapter One (part 1)')).toBeNull();
      expect(window.localStorage.getItem('narration.proof.lastChapter./p')).toBe('c1');
      window.localStorage.clear();
    });

    it("saves nothing under the old folder when the store resets before the folder prop changes, then reads the new project's list for the new folder (R10-1)", async () => {
      let list = [chapterOf('a1', 'Alpha One', 0), chapterOf('a2', 'Alpha Two', 1)];
      const read = vi.fn(async () => chaptersOf(list));
      const { api, host } = switchableApi('/a', { manuscriptChapters: read });
      window.localStorage.setItem('narration.proof.lastChapter./a', 'a2');
      const view = render(treeFor(api, '/a'));
      await screen.findByText('This chapter has no text yet.');
      list = [chapterOf('b1', 'Beta One', 0), chapterOf('b2', 'Beta Two', 1)];
      host.folder = '/b';
      // system:attached first: the store is emptied and waits for the bootstrap; nothing is read for the old folder.
      act(() => storeRef.current!.reset());
      await act(async () => {});
      expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBe('a2');
      view.rerender(treeFor(api, '/b'));
      await act(async () => {});
      expect(window.localStorage.getItem('narration.proof.lastChapter./b')).toBeNull(); // the first chapter it fell back to is not kept
      expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBe('a2');
      window.localStorage.clear();
    });

    it("serves the old project's held list under the new folder never: the folder prop changes before the store resets (R10-10)", async () => {
      let list = [chapterOf('a1', 'Alpha One', 0), chapterOf('a2', 'Alpha Two', 1)];
      const { api, host } = switchableApi('/a', { manuscriptChapters: async () => chaptersOf(list) });
      const view = render(treeFor(api, '/a'));
      await screen.findByText('This chapter has no text yet.');
      list = [chapterOf('b1', 'Beta One', 0), chapterOf('b2', 'Beta Two', 1)];
      host.folder = '/b';
      view.rerender(treeFor(api, '/b'));
      await act(async () => {});
      expect(window.localStorage.getItem('narration.proof.lastChapter./b')).toBeNull(); // the first chapter it fell back to is not kept
      expect(window.localStorage.getItem('narration.proof.lastChapter./b')).not.toBe('a1');
      window.localStorage.clear();
    });

    it("draws no chapter of the old project, and says nothing of a project change, while the new project's list is read (qa breaks 1 and 2)", async () => {
      let releaseB = () => {};
      const gate = new Promise<void>((resolve) => (releaseB = resolve));
      let project: 'a' | 'b' = 'a';
      const { api, host } = switchableApi('/a', {
        manuscriptChapters: async () => {
          if (project === 'b') await gate;
          return project === 'a' ? chaptersOf([chapterOf('a1', 'Alpha One', 0)]) : chaptersOf([chapterOf('b1', 'Beta One', 0)]);
        },
      });
      const view = render(treeFor(api, '/a'));
      await screen.findByText('This chapter has no text yet.');
      project = 'b';
      host.folder = '/b';
      act(() => storeRef.current!.reset()); // system:attached first
      view.rerender(treeFor(api, '/b'));
      await act(async () => {});
      expect(screen.queryByText('Alpha One')).toBeNull();
      expect(screen.queryByText(/project changed/i)).toBeNull();
      await act(async () => releaseB());
      await act(async () => {});
      expect(window.localStorage.getItem('narration.proof.lastChapter./b')).toBeNull(); // the first chapter it fell back to is not kept
      window.localStorage.clear();
    });

    it("a re-attach of the same project while the page's read is out shows the list, not a project-changed error (R10-4)", async () => {
      let release = () => {};
      let first = true;
      const api = pageApi({
        projectFolder: '/a',
        manuscriptChapters: async () => {
          if (first) {
            first = false;
            await new Promise<void>((resolve) => (release = resolve));
          }
          return chaptersOf([chapterOf('a1', 'Alpha One', 0), chapterOf('a2', 'Alpha Two', 1)]);
        },
      });
      render(treeFor(api, '/a'));
      await act(async () => {});
      act(() => storeRef.current!.reset());
      await act(async () => release());
      await act(async () => {
        storeRef.current!.setProject('/a');
      });
      await screen.findByText('This chapter has no text yet.');
      expect(screen.queryByText(/project changed/i)).toBeNull();
      window.localStorage.clear();
    });
  });

  it("keeps nothing from an address, and never the old project's chapter under a new project folder", async () => {
    const { api, host } = switchableApi('/a');
    const tree = (projectFolder: string) => (
      <EditingHost api={api} daw={dawFor('reaper')} journal={newJournal()}>
        <AppTellsStore folder={projectFolder} />
        <EditingPage hasManuscript dawConnectGraceMs={NEVER} projectFolder={projectFolder} chapterId="c2" />
      </EditingHost>
    );
    const view = render(tree('/a'));
    await screen.findByText('This chapter has no text yet.');
    // An address names a chapter; reading it keeps nothing, under either project.
    expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBeNull();
    host.folder = '/b';
    view.rerender(tree('/b'));
    await act(async () => {});
    expect(window.localStorage.getItem('narration.proof.lastChapter./b')).toBeNull();
    expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBeNull();
    window.localStorage.clear();
  });

  it('two quick Next clicks end on the newest chapter: the DAW is last sent there and that is the one kept', async () => {
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    mount({ projectFolder: '/proj', chapterId: 's1', api: { dawGoToChapter, manuscriptChapters: async () => chaptersOf(styledChapters('numbered', 5)) } });
    await screen.findByRole('button', { name: /Change chapter/ });
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(dawGoToChapter.mock.calls.at(-1)?.[0]).toBe('s3'));
    await waitFor(() => expect(window.localStorage.getItem('narration.proof.lastChapter./proj')).toBe('s3'));
    expect(dawGoToChapter.mock.calls.map((call) => call[0])).not.toContain('s4');
    window.localStorage.clear();
  });

  it("a project switch opens the other project's own chapter, not the one the first project was on", async () => {
    window.localStorage.setItem('narration.proof.lastChapter./a', 's2');
    window.localStorage.setItem('narration.proof.lastChapter./b', 's4');
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { api, host } = switchableApi('/a', { dawGoToChapter, manuscriptChapters: async () => chaptersOf(styledChapters('numbered', 5)) });
    const tree = (projectFolder: string) => (
      <EditingHost api={api} daw={dawFor('reaper')} journal={newJournal()}>
        <AppTellsStore folder={projectFolder} />
        <EditingPage hasManuscript dawConnectGraceMs={NEVER} projectFolder={projectFolder} />
      </EditingHost>
    );
    const view = render(tree('/a'));
    await waitFor(() => expect(dawGoToChapter.mock.calls.at(-1)?.[0]).toBe('s2'));
    host.folder = '/b';
    view.rerender(tree('/b'));
    await waitFor(() => expect(dawGoToChapter.mock.calls.at(-1)?.[0]).toBe('s4'));
    await waitFor(() => expect(window.localStorage.getItem('narration.proof.lastChapter./b')).toBe('s4'));
    expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBe('s2');
    window.localStorage.clear();
  });

  it("a project switch after choosing a chapter opens the other project's remembered chapter and does not overwrite it", async () => {
    window.localStorage.setItem('narration.proof.lastChapter./b', 's4');
    const dawGoToChapter = vi.fn(async (_chapterId: string) => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { api, host } = switchableApi('/a', { dawGoToChapter, manuscriptChapters: async () => chaptersOf(styledChapters('numbered', 5)) });
    const tree = (projectFolder: string) => (
      <EditingHost api={api} daw={dawFor('reaper')} journal={newJournal()}>
        <AppTellsStore folder={projectFolder} />
        <EditingPage hasManuscript dawConnectGraceMs={NEVER} projectFolder={projectFolder} />
      </EditingHost>
    );
    const view = render(tree('/a'));
    await screen.findByRole('button', { name: /Change chapter/ });
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBe('s2'));
    host.folder = '/b';
    view.rerender(tree('/b'));
    await waitFor(() => expect(dawGoToChapter.mock.calls.at(-1)?.[0]).toBe('s4'));
    await act(async () => {});
    expect(window.localStorage.getItem('narration.proof.lastChapter./b')).toBe('s4');
    expect(window.localStorage.getItem('narration.proof.lastChapter./a')).toBe('s2');
    window.localStorage.clear();
  });

  it('remembers the chapter it is on for the project', async () => {
    mount({ projectFolder: '/proj' });
    await script();
    // Opening on the first chapter, nobody's choice, keeps nothing: it would move every other page of the project.
    expect(window.localStorage.getItem('narration.proof.lastChapter./proj')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(window.localStorage.getItem('narration.proof.lastChapter./proj')).toBe('c2'));
    window.localStorage.clear();
  });

  // #4303: the script is on the page as soon as it is read; whether the chapter has audio waits for the tracks, and until they answer the page says it is reading them,
  // never that there is no audio.
  it('paints the script while the tracks have not been read, without claiming there is no audio', async () => {
    const never = () => new Promise<never>(() => {});
    mount({ api: { heard: false, tracksLive: never, chapterTrackMapList: never } });
    const box = await script();
    expect(within(box).getAllByText(/Garden/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Reading tracks…').length).toBeGreaterThan(0);
    expect(screen.queryByText('No audio to edit')).toBeNull();
    expect(screen.queryByText('Not transcribed yet')).toBeNull();
    expect(document.querySelector('#noaudio')).toBeNull();
  });

  // The same wait, from the keyboard and the pointer: the held-off Play says why, the page's own way (a toast), and the word tools say the tracks are being read.
  it('answers Space and a press of the held-off Play with the reading reason, and describes it', async () => {
    const never = () => new Promise<never>(() => {});
    mount({ api: { heard: false, tracksLive: never, chapterTrackMapList: never } });
    await script();
    const play = await screen.findByRole('button', { name: 'Play from here' });
    expect(play.getAttribute('aria-disabled')).toBe('true');
    expect(play.getAttribute('aria-description')).toBe('Reading tracks…');
    fireEvent.click(play);
    expect((await screen.findAllByText('Reading tracks…')).length).toBeGreaterThan(1);
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(screen.queryByText('Nothing has been transcribed yet.')).toBeNull();
  });

  // A fresh launch whose tracks could not be read at all: the dock gives the shared sentence, not that the chapter is not transcribed (it is).
  it('says the tracks could not be read in the waveform dock, not that the chapter is not transcribed', async () => {
    mount({ api: { heard: false, tracksLive: () => Promise.reject(new Error('REAPER went away')) } });
    await script();
    const dock = await screen.findByRole('region', { name: 'Waveform of the chapter' });
    await waitFor(() => expect(dock.textContent).toContain('The tracks could not be read'));
    expect(dock.textContent).not.toMatch(/not transcribed yet/);
  });

  it('not-transcribed-state', async () => {
    mount({ api: { heard: false } });
    await script();
    // The text is on the page before the tracks say whether the chapter has audio; it is then not transcribed.
    expect((await screen.findAllByText('Not transcribed yet')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('group', { name: /What is marked/ })).toBeNull();
    expect(document.querySelectorAll('[data-st="mis"], [data-st="extra"]')).toHaveLength(0);
  });

  it('a-chapter-never-checked-offers-to-check-its-recording-and-reads-again-when-the-check-closes', async () => {
    const api = pageApi({ heard: false });
    const workspaceAlignment = vi.spyOn(api, 'workspaceAlignment');
    mount({ api });
    await script();
    const first = workspaceAlignment.mock.calls.length;
    fireEvent.click(await screen.findByRole('button', { name: 'Check recordings' }));
    // The one recording check: the Check recordings dialog, the same one Proof, Pickups and Production open.
    const panel = await screen.findByRole('dialog', { name: 'Check recordings' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(workspaceAlignment.mock.calls.length).toBeGreaterThan(first));
  });

  describe('a-chapter-with-no-audio-says-why-and-where-to-fix-it', () => {
    const unlinked = noAudioApi('unlinked');
    const banner = () => document.querySelector<HTMLElement>('#noaudio');
    const shown = () =>
      waitFor(() => {
        const note = banner();
        expect(note).not.toBeNull();
        return note!;
      });
    /** What the header's mark says when it is pressed. */
    const why = async () => {
      fireEvent.click(within(await shown()).getByRole('button'));
      return (await screen.findByRole('dialog')).textContent;
    };

    // As the app drives the page: a step changes the address, which drops a link's parameters, and the host answers late.
    it('a step from a link opens no dialog, and another address after it asks again (#4643)', async () => {
      const links = async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return unlinked.chapterTrackMapList!();
      };
      const api = pageApi({ ...unlinked, chapterTrackMapList: links });
      const daw = dawFor('reaper');
      const journal = newJournal();
      let go: (address: { chapterId: string; findingId?: string }) => void = () => {};
      function App() {
        const [address, setAddress] = useState<{ chapterId: string; findingId?: string }>({ chapterId: 'c1', findingId: FINDING.id });
        go = setAddress;
        return (
          <EditingHost api={api} daw={daw} journal={journal}>
            <EditingPage hasManuscript dawConnectGraceMs={NEVER} {...address} onChapter={(chapterId) => setAddress({ chapterId })} />
          </EditingHost>
        );
      }
      render(<App />);
      await closeDialog();
      press('ArrowDown', { altKey: true });
      await screen.findByRole('button', { name: /Chapter: Chapter Two/ });
      await shown();
      expect(screen.queryByRole('dialog')).toBeNull();
      press('ArrowUp', { altKey: true });
      await screen.findByRole('button', { name: /Chapter: Chapter One/ });
      act(() => go({ chapterId: 'c2' }));
      await dialog();
    });

    it('Check recordings in the header is off, with its reason, while the chapter has no audio (#4042)', async () => {
      mount({ api: unlinked });
      await shown();
      await closeDialog(); // the link dialog opens by itself on a chapter with no track
      const check = screen.getByRole('button', { name: 'Check recordings' });
      await waitFor(() => expect(check.getAttribute('aria-disabled')).toBe('true'));
      fireEvent.click(check);
      expect(screen.queryByRole('dialog', { name: 'Check recordings' })).toBeNull();
    });

    const dialog = () => screen.findByRole('dialog');
    const closeDialog = async () => {
      const open = await dialog();
      fireEvent.click(within(open).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    const track = (guid: string, name: string, index: number) => ({ guid, name, index, depth: 0, isFolder: false, hasAudio: true });
    const match = (over: Partial<Awaited<ReturnType<NarrationApi['chapterTrackMatch']>>> = {}) => ({
      chapterId: 'c1',
      chapterTitle: 'Chapter One',
      projectFile: 'C:/p.rpp',
      savedAt: '2026-09-01T12:00:00Z',
      status: 'matched' as const,
      track: null,
      candidates: [],
      warnings: [],
      tracks: [track('{T-A}', 'Intro', 0), track('{T-B}', 'Chapter One', 1), track('{T-C}', 'Chapter Two', 2)],
      recordedEnd: null,
      ...over,
    });
    const best = { trackGuid: '{T-B}', trackName: 'Chapter One', trackIndex: 1, score: 1, source: 'track-name' as const, region: null };

    // #3732: the question's tracks are read while the page is still reading, as on the Booth, not only once the question is up.
    it('reads the tracks ahead for a chapter with no track, before the question opens', async () => {
      const chapterTrackMatch = vi.fn(async () => match({ track: best, candidates: [best] }));
      // A popup held open keeps the question from opening, so the only read there can be is the page's own.
      const popup = document.body.appendChild(Object.assign(document.createElement('div'), { role: 'menu' }));
      mount({ projectFolder: 'C:/ahead', api: { ...unlinked, chapterTrackMatch } });
      await waitFor(() => expect(chapterTrackMatch).toHaveBeenCalled());
      expect(screen.queryByText('Chapter One is not linked to a track')).toBeNull();
      popup.remove();
    });

    it('no track linked: the script is plain, nothing is boxed "not read", and a dialog opens by itself to link the chapter', async () => {
      mount({ api: { ...unlinked, chapterTrackMatch: async () => match({ track: best, candidates: [best] }) } });
      await script();
      const open = await dialog();
      expect(within(open).getByText('Chapter One is not linked to a track')).toBeTruthy();
      expect(open.textContent).toMatch(/no audio to edit/);
      await closeDialog();
      const mark = await shown();
      expect(mark.textContent).toBe('Not linked to a track');
      expect(document.querySelectorAll('[data-mark="miss"]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-k]').length).toBeGreaterThan(0);
      expect(screen.queryByRole('group', { name: /What is marked/ })).toBeNull();
      expect(screen.queryByText('Not transcribed yet')).toBeNull();
      expect(screen.getByText('No audio to edit')).toBeTruthy();
    });

    it('opens by itself once for the chapter: the mark reopens it, and moving off the chapter and back does not', async () => {
      mount({ api: { ...unlinked, chapterTrackMatch: async () => match() } });
      await script();
      await closeDialog();
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(within(await shown()).getByRole('button', { name: /Not linked to a track/ }));
      expect(await dialog()).toBeTruthy();
    });

    it('does not take the keyboard from a control the narrator is already on when the links arrive late: the mark is there to open it', async () => {
      // #4303: the page paints from the copy of the last run before the links are read, so the dialog can come while the narrator works.
      let arrive: () => void = () => {};
      const gate = new Promise<void>((resolve) => (arrive = resolve));
      mount({
        api: {
          ...unlinked,
          chapterTrackMapList: async () => {
            await gate;
            return { documentId: 'd', mappings: [] };
          },
          chapterTrackMatch: async () => match(),
        },
      });
      await script();
      const button = await screen.findByRole('button', { name: 'Clean up and effects' });
      button.focus();
      expect(document.activeElement).toBe(button);
      arrive();
      const mark = await shown();
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(button);
      fireEvent.click(within(mark).getByRole('button', { name: /Not linked to a track/ }));
      expect(await dialog()).toBeTruthy();
    });

    it('does not take the keyboard from an open DAW tools menu when the links arrive late', async () => {
      let arrive: () => void = () => {};
      const gate = new Promise<void>((resolve) => (arrive = resolve));
      const user = userEvent.setup();
      mount({
        api: {
          ...unlinked,
          chapterTrackMapList: async () => {
            await gate;
            return { documentId: 'd', mappings: [] };
          },
          chapterTrackMatch: async () => match(),
        },
      });
      await script();
      await user.click(await screen.findByRole('button', { name: 'DAW tools' }));
      const menu = await screen.findByRole('menu');
      // The menu library moves focus into the popup a frame after it mounts; the narrator is on the menu only once it has, and the links must arrive after that.
      await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
      arrive();
      await shown();
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(menu.contains(document.activeElement)).toBe(true);
    });

    it('preselects the best match, lists every track the host found, and links the chosen one in place, then reads the chapter again', async () => {
      const whole = pageApi();
      let linked = false;
      const chapterTrackSet = vi.fn(async (chapterId: string, trackGuid: string) => {
        linked = true;
        return { documentId: 'd', link: { trackGuid, chapterId, chapterTitle: 'Chapter One', confirmedAt: '' }, displaced: null, mappings: [] };
      });
      mount({
        api: {
          chapterTrackMapList: async () => (linked ? await whole.chapterTrackMapList() : { documentId: 'd', mappings: [] }),
          workspaceAlignment: async (chapterId: string) => (linked ? await whole.workspaceAlignment(chapterId) : await unlinked.workspaceAlignment!(chapterId)),
          chapterTrackMatch: async () => match({ track: best, candidates: [best] }),
          chapterTrackSet,
        },
      });
      await script();
      const open = await dialog();
      const select = (await within(open).findByRole('combobox', { name: 'Track for Chapter One' })) as HTMLSelectElement;
      // The best match heads the list under its own heading and is the one chosen; every other track follows.
      expect(select.value).toBe('{T-B}');
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Chapter One', 'Intro', 'Chapter Two']);
      expect(within(select).getByRole('group', { name: 'Best match' })).toBeTruthy();
      fireEvent.click(within(open).getByRole('button', { name: 'Link track' }));
      await waitFor(() => expect(chapterTrackSet).toHaveBeenCalledWith('c1', '{T-B}'));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(banner()).toBeNull());
      expect(document.querySelector('[data-mark="mis"]')).not.toBeNull();
    });

    it('says a refused link as a toast and keeps the dialog open', async () => {
      mount({
        api: {
          ...unlinked,
          chapterTrackMatch: async () => match({ track: best, candidates: [best] }),
          chapterTrackSet: async () => Promise.reject(new Error('The chapter is not in the manuscript.')),
        },
      });
      await script();
      const open = await dialog();
      await within(open).findByRole('combobox');
      fireEvent.click(within(open).getByRole('button', { name: 'Link track' }));
      await waitFor(() =>
        expect(overlay.getSnapshot().toasts.some((t) => /The link could not be made: .*The chapter is not in the manuscript\./.test(t.text))).toBe(true),
      );
      expect(within(open).queryByRole('alert')).toBeNull();
    });

    it('says when the saved project has no tracks, and a failed read of them, each with Check again', async () => {
      let tracks = true;
      mount({
        api: {
          ...unlinked,
          chapterTrackMatch: async () => (tracks ? match({ tracks: [] }) : Promise.reject(new Error('The project file could not be read.'))),
        },
      });
      await script();
      const open = await dialog();
      expect(await within(open).findByText(/has no tracks yet/)).toBeTruthy();
      expect(within(open).queryByRole('combobox')).toBeNull();
      tracks = false;
      fireEvent.click(within(open).getByRole('button', { name: 'Check again' }));
      // A re-read that fails is said in a message, on the dialog's own topic (#3732).
      await waitFor(() =>
        expect(overlay.getSnapshot().toasts.find((toast) => toast.topic === 'chapter-link-reread')?.text).toContain('The project file could not be read.'),
      );
    });

    it('reads the chapter again when the window is focused while it has no audio, so a link made in REAPER or the engine panel opens it', async () => {
      const whole = pageApi();
      let linked = false;
      mount({
        api: {
          chapterTrackMapList: async () => (linked ? await whole.chapterTrackMapList() : { documentId: 'd', mappings: [] }),
          workspaceAlignment: async (chapterId: string) => (linked ? await whole.workspaceAlignment(chapterId) : await unlinked.workspaceAlignment!(chapterId)),
          chapterTrackMatch: async () => match(),
          // A link made elsewhere writes the project's link file, which is what the stamp a returning window checks is made of.
          tracksStamp: async () => ({ saved: linked ? '0000000000000001' : '0000000000000000', live: 'absent' as const, revision: '' }),
        },
      });
      await script();
      await closeDialog();
      linked = true;
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await waitFor(() => expect(banner()).toBeNull());
      expect(document.querySelector('[data-mark="mis"]')).not.toBeNull();
    });

    it('a linked track that is missing is the dialog’s, and one with nothing on it is the banner’s', async () => {
      mount({ api: { ...noAudioApi('missing'), chapterTrackMatch: async () => match() } });
      await script();
      const open = await dialog();
      expect(within(open).getByText('Chapter One’s track is not in the project')).toBeTruthy();
      expect(open.textContent).toMatch(/Linking a track replaces the old link/);
      // The footer is the missing case's, not the unlinked one's "to be linked" (#3394).
      expect(within(open).getByRole('status').textContent).toBe('Waiting for Chapter One to be linked to a track that is in the project.');
      // The chip says the same word as the Engine list (#3394), not the plain unlinked state's.
      expect(document.body.textContent).toContain('Track missing');
      expect(document.querySelector('#noaudio')?.textContent).not.toContain('Not linked');
      cleanup();
      mount({ api: noAudioApi('empty') });
      await script();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await why()).toMatch(/track has no audio on it/);
    });

    it('a chapter with its track and its words has no banner, and the words keep their marks', async () => {
      mount();
      await script();
      expect(banner()).toBeNull();
      expect(document.querySelector('[data-mark="mis"]')).not.toBeNull();
    });

    it('the built-in recorder, which has no track to link, points at recording instead', async () => {
      mount({ setup: 'builtin', api: unlinked });
      await script();
      expect((await shown()).textContent).toContain('Not recorded');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await why()).toMatch(/Nothing is recorded for Chapter One yet/);
    });
  });

  describe('daw-off-dialog-is-read-only-and-plays-still-work', () => {
    const dawDialog = () => screen.findByRole('dialog');
    // The DAW's state is a toast on its own topic (#4060), no mark in the page.
    const dawToast = () => overlay.getSnapshot().toasts.find((toast) => toast.topic === 'daw-connection');
    beforeEach(() => overlay.dismissTopic('daw-connection'));

    // Changed again by the owner's decision on #2251 item 32: with REAPER linked and not answering, Play plays the files in the app and says why.
    it('shows the capability’s sentence with Start and Check again in a dialog, disables the edits, and plays in the app with a notice', async () => {
      const toast = vi.spyOn(overlay, 'toast');
      mount({ setup: 'reaper-off', dawConnectGraceMs: 0 });
      await script();
      const open = await dawDialog();
      // With Start there, the dialog does not send the narrator to open the DAW by hand (#5053).
      expect(open.textContent).toContain('REAPER is not running or not connected. Start it here; the app connects by itself.');
      expect(within(open).getByRole('button', { name: 'Check again' })).toBeTruthy();
      expect(within(open).getByRole('button', { name: 'Start REAPER' })).toBeTruthy();
      expect(within(open).getByText(/You can look at takes, findings and effects/)).toBeTruthy();
      fireEvent.click(within(open).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      fireEvent.mouseDown(word('p1:1'), { button: 0, detail: 2 });
      const bar = screen.getByRole('toolbar', { name: 'Playback and selection' });
      const del = await within(bar).findByRole('button', { name: /Delete/ });
      await waitFor(() => expect(del.getAttribute('aria-disabled') === 'true' || (del as HTMLButtonElement).disabled).toBe(true));
      fireEvent.click(within(bar).getByRole('button', { name: 'Play the selection' }));
      await waitFor(() => expect(toast.mock.calls.some(([text]) => String(text).includes('Played in the app instead.'))).toBe(true));
      expect(audios.some((a) => a.play.mock.calls.length > 0)).toBe(true);
    });

    // No modal the narrator did not ask for while a play runs (#4056): it would take Space from them.
    it('does not open over a running play and does not take the keyboard from Space; the message still offers it', async () => {
      mount({ setup: 'reaper-off', dawConnectGraceMs: 2000 });
      await script();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Play from here' }).getAttribute('aria-disabled')).not.toBe('true'));
      press(' ', { code: 'Space' });
      await waitFor(() => expect(audios.some((a) => a.play.mock.calls.length > 0)).toBe(true));
      // The app's own time to connect is over: this is when the dialog would open.
      await waitFor(() => expect(dawToast()?.text ?? 'Connecting').not.toContain('Connecting'), { timeout: 4000 });
      expect(dawToast()?.action?.label).toBe('Show details');
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
      const pauses = audios.reduce((count, a) => count + a.pause.mock.calls.length, 0);
      press(' ', { code: 'Space' });
      expect(audios.reduce((count, a) => count + a.pause.mock.calls.length, 0)).toBeGreaterThan(pauses);
      // Nor at the pause: that would take the next Space.
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
      act(() => dawToast()!.action!.onAction());
      expect(await dawDialog()).toBeTruthy();
    });

    it('draws no red banner and no mark in the page: a toast says it and its Show details reopens the dialog', async () => {
      mount({ setup: 'reaper-off', dawConnectGraceMs: 0 });
      await script();
      fireEvent.click(within(await dawDialog()).getByRole('button', { name: 'Close' }));
      expect(document.querySelector('#offbanner')).toBeNull();
      expect(document.querySelector('#dawoff')).toBeNull();
      // Closing the dialog says the toast again, with the way back.
      await waitFor(() => expect(dawToast()?.action?.label).toBe('Show details'));
      act(() => dawToast()!.action!.onAction());
      expect(await dawDialog()).toBeTruthy();
    });

    it('waits for the app to connect on its own before the dialog opens, and the toast says it is connecting meanwhile', async () => {
      mount({ setup: 'reaper-off' });
      await script();
      await waitFor(() => expect(dawToast()?.text).toBe('Connecting to REAPER…'));
      await act(async () => {});
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens by itself once per connection: closing it keeps it closed through later reads, and a lost connection opens it again', async () => {
      const quiet = DAW_SETUPS['reaper-off'];
      const base = createMockDawClient(quiet, { chapterIds: ['c1', 'c2'], candidateIds: ['t1', 't2'], findingIds: [] });
      let current = quiet;
      const daw = { ...base, capabilities: async () => current, subscribeCapabilities: undefined } as DawClient;
      mount({ daw, dawConnectGraceMs: 0 });
      await script();
      fireEvent.click(within(await dawDialog()).getByRole('button', { name: 'Close' }));
      // The window is focused again and the DAW is asked again: still quiet, still closed.
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      // It connects: the dialog goes and a toast says it connected.
      current = DAW_SETUPS['reaper'];
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      // It is lost again: a new connection loss opens the dialog once more.
      current = quiet;
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(await dawDialog()).toBeTruthy();
    });

    it('Check again asks the DAW now and says when it last looked; a read that fails says it cannot tell', async () => {
      const quiet = DAW_SETUPS['reaper-off'];
      const base = createMockDawClient(quiet, { chapterIds: ['c1', 'c2'], candidateIds: ['t1', 't2'], findingIds: [] });
      let failing = false;
      const capabilities = vi.fn(async () => (failing ? Promise.reject(new Error('The host did not answer.')) : quiet));
      mount({ daw: { ...base, capabilities } as DawClient, dawConnectGraceMs: 0 });
      await script();
      const open = await dawDialog();
      expect(open.textContent).toMatch(/Waiting for REAPER to answer\. Last checked \d+ s ago\./);
      const before = capabilities.mock.calls.length;
      failing = true;
      fireEvent.click(within(open).getByRole('button', { name: 'Check again' }));
      await waitFor(() => expect(capabilities.mock.calls.length).toBeGreaterThan(before));
      await waitFor(() => expect(open.textContent).toMatch(/Can't tell whether REAPER is answering\. Last heard|Can't tell whether REAPER is answering\./));
    });

    it('Start REAPER runs the host’s launcher, and a refusal is written in the dialog', async () => {
      const launchDaw = vi.fn(async () => Promise.reject(new Error('Link a REAPER project file before starting REAPER.')));
      mount({ setup: 'reaper-off', dawConnectGraceMs: 0, api: { launchDaw } });
      await script();
      const open = await dawDialog();
      fireEvent.click(within(open).getByRole('button', { name: 'Start REAPER' }));
      await waitFor(() => expect(launchDaw).toHaveBeenCalledOnce());
      expect((await within(open).findByRole('alert')).textContent).toContain('Link a REAPER project file before starting REAPER.');
    });

    it('names no key for Delete, Mute and Add FX while they are off (#5144)', async () => {
      mount({ setup: 'reaper-off' });
      await script();
      await act(async () => {});
      await showKeys();
      await waitFor(() => expect(keysText()).not.toContain('Delete'));
      expect(keysText()).not.toContain('Add FX');
      expect(keysText()).toContain('Play');
    });

    it('offers the keys while the edits are on', async () => {
      mount({ setup: 'reaper' });
      await script();
      await act(async () => {});
      await showKeys();
      expect(keysText()).toContain('Delete');
    });

    it('blames the connection, not what the engine has not built: Audacity quiet says it is not answering, never "Record is not available with Audacity yet"', async () => {
      const audacity = DAW_SETUPS['audacity'];
      const notAnswering =
        'Audacity is not answering. Open the Audacity chip at the top for the steps: Audacity 3 must be open with scripting turned on (Audacity 4.0 has no scripting pipe).';
      const quiet = {
        ...audacity,
        reachable: false,
        capabilities: { ...audacity.capabilities, navigate: { level: 'experimental', available: false, reason: 'not_running', message: notAnswering } },
      } as const;
      expect(audacity.capabilities['record'].reason).toBe('not_yet');
      mount({ daw: createMockDawClient(quiet, { chapterIds: ['c1', 'c2'], candidateIds: ['t1', 't2'], findingIds: [] }), dawConnectGraceMs: 0 });
      await script();
      const open = await dawDialog();
      expect(open.textContent).toContain(notAnswering);
      expect(open.textContent).not.toContain('Record is not available');
    });

    it('keeps one takes chip in the Tab order: the cursor’s line, or the first before there is a cursor', async () => {
      mount({ chapterId: 'c1' });
      await script();
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')).not.toBeNull());
      expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('tabindex')).toBeNull();
      fireEvent.mouseDown(word('p2:1'), { button: 0, detail: 1 });
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('tabindex')).toBe('-1'));
      fireEvent.mouseDown(word('p1:1'), { button: 0, detail: 1 });
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('tabindex')).toBeNull());
    });

    // R4TA-7: the take count was drawn twice per line, a ring in the time gutter and the chip under the text; the chip is the one way in.
    it('draws the take count once, on the chip, with nothing in the time gutter', async () => {
      mount({ chapterId: 'c1' });
      await script();
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')).not.toBeNull());
      expect(document.querySelector('[data-pid="p1"] [data-gutter] button')).toBeNull();
    });

    it('shows no banner with REAPER linked or the built-in recorder, whose takes can be kept', async () => {
      mount({ setup: 'reaper' });
      await script();
      await act(async () => {});
      expect(dawToast()).toBeUndefined();
      cleanup();
      mount({ setup: 'builtin', passageId: 'ps-1' });
      await script();
      await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
      expect(dawToast()).toBeUndefined();
      // Keeping one of the app's own takes goes through without the DAW being asked to be running.
      const keepT2 = await screen.findByRole('button', { name: 'Keep T-2' });
      await waitFor(() => expect(keepT2.getAttribute('aria-disabled')).not.toBe('true'));
      fireEvent.click(keepT2);
      await waitFor(() => expect(overlay.getSnapshot().toasts.some((t) => /Kept T-2/.test(t.text))).toBe(true));
    });
  });

  it('names the takes in the un-stack question as the takes list does, not by id (#5131)', async () => {
    const stack = {
      id: 'stk',
      chapterId: 'c1',
      passageId: 'p1',
      base: 't1',
      offsets: { t2: 10 },
      mode: 'native' as const,
      undoSteps: 1,
      at: '2026-11-11T00:00:00Z',
    };
    // No take is the kept one: a line with a kept take is not un-stacked.
    const host = pageApi();
    const workspaceTakes: NarrationApi['workspaceTakes'] = async (...range) => {
      const found = await host.workspaceTakes(...range);
      return { ...found, candidates: found.candidates.map((candidate) => ({ ...candidate, active: false })) };
    };
    mount({ passageId: 'ps-1', api: { workspaceTakes, editingStacksList: async (chapterId) => ({ chapterId, stacks: [stack] }) } });
    await script();
    await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Un-stack the takes' }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Un-stack the takes' }));
    await waitFor(() => expect(overlay.getSnapshot().dialogs).toHaveLength(1));
    const asked = overlay.getSnapshot().dialogs[0]!;
    if (asked.kind === 'confirm') throw new Error('the un-stack question is its own dialog');
    const question = render(<>{asked.spec.render({ close: asked.close })}</>).container;
    expect(question.textContent).toContain('T-2 ·');
    expect(question.textContent).not.toContain('t2 ·');
  });

  it("built-in recorder: hides the other takes and cleans up the app's own takes without a DAW", async () => {
    const base = dawFor('builtin');
    const hideTakes = vi.fn(async () => ({ ok: true, changed: true, message: 'Hid the other takes of this line. Their files are kept.', undoSteps: 1 }));
    mount({ setup: 'builtin', passageId: 'ps-1', daw: { ...base, hideTakes } as DawClient });
    await script();
    await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
    // The recorder declares both edits itself: takes (hide) and cut_range (an edit list, mode app), with no DAW running.
    const support = (await base.capabilities()).capabilities;
    expect(support.takes).toMatchObject({ available: true, level: 'experimental' });
    expect(support.cut_range).toMatchObject({ available: true, level: 'experimental', mode: 'app' });
    expect(overlay.getSnapshot().toasts.some((toast) => toast.topic === 'daw-connection')).toBe(false);
    const keep = await screen.findByRole('button', { name: 'Keep T-2' });
    await waitFor(() => expect(keep.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(keep);
    await waitFor(() => expect(overlay.getSnapshot().toasts.some((t) => /Kept T-2/.test(t.text))).toBe(true));
    // Hide the other takes: asked first, then the recorder hides them (never deletes) and one undo entry is made.
    fireEvent.click(await screen.findByRole('button', { name: /Hide the other 1 take/ }));
    await waitFor(() => expect(overlay.getSnapshot().dialogs.some((d) => d.kind === 'confirm')).toBe(true));
    act(() => {
      const dialog = overlay.getSnapshot().dialogs.find((d) => d.kind === 'confirm');
      if (dialog?.kind === 'confirm') dialog.answer(true);
    });
    await waitFor(() => expect(hideTakes).toHaveBeenCalledTimes(1));
  });

  it('Stack as 2 takes splits the take through the DAW from the mounted page', async () => {
    // Line one is read twice: the second read is the extra words heard after its last word, 2.4 s later.
    const base = pageApi();
    const read = ['The', 'Garden', 'was', 'quiet', 'today.'].map((text, i) => ({
      text,
      item: 0,
      start: 5 + i * 0.4,
      end: 5.35 + i * 0.4,
      conf: 0.9,
      timing: 'aligned',
    }));
    const api = {
      workspaceAlignment: async (id: string) => {
        const answer = await base.workspaceAlignment(id);
        if (id !== 'c1' || answer.state !== 'current') return answer;
        const at = { itemIndex: 0, itemGuid: '{ITEM-1}' };
        const extra = {
          text: read.map((w) => w.text).join(' '),
          tokens: read.length,
          start: { ...at, sourceTime: 5 },
          end: { ...at, sourceTime: 7 },
          afterToken: 4,
          words: read,
        };
        // The "um" and the misread "quiet" are gone, so the first four words are heard twice, one after another.
        const tokens = answer.tokens.map(({ heard: _heard, ...t }) => ({ ...t, status: 'read' as const }));
        return { ...answer, tokens, extras: [extra] };
      },
      // The DAW plays the item from project second 0 at rate 1, so a token's project seconds are its source seconds.
      workspaceWordTimes: async (id: string) => {
        const answer = await base.workspaceAlignment(id);
        const words = answer.tokens.map((t) =>
          t.start !== undefined && t.end !== undefined
            ? { i: t.i, state: 'placed' as const, start: t.start, end: t.end, item: 0, clipped: false, misread: false }
            : { i: t.i, state: 'not_heard' as const, start: 0, end: 0, item: -1, clipped: false, misread: false },
        );
        return { available: true, version: 'test@1', changeCount: 1, items: ['{ITEM-1}'], words };
      },
    } as Partial<NarrationApi>;
    const splitTake = vi.fn<DawClient['splitTake']>();
    const project = { chapterIds: ['c1', 'c2'], candidateIds: ['t1', 't2'], findingIds: [], splitTakes: { t1: { start: 0, length: 12 } } };
    const mock = createMockDawClient(DAW_SETUPS.reaper, project);
    splitTake.mockImplementation(mock.splitTake);
    mount({ passageId: 'ps-1', api, daw: { ...mock, splitTake } as DawClient });
    await script();
    fireEvent.click(await screen.findByRole('button', { name: 'Split into takes' }));
    await waitFor(() => expect(overlay.getSnapshot().dialogs.some((d) => d.kind === 'confirm')).toBe(true));
    act(() => {
      const dialog = overlay.getSnapshot().dialogs.find((d) => d.kind === 'confirm');
      if (dialog?.kind === 'confirm') dialog.answer(true);
    });
    await waitFor(() => expect(splitTake).toHaveBeenCalledTimes(1));
    const [chapterId, takeId, cutAt] = splitTake.mock.calls[0];
    expect([chapterId, takeId]).toEqual(['c1', 't1']);
    // The middle of the pause between the first read (ends 2.95) and the second (starts 5), on the item's project time.
    expect(cutAt).toBeCloseTo(3.975, 2);
    await waitFor(() => expect(overlay.getSnapshot().toasts.some((t) => /Split T-1 at/.test(t.text))).toBe(true));
  });

  it('strip-and-drawer-toggles-follow-the-width', async () => {
    mount();
    await script();
    const strip = await screen.findByRole('button', { name: 'Timeline' });
    expect(strip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(strip);
    expect(strip.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('#timeline')).not.toBeNull();
    press('s');
    expect(strip.getAttribute('aria-pressed')).toBe('false');
    expect(drawerButton().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(drawerButton());
    expect(drawerButton().getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('#drawer')).not.toBeNull();
    press('C', { ctrlKey: true, shiftKey: true });
    expect(document.querySelector('#drawer')).toBeNull();
    cleanup();
    width = 1200;
    mount();
    await script();
    expect(screen.queryByRole('button', { name: 'Timeline' })).toBeNull();
    expect(drawerButton()).toBeTruthy();
  });

  it('Escape closes the drawer, from the text or from its tabs, and from its tabs gives the focus back to its button', async () => {
    mount();
    await script();
    fireEvent.click(drawerButton());
    expect(document.querySelector('#drawer')).not.toBeNull();
    press('Escape');
    expect(document.querySelector('#drawer')).toBeNull();
    fireEvent.click(drawerButton());
    const tab = within(document.querySelector<HTMLElement>('#drawer')!).getAllByRole('tab')[0];
    act(() => tab.focus());
    act(() => void fireEvent.keyDown(tab, { key: 'Escape', code: 'Escape' }));
    expect(document.querySelector('#drawer')).toBeNull();
    expect(document.activeElement).toBe(drawerButton());
  });

  it('measures the window, not the page beside the rail, as the mock does', async () => {
    // A 1440 window leaves the page root about 1150 wide; the mock still draws the full legend and the strip toggle.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const w = this === document.documentElement ? 1440 : 1150;
      return { width: w, height: 800, top: 0, left: 0, right: w, bottom: 800, x: 0, y: 0, toJSON: () => ({}) };
    });
    mount();
    await script();
    expect(await screen.findByRole('button', { name: 'Timeline' })).toBeTruthy();
    expect(document.querySelector('[data-legend="extra"] [data-legend-label]')!.textContent).toBe('Not in the script · 1');
  });

  it('below 1360, S opens the drawer on Timeline and closes it again', async () => {
    width = 1280;
    mount();
    await script();
    expect(screen.queryByRole('button', { name: 'Timeline' })).toBeNull();
    press('s');
    expect(drawerButton().getAttribute('aria-pressed')).toBe('true');
    expect(
      within(document.querySelector<HTMLElement>('#drawer')!)
        .getByRole('tab', { name: /^Timeline/ })
        .getAttribute('aria-selected'),
    ).toBe('true');
    press('s');
    expect(document.querySelector('#drawer')).toBeNull();
    // On another tab, S moves to Timeline instead of closing.
    fireEvent.click(drawerButton());
    fireEvent.click(within(document.querySelector<HTMLElement>('#drawer')!).getByRole('tab', { name: /^Effects/ }));
    press('s');
    expect(
      within(document.querySelector<HTMLElement>('#drawer')!)
        .getByRole('tab', { name: /^Timeline/ })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('names the chapter in each heading style at 12 and 40 chapters', async () => {
    for (const style of ['gutenberg', 'numbered', 'colon'] as HeadingStyle[]) {
      for (const count of [12, 40]) {
        for (const n of [1, count]) {
          cleanup();
          mount({ chapterId: `s${n}`, api: { manuscriptChapters: async () => chaptersOf(styledChapters(style, count)) } });
          const name = `${HEADING_LABELS[style](n)} Title of ${n}`;
          expect(await screen.findByRole('button', { name: `Chapter: ${name}. Change chapter` }), `${style} ${count}: ${name}`).toBeTruthy();
        }
      }
    }
  });

  it('lists how far each chapter is recorded beside its name, as the Booth does', async () => {
    const chapters = (await pageApi().manuscriptChapters()).chapters;
    const recorded = chapters.map((chapter, index) =>
      index === 0
        ? { ...chapter, recordedThrough: { paragraphId: 'x', word: 0, percent: 100, complete: true, source: 'proof' as const, confident: true } }
        : { ...chapter, recordedThrough: { paragraphId: 'x', word: 0, percent: 40, complete: false, source: 'daw' as const, confident: false } },
    );
    mount({ api: { manuscriptChapters: async () => chaptersOf(recorded) } });
    await script();
    await userEvent.setup().click(screen.getByRole('button', { name: /Change chapter/ }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.querySelector('[data-chapter-detail]')?.textContent ?? null)).toEqual(['Complete', ...items.slice(1).map(() => '~40%')]);
  });

  // Owner rule: the credits are chapters, so the picker lists both (opening first, closing last), the stepper walks to them, and each opens.
  describe('the credits are chapters', () => {
    const withCredits = { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS) };

    // Credits are not linked to a track, so the link dialog opens by itself over the page: the queries look behind it.
    it('lists the opening credits first and the closing credits last in the chapter picker', async () => {
      mount({ api: withCredits });
      await script();
      await userEvent.setup().click(screen.getByRole('button', { name: /Change chapter/, hidden: true }));
      const names = (await screen.findAllByRole('menuitemradio', { hidden: true })).map((item) => item.textContent ?? '');
      expect(names).toHaveLength(4);
      expect(names[0]).toMatch(/Opening credits/);
      expect(names[3]).toMatch(/Closing credits/);
    });

    it.each(['credits-opening', 'credits-closing'])('opens %s with its text as one paragraph and nothing heard', async (id) => {
      mount({ chapterId: id, api: withCredits });
      await script();
      expect(word(`${id}-p0:0`).textContent).toBe('This');
      expect(document.querySelector(`[data-k^="${id}-p0:"]`)).not.toBeNull();
    });

    it('opens on the first chapter with text, and steps to the opening credits and back with Alt+Up and Alt+Down', async () => {
      mount({ api: withCredits });
      await script();
      expect(word('p1:0')).toBeTruthy();
      press('ArrowUp', { altKey: true });
      await waitFor(() => expect(word('credits-opening-p0:0')).toBeTruthy());
      press('ArrowDown', { altKey: true });
      await waitFor(() => expect(word('p1:0')).toBeTruthy());
    });
  });

  // #5198 with #5212: a page chord stays behind a dialog, and the guide is one, but it closes and hands the key on to the page.
  it('closes the first-time guide on Alt+Down and steps the chapter', async () => {
    mockGuides.closed = false;
    const onChapter = vi.fn();
    mount({ onChapter });
    await script();
    await screen.findByRole('dialog', { name: 'Guide for this page' }, { timeout: 3000 });
    onChapter.mockClear();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown', code: 'ArrowDown', altKey: true });
    await waitFor(() => expect(onChapter).toHaveBeenCalledWith('c2'));
    expect(screen.queryByRole('dialog', { name: 'Guide for this page' })).toBeNull();
    mockGuides.closed = true;
  });

  describe('the Enter hint names what Enter does here', () => {
    const hint = keysText;
    it('says Keep take on a word that is not flagged, with T beside it', async () => {
      mount();
      await script();
      press('ArrowRight');
      await waitFor(() => expect(cursorKey()).toBe('w-p1:0'));
      await showKeys();
      expect(hint()).toContain('Keep take');
      expect(hint()).toContain('Takes');
      expect(hint()).not.toContain('Open flag card');
    });
    it('says Open flag card on a flagged word, where Enter opens the card and does not keep a take', async () => {
      mount({ findingId: FINDING.id });
      await script();
      await waitFor(() => expect(cursorKey()).toBe('w-p1:3'));
      await showKeys();
      expect(hint()).toContain('Open flag card');
      expect(hint()).not.toContain('Keep take');
    });
  });

  describe('opens-at-a-passage-from-another-page', () => {
    it('opens a passage with its takes open under the line', async () => {
      mount({ chapterId: 'c1', passageId: 'ps-1' });
      await script();
      await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
      expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('aria-expanded')).toBe('true');
      expect(cursorKey()).toBe('w-p1:0');
    });
    it('opens a finding on the flagged word it names', async () => {
      mount({ findingId: FINDING.id });
      await script();
      await waitFor(() => expect(cursorKey()).toBe('w-p1:3'));
      expect(within(screen.getByRole('toolbar', { name: 'Playback and selection' })).getByText('1 word')).toBeTruthy();
      expect(document.querySelector('[data-flagcard]')).not.toBeNull();
    });
    // Issue #2919: reading the finding a link names changes nothing, so the failed read's toast carries Retry, which reads it again.
    it('a failed read of the finding is made again by the app, which opens the finding (#5046)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const findingsGet = vi.fn().mockRejectedValueOnce(new Error('the findings are locked'));
        findingsGet.mockImplementation(async () => FINDING);
        mount({ findingId: FINDING.id, api: { findingsGet } as never });
        await script();
        await act(() => vi.advanceTimersByTimeAsync(2000));
        await waitFor(() => expect(findingsGet).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(cursorKey()).toBe('w-p1:3'));
      } finally {
        vi.useRealTimers();
      }
    });
    it('leaves the narrator their own word once they have clicked, and reads the finding no more (#5046)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const findingsGet = vi.fn().mockRejectedValueOnce(new Error('the findings are locked'));
        findingsGet.mockImplementation(async () => FINDING);
        mount({ findingId: FINDING.id, api: { findingsGet } as never });
        await script();
        await waitFor(() => expect(word('p1:1')).not.toBeNull());
        fireEvent.pointerDown(word('p1:1'));
        fireEvent.click(word('p1:1'));
        const chosen = cursorKey();
        for (const wait of [2000, 10_000, 60_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
        expect(findingsGet).toHaveBeenCalledTimes(1);
        expect(cursorKey()).toBe(chosen);
      } finally {
        vi.useRealTimers();
      }
    });
    it('leaves the narrator their own word when they clicked before a slow first read answered (#5046)', async () => {
      let answer = () => {};
      const findingsGet = vi.fn(() => new Promise((resolve) => (answer = () => resolve(FINDING))));
      mount({ findingId: FINDING.id, api: { findingsGet } as never });
      await script();
      await waitFor(() => expect(word('p1:1')).not.toBeNull());
      fireEvent.pointerDown(word('p1:1'));
      fireEvent.click(word('p1:1'));
      const chosen = cursorKey();
      await act(async () => answer());
      expect(cursorKey()).toBe(chosen);
    });
    it('still opens the finding while a key held from opening the link repeats', async () => {
      let answer = () => {};
      const findingsGet = vi.fn(() => new Promise((resolve) => (answer = () => resolve(FINDING))));
      mount({ findingId: FINDING.id, api: { findingsGet } as never });
      await script();
      fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
      await act(async () => answer());
      await waitFor(() => expect(cursorKey()).toBe('w-p1:3'));
    });
    it('opens a finding on all the words it names: its expected text in its paragraph, not the first word', async () => {
      const named = { id: 'f-run', manuscript: { chapter_id: 'c1', expected: 'turned and walked', span: { paragraph_id: 'p2' } } };
      mount({ findingId: 'f-run', api: { findingsGet: async () => named } as never });
      await script();
      await waitFor(() => expect(within(screen.getByRole('toolbar', { name: 'Playback and selection' })).getByText('3 words')).toBeTruthy());
    });
    it('keeps the finding’s words selected when the passage it came with is found later, as Proof’s Manage takes sends both', async () => {
      const named = { id: 'f-run', manuscript: { chapter_id: 'c1', expected: 'turned and walked', span: { paragraph_id: 'p2' } } };
      mount({ findingId: 'f-run', passageId: 'ps-1', api: { findingsGet: async () => named } as never });
      await script();
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('aria-expanded')).toBe('true'));
      await act(async () => {});
      expect(within(screen.getByRole('toolbar', { name: 'Playback and selection' })).getByText('3 words')).toBeTruthy();
    });
    // Issue #2251 item 30: Chapter One with "and walked away." said again after "sorry" at the end of p2, as the recording check reports it.
    const withRepeat = async (chapterId: string) => {
      const plain = await pageApi().workspaceAlignment(chapterId);
      if (chapterId !== 'c1') return plain;
      const at = (n: number) => ({ itemIndex: 0, itemGuid: plain.items[0].itemGuid, sourceTime: n });
      const words = ['sorry', 'and', 'walked', 'away.'].map((text, k) => ({
        text,
        item: 0,
        start: 5.1 + k * 0.4,
        end: 5.45 + k * 0.4,
        conf: 0.9,
        added: true as const,
        timing: 'spread' as const,
      }));
      const repeat = {
        text: 'sorry and walked away.',
        tokens: 4,
        start: at(5.1),
        end: at(6.65),
        afterToken: 9,
        repeatOf: { start: 7, end: 10, first: 1, last: 4, text: 'and walked away.' },
        words,
      };
      return { ...plain, extras: [...plain.extras, repeat] };
    };
    // Proof's "Open in Editing" on a line said twice opens the Read twice card, on the live page (no take per line): from a note (a finding) and
    // from the recording check's list (the line).
    it('opens a duplicate read on the Read twice card of the line said twice', async () => {
      const said = { id: 'f-twice', category: 'duplicate_read', manuscript: { chapter_id: 'c1', expected: 'and walked away.', span: { paragraph_id: 'p2' } } };
      mount({ findingId: 'f-twice', api: { workspaceAlignment: withRepeat, findingsGet: async () => said } as never });
      await script();
      await waitFor(() => expect(document.querySelector('[data-flagcard="dup"]')).not.toBeNull());
      const card = document.querySelector<HTMLElement>('[data-flagcard="dup"]')!;
      expect(card.textContent).toContain('The recording reads the line twice.');
      expect(within(card).getByRole('button', { name: /Hear both reads/ })).toBeTruthy();
    });
    it('opens a line said twice on its Read twice card, and a line read once on its first word', async () => {
      mount({ chapterId: 'c1', passageId: 'p2', api: { workspaceAlignment: withRepeat } as never });
      await script();
      await waitFor(() => expect(document.querySelector('[data-flagcard="dup"]')).not.toBeNull());
      cleanup();
      mount({ chapterId: 'c1', passageId: 'p2' });
      await script();
      await waitFor(() => expect(cursorKey()).toBe('w-p2:0'));
      expect(document.querySelector('[data-flagcard="dup"]')).toBeNull();
    });
    // #5114: the link is about the retake, which stands last in the takes, so its Play is brought into view and focused.
    it('leaves a narrator who has gone on while the takes were read where they are', async () => {
      const take = { action: 'make_active', detail: '', itemGuid: 'g', takeGuid: 't', sourceFile: 'a.wav', sourceStart: 0, sourceLength: 4, usable: true };
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const workspaceTakes = async (chapterId: string, firstToken: number, lastToken: number) => {
        await held;
        const retake = { ...take, id: 'after:f1', source: 'after_audio', action: 'none', label: 'Retake after the last audio', active: false };
        const candidates = [
          { ...take, id: 'take:g:t', source: 'item_take', label: 'Take 1', active: true },
          { ...retake, useReason: 'No.' },
        ];
        return { chapterId, firstToken, lastToken, firstParagraph: 0, lastParagraph: 0, words: 1, passageId: 'x', itemGuid: 'g', candidates };
      };
      const scrolled = vi.fn();
      const had = HTMLElement.prototype.scrollIntoView;
      HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
        if (this.getAttribute('aria-label') === 'Play Retake after the last audio') scrolled();
      };
      const note = { id: 'f1', category: 'duplicate_read', manuscript: { chapter_id: 'c1', span: { paragraph_id: 'p2' } } };
      mount({ chapterId: 'c1', passageId: 'p2', findingId: 'f1', api: { workspaceTakes, findingsGet: async () => note } as never });
      await script();
      fireEvent.pointerDown(word('p2:1'));
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Script with what was heard' }), { key: 'ArrowRight', code: 'ArrowRight' });
      await act(async () => release());
      const play = await screen.findByRole('button', { name: 'Play Retake after the last audio' });
      await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      expect(document.activeElement === play).toBe(false);
      expect(scrolled).not.toHaveBeenCalled();
      HTMLElement.prototype.scrollIntoView = had;
    });
    // The next paragraph's own line said twice is not what a retake after the last audio is about.
    it('opens no Read twice card of the next line for a retake’s note', async () => {
      const note = {
        id: 'f-far',
        category: 'duplicate_read',
        evidence: { after_last_audio: true },
        manuscript: { chapter_id: 'c1', span: { paragraph_id: 'p1' } },
      };
      const findingsGet = vi.fn(async () => note);
      mount({ chapterId: 'c1', findingId: 'f-far', api: { workspaceAlignment: withRepeat, findingsGet } as never });
      await script();
      await waitFor(() => expect(findingsGet).toHaveBeenCalled());
      await act(async () => {});
      expect(document.querySelector('[data-flagcard="dup"]')).toBeNull();
    });
    it('opens a retake’s note on that retake, and another link to the line on neither', async () => {
      const take = { action: 'make_active', detail: '', itemGuid: 'g', takeGuid: 't', sourceFile: 'a.wav', sourceStart: 0, sourceLength: 4, usable: true };
      const workspaceTakes = async (chapterId: string, firstToken: number, lastToken: number) => ({
        chapterId,
        firstToken,
        lastToken,
        firstParagraph: 0,
        lastParagraph: 0,
        words: 1,
        passageId: 'x',
        itemGuid: 'g',
        candidates: [
          { ...take, id: 'take:g:t', source: 'item_take', label: 'Take 1', active: true },
          { ...take, id: 'after:f1', source: 'after_audio', label: 'Retake after the last audio', active: false, useReason: 'Not yet.' },
          { ...take, id: 'after:f2', source: 'after_audio', label: 'Retake after the last audio 2', active: false, useReason: 'Not yet.' },
        ],
      });
      const note = { id: 'f2', category: 'duplicate_read', manuscript: { chapter_id: 'c1', span: { paragraph_id: 'p2' } } };
      const api = { workspaceTakes, findingsGet: async () => note } as never;
      mount({ chapterId: 'c1', passageId: 'p2', findingId: 'f2', api });
      await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Play Retake after the last audio 2'));
      cleanup();
      mount({ chapterId: 'c1', passageId: 'p2', api });
      const play = await screen.findByRole('button', { name: 'Play Retake after the last audio' });
      expect(document.activeElement === play).toBe(false);
    });
    // SN-E9: the editing check's "Clean up in Editing" opens the page with the drawer on Clean up.
    it.each([
      ['is still being read', () => new Promise<never>(() => {})],
      ['could not be read', () => Promise.reject(new Error('gone'))],
    ])('Alt+Down and Alt+Up step while the chapter %s (#4704)', async (_how, workspaceAlignment) => {
      const onChapter = vi.fn();
      mount({ onChapter, api: { workspaceAlignment } });
      await screen.findByRole('button', { name: /Chapter: Chapter One/ });
      press('ArrowDown', { altKey: true });
      expect(await screen.findByRole('button', { name: /Chapter: Chapter Two/ })).toBeTruthy();
      press('ArrowUp', { altKey: true });
      expect(await screen.findByRole('button', { name: /Chapter: Chapter One/ })).toBeTruthy();
      expect(onChapter.mock.calls).toEqual([['c2'], ['c1']]);
    });

    // The router can bring the address after the next key press, or only the last of several. `ownStep` is how App's own navigation arrives.
    function driven() {
      const api = pageApi();
      const daw = dawFor('reaper');
      const journal = newJournal();
      let go: NavigateFunction = () => {};
      function App() {
        go = useNavigate();
        const chapterId = useLocation().pathname.split('/')[2];
        return <EditingPage hasManuscript dawConnectGraceMs={NEVER} chapterId={chapterId} onChapter={vi.fn()} />;
      }
      render(
        <EditingHost api={api} daw={daw} journal={journal}>
          <App />
        </EditingHost>,
      );
      const arrive = (id: string, own: boolean) => act(async () => void go(`/editing/${id}`, own ? { replace: true, state: OWN_STEP } : undefined));
      const shows = (name: string) => screen.findByRole('button', { name: new RegExp(`Chapter: Chapter ${name}`) });
      const steps = (...keys: string[]) => keys.forEach((key) => press(key, { altKey: true }));
      return { arrive, shows, steps };
    }

    it('keeps the newest step while the addresses of earlier ones arrive one by one (#4704)', async () => {
      const { arrive, shows, steps } = driven();
      await shows('One');
      steps('ArrowDown', 'ArrowUp', 'ArrowDown');
      for (const id of ['c2', 'c1']) {
        await arrive(id, true);
        expect(await shows('Two')).toBeTruthy();
      }
      await arrive('c2', true);
      expect(await shows('Two')).toBeTruthy();
    });

    it('follows a later link after steps whose earlier addresses never arrived (#4704)', async () => {
      const { arrive, shows, steps } = driven();
      await shows('One');
      steps('ArrowDown', 'ArrowUp', 'ArrowDown');
      await arrive('c2', true);
      await arrive('c1', false);
      expect(await shows('One')).toBeTruthy();
    });

    it('opens the drawer for a link followed while the page is up', async () => {
      const api = pageApi();
      const daw = dawFor('reaper');
      const journal = newJournal();
      const tree = (tab?: 'cleanup') => (
        <EditingHost api={api} daw={daw} journal={journal}>
          <EditingPage hasManuscript dawConnectGraceMs={NEVER} drawer={tab} />
        </EditingHost>
      );
      const view = render(tree());
      await script();
      expect(drawerButton().getAttribute('aria-pressed')).toBe('false');
      view.rerender(tree('cleanup'));
      expect(drawerButton().getAttribute('aria-pressed')).toBe('true');
    });

    it('opens with the drawer on the tab it is given', async () => {
      mount({ drawer: 'cleanup' });
      await script();
      expect(drawerButton().getAttribute('aria-pressed')).toBe('true');
      expect(await screen.findByRole('region', { name: 'Clean up findings' })).toBeTruthy();
    });
    // #2827: Match levels is where the other clean-up actions are, the same preview and apply the editing check has. The preview stays open while the
    // page re-registers the Clean up findings section (the drawer keys its sections by name, not by place, so a later section is not remounted).
    it('the Clean up tab offers Match levels, previews then matches through the same two calls', async () => {
      const levelMatchPreview = vi.fn(async () => ({ candidates: [{ item: 'g1' }] }) as never);
      const levelMatchApply = vi.fn(async () => ({ changed: [{ item: 'g1' }] }) as never);
      mount({ drawer: 'cleanup', api: { levelMatchPreview, levelMatchApply } });
      await script();
      const match = await screen.findByRole('button', { name: 'Match levels…' });
      await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
      fireEvent.click(match);
      await waitFor(() => expect(levelMatchPreview).toHaveBeenCalledWith('c1', 'rms_dbfs', -20, 2));
      const dialog = await screen.findByRole('alertdialog', { name: 'Match levels' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Match' }));
      await waitFor(() => expect(levelMatchApply).toHaveBeenCalledWith('c1', 'rms_dbfs', -20, 2));
    });
    it('Match levels is off, with the DAW’s sentence under it, while the DAW is not answering', async () => {
      mount({ drawer: 'cleanup', setup: 'reaper-off' });
      await script();
      const match = await screen.findByRole('button', { name: 'Match levels…' });
      await waitFor(() => expect(match.getAttribute('aria-disabled')).toBe('true'));
      const reason = document.getElementById(match.getAttribute('aria-describedby')!)!.textContent!;
      expect(reason).toBeTruthy();
    });
    it('Match levels is off with the DAW’s own sentence when the DAW cannot change item gain', async () => {
      const sentence = 'This DAW can’t change item gain.';
      const caps = {
        ...DAW_SETUPS.reaper,
        capabilities: { ...DAW_SETUPS.reaper.capabilities, item_gain: { level: 'unavailable', available: false, message: sentence } },
      } as unknown as DawCapabilities;
      mount({ drawer: 'cleanup', daw: createMockDawClient(caps) });
      await script();
      const match = await screen.findByRole('button', { name: 'Match levels…' });
      await waitFor(() => expect(match.getAttribute('aria-disabled')).toBe('true'));
      expect(screen.getAllByText(sentence).length).toBeGreaterThan(0);
    });
    it('Clean up Apply is on for Breaths with a DAW that reports range_gain', async () => {
      const breath = finding({ id: 'b1', start: 20, end: 20.4, cls: 'breath', db: -22 });
      const api = { findingsList: async () => ({ findings: [breath], total: 1 }), editingCandidates: async () => [breath] };
      mount({ drawer: 'cleanup', api });
      await script();
      fireEvent.click(await screen.findByRole('button', { name: /^Breaths/ }));
      const apply = await screen.findByRole('button', { name: 'Apply to 1 selected' });
      await waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
    });
    it('opens a time with the playhead there', async () => {
      mount({ t: 1.1 });
      await script();
      await waitFor(() => expect(cursorKey()).toBe('w-p1:1'));
      expect(screen.getByRole('toolbar', { name: 'Playback and selection' }).textContent).toContain(clock(1.1));
    });
  });

  it('chapter-step-keeps-the-page-state-clean', async () => {
    const onChapter = vi.fn();
    // Both chapters are linked, so no link dialog opens when the page steps to the second (that is the next test's).
    const links = {
      documentId: 'd',
      mappings: ['c1', 'c2'].map((chapterId) => ({ chapterId, trackGuid: '{TRACK-1}', chapterTitle: chapterId, confirmedAt: '' })),
    };
    mount({ onChapter, findingId: FINDING.id, t: 1.1, api: { chapterTrackMapList: async () => links } });
    await script();
    const bar = () => screen.getByRole('toolbar', { name: 'Playback and selection' });
    // A card open on the finding's word, and the playhead where the link put it.
    await waitFor(() => expect(document.querySelector('[data-flagcard]')).not.toBeNull());
    expect(bar().textContent).toContain('00:00:01.800 /');
    press('ArrowDown', { altKey: true });
    expect(onChapter).toHaveBeenLastCalledWith('c2');
    expect(await screen.findByText('This chapter has no text yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Chapter: Chapter Two/ })).toBeTruthy();
    press('ArrowUp', { altKey: true });
    await script();
    expect(onChapter).toHaveBeenLastCalledWith('c1');
    // Cursor, card and playhead are gone; the old chapter's keys did not come back with it.
    expect(cursorKey()).toBeNull();
    expect(document.querySelector('[data-flagcard]')).toBeNull();
    expect(bar().textContent).toContain('00:00:00.000 /');
    // A selection does not survive a step either.
    fireEvent.mouseDown(word('p1:1'), { button: 0 });
    fireEvent.mouseDown(word('p1:3'), { button: 0, shiftKey: true });
    expect(await screen.findByRole('toolbar', { name: 'Selection' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await screen.findByText('This chapter has no text yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Previous chapter' }));
    await script();
    expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull();
    expect(document.querySelectorAll('[aria-selected="true"], [data-sel]')).toHaveLength(0);
    expect(cursorKey()).toBeNull();
  });

  it('unmount-stops-everything', async () => {
    // Audacity has no transport the app drives, so the app's own audio plays and must stop on unmount.
    const host = { api: pageApi(), daw: dawFor('audacity'), journal: newJournal() };
    const view = render(
      <EditingHost {...host}>
        <EditingPage hasManuscript passageId="ps-1" />
      </EditingHost>,
    );
    await script();
    await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
    const doc = buildDoc({
      paragraphs: [],
      aligner: { engine: () => ({ id: '', name: '' }), snap: (s) => s, heard: () => null },
      cuts: [],
      effects: [],
      accepted: [],
    });
    const seen: Record<string, number> = {};
    function Probe() {
      seen.bar = useSelectionActions('bar').length;
      seen.toolbar = useSelectionActions('toolbar').length;
      seen.takes = useTakeControls().length;
      seen.flags = Object.keys(useFlagActions()).length;
      return null;
    }
    const registries = () => {
      const probe = render(<Probe />);
      probe.unmount();
      return {
        ...seen,
        drawer: (['cleanup', 'effects', 'backups'] as const).reduce((n, tab) => n + drawSections(tab, { doc, chapterId: 'c1' }).length, 0),
        commands: providedCommands().filter((c) => c.group === 'Editing').length,
      };
    };
    const detachedWord = () => {
      const box = document.createElement('div');
      box.dataset.script = '';
      box.innerHTML = '<span data-k="p1:1">Garden</span>';
      return box.firstElementChild!;
    };

    // While mounted, every registry holds the page's entries and the word menu answers.
    const before = registries();
    for (const [name, n] of Object.entries(before)) expect(n, name).toBeGreaterThan(0);
    expect(contextItemsFor(word('p1:1'))).not.toBeNull();

    fireEvent.mouseDown(word('p1:0'), { button: 0 });
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Playback and selection' })).getByRole('button', { name: /^Play/ }));
    await waitFor(() => expect(audios.some((a) => a.play.mock.calls.length > 0)).toBe(true));
    const playing = audios.find((a) => a.play.mock.calls.length > 0)!;

    // Unmount the page and keep the shell (router, overlay, context menu) mounted.
    view.rerender(<EditingHost {...host}>{null}</EditingHost>);
    expect(playing.pause).toHaveBeenCalled();
    expect(registries()).toEqual({ bar: 0, toolbar: 0, takes: 0, flags: 0, drawer: 0, commands: 0 });
    expect(contextItemsFor(detachedWord())).toBeNull();

    // No key handler is left behind: Space plays nothing and Delete asks nothing.
    const plays = audios.reduce((n, a) => n + a.play.mock.calls.length, 0);
    press(' ', { code: 'Space' });
    press('Delete');
    expect(audios.reduce((n, a) => n + a.play.mock.calls.length, 0)).toBe(plays);
    expect(overlay.getSnapshot().dialogs).toHaveLength(0);
  });

  describe('whole-page-composes-the-slices', () => {
    it('shows every filled slot exactly once', async () => {
      mount({ passageId: 'ps-1' });
      await script();
      await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
      fireEvent.mouseDown(word('p1:1'), { button: 0, detail: 2 });
      const bar = screen.getByRole('toolbar', { name: 'Playback and selection' });
      for (const name of [/^Delete/, /^Mute/, /^Add FX/]) expect(within(bar).getAllByRole('button', { name })).toHaveLength(1);
      expect(await screen.findAllByRole('toolbar', { name: 'Selection' })).toHaveLength(1);
      fireEvent.click(drawerButton());
      const drawer = document.querySelector<HTMLElement>('#drawer')!;
      expect(within(drawer).getAllByRole('region', { name: 'Clean up findings' })).toHaveLength(1);
      fireEvent.click(within(drawer).getByRole('tab', { name: /^Effects/ }));
      expect(within(drawer).getAllByRole('region', { name: 'Effects' })).toHaveLength(1);
      const footer = document.querySelector<HTMLElement>('[data-takes="p1"] [data-takes-footer]');
      const ids = Array.from(footer?.querySelectorAll('button') ?? []).map((b) => b.textContent);
      expect(new Set(ids).size).toBe(ids.length);
      fireEvent.contextMenu(word('p1:1'));
      const menu = await screen.findByRole('menu');
      for (const name of ['Copy words', 'Mark for pickup']) expect(within(menu).getAllByRole('menuitem', { name: new RegExp(`^${name}`) })).toHaveLength(1);
    });

    it('renders without error while no slice has anything to offer', async () => {
      const silent = { ...createMockDawClient(DAW_SETUPS.reaper), capabilities: () => new Promise<never>(() => {}) } as DawClient;
      mount({ daw: silent });
      await script();
      expect(screen.getByRole('toolbar', { name: 'Playback and selection' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Keys' })).toBeTruthy();
    });
  });

  describe('the controls reach the host', () => {
    it("the word menu's Play selection plays the words", async () => {
      mount({ setup: 'builtin' });
      await script();
      fireEvent.mouseDown(word('p1:0'), { button: 0 });
      fireEvent.contextMenu(word('p1:0'));
      const menu = await screen.findByRole('menu');
      fireEvent.click(within(menu).getByRole('menuitem', { name: /^Play selection/ }));
      await waitFor(() => expect(audios.some((a) => a.play.mock.calls.length > 0)).toBe(true));
    });

    it("Clean up's Preview plays through the page's playback", async () => {
      const breath = finding({ id: 'b1', start: 2, end: 2.4, cls: 'breath', db: -22 });
      mount({
        setup: 'builtin',
        drawer: 'cleanup',
        api: { findingsList: async () => ({ findings: [breath], total: 1 }), editingCandidates: async () => [breath] },
      });
      await script();
      const drawer = document.querySelector<HTMLElement>('#drawer')!;
      fireEvent.click(await within(drawer).findByRole('button', { name: /^Breaths/ }));
      fireEvent.click(within(drawer).getByRole('button', { name: 'Preview' }));
      expect(within(drawer).queryByText(/this page has no playback/)).toBeNull();
      await waitFor(() => expect(audios.some((a) => a.play.mock.calls.length > 0)).toBe(true));
    });

    it("the toolbar's Takes of this line opens the line's takes", async () => {
      mount({ chapterId: 'c1' });
      await script();
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')).not.toBeNull());
      expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('aria-expanded')).toBe('false');
      fireEvent.mouseDown(word('p1:1'), { button: 0, detail: 2 });
      const toolbar = await screen.findByRole('toolbar', { name: 'Selection' });
      fireEvent.click(await within(toolbar).findByRole('button', { name: 'Takes of this line' }));
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')!.getAttribute('aria-expanded')).toBe('true'));
    });

    it("the takes footer's Show in the DAW moves the DAW to the line", async () => {
      const goTo = vi.fn(async () => ({ outcome: 'navigated' as const, projectTime: 65 }));
      const toast = vi.spyOn(overlay, 'toast');
      mount({ chapterId: 'c1', passageId: 'ps-1', api: { workspaceGoTo: goTo } as never });
      await script();
      const footer = await waitFor(() => {
        const el = document.querySelector<HTMLElement>('[data-takes="p1"] [data-takes-footer]');
        expect(el).not.toBeNull();
        return el!;
      });
      fireEvent.click(await within(footer).findByRole('button', { name: /^Show in / }));
      await waitFor(() => expect(goTo).toHaveBeenCalledWith('c1', expect.any(Number)));
      await waitFor(() => expect(toast).toHaveBeenCalledWith('Moved to 00:01:05.000 in REAPER.'));
    });

    it('the Clean up tab offers no choice of how retries are kept, while stacking cannot move a take (#5131)', async () => {
      mount({ chapterId: 'c1', drawer: 'cleanup' });
      await script();
      const drawer = document.querySelector<HTMLElement>('#drawer')!;
      expect(within(drawer).queryByRole('region', { name: 'Retries' })).toBeNull();
      expect(screen.queryByText(/How retries are kept/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Stack retries as takes' })).toBeNull();
    });

    // A retake after the last audio does not stand in the line's place: beside one take there is no stack to take apart.
    it('offers no Un-stack for a line whose only other take is a retake', async () => {
      const take = { action: 'make_active', detail: '', itemGuid: 'g', takeGuid: 't', sourceFile: 'a.wav', sourceStart: 0, sourceLength: 4, usable: true };
      const retake = { ...take, id: 'after:f1', source: 'after_audio', action: 'none', label: 'Retake after the last audio', active: false };
      const workspaceTakes = async (chapterId: string, firstToken: number, lastToken: number) => ({
        chapterId,
        firstToken,
        lastToken,
        firstParagraph: 0,
        lastParagraph: 0,
        words: 1,
        passageId: 'x',
        itemGuid: 'g',
        candidates: [
          { ...take, id: 'take:g:t', source: 'item_take', label: 'Take 1', active: false },
          { ...retake, useReason: 'No.' },
        ],
      });
      const stack = { id: 's', chapterId: 'c1', passageId: 'p1', base: 'take:g:t', offsets: { 'after:f1': 5 }, mode: 'edits', undoSteps: 1, at: '' };
      const editingStacksList = vi.fn(async () => ({ chapterId: 'c1', stacks: [stack] }));
      mount({ chapterId: 'c1', api: { workspaceTakes, editingStacksList } as never });
      await script();
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')).not.toBeNull());
      fireEvent.click(document.querySelector<HTMLElement>('[data-tchip="p1"]')!);
      await waitFor(() => expect(document.querySelector('[data-takes="p1"]')).not.toBeNull());
      await waitFor(() => expect(editingStacksList).toHaveBeenCalled());
      await act(async () => {});
      expect(document.querySelector('[data-unstack]')).toBeNull();
    });

    // The page gives the takes their way to the new-read question: without it the button does nothing.
    it('Use the new read… on a retake asks the question', async () => {
      const take = { action: 'make_active', detail: '', itemGuid: 'g', takeGuid: 't', sourceFile: 'a.wav', sourceStart: 0, sourceLength: 4, usable: true };
      const retake = { ...take, id: 'after:f1', source: 'after_audio', action: 'none', label: 'Retake after the last audio', active: false };
      const workspaceTakes = async (chapterId: string, firstToken: number, lastToken: number) => ({
        chapterId,
        firstToken,
        lastToken,
        firstParagraph: 0,
        lastParagraph: 0,
        words: 1,
        passageId: 'x',
        itemGuid: 'g',
        candidates: [{ ...take, id: 'take:g:t', source: 'item_take', label: 'Take 1', active: true }, retake],
      });
      const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(false);
      mount({ chapterId: 'c1', api: { workspaceTakes } as never });
      await script();
      await waitFor(() => expect(document.querySelector('[data-tchip="p1"]')).not.toBeNull());
      fireEvent.click(document.querySelector<HTMLElement>('[data-tchip="p1"]')!);
      fireEvent.click(await screen.findByRole('button', { name: 'Use the new read…' }));
      await waitFor(() => expect(confirm).toHaveBeenCalled());
      expect(confirm.mock.calls[0]![0].title).toMatch(/^Use the new read of/);
    });

    it('Undo choice takes a kept take back', async () => {
      const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'this' });
      render(
        <EditingHost api={pageApi()} daw={dawFor('reaper')} journal={journal}>
          <EditingPage hasManuscript chapterId="c1" passageId="ps-1" />
        </EditingHost>,
      );
      await script();
      await waitFor(() => expect(document.querySelectorAll('[data-takes="p1"] [data-take]')).toHaveLength(2));
      const lines = document.querySelector<HTMLElement>('[data-takes="p1"]')!;
      const keeps = within(lines).getAllByRole('button', { name: /^Keep / });
      fireEvent.click(keeps[keeps.length - 1]!);
      const undo = await within(lines).findByRole('button', { name: 'Undo choice' });
      fireEvent.click(undo);
      await waitFor(() => expect(within(lines).queryByRole('button', { name: 'Undo choice' })).toBeNull());
    });

    it('the marker after an effect selects its words and takes it off', async () => {
      const fx = {
        id: 'fx-1',
        chapterId: 'c1',
        pid: 'p1',
        keys: ['p1:1', 'p1:2'],
        words: [word('p1:1')?.textContent ?? '', ''],
        text: 'the words',
        a: 0,
        b: 1,
        off0: 0,
        off1: 1,
        chainId: 'Warm.RfxChain',
        chainName: 'Warm',
        source: 'REAPER',
        fadeMs: 10,
        daw: 'reaper',
        guid: 'g',
        at: '2026-10-01T00:00:00Z',
        paragraph: 0,
        stale: false,
        bypassed: false,
      };
      const removeFx = vi.fn(async () => ({ chapterId: 'c1', effects: [] }));
      mount({ api: { editingWordFxList: async (chapterId: string) => ({ chapterId, effects: [fx] }), editingWordFxRemove: removeFx } as never });
      await script();
      const [marker] = await within(await script()).findAllByRole('button', { name: 'Warm on the words. Options' });
      // The word menu offers to take it off too.
      fireEvent.contextMenu(word('p1:1'));
      expect(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Remove Warm' })).toBeTruthy();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
      fireEvent.click(marker!);
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Select the words' }));
      await waitFor(() => expect(word('p1:1').hasAttribute('data-sel')).toBe(true));
      fireEvent.click(marker!);
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove the effect' }));
      await waitFor(() => expect(removeFx).toHaveBeenCalled());
    });

    it('a DAW that edits in steps backs the words up before a cut', async () => {
      const base = dawFor('audacity');
      const backupAround = vi.fn(base.backupAround);
      // The page fixture's paragraphs are not the mock manuscript's, so its records are stood in for.
      mount({ daw: { ...base, backupAround }, api: { editingCutCheck: async (chapterId) => ({ chapterId, cuts: [] }) } });
      await script();
      fireEvent.mouseDown(word('p1:0'), { button: 0 });
      press('Delete');
      const dialog = await screen.findByRole('dialog');
      const go = within(dialog).getByRole('button', { name: /^Delete/ });
      await waitFor(() => expect(go.getAttribute('aria-disabled')).not.toBe('true'));
      fireEvent.click(go);
      await waitFor(() => expect(backupAround).toHaveBeenCalledTimes(1));
      expect(backupAround.mock.calls[0]![0]).toMatchObject({ chapterId: expect.any(String), firstToken: expect.any(Number) });
    });
  });

  it('axe-and-landmarks', async () => {
    for (const w of [1440, 1200]) {
      width = w;
      for (const theme of ['light', 'dark']) {
        document.documentElement.dataset.theme = theme;
        mount({ passageId: 'ps-1' });
        await script();
        expect(screen.getByRole('region', { name: 'Script editor' })).toBeTruthy();
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
        const result = await axe.run(document.body, { rules: { region: { enabled: false } } });
        expect(result.violations.map((v) => v.id)).toEqual([]);
        cleanup();
      }
    }
    delete document.documentElement.dataset.theme;
  });
});

// The loading state (definition-of-done.md state matrix): the page's header stays and the script is blocks while the chapters, or the chapter's
// lines, are read; then the page, the empty panel or the error; never a blank page or an endless skeleton.
describe('EditingPage loading state', () => {
  const never = () => new Promise<never>(() => {});
  const region = (name: string) => screen.queryByRole('group', { name });

  it('keeps the title and the header buttons and shows a busy region while the chapters are read, however long that takes', async () => {
    mount({ api: { manuscriptChapters: never } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Editing' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clean up and effects' })).toBeTruthy();
    expect(region('Loading the editor')?.getAttribute('aria-busy')).toBe('true');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(region('Loading the editor')).toBeTruthy();
  });

  // QA break B1 of #2820: the loading header and the loaded header are different trees, so a DAW tools menu opened while the chapters load would be
  // closed when they arrived. The button is drawn with the loaded page, where it stays.
  it('does not draw the DAW tools button until the chapters have been read, so a menu is never closed by their arrival', async () => {
    mount({ api: { manuscriptChapters: never } });
    await screen.findByRole('heading', { level: 1, name: 'Editing' });
    expect(screen.queryByRole('button', { name: 'DAW tools' })).toBeNull();
  });

  it('is replaced by the script when the chapters and lines arrive', async () => {
    mount();
    await script();
    expect(region('Loading the editor')).toBeNull();
    expect(region('Loading the chapter')).toBeNull();
  });

  it('shows the chapter skeleton, under the stepper, while one chapter is read', async () => {
    mount({ api: { manuscriptParagraphs: never } });
    expect(await screen.findByRole('group', { name: 'Loading the chapter' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Chapter' })).toBeTruthy();
  });

  it('keeps the chapter bar one element from the read to the page, and on to the next chapter (#4712)', async () => {
    mount();
    const bar = await screen.findByRole('group', { name: 'Chapter' });
    await script();
    expect(screen.getByRole('group', { name: 'Chapter' })).toBe(bar);
    const picker = screen.getByRole('button', { name: /^Chapter: / });
    const before = picker.getAttribute('aria-label');
    await userEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(picker.getAttribute('aria-label')).not.toBe(before));
    expect(screen.getByRole('group', { name: 'Chapter' })).toBe(bar);
  });

  it('shows the empty panel, not a skeleton, for a manuscript with no narration chapters', async () => {
    mount({ api: { manuscriptChapters: async () => chaptersOf([]) } });
    expect(await screen.findByText('This manuscript has no chapters to edit')).toBeTruthy();
    expect(region('Loading the editor')).toBeNull();
  });

  it('shows the error, not a skeleton, when the chapters cannot be read', async () => {
    mount({ api: { manuscriptChapters: () => Promise.reject(new Error('The manuscript could not be read.')) } });
    expect(await screen.findByText('The manuscript could not be read.')).toBeTruthy();
    expect(region('Loading the editor')).toBeNull();
    // XED-30, R3ED-11: the failure keeps the page's card and header (title, header buttons), so the title does not move.
    expect(screen.getByRole('heading', { level: 1, name: 'Editing' }).closest('header')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clean up and effects' })).toBeTruthy();
  });

  it('says a payload that did not match its schema in plain words, with no failing path in the card (issue 2648)', async () => {
    const wire = WireError.fromIssues('host.binding', 'ManuscriptChapters', [
      { path: [{ key: 0 }, { key: 'index' }], message: 'Invalid input: expected number' },
    ]);
    mount({ api: { manuscriptChapters: () => Promise.reject(wire) } });
    expect(await screen.findByText(USER_MESSAGE)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\[0\]\.index|did not match its schema|Invalid input/);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Details/ }));
    expect(screen.getByText(/\[0\]\.index: Invalid input/)).toBeTruthy();
  });

  it('draws the skeleton in the script’s own columns, with the bar’s band under it', async () => {
    mount({ api: { manuscriptChapters: never } });
    const busy = await screen.findByRole('group', { name: 'Loading the editor' });
    expect([...busy.querySelectorAll('div')].some((node) => node.className.includes('grid-cols-[6.75rem_minmax(0,1fr)]'))).toBe(true);
    expect([...busy.children].some((node) => node.className.includes('border-t'))).toBe(true);
  });

  // A failed read of the chapters (the page), or of one chapter's lines (the chapter under its stepper), offers Retry that reads again.
  describe.each([
    {
      what: 'the chapters',
      seam: 'manuscriptChapters',
      // The page-level error stands in for the page: its own title, no stepper.
      keepsStepper: false,
      skeleton: 'Loading the editor',
    },
    {
      what: 'a chapter',
      seam: 'workspaceAlignment',
      // The chapter's error sits under the stepper, so the narrator can still pick another chapter.
      keepsStepper: true,
      skeleton: 'Loading the chapter',
    },
  ])('a failed read of $what offers Retry', ({ seam, keepsStepper, skeleton }) => {
    const sentence = 'The read failed.';
    const fail = () => Promise.reject(new Error(sentence));
    const retry = () => screen.getByRole('button', { name: 'Retry' });
    // Each call takes the next step; the last step repeats.
    const steps = (list: Array<() => Promise<unknown>>) => vi.fn(() => (list.length > 1 ? (list.shift() as () => Promise<unknown>)() : list[0]()));
    const mountWith = (read: unknown) => mount({ api: { [seam]: read } as Partial<NarrationApi> });
    const real = () => pageApi()[seam as 'manuscriptChapters' | 'workspaceAlignment'] as unknown as (...args: string[]) => Promise<unknown>;

    it('shows the sentence as an alert with Retry, and no skeleton', async () => {
      mountWith(fail);
      const text = await screen.findByText(sentence);
      expect(text.getAttribute('role')).toBe('alert');
      expect(retry()).toBeTruthy();
      expect(region(skeleton)).toBeNull();
      expect(!!screen.queryByRole('group', { name: 'Chapter' })).toBe(keepsStepper);
    });

    it('shows the skeleton with no stale error while it reads again, then the script', async () => {
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      mountWith(steps([fail, () => held.then(() => real()('c1'))]));
      await screen.findByText(sentence);
      await act(async () => retry().click());
      expect(region(skeleton)?.getAttribute('aria-busy')).toBe('true');
      expect(screen.queryByText(sentence)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      await act(async () => release());
      await script();
      expect(region(skeleton)).toBeNull();
    });

    it('shows the new error with Retry when the second read fails too', async () => {
      mountWith(steps([() => Promise.reject(new Error('first')), () => Promise.reject(new Error('second'))]));
      await screen.findByText('first');
      await act(async () => retry().click());
      expect(await screen.findByText('second')).toBeTruthy();
      expect(screen.queryByText('first')).toBeNull();
      expect(retry()).toBeTruthy();
    });

    it('reads again once for a double press, as for a single press', async () => {
      // The page asks for the same answer from more than one place, so a double press is compared with a single one, not with a number.
      const reads = async (presses: number) => {
        const read = steps([fail, () => new Promise<never>(() => {})]);
        const view = mountWith(read);
        await screen.findByText(sentence);
        const before = read.mock.calls.length;
        const button = retry();
        await act(async () => {
          for (let press = 0; press < presses; press++) button.click();
        });
        const extra = read.mock.calls.length - before;
        view.unmount();
        cleanup();
        return extra;
      };
      const single = await reads(1);
      expect(single).toBeGreaterThan(0);
      expect(await reads(2)).toBe(single);
    });

    it('sets nothing when the page is left mid-retry', async () => {
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const view = mountWith(steps([fail, () => held.then(() => real()('c1'))]));
      await screen.findByText(sentence);
      await act(async () => retry().click());
      view.unmount();
      await act(async () => release());
      expect(spy).not.toHaveBeenCalled();
    });
  });
});

// #5168: the two trims were off on every line, because the page never said where the pauses and breaths are.
describe('the take trims on the page', () => {
  /** A 1.4 s pause between the first line's words, as the editing check lists it. */
  const pause = {
    id: 'pause-1',
    category: 'silence_cleanup',
    source: { item_guid: '{ITEM-1}' },
    time_range: { start: 1.4, end: 2.8 },
    evidence: { class: 'silence', duration_seconds: 1.4 },
    review: { status: 'unreviewed' },
  } as unknown as Finding;
  const evidence = {
    chapterId: 'c1',
    firstToken: 0,
    lastToken: 4,
    firstParagraph: 1,
    lastParagraph: 1,
    takes: ['t1', 't2'].map((id) => ({
      id,
      via: 'aligned',
      matched: { ok: true, value: 1 },
      measure: {
        pause: { ok: true, value: 1.4 },
        rms: { ok: true, value: -20 },
        nf: { ok: true, value: -61 },
        clarity: { ok: false, reason: 'Not measured' },
        breaths: { ok: true, value: 0 },
      },
    })),
  };

  /** The DAW's word table: the first line's words from 0 to `end` project seconds, as the DAW has them when it is read. */
  const wordsTo = (end: number) => ({
    available: true,
    version: `v${end}`,
    changeCount: end,
    items: ['{ITEM-1}'],
    words: [0, 1, 2, 3, 4].map((i) => ({ i, state: 'placed' as const, start: (end / 5) * i, end: (end / 5) * (i + 1) })),
  });
  function open(candidates: Finding[], caps: DawCapabilities = DAW_SETUPS.reaper, extra: Partial<NarrationApi> = {}) {
    const daw = createMockDawClient(caps, {
      chapterIds: ['c1'],
      candidateIds: ['t1', 't2'],
      findingIds: [],
      trimItems: { '{ITEM-1}': { start: 0, length: 12 }, '{NEW}': { start: 0, length: 12 } },
    });
    const trimRange = vi.spyOn(daw, 'trimRange');
    const undoLast = vi.spyOn(daw, 'undoLast');
    const kept: EditCut[] = [];
    mount({
      chapterId: 'c1',
      passageId: 'ps-1',
      daw,
      // The DAW's newest action is this one, so the journal takes it back.
      journal: createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' }),
      api: {
        editingCandidates: async () => candidates,
        workspaceTakeEvidence: async () => evidence,
        editingCutsList: async () => ({ cuts: [...kept] }),
        editingCutCheck: async () => {},
        editingCutRecord: async (_chapter: string, cut: { guid: string }) => {
          kept.push({ ...cut, id: 'cut-1', chapterId: 'c1', words: [], at: '', paragraph: null, stale: false } as unknown as EditCut);
          return { cuts: [...kept], changed: ['cut-1'] };
        },
        editingCutRemove: async () => {
          kept.length = 0;
          return { cuts: [], changed: [] };
        },
        workspaceWordTimes: async () => wordsTo(3),
        ...extra,
      } as never,
    });
    return { daw, trimRange, undoLast };
  }
  const trimButton = async () => {
    await script();
    return waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>('[data-takes="p1"] [data-prep="trim-silence"]');
      expect(el).not.toBeNull();
      return el!;
    });
  };

  it('is on for a line with a long pause, asks with the count, cuts once, is not offered again and Undo takes it back', async () => {
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(true);
    const toast = vi.spyOn(overlay, 'toast');
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const { trimRange, undoLast } = open([pause]);
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('Trimmed white space.', expect.any(Function), expect.anything()));
    render(<>{confirm.mock.calls[0]![0].body}</>);
    expect(screen.getByText(/^Shorten the 1 long pause in this passage to 1\.2 s\./)).toBeTruthy();
    expect(screen.getByText(/^One Undo takes it all back\./)).toBeTruthy();
    expect(trimRange).toHaveBeenCalledExactlyOnceWith({ chapterId: 'c1', itemId: '{ITEM-1}', start: expect.closeTo(2.6), end: 2.8, fadeMs: 6 });

    fireEvent.click(await trimButton());
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Nothing to trim: no long pauses were found in this passage.'));
    expect(trimRange).toHaveBeenCalledTimes(1);

    await act(async () => void (await (toastUndo.mock.calls[0]![1] as () => Promise<unknown>)()));
    expect(undoLast).toHaveBeenCalledWith('cut_range', expect.any(Number));
    fireEvent.click(await trimButton());
    await waitFor(() => expect(trimRange).toHaveBeenCalledTimes(2));
  });

  /** A pause of the next line: where it plays after an earlier trim moved the audio up. */
  const nextPause = { ...pause, id: 'pause-2', time_range: { start: 5, end: 6.4 } } as Finding;

  // #5176: the page's stored table can be behind the DAW, and the places asked for are the DAW's now.
  it('reads the word table again for the press, so a late one does not take in the next line', async () => {
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(false);
    let end = 10;
    open([pause, nextPause], DAW_SETUPS.reaper, { workspaceWordTimes: async () => wordsTo(end) } as never);
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    // The DAW moved: the first line ends at 3 s now, and the page has not been told.
    end = 3;
    fireEvent.click(button);
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    render(<>{confirm.mock.calls[0]![0].body}</>);
    expect(screen.getByText(/^Shorten the 1 long pause /)).toBeTruthy();
  });

  it('trims nothing and says so when the DAW does not say where the audio is now', async () => {
    const confirm = vi.spyOn(overlay, 'confirm');
    const toast = vi.spyOn(overlay, 'toast');
    const { trimRange, daw } = open([pause]);
    vi.spyOn(daw, 'locateGaps').mockImplementation(async (_chapter, gaps) => ({ places: gaps, unread: true }));
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Nothing was trimmed: REAPER could not say where this line plays now. Try again.', { tone: 'error' }),
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(trimRange).not.toHaveBeenCalled();
  });

  it('trims nothing when the project changes between reading the line and reading the pauses', async () => {
    const confirm = vi.spyOn(overlay, 'confirm');
    const toast = vi.spyOn(overlay, 'toast');
    let end = 3;
    const { trimRange, daw } = open([pause], DAW_SETUPS.reaper, { workspaceWordTimes: async () => wordsTo(end) } as never);
    // Another line's cut lands while the places are being asked for.
    vi.spyOn(daw, 'locateGaps').mockImplementation(async (_chapter, gaps) => {
      end = 2.9;
      return { places: gaps };
    });
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Nothing was trimmed: REAPER could not say where this line plays now. Try again.', { tone: 'error' }),
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(trimRange).not.toHaveBeenCalled();
  });

  // The cut is recorded under what the check listed, not under the piece it was cut from, or the same pause would be offered again.
  it('does not offer a pause again that was trimmed where an earlier cut had moved it', async () => {
    vi.spyOn(overlay, 'confirm').mockResolvedValue(true);
    const toast = vi.spyOn(overlay, 'toast');
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const { trimRange, daw } = open([pause]);
    vi.spyOn(daw, 'locateGaps').mockImplementation(async (_chapter, gaps) => ({
      places: gaps.map((gap) => ({ itemId: '{NEW}', start: gap.start - 0.5, end: gap.end - 0.5 })),
    }));
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('Trimmed white space.', expect.any(Function), expect.anything()));
    expect(trimRange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ itemId: '{NEW}' }));

    fireEvent.click(await trimButton());
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Nothing to trim: no long pauses were found in this passage.'));
    expect(trimRange).toHaveBeenCalledTimes(1);
  });

  // #5185: two reads of a slow DAW come before the question, and the press showed nothing.
  it('shows the button busy while the DAW is slow to answer, until the question is asked', async () => {
    let decide: (yes: boolean) => void = () => {};
    const confirm = vi.spyOn(overlay, 'confirm').mockImplementation(() => new Promise<boolean>((resolve) => (decide = resolve)));
    const { daw } = open([pause]);
    let answer: () => void = () => {};
    vi.spyOn(daw, 'locateGaps').mockImplementation((_chapter, gaps) => new Promise((resolve) => (answer = () => resolve({ places: gaps }))));
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect((await trimButton()).getAttribute('aria-busy')).toBeNull();
    await waitFor(async () => expect((await trimButton()).getAttribute('aria-busy')).toBe('true'));
    await act(async () => answer());
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    await waitFor(async () => expect((await trimButton()).getAttribute('aria-busy')).toBeNull());
    await act(async () => decide(false));
  });

  it.each([
    ['there is nothing to trim', (gaps: unknown[]) => ({ places: gaps.map(() => null) })],
    ['the read fails', () => Promise.reject(new Error('no answer'))],
  ])('is no longer busy when a slow DAW ends with no question: %s', async (_name, end) => {
    const toast = vi.spyOn(overlay, 'toast');
    const { daw } = open([pause]);
    let answer: () => void = () => {};
    vi.spyOn(daw, 'locateGaps').mockImplementation((_chapter, gaps) => new Promise((resolve) => (answer = () => resolve(end(gaps) as never))));
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(async () => expect((await trimButton()).getAttribute('aria-busy')).toBe('true'));
    await act(async () => answer());
    await waitFor(() => expect(toast).toHaveBeenCalled());
    await waitFor(async () => expect((await trimButton()).getAttribute('aria-busy')).toBeNull());
  });

  it('is off with the notice’s own sentence when the chapter has no audio linked', async () => {
    mount({
      chapterId: 'c1',
      passageId: 'ps-1',
      api: {
        editingCandidates: async () => [pause],
        workspaceTakeEvidence: async () => evidence,
        ...noAudioApi('unlinked'),
      } as never,
    });
    await waitFor(async () => expect((await trimButton()).disabled).toBe(true));
    const notice = /Chapter One.*(track|audio)/;
    await waitFor(async () => expect((await trimButton()).closest('[role="group"]')?.getAttribute('aria-label')).toMatch(notice));
  });

  it('is off with the page’s own reason when the chapter’s words must be placed again, which a second try never mends', async () => {
    const api = pageApi();
    const reason = 'The check ran before words were aligned: align the chapter again to read what was heard.';
    mount({
      chapterId: 'c1',
      passageId: 'ps-1',
      api: {
        editingCandidates: async () => [pause],
        workspaceTakeEvidence: async () => evidence,
        workspaceAlignment: async (chapterId: string) => ({ ...(await api.workspaceAlignment(chapterId)), needsAlignAgain: true }),
      } as never,
    });
    await waitFor(async () => expect((await trimButton()).disabled).toBe(true));
    await waitFor(() => expect(screen.getAllByRole('group', { name: reason }).length).toBeGreaterThan(0));
  });

  // Clean up's gap trim keeps its Undo where the DAW has none to give, so the take's step has to leave it out.
  it('offers no Undo after a trim where the DAW cannot take a step back', async () => {
    vi.spyOn(overlay, 'confirm').mockResolvedValue(true);
    const toast = vi.spyOn(overlay, 'toast');
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const caps = { ...DAW_SETUPS.reaper, capabilities: { ...DAW_SETUPS.reaper.capabilities, undo_last: { level: 'unavailable', available: false } } };
    const { trimRange } = open([pause], caps as unknown as DawCapabilities);
    const button = await trimButton();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Trimmed white space. Undo it in REAPER.', undefined));
    expect(trimRange).toHaveBeenCalledTimes(1);
    expect(toastUndo).not.toHaveBeenCalled();
  });

  // #5046: the app reads it again by itself; no message carries a Retry.
  it('reads a failed check again by itself, at once when the window comes back', async () => {
    let fails = true;
    const toast = vi.spyOn(overlay, 'toast');
    const candidates = vi.fn(async () => {
      if (fails) throw new Error('disk busy');
      return [pause];
    });
    mount({ chapterId: 'c1', passageId: 'ps-1', api: { editingCandidates: candidates, workspaceTakeEvidence: async () => evidence } as never });
    await waitFor(async () => expect((await trimButton()).disabled).toBe(true));
    expect(screen.getAllByRole('group', { name: 'The chapter’s last check could not be read.' }).length).toBeGreaterThan(0);
    fails = false;
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(async () => expect((await trimButton()).disabled).toBe(false));
    expect(toast.mock.calls.filter(([text]) => String(text).includes('last check'))).toEqual([]);
  });

  it('is off with what to run when the chapter lists no pauses', async () => {
    open([]);
    await trimButton();
    const reason = 'No pauses are listed for this chapter. Run Editing check on it from Production.';
    await waitFor(async () => expect((await trimButton()).disabled).toBe(true));
    await waitFor(() => expect(screen.getAllByRole('group', { name: reason }).length).toBeGreaterThan(0));
  });
});

// #5046: the page asks for an open line's measurements on every render, so one that fails is left to the app's own reads.
describe('the measurements of an open line’s takes that cannot be read', () => {
  it('are asked for three times in 15 s and said once, not without end', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const toast = vi.spyOn(overlay, 'toast');
      const evidence = vi.fn(async () => {
        throw new Error('the meter did not answer');
      });
      mount({ passageId: 'ps-1', api: { workspaceTakeEvidence: evidence } as never });
      await script();
      await waitFor(() => expect(document.querySelector('[data-takes="p1"]')).not.toBeNull());
      // T opens the takes of the cursor's line and keeps them open, which is what asked on every render.
      fireEvent.click(word('p1:1'));
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 't', code: 'KeyT' });
      await waitFor(() => expect(evidence).toHaveBeenCalled());
      // In steps, so each wait is set once the one before has answered.
      for (const wait of [2000, 10_000, 3000]) await act(() => vi.advanceTimersByTimeAsync(wait));
      expect(evidence).toHaveBeenCalledTimes(3);
      const said = toast.mock.calls.filter(([text]) => String(text).startsWith('The measurements of the takes could not be read.'));
      expect(said).toHaveLength(1);
      expect(said[0]![1]).not.toHaveProperty('action');
    } finally {
      vi.useRealTimers();
    }
  });
});

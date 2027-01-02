import { currentPageContext, type PageItem } from '../../input/pageCommands';
// @vitest-environment jsdom
import { Fragment, useEffect, type ComponentType, type ReactNode } from 'react';
import { UnsavedDraftsProvider, useUnsavedDrafts } from '../../studio/drafts/unsavedDrafts';
import { STALE_DECISION_SENTENCE } from './inspector/useShownEvidence';
import { resetOpenOnce } from '../connection/useOpenOnce';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { DAW_SETUPS } from '../../fixtures/daw';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS, WIRE_TRACKS_PROJECT, WIRE_TRANSCRIPT } from '../../api/mockFixtures';
import { CommandRouter } from '../../input/router';
import { gesture } from '../../input/gestures';
import { defaultKeymap, type Keymap } from '../../input/keymap';
import { createJournal } from '../../studio/journal/createJournal';
import { StudioProvider } from '../../studio/StudioProvider';
import { OverlayHost } from '../../overlay/OverlayHost';
import { failTwiceMore, fakeClock, findToast, toastTexts } from '../../fixtures/toasts';
import { overlay } from '../../overlay/overlayService';
import { providedCommands } from '../../input/commandProviders';
import { contextItemsFor } from '../../registries/context';
import type { DawCapabilities } from '../../api/contracts/daw';
import type { Finding, NarrationApi } from '../../types';
import { TooltipProvider } from '../primitives/Tooltip';
import * as checkRecordings from '../recordingcheck/openCheckRecordings';
import { proofProgress } from './proof.selectors';
import { noteAppMoved } from '../../hooks/useAppHistory';
import * as CheckCardModule from './checkcard/CheckCard';
import { resetEquivalenceRequests } from './inspector/equivalence';
import { ProofPage } from './ProofPage';
import { inspectorFinding } from './inspector/testFinding';
import { loadSharedChapter, saveSharedChapter } from '../../sharedChapter';
import { ProjectTrackProviders } from '../chapterTracks/ChapterTrackState';
import { chaptersOf } from '../../api/chaptersOf';

/** What a chapter tile draws: its number and count, which it draws as generated content from data-text. */
const drawn = (tile: HTMLElement): string => [...tile.querySelectorAll('[data-text]')].map((part) => part.getAttribute('data-text')).join('');

afterEach(() => {
  cleanup();
  // The service is the app's one, so a toast kept for the test would still be on screen in the next.
  overlay.dismissUndo();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

/** The browser's Back, as a button the tests press. */
function Back() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      history back
    </button>
  );
}

/** The browser's Forward. */
function Forward() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(1)}>
      history forward
    </button>
  );
}

/** Lets a test move the router the way a link does, in the same tick as something else. */
let navigateTo: (to: string) => void = () => {};
function Nav() {
  navigateTo = useNavigate();
  return null;
}

/** Longer than any test: the toast outlasts the slowest runner. */
const UNDO_TOAST_FOR_TEST_MS = 10 * 60_000;

function renderPage({
  api = createMockApi(),
  at = '/proof',
  before = [],
  hasManuscript = true,
  trackState = false,
  shared = null,
  keymap,
  drafts: Drafts = Fragment,
}: {
  /** `UnsavedDraftsProvider` where a test is about the question on unsaved text; without it every move goes ahead. */
  drafts?: ComponentType<{ children: ReactNode }>;
  api?: NarrationApi;
  at?: string;
  before?: string[];
  hasManuscript?: boolean;
  trackState?: boolean;
  /** The chapter Proof and Master & QC share, set before the page opens (null leaves what storage holds). */
  shared?: string | null;
  /** The router's keys, as the app's shell passes the narrator's; left out, the defaults. */
  keymap?: Keymap;
} = {}) {
  const handlers = { goTo: vi.fn(), goToScript: vi.fn(), goToBooth: vi.fn(), goToEditing: vi.fn() };
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
  // The toast's Undo goes away on a real five-second timer. A loaded runner takes longer than that between the decision and the click, so the
  // button was gone when the click landed. These tests are about what Undo does, not how long it stays: keep the toast for the whole test.
  const toastUndo = overlay.toastUndo;
  vi.spyOn(overlay, 'toastUndo').mockImplementation((text, undo, options) => toastUndo(text, undo, { ...options, durationMs: UNDO_TOAST_FOR_TEST_MS }));
  if (shared !== null) saveSharedChapter('/p', shared);
  render(
    <MemoryRouter initialEntries={[...before, at]} initialIndex={before.length}>
      <ApiProvider api={api}>
        <StudioProvider journal={journal}>
          <Drafts>
            <CommandRouter {...(keymap ? { keymap } : {})}>
              <TooltipProvider>
                <Routes>
                  <Route path="/pickups" element={<p>The pickups page</p>} />
                  <Route
                    path="/proof"
                    element={
                      trackState ? (
                        <ProjectTrackProviders projectFolder="/p" enabled notify={() => {}}>
                          <ProofPage
                            hasManuscript={hasManuscript}
                            projectFolder="/p"
                            transcript={WIRE_TRANSCRIPT}
                            notify={() => {}}
                            dawFileLinked
                            {...handlers}
                          />
                        </ProjectTrackProviders>
                      ) : (
                        <ProofPage
                          hasManuscript={hasManuscript}
                          projectFolder="/p"
                          transcript={WIRE_TRANSCRIPT}
                          notify={() => {}}
                          dawFileLinked
                          {...handlers}
                        />
                      )
                    }
                  />
                </Routes>
                <Where />
                <Back />
                <Forward />
                <Nav />
                <OverlayHost />
              </TooltipProvider>
            </CommandRouter>
          </Drafts>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  return { api, journal, ...handlers };
}

const noteRows = async () => {
  const notes = await screen.findByRole('region', { name: 'Notes' });
  await waitFor(() => expect(notes.querySelectorAll('tr[data-row]').length).toBeGreaterThan(0));
  return [...notes.querySelectorAll<HTMLElement>('tr[data-row]')];
};
const where = () => screen.getByTestId('where').textContent;
const press = (key: string, code: string) => fireEvent.keyDown(document.body, { key, code });

/** Press the header's Keys button and read what the layer puts over the page. */
function showKeys(): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: 'Keys' }));
  return document.querySelector<HTMLElement>('[data-keys-layer]')!;
}

describe('proof-reopens-where-it-was (#4099)', () => {
  const kept = () => loadSharedChapter('/p');

  it('opens on the chapter it was last on after a trip through another page', async () => {
    renderPage();
    await noteRows();
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    cleanup();
    renderPage();
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    expect(await screen.findByText(/Recording check/i)).toBeTruthy();
  });

  const back = () => fireEvent.click(screen.getByRole('button', { name: 'history back' }));
  const forward = () => fireEvent.click(screen.getByRole('button', { name: 'history forward' }));

  it('a Back from All chapters to a chapter is not a choice: the project keeps its last pick and All chapters, as chosen, holds', async () => {
    renderPage();
    await noteRows();
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    press('Escape', 'Escape');
    await waitFor(() => expect(where()).toBe('/proof'));
    back();
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    expect(kept()).toBe('chapter-2');
    cleanup();
    renderPage({ shared: null });
    await noteRows();
    expect(where()).toBe('/proof'); // reading an address, a Back included, writes nothing: the narrator's last word was All chapters
  });

  it('a Back from a chapter to All chapters is not a choice either: Proof reopens on the last chapter picked', async () => {
    renderPage();
    await noteRows();
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    back();
    await waitFor(() => expect(where()).toBe('/proof'));
    cleanup();
    renderPage({ shared: null });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
  });

  it('a Forward to a chapter after a Back to All chapters reopens on the chapter', async () => {
    renderPage();
    await noteRows();
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    back();
    await waitFor(() => expect(where()).toBe('/proof'));
    forward();
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    cleanup();
    renderPage({ shared: null });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
  });

  it('an address that names a chapter after All chapters was chosen is only read: All chapters holds', async () => {
    renderPage({ at: '/proof?chapter=chapter-2' });
    await noteRows();
    press('Escape', 'Escape');
    await waitFor(() => expect(where()).toBe('/proof'));
    cleanup();
    renderPage({ at: '/proof?chapter=chapter-3', shared: null });
    await screen.findByText(/Recording check/i);
    expect(where()).toBe('/proof?chapter=chapter-3');
    cleanup();
    renderPage({ shared: null });
    await noteRows();
    expect(where()).toBe('/proof');
  });

  it('a Back onto an All chapters entry shows All chapters and does not rewrite the entry', async () => {
    renderPage({ at: '/proof?chapter=chapter-3' });
    await screen.findByText(/Recording check/i);
    // CI once saw this Escape go unheard right after the check card showed (not reproduced here; the keys likely bind a little later on a loaded runner): press until it is heard, it does nothing on All chapters.
    await waitFor(() => {
      press('Escape', 'Escape');
      expect(where()).toBe('/proof');
    });
    await noteRows();
    noteAppMoved(); // what `useAppHistory` does once the app has a second address
    act(() => navigateTo('/pickups'));
    await screen.findByText('The pickups page');
    back();
    await noteRows();
    expect(where()).toBe('/proof');
    expect(screen.getByText('Open notes, by chapter')).toBeTruthy();
    forward();
    await waitFor(() => expect(screen.getByText('The pickups page')).toBeTruthy());
    cleanup();
    renderPage({ shared: null });
    await noteRows();
    expect(where()).toBe('/proof'); // the Back onto All chapters is the narrator's last word, as a choice of All
  });

  it('a Back onto a Proof entry left before the chapters were read opens the kept chapter and does not set All chapters', async () => {
    const api = createMockApi();
    const book = await api.manuscriptChapters();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(api, 'manuscriptChapters').mockImplementation(async () => {
      await gate;
      return book;
    });
    renderPage({ api, shared: 'chapter-3' });
    noteAppMoved();
    act(() => navigateTo('/pickups'));
    await screen.findByText('The pickups page');
    release();
    back();
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-3'));
    cleanup();
    renderPage({ shared: null });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-3'));
  });

  it('the page the app was opened on still opens on the kept chapter', async () => {
    renderPage({ shared: 'chapter-3' });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-3'));
  });

  it('an address change while the restore lands never leaves the skeleton up', async () => {
    const api = createMockApi();
    const book = await api.manuscriptChapters();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(api, 'manuscriptChapters').mockImplementation(async () => {
      await gate;
      return book;
    });
    renderPage({ api, shared: 'chapter-1' });
    await act(async () => {
      release();
      navigateTo('/proof?chapter=chapter-2');
    });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    expect(await screen.findByText(/Recording check/i)).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('never draws All chapters before the kept chapter', async () => {
    let drewAll = false;
    const watch = new MutationObserver(() => {
      if (document.body.textContent?.includes('Open notes, by chapter')) drewAll = true;
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    renderPage({ shared: 'chapter-2' });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    expect(await screen.findByText(/Recording check/i)).toBeTruthy();
    watch.disconnect();
    expect(drewAll).toBe(false);
  });

  it('opens on the chapter Master & QC last wrote, the one key they share', async () => {
    renderPage({ shared: 'chapter-3' });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-3'));
  });

  it('opens on All chapters when nothing is kept', async () => {
    renderPage();
    await noteRows();
    expect(where()).toBe('/proof');
  });

  it('keeps All chapters when that was the choice this session, though a chapter was looked at before', async () => {
    renderPage({ at: '/proof?chapter=chapter-2', shared: 'chapter-2' });
    await noteRows();
    press('Escape', 'Escape');
    await waitFor(() => expect(where()).toBe('/proof'));
    cleanup();
    renderPage({ shared: null });
    await noteRows();
    expect(where()).toBe('/proof');
    expect(screen.getByText('Open notes, by chapter')).toBeTruthy();
    expect(kept()).toBe('chapter-2');
  });

  it('opens a chapter again once one is chosen after All chapters', async () => {
    renderPage({ at: '/proof?chapter=chapter-2' });
    await noteRows();
    press('Escape', 'Escape');
    await waitFor(() => expect(where()).toBe('/proof'));
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    cleanup();
    renderPage({ shared: null });
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
  });

  it('lets the address win over what is kept, and writes nothing for it', async () => {
    renderPage({ at: '/proof?chapter=chapter-1', shared: 'chapter-2' });
    await noteRows();
    expect(where()).toBe('/proof?chapter=chapter-1');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(kept()).toBe('chapter-2');
  });

  it('opens on All chapters when the kept chapter is no longer in the book, and leaves it kept for the pages that check it against their own list', async () => {
    renderPage({ shared: 'chapter-that-was-deleted' });
    await noteRows();
    expect(where()).toBe('/proof');
    expect(kept()).toBe('chapter-that-was-deleted');
  });

  it('keeps the chapter per project: another project’s is never opened', async () => {
    window.localStorage.setItem('narration.proof.lastChapter./other', 'chapter-2');
    renderPage();
    await noteRows();
    expect(where()).toBe('/proof');
  });

  it('opens a kept chapter under another spelling of the same folder', async () => {
    window.localStorage.setItem('narration.proof.lastChapter.\\p', 'chapter-2');
    renderPage();
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
  });
});

describe('sort-asks-the-host', () => {
  it('asks the host for the sort through FindingsQuery', async () => {
    const api = createMockApi();
    const findingsList = vi.spyOn(api, 'findingsList');
    renderPage({ api });
    await noteRows();
    expect(findingsList).toHaveBeenLastCalledWith({ sort: 'time' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort notes' }), 'confidence');
    await waitFor(() => expect(findingsList).toHaveBeenLastCalledWith({ sort: 'confidence' }));
  });
});

describe('daw-tools-in-the-header', () => {
  // #2820: the same menu as Editing's header, over the same registry.
  it('offers the DAW tools beside the Proof title, with the structure entries', async () => {
    const user = userEvent.setup();
    renderPage();
    await noteRows();
    await user.click(screen.getByRole('button', { name: 'DAW tools' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Structure')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Create chapter regions/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Prepare chapter render/ })).toBeTruthy();
  });
});

describe('page-data-load-failure', () => {
  it('keeps the title, says the page could not be loaded and reloads on Retry', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsList').mockRejectedValueOnce(new Error('The findings file is unreadable.'));
    renderPage({ api });
    expect(await screen.findByText('This page could not be loaded')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Proof' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await noteRows();
    expect(screen.queryByText('This page could not be loaded')).toBeNull();
  });
});

describe('page-data-load-failure-chapters', () => {
  it('shows the load error when the chapters cannot be read', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'manuscriptChapters').mockRejectedValue(new Error('The chapters are unreadable.'));
    renderPage({ api });
    expect(await screen.findByText('This page could not be loaded')).toBeTruthy();
  });
});

describe('the-head-and-open-pickups', () => {
  it('the head cannot read 100 while a pickup is open', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsSummary').mockResolvedValue({ ...(await api.findingsSummary()), total: 3, decided: 3, cleared: 3 });
    const list = await api.pickupsList();
    vi.spyOn(api, 'pickupsList').mockResolvedValue({ ...list, pickups: [{ ...list.pickups[0]!, findingId: undefined, done: false }] });
    renderPage({ api });
    await noteRows();
    await waitFor(() => expect(document.querySelector('[data-ring]')?.getAttribute('data-ring')).toBe('99'));
  });
});

describe('proof-route-draws-the-mock-page', () => {
  it('draws the head with the ring, the chapter strip, the notes queue and the key hints for all chapters', async () => {
    renderPage();
    await noteRows();
    expect(screen.getByRole('heading', { name: 'Proof' })).toBeTruthy();
    expect(screen.getByText(/cleared/)).toBeTruthy();
    expect(screen.getByText('Open notes, by chapter')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Filter notes' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Sort notes' })).toBeTruthy();
    expect(screen.getByText(/^Sources:/)).toBeTruthy();
    const keys = showKeys();
    expect(keys.textContent).toContain('Needs pickup');
    expect(keys.textContent).not.toContain('All chapters');
    expect(keys.textContent).not.toContain('Play');
  });

  // Issue 1705: the mock's strip runs "Open, 1 … N, Close"; the credits tiles have no number and, with no notes of their own, a dash.
  it('draws the strip as Open, the chapters and Close, the credits tiles unnumbered', async () => {
    renderPage();
    await noteRows();
    const strip = await screen.findByRole('group', { name: 'Open notes by chapter' });
    await waitFor(() => expect(within(strip).getAllByRole('button')[0].getAttribute('aria-label')).toBe('Opening credits: no notes'));
    const tiles = within(strip).getAllByRole('button');
    expect(tiles.at(-1)?.getAttribute('aria-label')).toBe('Closing credits: no notes');
    expect(drawn(tiles[0])).toBe('Open—');
    expect(drawn(tiles.at(-1)!)).toBe('Close—');
    expect(drawn(tiles[1]).startsWith('1')).toBe(true);
  });

  it('opens a credits chapter on Proof from its tile, with the stepper listing both', async () => {
    const { goTo } = renderPage();
    await noteRows();
    const strip = await screen.findByRole('group', { name: 'Open notes by chapter' });
    await waitFor(() => expect(within(strip).getAllByRole('button')[0].getAttribute('aria-label')).toBe('Opening credits: no notes'));
    fireEvent.click(within(strip).getAllByRole('button')[0]);
    await waitFor(() => expect(where()).toBe('/proof?chapter=credits-opening'));
    expect(goTo).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Opening credits/).length).toBeGreaterThan(0);
  });

  it('opens one chapter with its check card and its notes; Escape returns to all chapters', async () => {
    renderPage({ at: '/proof?chapter=chapter-1' });
    await noteRows();
    expect(await screen.findByText(/Recording check/i)).toBeTruthy();
    expect(screen.queryByText('Open notes, by chapter')).toBeNull();
    // Held Alt shows what Esc does on the page; kept keys take the first Esc for themselves.
    fireEvent.keyDown(window, { key: 'Alt', code: 'AltLeft', altKey: true });
    await waitFor(() => expect(document.querySelector('[data-keys-layer]')?.textContent).toContain('All chapters'));
    fireEvent.keyUp(window, { key: 'Alt', code: 'AltLeft' });
    press('Escape', 'Escape');
    await waitFor(() => expect(where()).toBe('/proof'));
  });

  it('steps the chapter with Left and Right, from All chapters to the first chapter when none was looked at', async () => {
    renderPage();
    await noteRows();
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    press('ArrowLeft', 'ArrowLeft');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    expect(loadSharedChapter('/p')).toBe('chapter-1'); // the key Master & QC shares
  });

  it('a chapter change is a step in the history, so Back goes to the page before it, not out of the page', async () => {
    renderPage({ before: ['/pickups'] });
    await noteRows();
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    fireEvent.click(screen.getByRole('button', { name: 'history back' }));
    await waitFor(() => expect(where()).toBe('/proof'));
    fireEvent.click(screen.getByRole('button', { name: 'history back' }));
    await waitFor(() => expect(where()).toBe('/pickups'));
  });

  it('opens on the note that was selected when the page is left and opened again, with the note typed for it', async () => {
    renderPage({ at: '/proof?chapter=chapter-1' });
    const rows = () => [...screen.getByRole('region', { name: 'Notes' }).querySelectorAll<HTMLElement>('tr[data-row]')];
    await noteRows();
    await waitFor(() => expect(rows()[0].getAttribute('aria-current')).toBe('true'));
    press('j', 'KeyJ');
    await waitFor(() => expect(rows()[1].getAttribute('aria-current')).toBe('true'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note with the decision (optional)' }), { target: { value: 'Say it slower' } });
    cleanup();
    renderPage({ at: '/proof?chapter=chapter-1' });
    await noteRows();
    await waitFor(() => expect(rows()[1].getAttribute('aria-current')).toBe('true'));
    expect((await screen.findByRole('textbox', { name: 'Note with the decision (optional)' })).getAttribute('value') ?? '').toBe('');
    expect((screen.getByRole('textbox', { name: 'Note with the decision (optional)' }) as HTMLTextAreaElement).value).toBe('Say it slower');
  });

  // The address changes before the view draws, so a key in between moves the note in the view being left: what the chapter then shows is kept for it (#4909).
  it('keeps for a chapter the note its view shows, one chosen before that view drew included', async () => {
    const rows = () => [...screen.getByRole('region', { name: 'Notes' }).querySelectorAll<HTMLElement>('tr[data-row]')];
    const chosen = () => rows().find((row) => row.getAttribute('aria-current') === 'true')?.textContent;
    renderPage({ at: '/proof?chapter=chapter-1' });
    await noteRows();
    await waitFor(() => expect(rows()[0].getAttribute('aria-current')).toBe('true'));
    press('j', 'KeyJ');
    await waitFor(() => expect(rows()[1].getAttribute('aria-current')).toBe('true'));
    cleanup();
    renderPage();
    await noteRows();
    await waitFor(() => expect(rows()[0].getAttribute('aria-current')).toBe('true'));
    const inAll = chosen();
    act(() => navigateTo('/proof?chapter=chapter-1'));
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    await waitFor(() => expect(chosen()).toBe(inAll));
    cleanup();
    renderPage({ at: '/proof?chapter=chapter-1' });
    await noteRows();
    await waitFor(() => expect(chosen()).toBe(inAll));
  });

  it('opens on the first note, moves through the notes with J and K and with Down and Up, and Space is Hear it', async () => {
    renderPage();
    await noteRows();
    const selectedAt = (index: number) =>
      (screen.getByRole('region', { name: 'Notes' }).querySelectorAll('tr[data-row]')[index] as HTMLElement).getAttribute('aria-current');
    await waitFor(() => expect(selectedAt(0)).toBe('true'));
    press('j', 'KeyJ');
    await waitFor(() => expect(selectedAt(1)).toBe('true'));
    press('k', 'KeyK');
    await waitFor(() => expect(selectedAt(0)).toBe('true'));
    press('ArrowDown', 'ArrowDown');
    await waitFor(() => expect(selectedAt(1)).toBe('true'));
    press('ArrowUp', 'ArrowUp');
    await waitFor(() => expect(selectedAt(0)).toBe('true'));
    const space = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
    document.body.dispatchEvent(space);
    // Space used to be left alone (no Play ±3 s); it is now Hear it on the selected note (research note A1).
    expect(space.defaultPrevented).toBe(true);
  });

  it.each([
    ['all notes', false],
    ['a filtered list', true],
  ])('takes Home and End from a note’s row to the first and last listed note of %s', async (_what, filtered) => {
    renderPage();
    await noteRows();
    if (filtered) await userEvent.click(screen.getByRole('button', { name: /^To review/ }));
    const rows = () => [...screen.getByRole('region', { name: 'Notes' }).querySelectorAll<HTMLElement>('tr[data-row]')];
    const selected = () => rows().findIndex((row) => row.getAttribute('aria-current') === 'true');
    await waitFor(() => expect(selected()).toBe(0));
    expect(rows().length).toBeGreaterThan(2);
    const middle = rows()[1]!;
    fireEvent.click(middle);
    middle.focus();
    const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name, code: name });
    await waitFor(() => expect(selected()).toBe(1));
    expect(key('End')).toBe(false); // taken: the list does not also scroll
    await waitFor(() => expect(selected()).toBe(rows().length - 1));
    await waitFor(() => expect(document.activeElement).toBe(rows()[rows().length - 1]));
    key('Home');
    await waitFor(() => expect(selected()).toBe(0));
    await waitFor(() => expect(document.activeElement).toBe(rows()[0]));
  });

  // The app shell raises the question on unsaved text; this stand-in holds every move it is asked about, as Keep editing does.
  it('asks before End moves off a note, as J and K do', async () => {
    const ask = vi.fn();
    function Shell() {
      const { setShell } = useUnsavedDrafts();
      useEffect(() => setShell({ ask, go: () => {} }), [setShell]);
      return null;
    }
    const Held = ({ children }: { children: ReactNode }) => (
      <UnsavedDraftsProvider>
        <Shell />
        {children}
      </UnsavedDraftsProvider>
    );
    renderPage({ drafts: Held });
    const rows = await noteRows();
    await waitFor(() => expect(rows[0]!.getAttribute('aria-current')).toBe('true'));
    rows[0]!.focus();
    fireEvent.keyDown(rows[0]!, { key: 'End', code: 'End' });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(rows[0]!.getAttribute('aria-current')).toBe('true');
  });

  it('leaves Home and End alone away from a note’s row', async () => {
    renderPage();
    const rows = await noteRows();
    await waitFor(() => expect(rows[0]!.getAttribute('aria-current')).toBe('true'));
    // Inside the list's box, where the handler hears it, but not a row: End stays the control's (a text field's too).
    expect(fireEvent.keyDown(screen.getByRole('button', { name: /^To review/ }), { key: 'End', code: 'End' })).toBe(true);
    expect(rows[0]!.getAttribute('aria-current')).toBe('true');
  });

  it('a click on a note in All chapters opens its chapter; a key move does not', async () => {
    renderPage();
    await noteRows();
    const fresh = () => [...screen.getByRole('region', { name: 'Notes' }).querySelectorAll<HTMLElement>('tr[data-row]')];
    await waitFor(() => expect(fresh()[0].getAttribute('aria-current')).toBe('true'));
    press('j', 'KeyJ');
    await waitFor(() => expect(fresh()[1].getAttribute('aria-current')).toBe('true'));
    expect(where()).toBe('/proof');
    const row = fresh().find((candidate) => /pink eyes/.test(candidate.textContent ?? ''))!;
    fireEvent.click(row);
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
  });

  it('a click on the note that is already selected, on a fresh All chapters view, still opens its chapter and keeps it', async () => {
    renderPage();
    await noteRows();
    const fresh = () => [...screen.getByRole('region', { name: 'Notes' }).querySelectorAll<HTMLElement>('tr[data-row]')];
    await waitFor(() => expect(fresh()[0].getAttribute('aria-current')).toBe('true'));
    expect(where()).toBe('/proof');
    fireEvent.click(fresh()[0]);
    await waitFor(() => expect(where()).toMatch(/^\/proof\?chapter=chapter-\d+$/));
    expect(loadSharedChapter('/p')).toBe(where()!.split('=')[1]);
  });

  it('shows the Inspector for the selected note', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click((await noteRows())[0]);
    const inspector = await screen.findByRole('complementary', { name: 'Note' });
    expect(within(inspector).getByRole('group', { name: 'Resolution' })).toBeTruthy();
    expect(within(inspector).getByRole('combobox', { name: 'Type of finding' })).toBeTruthy();
  });

  it('opens on the note a ?finding= link names', async () => {
    const api = createMockApi();
    const first = (await api.findingsList({})).findings[1];
    renderPage({ api, at: `/proof?finding=${first.id}` });
    await noteRows();
    expect(await screen.findByRole('complementary', { name: 'Note' })).toBeTruthy();
  });

  it('says to import a manuscript first when there is none', async () => {
    renderPage({ hasManuscript: false });
    expect(await screen.findByRole('button', { name: 'Import manuscript' })).toBeTruthy();
  });

  it('imports no deleted file', () => {
    const source = readFileSync(join(__dirname, 'ProofPage.tsx'), 'utf8');
    for (const gone of [
      'NotesHeader',
      'NotesStrip',
      'FindingDetail',
      'FindingsList',
      'ChapterWaveformCard',
      'RecordingCheckCard',
      'ReviewFilters',
      'reviewQuery',
      'TakeReview',
      'lastChapterStorage',
    ]) {
      expect(source).not.toContain(gone);
    }
  });
});

describe('proof-keys-follow-the-visible-list', () => {
  it('J and the arrow keys stay on the rows the list shows when a filter hides some notes', async () => {
    const { journal } = renderPage({ at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const all = await noteRows();
    expect(all.length).toBeGreaterThan(1);
    const notes = screen.getByRole('region', { name: 'Notes' });
    // "To review" hides every decided note; decide the last one first so at least one row below the others is hidden by the chip.
    await user.click(all[all.length - 1]);
    press('w', 'KeyW');
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    // A press for another note within the quiet window after a decision is ignored on purpose (#3114); a narrator who navigates takes longer.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await user.click(within(notes).getByRole('button', { name: /To review/ }));
    const shown = () => [...notes.querySelectorAll<HTMLElement>('tr[data-row]')];
    await waitFor(() => expect(shown().length).toBeLessThan(all.length));
    for (let n = 0; n < all.length + 2; n++) {
      press('ArrowDown', 'ArrowDown');
    }
    await waitFor(() => expect(shown().filter((row) => row.getAttribute('aria-current') === 'true')).toHaveLength(1));
    // Waive what is selected: it must be a note on the list, so the list loses exactly one row.
    const before = shown().length;
    press('w', 'KeyW');
    await waitFor(() => expect(shown().length).toBe(before - 1));
  });
});

describe('proof-decisions-and-undo', () => {
  it('the Undo toast is still there after the five seconds a loaded runner can take to reach it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      renderPage({ at: '/proof?chapter=chapter-1' });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const rows = await noteRows();
      await user.click(rows[rows.findIndex((row) => row.textContent?.includes('To review'))]);
      press('w', 'KeyW');
      const undo = await screen.findByRole('button', { name: 'Undo' });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(undo.isConnected).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  // #3114 (qa-breaker): a double press decided the note and then the next one, which the first press had just moved to. A held key does the same.
  // The guard is a window of 350 ms, so the clock is held: on a loaded machine the test's own second press could come after it, as a new press (#5184).
  it('a second press right after a decision does not decide the note it moved to', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const api = createMockApi();
      const review = vi.spyOn(api, 'findingsReview');
      renderPage({ api, at: '/proof?chapter=chapter-1' });
      const user = userEvent.setup();
      const rows = await noteRows();
      await user.click(rows[rows.findIndex((row) => row.textContent?.includes('To review'))]);
      const note = () => within(screen.getByRole('complementary', { name: 'Note' })).getByRole('heading').textContent;
      const first = note();

      await user.click(await screen.findByRole('button', { name: /Needs pickup/ }));
      // The decision is saved and the page has moved on.
      await waitFor(() => expect(note()).not.toBe(first));
      // The pointer has not moved: the second press lands on the button of the note the first one advanced to.
      await user.click(screen.getByRole('button', { name: /Needs pickup/ }));
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(review).toHaveBeenCalledTimes(1);

      // Once the window is over the same press decides it, so it was the window that held it back.
      vi.setSystemTime(Date.now() + 400);
      await user.click(screen.getByRole('button', { name: /Needs pickup/ }));
      await waitFor(() => expect(review).toHaveBeenCalledTimes(2));
    } finally {
      vi.useRealTimers();
    }
  });

  // #3115: the saved-decision message was in the Inspector's status line and in the toast's live region, so a screen reader said it twice.
  it('announces a saved decision once: one live region carries its text', async () => {
    const api = createMockApi();
    const review = vi.spyOn(api, 'findingsReview');
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    await user.click(rows[rows.findIndex((row) => row.textContent?.includes('To review'))]);
    press('p', 'KeyP');
    await waitFor(() => expect(review).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    await screen.findByRole('button', { name: 'Undo' });

    const live = [...document.querySelectorAll('[role="status"],[role="alert"],[aria-live="polite"],[aria-live="assertive"]')];
    const saying = live.filter((region) => /Needs pickup/.test(region.textContent ?? ''));
    expect(saying.map((region) => region.outerHTML.slice(0, 120))).toHaveLength(1);
  });

  // #3116: a walkthrough saw the Inspector show another note after Hear it. Nothing in Proof follows the playhead, so the selection must stay.
  it('Hear it leaves the selected note selected', async () => {
    const api = createMockApi();
    const loop = vi.spyOn(api, 'findingsLoop');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    const at = rows.findIndex((row) => row.textContent?.includes('To review'));
    await user.click(rows[at]);
    const selected = () =>
      [...screen.getByRole('region', { name: 'Notes' }).querySelectorAll('tr[data-row][aria-current="true"]')].map((row) => row.getAttribute('data-row'));
    const before = selected();
    expect(before).toHaveLength(1);

    await user.click(await screen.findByRole('button', { name: /Hear it/ }));
    await waitFor(() => expect(loop).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(selected()).toEqual(before);
  });

  it('a decision moves to the next note, and Undo takes back the decision and the selection', async () => {
    const api = createMockApi();
    const review = vi.spyOn(api, 'findingsReview');
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    const at = rows.findIndex((row) => row.textContent?.includes('To review'));
    const selectedAt = (index: number) =>
      (screen.getByRole('region', { name: 'Notes' }).querySelectorAll('tr[data-row]')[index] as HTMLElement).getAttribute('aria-current');
    await user.click(rows[at]);
    press('w', 'KeyW');
    await waitFor(() => expect(review).toHaveBeenCalledTimes(1));
    expect(review.mock.calls[0][0].status).toBe('dismissed');
    await waitFor(() => expect(selectedAt(at + 1)).toBe('true'));
    // The toast's Undo takes back the journal's entry, which is written once the host has answered: before that it has nothing to undo.
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    // Undo runs after the page's own re-render (the reload and the selection step) has painted, which a coverage-instrumented 2-vCPU runner
    // takes longer than waitFor's 1 s default to get through; the wait is for the call, so give it the runner's time, not a sleep.
    await waitFor(() => expect(review).toHaveBeenCalledTimes(2), { timeout: 10_000 });
    expect(review.mock.calls[1][0].status).toBe('unreviewed');
    await waitFor(() => expect(selectedAt(at)).toBe('true'), { timeout: 10_000 });
  });

  it('a decision is one journal entry: Ctrl+Z and History take it back, and the toast Undo is the same entry', async () => {
    const api = createMockApi();
    const review = vi.spyOn(api, 'findingsReview');
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    const at = rows.findIndex((row) => row.textContent?.includes('To review'));
    const selectedAt = (index: number) =>
      (screen.getByRole('region', { name: 'Notes' }).querySelectorAll('tr[data-row]')[index] as HTMLElement).getAttribute('aria-current');
    await user.click(rows[at]);
    press('w', 'KeyW');
    await waitFor(() => expect(review).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    const [entry] = await journal.entries();
    expect(entry.label).toMatch(/^Decision “Fine as read” at \d\S* in .+/);
    expect(entry.undoable).toBe(true);
    const undone = await journal.undoLast();
    expect(undone.ok).toBe(true);
    expect(review.mock.calls[1][0].status).toBe('unreviewed');
    await waitFor(() => expect(selectedAt(at)).toBe('true'));
    expect(await journal.entries()).toHaveLength(0);
    // The toast's Undo was that entry: it has nothing left to take back.
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(review).toHaveBeenCalledTimes(2));
  });

  it('the toast Undo takes the journal entry with it', async () => {
    const api = createMockApi();
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    await user.click(rows[rows.findIndex((row) => row.textContent?.includes('To review'))]);
    press('w', 'KeyW');
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(0));
  });

  it('after an undo the note box shows the note that is saved again, not what was typed for the decision undone', async () => {
    const api = createMockApi();
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    await user.click(rows[rows.findIndex((row) => row.textContent?.includes('To review'))]);
    const inspector = () => screen.getByRole('complementary', { name: 'Note' });
    const box = () => within(inspector()).getByRole('textbox', { name: /Note with the decision/ }) as HTMLTextAreaElement;
    await user.type(box(), 'Note A first');
    await user.click(within(inspector()).getByRole('button', { name: /^Fine as read/ }));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    // The decision moved on to the next note; step back to the one just decided and change its decision and note.
    press('k', 'KeyK');
    await waitFor(() => expect(box().value).toBe('Note A first'));
    await user.clear(box());
    await user.type(box(), 'Note B second');
    await user.click(within(inspector()).getByRole('button', { name: /^Defer/ }));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(2));
    press('k', 'KeyK');
    await waitFor(() => expect(box().value).toBe('Note B second'));
    expect((await journal.undoLast()).ok).toBe(true);
    // The saved note is "Note A first" again, and that is what the box shows.
    await waitFor(() =>
      expect(
        within(inspector())
          .getByRole('button', { name: /^Fine as read/ })
          .getAttribute('aria-pressed'),
      ).toBe('true'),
    );
    expect(box().value).toBe('Note A first');
  });

  it('an undo from another chapter goes back to the chapter of the note and selects it', async () => {
    const api = createMockApi();
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    const at = rows.findIndex((row) => row.textContent?.includes('To review'));
    await user.click(rows[at]);
    press('w', 'KeyW');
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    await noteRows();
    expect((await journal.undoLast()).ok).toBe(true);
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    const back = await noteRows();
    await waitFor(() => expect(back[at].getAttribute('aria-current')).toBe('true'));
    expect(back[at].textContent).toContain('To review');
  });

  it('the same decision again with nothing typed is no decision: no journal entry', async () => {
    const api = createMockApi();
    const review = vi.spyOn(api, 'findingsReview');
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    const rows = await noteRows();
    await user.click(rows[rows.findIndex((row) => row.textContent?.includes('To review'))]);
    const inspector = await screen.findByRole('complementary', { name: 'Note' });
    await user.click(within(inspector).getByRole('button', { name: /^Fine as read/ }));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    // The decision moved on to the next note; step back to the waived one and Waive it again.
    press('k', 'KeyK');
    await waitFor(() =>
      expect(
        within(screen.getByRole('complementary', { name: 'Note' }))
          .getByRole('button', { name: /^Fine as read/ })
          .getAttribute('aria-pressed'),
      ).toBe('true'),
    );
    await user.click(within(screen.getByRole('complementary', { name: 'Note' })).getByRole('button', { name: /^Fine as read/ }));
    await waitFor(() => expect(review).toHaveBeenCalledTimes(2));
    expect(await journal.entries()).toHaveLength(1);
  });

  it('a stale decision is refused with the evidence-changed banner and the typed note kept', async () => {
    const api = createMockApi();
    const list = (await api.findingsList({})).findings;
    const changed = (id: string): Finding => ({ ...list.find((f) => f.id === id)!, evidence_version: 'newer' });
    vi.spyOn(api, 'findingsReview').mockRejectedValue(new Error('The evidence changed.'));
    vi.spyOn(api, 'findingsGet').mockImplementation(async (id) => changed(id));
    renderPage({ api });
    const user = userEvent.setup();
    await user.click((await noteRows())[0]);
    const inspector = await screen.findByRole('complementary', { name: 'Note' });
    await user.clear(within(inspector).getByRole('textbox', { name: /Note with the decision/ }));
    await user.type(within(inspector).getByRole('textbox', { name: /Note with the decision/ }), 'kept');
    await user.click(within(inspector).getByRole('button', { name: /Defer/ }));
    // Said in the floating message, not a line of the panel (#4892).
    expect(await screen.findByText(STALE_DECISION_SENTENCE)).toBeTruthy();
    expect(within(inspector).queryByText(STALE_DECISION_SENTENCE)).toBeNull();
    expect((within(inspector).getByRole('textbox', { name: /Note with the decision/ }) as HTMLTextAreaElement).value).toBe('kept');
  });

  it('right-click on a note offers the decisions', async () => {
    renderPage();
    const row = (await noteRows())[0];
    fireEvent.contextMenu(row);
    const items = contextItemsFor(row.querySelector('td') ?? row);
    expect(items?.map((item) => item.label)).toEqual(expect.arrayContaining(['Needs pickup', 'Fix in edit', 'Fine as read', 'Defer', 'Reopen']));
    // Hear it leads the menu (research note A1: Play ±3 s is built, superseding PRD line 50).
    expect(items?.[0]?.label).toBe('Hear it');
  });

  it('the Inspector shows the selected note’s paragraph with its words marked, and its neighbours (Show where)', async () => {
    renderPage();
    const user = userEvent.setup();
    const rows = await noteRows();
    const white = rows.find((row) => row.textContent?.includes('00:12.4')) ?? rows[0];
    await user.click(white);
    const inspector = await screen.findByRole('complementary', { name: 'Note' });
    const where = await within(inspector).findByRole('region', { name: 'In the script' });
    expect(where.querySelector('[data-around=at]')?.textContent?.length).toBeGreaterThan(0);
  });

  it('Space and the menu’s Hear it hear the selected note through the Inspector’s button', async () => {
    const api = createMockApi();
    const loop = vi.spyOn(api, 'findingsLoop');
    renderPage({ api });
    const user = userEvent.setup();
    await user.click((await noteRows())[0]);
    const inspector = await screen.findByRole('complementary', { name: 'Note' });
    const selected = loop.mock.calls.length;
    press(' ', 'Space');
    await waitFor(() => expect(loop.mock.calls.length).toBe(selected + 1));
    const id = loop.mock.calls.at(-1)![0];
    // Pressed again, Space stops what it started, whichever player that was.
    await within(inspector).findByRole('button', { name: /^Stop hearing it/ });
    press(' ', 'Space');
    await waitFor(() => expect(within(inspector).getByRole('button', { name: /^Hear it/ })).toBeTruthy());
    expect(typeof id).toBe('string');
  });
});

describe('page-level-checks', () => {
  const inspector = () => screen.findByRole('complementary', { name: 'Note' });

  it('P, E, D and W decide the selected note, whatever its kind', async () => {
    const api = createMockApi();
    const review = vi.spyOn(api, 'findingsReview');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    const rows = await noteRows();
    const at = rows.findIndex((row) => row.textContent?.includes('misread') && row.textContent?.includes('To review'));
    fireEvent.click(rows[at]!);
    await inspector();
    const decide = async (key: string, code: string, status: string, calls: number) => {
      fireEvent.click((await noteRows())[at]!);
      press(key, code);
      await waitFor(() => expect(review).toHaveBeenCalledTimes(calls));
      expect(review.mock.calls[calls - 1]![0].status).toBe(status);
    };
    await decide('e', 'KeyE', 'accepted', 1);
    await decide('d', 'KeyD', 'deferred', 2);
    await decide('p', 'KeyP', 'accepted', 3);
  });

  it('the retype is stored', async () => {
    const api = createMockApi();
    const setType = vi.spyOn(api, 'findingsSetType');
    renderPage({ api });
    fireEvent.click((await noteRows())[0]!);
    const select = within(await inspector()).getByRole('combobox', { name: 'Type of finding' });
    await userEvent.selectOptions(select, 'breath');
    await waitFor(() => expect(setType).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'breath'));
  });

  it('Check recordings is off when the DAW is away', async () => {
    const api = createMockApi();
    const caps = await api.dawCapabilities();
    const away: DawCapabilities = {
      ...caps,
      reachable: false,
      capabilities: { ...caps.capabilities, review: { level: 'supported', available: false, reason: 'not_running', message: 'REAPER is not running.' } },
    };
    vi.spyOn(api, 'dawCapabilities').mockResolvedValue(away);
    vi.spyOn(api, 'subscribeDawCapabilities').mockImplementation((onUpdate) => {
      onUpdate(away);
      return () => {};
    });
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    // Late in a long file the connect grace has passed and the not-connected dialog is up over the page, so the button is found hidden.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings', hidden: true }).getAttribute('aria-disabled')).toBe('true'));
  });

  it('says the DAW is connecting in a toast, drawing no chip, in the header while the DAW is away (#2823)', async () => {
    resetOpenOnce();
    const api = createMockApi({ dawCapabilities: async () => DAW_SETUPS['reaper-off'], subscribeDawCapabilities: () => () => undefined });
    renderPage({ api });
    await noteRows();
    expect((await screen.findAllByText(/Connecting to REAPER/)).length).toBeGreaterThan(0);
  });

  it('Alt with an arrow does not step the chapter', async () => {
    renderPage({ at: '/proof?chapter=chapter-1' });
    await noteRows();
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(where()).toBe('/proof?chapter=chapter-1');
  });
});

describe('one-cleared-number', () => {
  it('the head shows the same cleared count the rail badge reads, from proofProgress over the summary', async () => {
    const api = createMockApi();
    const summary = await api.findingsSummary();
    renderPage({ api });
    await noteRows();
    const progress = proofProgress(summary, 0);
    expect(await screen.findByText(`${progress.cleared} of ${progress.total}`)).toBeTruthy();
  });
});

describe('check-recordings-opens-from-proof', () => {
  it('opens the Check recordings dialog with the chapter in view preselected', async () => {
    const open = vi.spyOn(checkRecordings, 'openCheckRecordings').mockReturnValue(() => {});
    const api = createMockApi();
    // The card checks a chapter that has a recording and text.
    const chapters = (await api.manuscriptChapters()).chapters;
    vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(
      chaptersOf(chapters.map((c) => ({ ...c, recordedSeconds: 120, wordCount: Math.max(c.wordCount, 100) }))),
    );
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Check recordings' }));
    expect(open).toHaveBeenCalledWith(['chapter-1'], expect.anything());
  });

  // #2833: one button per screen. The notes panel used to draw a second Check recordings icon beside the check card's button.
  it('draws one Check recordings button on a chapter, not two', async () => {
    renderPage({ at: '/proof?chapter=chapter-1' });
    await noteRows();
    expect(screen.getAllByRole('button', { name: /^Check recordings/ })).toHaveLength(1);
  });

  // The narrator walkthrough found no visible control over All chapters, where there is no check card: the notes panel carries the one button there.
  it('draws one Check recordings button over all chapters too, opening with the unchecked ones ticked', async () => {
    const open = vi.spyOn(checkRecordings, 'openCheckRecordings').mockReturnValue(() => {});
    renderPage({ at: '/proof' });
    await noteRows();
    expect(screen.getAllByRole('button', { name: /^Check recordings/ })).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Check recordings' }));
    expect(open).toHaveBeenCalledWith([], expect.anything());
  });
});

describe('where the keyboard goes after a press (#4858)', () => {
  const selectedRow = () => document.querySelector('section[aria-label="Notes"] tr[aria-current="true"]');

  it('goes to the selected note’s row when a decision pressed with the mouse is refused', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsReview').mockRejectedValue(new Error('the notes are locked'));
    renderPage({ api });
    await noteRows();
    await userEvent.click(await screen.findByRole('button', { name: /^Defer/ }));
    await screen.findByText(/Not saved: the notes are locked/);
    expect(document.activeElement).toBe(selectedRow());
  });

  it('stays on the button for a press made with the keyboard', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsReview').mockRejectedValue(new Error('the notes are locked'));
    renderPage({ api });
    await noteRows();
    const button = await screen.findByRole('button', { name: /^Defer/ });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByText(/Not saved: the notes are locked/);
    expect(document.activeElement).not.toBe(selectedRow());
  });
});

describe('the note keys in the list are the narrator’s own (#4857)', () => {
  const rows = () => [...document.querySelectorAll<HTMLElement>('section[aria-label="Notes"] tbody tr[data-row]')];
  const at = () => rows().findIndex((row) => row.getAttribute('aria-current') === 'true');
  const rebound = async (changes: Keymap) => {
    renderPage({ keymap: { ...defaultKeymap(), ...changes } });
    await noteRows();
    await userEvent.click(rows()[0]!);
  };

  it('moves one note for each press of a new key, with the keyboard, and ignores the old keys', async () => {
    await rebound({ 'proof.note.next': [gesture('keyboard', 'KeyN')], 'proof.note.prev': [gesture('keyboard', 'KeyB')] });
    await userEvent.keyboard('j{ArrowDown}');
    expect(at()).toBe(0);
    await userEvent.keyboard('n');
    expect(at()).toBe(1);
    expect(document.activeElement).toBe(rows()[1]);
    await userEvent.keyboard('b');
    expect(at()).toBe(0);
    expect(document.activeElement).toBe(rows()[0]);
  });

  it('walks while a changed key is held, the keyboard going along', async () => {
    await rebound({ 'proof.note.next': [gesture('keyboard', 'KeyN')] });
    fireEvent.keyDown(document.activeElement!, { key: 'n', code: 'KeyN' });
    fireEvent.keyDown(document.activeElement!, { key: 'n', code: 'KeyN', repeat: true });
    await waitFor(() => expect(at()).toBe(2));
    expect(document.activeElement).toBe(rows()[2]);
  });

  it('keeps the key that is left when the other is taken away', async () => {
    await rebound({ 'proof.note.prev': [] });
    await userEvent.keyboard('{ArrowDown}');
    expect(at()).toBe(1);
    await userEvent.keyboard('{ArrowUp}k');
    expect(at()).toBe(1);
    expect(document.activeElement).toBe(rows()[1]);
  });
});

describe('the jump menu on Proof', () => {
  it('offers the chapter steps while Proof is showing', async () => {
    renderPage();
    await noteRows();
    const steps = providedCommands().filter((command) => command.group === 'Proof');
    expect(steps.map((command) => command.label)).toEqual(['Next chapter', 'Previous chapter']);
  });

  it('draws the keys the steps have now, and none for a step with no key (#4845)', async () => {
    const api = createMockApi();
    await api.saveSettings('Keymap', 'global', {
      overrides: JSON.stringify({ version: 1, bindings: { 'proof.chapter.next': ['KeyN'], 'proof.chapter.prev': [] } }),
    });
    renderPage({ api });
    await noteRows();
    const keys = () =>
      providedCommands()
        .filter((command) => command.group === 'Proof')
        .map((command) => command.keys);
    await waitFor(() => expect(keys()).toEqual([['N'], undefined]));
    await userEvent.hover(screen.getByRole('button', { name: 'Next chapter' }));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Next chapter (N)');
  });
});

// The loading state (definition-of-done.md state matrix): the title and one busy region while the chapters and the notes are first read, then the
// page, or the error with Retry; a later re-read does not bring the blocks back. Never an endless skeleton.
// #2919, #3850: a read that fails after the page has loaded is said, and a Retry stays where what it read would be until it works.
describe('ProofPage later read failures', () => {
  // The app reads a failed read again by itself before it says anything (#5046).
  beforeEach(() => fakeClock());
  afterEach(() => void vi.useRealTimers());
  const KEEPS = (what: string, why: string) => `${what} could not be read. The app keeps trying. Reason: ${why} is locked`;
  const HEAD = 'Read again what could not be read';
  const LIST = 'Read the notes again';
  const button = (name: string) => screen.queryByRole('button', { name });
  const said = () => toastTexts().filter((text) => text.includes('could not be read'));
  const busy = (name: string) => button(name)!.getAttribute('aria-busy') === 'true';
  /** The mock's own answer until `mode` says otherwise: a failure, or an answer held until `release`. */
  const controlled = <K extends 'findingsList' | 'manuscriptChapters' | 'pickupsList'>(api: NarrationApi, name: K) => {
    const real = (api[name] as (...args: unknown[]) => Promise<unknown>).bind(api);
    const control = { mode: 'ok' as 'ok' | 'fail' | 'hold', held: [] as { resolve: () => void; reject: () => void }[], calls: 0 };
    vi.spyOn(api, name).mockImplementation((async (...args: unknown[]) => {
      control.calls += 1;
      if (control.mode === 'fail') throw new Error(`${name} is locked`);
      // The answer is what the host had when it was asked.
      const answer = structuredClone(await real(...args));
      if (control.mode === 'hold')
        await new Promise<void>((resolve, reject) => control.held.push({ resolve, reject: () => reject(new Error(`${name} is locked`)) }));
      return answer;
    }) as never);
    return control;
  };
  const sortBy = (sort: string) => userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort notes' }), sort);
  // The app's page around the test's, which takes the keyboard of a control that goes.
  let page: HTMLElement | undefined;
  afterEach(() => {
    page?.replaceWith(...page.childNodes);
    page = undefined;
  });
  const main = () => {
    page = document.body.appendChild(Object.assign(document.createElement('main'), { tabIndex: -1 }));
    page.append(...[...document.body.children].filter((child) => child !== page));
  };

  it('the notes: the list stays, its card keeps a Retry with the keyboard until the read works, and the message goes with it', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    renderPage({ api });
    const count = (await noteRows()).length;
    notes.mode = 'fail';
    await sortBy('confidence');
    await failTwiceMore();
    const message = await findToast(KEEPS('The notes', 'findingsList'));
    expect(message.action).toBeUndefined();
    expect(await noteRows()).toHaveLength(count);
    expect(within(screen.getByRole('region', { name: 'Notes' })).getByRole('button', { name: LIST })).toBeTruthy();
    expect(button(HEAD)).toBeNull();
    act(() => overlay.dismissToast(message.id));
    // A press that fails says nothing more, and the keyboard is still on it.
    act(() => button(LIST)!.focus());
    notes.mode = 'hold';
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(notes.held).toHaveLength(1));
    expect(busy(LIST)).toBe(true);
    const calls = notes.calls;
    await userEvent.keyboard('{Enter}');
    expect(notes.calls).toBe(calls);
    await act(async () => notes.held[0]!.reject());
    await waitFor(() => expect(busy(LIST)).toBe(false));
    expect(document.activeElement).toBe(button(LIST));
    expect(said()).toEqual([]);
    // It works: both go, and the keyboard is on the list's frame, where Enter opens nothing.
    notes.mode = 'ok';
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button(LIST)).toBeNull());
    expect(said()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Notes scroll area' }));
    await userEvent.keyboard('{Enter}');
    expect(where()).toBe('/proof');
  });

  it('the notes and the chapters are said in one message with no button, and one press reads both', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    const chapters = controlled(api, 'manuscriptChapters');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    notes.mode = chapters.mode = 'fail';
    act(() => void window.dispatchEvent(new Event('focus')));
    await sortBy('confidence');
    await linkAgain();
    await failTwiceMore();
    const message = await findToast('Parts of Proof could not be read. The app keeps trying.');
    expect(message.action).toBeUndefined();
    expect(said()).toHaveLength(1);
    notes.mode = chapters.mode = 'hold';
    await userEvent.click(button(HEAD)!);
    await waitFor(() => expect(notes.held.length + chapters.held.length).toBe(2));
    expect([busy(HEAD), busy(LIST)]).toEqual([true, true]);
    // The notes answer first: only the chapters are missing, and the message says that.
    await act(async () => notes.held[0]!.resolve());
    await findToast('The chapters could not be read');
    expect(button(LIST)).toBeNull();
    expect(button(HEAD)).toBeTruthy();
    await act(async () => chapters.held[0]!.resolve());
    await waitFor(() => expect(button(HEAD)).toBeNull());
    expect(said()).toEqual([]);
  });

  /** A link made from the check card, as the card reports it. */
  let linkAgain = async () => {};
  beforeEach(() => {
    const real = CheckCardModule.CheckCard;
    vi.spyOn(CheckCardModule, 'CheckCard').mockImplementation((props) => {
      linkAgain = async () => act(async () => props.onLinkChanged?.());
      return real(props);
    });
  });

  it('the chapters after a link: a Retry stays in the title row until they are read, then the keyboard is on that row, not on a button', async () => {
    const api = createMockApi();
    const chapters = controlled(api, 'manuscriptChapters');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    main();
    chapters.mode = 'fail';
    await linkAgain();
    await failTwiceMore();
    const message = await findToast(KEEPS('The chapters', 'manuscriptChapters'));
    act(() => overlay.dismissToast(message.id));
    act(() => button(HEAD)!.focus());
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(busy(HEAD)).toBe(false));
    expect(said()).toEqual([]);
    expect(document.activeElement).toBe(button(HEAD));
    chapters.mode = 'ok';
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button(HEAD)).toBeNull());
    expect(said()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Proof tools' })));
  });

  it('chapters read elsewhere since the failure end it, and a read out from before the failure does not', async () => {
    const api = createMockApi();
    const chapters = controlled(api, 'manuscriptChapters');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    chapters.mode = 'hold';
    await linkAgain();
    await waitFor(() => expect(chapters.held).toHaveLength(1));
    chapters.mode = 'fail';
    await linkAgain();
    await waitFor(() => expect(button(HEAD)).toBeTruthy());
    await act(async () => chapters.held[0]!.resolve());
    expect(button(HEAD)).toBeTruthy();
    chapters.mode = 'ok';
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(button(HEAD)).toBeNull(), { timeout: 5000 });
    expect(said()).toEqual([]);
  });

  it('the pickups: the head never reads 100 while they are unread, and keeps a Retry', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsSummary').mockResolvedValue({ ...(await api.findingsSummary()), total: 3, decided: 3, cleared: 3 });
    const pickups = controlled(api, 'pickupsList');
    pickups.mode = 'fail';
    renderPage({ api });
    await noteRows();
    await failTwiceMore();
    await findToast(KEEPS('The pickups', 'pickupsList'));
    expect(document.querySelector('[data-ring]')!.getAttribute('data-ring')).toBe('99');
    pickups.mode = 'ok';
    await userEvent.click(button(HEAD)!);
    await waitFor(() => expect(button(HEAD)).toBeNull());
  });

  it('the head does not read 100 before the pickups were read once, and does when none is open', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsSummary').mockResolvedValue({ ...(await api.findingsSummary()), total: 3, decided: 3, cleared: 3 });
    const none = { ...(await api.pickupsList()), pickups: [] };
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    vi.spyOn(api, 'pickupsList').mockImplementation(() => answered.then(() => none));
    renderPage({ api });
    await noteRows();
    const ring = () => document.querySelector('[data-ring]')!.getAttribute('data-ring');
    expect(ring()).toBe('99');
    await act(async () => answer());
    await waitFor(() => expect(ring()).toBe('100'));
  });

  it('a track linked for real whose chapters are then not read says so, though the read the link itself set off worked', async () => {
    const api = createMockApi({}, { chapterTrackMappings: [] });
    const chapters = controlled(api, 'manuscriptChapters');
    renderPage({ api, at: '/proof?chapter=chapter-4', trackState: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Link track' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: /is not linked to a track$/ });
    const picker = await within(dialog).findByRole('combobox');
    await userEvent.selectOptions(picker, (within(picker).getAllByRole('option') as HTMLOptionElement[]).at(-1)!);
    const press = within(dialog).getByRole('button', { name: 'Link track' });
    await waitFor(() => expect(press.getAttribute('aria-disabled')).not.toBe('true'), { timeout: 3000 });
    chapters.mode = 'hold';
    await userEvent.click(press);
    await waitFor(() => expect(chapters.held).toHaveLength(2));
    await act(async () => chapters.held[0]!.resolve());
    await act(async () => chapters.held[1]!.reject());
    chapters.mode = 'fail';
    await failTwiceMore();
    await findToast(KEEPS('The chapters', 'manuscriptChapters'));
    expect(button(HEAD)).toBeTruthy();
  });

  it('the title row’s Retry can be pressed while one of the two it reads is out, and is busy once both are', async () => {
    const api = createMockApi();
    const chapters = controlled(api, 'manuscriptChapters');
    const pickups = controlled(api, 'pickupsList');
    pickups.mode = 'fail';
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await waitFor(() => expect(button(HEAD)).toBeTruthy());
    pickups.mode = 'hold';
    await userEvent.click(button(HEAD)!);
    await waitFor(() => expect(busy(HEAD)).toBe(true));
    // The chapters fail meanwhile: a press still reads them.
    chapters.mode = 'fail';
    await linkAgain();
    await waitFor(() => expect(busy(HEAD)).toBe(false));
    chapters.mode = 'hold';
    await userEvent.click(button(HEAD)!);
    await waitFor(() => expect(chapters.held).toHaveLength(1));
    expect(busy(HEAD)).toBe(true);
    await act(async () => {
      [...pickups.held, ...chapters.held].forEach((read) => read.resolve());
    });
    await waitFor(() => expect(button(HEAD)).toBeNull());
  });

  it('the opening page’s Retry stays, busy and with the keyboard, while it reads, and a second press asks nothing', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    notes.mode = 'fail';
    renderPage({ api });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    act(() => retry.focus());
    notes.mode = 'hold';
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(notes.held).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Retry' })).toBe(retry);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    await userEvent.keyboard('{Enter}');
    expect(notes.held).toHaveLength(1);
    await act(async () => notes.held[0]!.reject());
    await waitFor(() => expect(retry.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(retry);
  });

  it('the opening page opens by itself once the shared chapter list is read elsewhere', async () => {
    const api = createMockApi();
    const chapters = controlled(api, 'manuscriptChapters');
    chapters.mode = 'fail';
    renderPage({ api });
    await screen.findByText('This page could not be loaded');
    chapters.mode = 'ok';
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(await noteRows()).not.toHaveLength(0);
    expect(screen.queryByText('This page could not be loaded')).toBeNull();
  });

  it('a read of the chapter just left says nothing, and its Retry does not come along', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    notes.mode = 'fail';
    await sortBy('confidence');
    await waitFor(() => expect(button(LIST)).toBeTruthy());
    notes.mode = 'hold';
    await userEvent.click(button(LIST)!);
    await waitFor(() => expect(notes.held).toHaveLength(1));
    notes.mode = 'ok';
    await userEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    await noteRows();
    await act(async () => notes.held[0]!.reject());
    expect(button(LIST)).toBeNull();
    expect(said()).toEqual([]);
  });

  it('a list that is not in keeps the same Retry, busy while it reads, and says it in its place only', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    main();
    notes.mode = 'fail';
    await userEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    const list = screen.getByRole('region', { name: 'Notes' });
    await within(list).findByText('findingsList is locked');
    expect(said()).toEqual([]);
    const retry = within(list).getByRole('button', { name: 'Retry' });
    act(() => retry.focus());
    notes.mode = 'hold';
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(notes.held).toHaveLength(1));
    expect(within(list).getByRole('button', { name: 'Retry' })).toBe(retry);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    await act(async () => notes.held[0]!.reject());
    await waitFor(() => expect(retry.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(retry);
    notes.mode = 'ok';
    await userEvent.keyboard('{Enter}');
    const rows = await noteRows();
    await waitFor(() => expect(document.activeElement).toBe(rows[0]));
  });

  it('the book’s notes read by Retry leave the keyboard on the list, where Enter opens no chapter, and typed text stays', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    main();
    notes.mode = 'fail';
    await userEvent.keyboard('{Escape}');
    const list = screen.getByRole('region', { name: 'Notes' });
    const retry = await within(list).findByRole('button', { name: 'Retry' });
    act(() => retry.focus());
    notes.mode = 'ok';
    await userEvent.keyboard('{Enter}');
    await noteRows();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Notes scroll area' })));
    await userEvent.keyboard('{Enter}');
    expect(where()).toBe('/proof');
    const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note with the decision (optional)' });
    await userEvent.type(box(), 'tense changed');
    notes.mode = 'fail';
    await sortBy('confidence');
    await waitFor(() => expect(button(LIST)).toBeTruthy());
    notes.mode = 'ok';
    await userEvent.click(button(LIST)!);
    await waitFor(() => expect(button(LIST)).toBeNull());
    expect(box().value).toBe('tense changed');
  });

  it('a type chosen while the notes are read is not put back by that read', async () => {
    const api = createMockApi();
    const notes = controlled(api, 'findingsList');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    notes.mode = 'hold';
    await sortBy('confidence');
    await waitFor(() => expect(notes.held).toHaveLength(1));
    const type = () => within(screen.getByRole('complementary', { name: 'Note' })).getByRole<HTMLSelectElement>('combobox');
    const other = [...type().options].map((option) => option.value).find((value) => value !== type().value)!;
    await userEvent.selectOptions(type(), other);
    await waitFor(() => expect(notes.held).toHaveLength(2));
    await act(async () => notes.held[0]!.resolve());
    expect(type().value).toBe(other);
    await act(async () => notes.held[1]!.resolve());
    expect(type().value).toBe(other);
  });

  it('a refused "Treat as the same" reads the notes again, and a failure of that keeps the Retry of the notes', async () => {
    resetEquivalenceRequests();
    const note = inspectorFinding({ id: 'f1', manuscript: { expected: 'Dinah', recorded: 'Dina', chapter_id: 'chapter-1' }, evidence: { kind: 'MISREAD' } });
    const api = createMockApi({ transcriptAddEquivalence: () => Promise.reject(new Error('This note changed.')) }, { findings: [note] });
    const notes = controlled(api, 'findingsList');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    notes.mode = 'fail';
    await userEvent.click(screen.getByRole('button', { name: 'Treat these two words as the same in later checks' }));
    await findToast('This note changed.');
    await waitFor(() => expect(button(LIST)).toBeTruthy());
    notes.mode = 'ok';
    await userEvent.click(button(LIST)!);
    await waitFor(() => expect(button(LIST)).toBeNull());
    expect(await noteRows()).toHaveLength(1);
  });
});

describe('ProofPage loading state', () => {
  const never = () => new Promise<never>(() => {});
  const region = () => screen.queryByRole('group', { name: 'Loading Proof' });

  it('keeps the title and shows one busy region while the chapters are read, however long that takes', async () => {
    renderPage({ api: createMockApi({ manuscriptChapters: never }) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Proof' })).toBeTruthy();
    expect(region()?.getAttribute('aria-busy')).toBe('true');
    expect(within(region()!).getByRole('status').textContent).toBe('Reading the chapters and notes…');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(region()).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Notes' })).toBeNull();
  });

  it('keeps the skeleton while the notes are still being read', async () => {
    renderPage({ api: createMockApi({ findingsList: never }) });
    expect(await screen.findByRole('group', { name: 'Loading Proof' })).toBeTruthy();
  });

  it('is replaced by the page when both reads end, and does not come back', async () => {
    renderPage();
    await noteRows();
    expect(region()).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1, name: 'Proof' })).toHaveLength(1);
  });

  it('shows the error with Retry, not a skeleton, when the first read fails', async () => {
    renderPage({ api: createMockApi({ manuscriptChapters: () => Promise.reject(new Error('The manuscript could not be read.')) }) });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(region()).toBeNull();
  });
});

/** The mock's chapters carry no measured recording; Compare, like Check recordings, is off without one. */
const recordedApi = () => createMockApi({ manuscriptChapters: async () => chaptersOf(WIRE_CHAPTERS.map((chapter) => ({ ...chapter, recordedSeconds: 600 }))) });

describe('Compare on the Proof page (#2822)', () => {
  it('opens the Compare panel under the check card from the chapter in view, and closes it again', async () => {
    const user = userEvent.setup();
    renderPage({ api: recordedApi(), at: '/proof?chapter=chapter-1' });
    expect(screen.queryByRole('region', { name: 'Compare' })).toBeNull();
    const compare = await screen.findByRole('button', { name: 'Compare with the script' });
    expect(compare.getAttribute('aria-expanded')).toBe('false');
    await user.click(compare);
    expect(await screen.findByRole('region', { name: 'Compare' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Compare the recording with the script' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Compare with the script' }).getAttribute('aria-expanded')).toBe('true');
    // The check card comes first, then the panel.
    const card = screen.getByRole('region', { name: 'Recording check' });
    expect(card.compareDocumentPosition(screen.getByRole('region', { name: 'Compare' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Compare with the script' }));
    expect(screen.queryByRole('region', { name: 'Compare' })).toBeNull();
  });

  it('does not carry the open panel to another chapter', async () => {
    const user = userEvent.setup();
    renderPage({ api: recordedApi(), at: '/proof?chapter=chapter-1' });
    await user.click(await screen.findByRole('button', { name: 'Compare with the script' }));
    await screen.findByRole('region', { name: 'Compare' });
    press('ArrowRight', 'ArrowRight');
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    expect(screen.queryByRole('region', { name: 'Compare' })).toBeNull();
  });

  it('the question about a new hints list goes with the panel when the chapter changes under it, and writes nothing', async () => {
    const api = recordedApi();
    vi.spyOn(api, 'transcriptHints').mockRejectedValue(new Error('not a valid list'));
    const save = vi.spyOn(api, 'transcriptSaveHints');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Compare with the script' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Start a new hints list' }));
    await screen.findByRole('alertdialog', { name: 'Start a new hints list?' });
    act(() => navigateTo('/proof?chapter=chapter-2'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(save).not.toHaveBeenCalled();
  });

  it("is off with the check's own reason for a chapter with no measured recording", async () => {
    renderPage({ at: '/proof?chapter=chapter-1' });
    const compare = await screen.findByRole('button', { name: 'Compare with the script' });
    expect((compare as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('This chapter has no recording to check.')).toBeTruthy();
  });

  it('offers Compare on the all-chapters view nowhere: it belongs to one chapter', async () => {
    renderPage({ at: '/proof?chapter=all' });
    await noteRows();
    expect(screen.queryByRole('button', { name: 'Compare with the script' })).toBeNull();
  });
});

// #3394: a first tracks read that failed said nothing here: the timeline slot stayed empty, as if the chapter was never recorded. It says the one
// sentence every page says (the others are in chapterTracks/tracksUnreadable.test.tsx).
describe('Proof when the tracks could not be read (#3394)', () => {
  it('says the shared sentence in the timeline slot, not that there is no recording', async () => {
    const api = createMockApi({
      manuscriptChapters: async () => chaptersOf(WIRE_CHAPTERS.map((chapter) => ({ ...chapter, recordedSeconds: 600 }))),
      tracksLive: async () => {
        throw new Error('REAPER did not answer.');
      },
    });
    renderPage({ api, at: '/proof?chapter=chapter-1', trackState: true });
    expect(await screen.findByText('The tracks could not be read: REAPER did not answer.')).toBeTruthy();
    expect(screen.queryByText('No recording for this chapter yet.')).toBeNull();
  });
});

// #4445: what the narrator pressed is what is saved and shown, whatever kind the note is: the row, the message, the counts and Pickups.
describe('the-fix-pressed-is-the-fix-saved', () => {
  const note = (id: string, evidence: Record<string, unknown> | undefined): Finding =>
    inspectorFinding({ id, evidence, manuscript: { chapter_id: 'chapter-1', expected: 'pink eyes', recorded: 'pale eyes' } });
  const decisions = [
    ['Needs pickup', /needs a pickup|Needs pickup/, true],
    ['Fix in edit', /fix in edit|Fix in edit/, false],
    ['Fine as read', /fine as read|Fine as read/, false],
    ['Defer', /deferred|Defer/, false],
  ] as const;

  describe.each([
    ['a misread', note('misread', undefined)],
    ['an extra word', note('extra', { kind: 'EXTRA' })],
  ])('on %s', (_, finding) => {
    it.each(decisions)('%s reads as that in the row, the message, the counts and Pickups', async (label, said, onPickups) => {
      const api = createMockApi({}, { findings: [finding] });
      renderPage({ api, at: '/proof?chapter=chapter-1' });
      const user = userEvent.setup();
      await noteRows();
      await user.click(await screen.findByRole('button', { name: new RegExp(`^${label}`) }));

      await findToast(said);
      await waitFor(async () => expect((await noteRows())[0]!.textContent).toContain(label));
      expect(screen.getByRole('button', { name: `Pickups ${onPickups ? 1 : 0}` })).toBeTruthy();
      expect(screen.getByRole('button', { name: new RegExp(`^${label}`) }).getAttribute('aria-pressed')).toBe('true');
      const listed = (await api.pickupsList()).pickups.map((line) => line.findingId);
      expect(listed.includes(finding.id)).toBe(onPickups);
    });
  });
});

// #4445: a change of fix alone is a decision too: it is one journal entry, so it can be undone.
describe('a-change-of-fix-alone-is-journalled', () => {
  it('Needs pickup then Fix in edit is two entries, and undoing the last gives Needs pickup back', async () => {
    const finding = inspectorFinding({ id: 'misread', manuscript: { chapter_id: 'chapter-1', expected: 'pink eyes', recorded: 'pale eyes' } });
    const api = createMockApi({}, { findings: [finding] });
    const { journal } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    const user = userEvent.setup();
    await noteRows();
    await user.click(await screen.findByRole('button', { name: /^Needs pickup/ }));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(1));
    // Past the quiet window after a decision, where a second press is taken for an echo.
    await new Promise((done) => setTimeout(done, 700));
    await user.click(await screen.findByRole('button', { name: /^Fix in edit/ }));
    await waitFor(async () => expect(await journal.entries()).toHaveLength(2));
    expect((await journal.undoLast()).ok).toBe(true);
    await waitFor(async () => expect((await noteRows())[0]!.textContent).toContain('Needs pickup'));
  });
});

// #2828: a chapter is linked from the check card, and the card says what is true afterwards.
describe('linking a track from the check card', () => {
  /** The mock book with no chapter linked. */
  const unlinked = () => createMockApi({}, { chapterTrackMappings: [] });
  const card = () => screen.getByRole('region', { name: 'Recording check' });
  const drawnCard = () => screen.findByRole('region', { name: 'Recording check' }, { timeout: 5000 });
  const openDialog = async () => {
    await userEvent.click(await within(await drawnCard()).findByRole('button', { name: 'Link track' }, { timeout: 5000 }));
    return screen.findByRole('dialog', { name: /is not linked to a track$/ });
  };

  it.each([['Link track'], ['Create a new track']])('after %s the card reads the chapter again and the keyboard is not left on nothing', async (action) => {
    const api = unlinked();
    const chapters = vi.spyOn(api, 'manuscriptChapters');
    renderPage({ api, at: '/proof?chapter=chapter-4', trackState: true });
    const dialog = await openDialog();
    // The app's page, which takes the keyboard when the button that opened the dialog has gone.
    const main = document.body.appendChild(Object.assign(document.createElement('main'), { tabIndex: -1 }));
    const picker = await within(dialog).findByRole('combobox');
    if (action === 'Link track') await userEvent.selectOptions(picker, (within(picker).getAllByRole('option') as HTMLOptionElement[]).at(-1)!);
    const press = await within(dialog).findByRole('button', { name: action });
    await waitFor(() => expect(press.getAttribute('aria-disabled')).not.toBe('true'), { timeout: 3000 });
    const before = chapters.mock.calls.length;
    await userEvent.click(press);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(chapters.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(within(card()).queryByText(/No track is linked to it/)).toBeNull(), { timeout: 3000 });
    await waitFor(() => expect(document.activeElement).toBe(main), { timeout: 3000 });
    main.remove();
  });

  it('says a track REAPER has and the saved project does not is to be saved, with no Link track', async () => {
    const { chapters } = await createMockApi().manuscriptChapters();
    // Linked to a track REAPER has (read live), while the saved project, which the chapter list is read from, does not have it yet.
    const mapping = {
      trackGuid: WIRE_TRACKS_PROJECT.tracks[0]!.guid,
      chapterId: chapters[0]!.id,
      chapterTitle: chapters[0]!.title,
      confirmedAt: '2026-01-01T00:00:00Z',
    };
    const api = createMockApi({}, { chapterTrackMappings: [mapping] });
    vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(
      chaptersOf(chapters.map((c) => (c.id === mapping.chapterId ? { ...c, recordedSeconds: undefined, recordedUnavailable: 'track_missing' as const } : c))),
    );
    const save = vi.spyOn(api, 'dawSaveProject');
    renderPage({ api, at: `/proof?chapter=${mapping.chapterId}`, trackState: true });
    expect(await screen.findByText('Its track is not in the saved project yet.', {}, { timeout: 5000 })).toBeTruthy();
    // #5053: the app saves the project from here, so the narrator is not sent to the DAW for it.
    await userEvent.setup().click(await within(card()).findByRole('button', { name: 'Save in REAPER' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(within(card()).queryByRole('button', { name: 'Link track' })).toBeNull();
  });

  it('says where to save a track the saved project lacks when the DAW cannot save from the app', async () => {
    const { chapters } = await createMockApi().manuscriptChapters();
    // Linked to a track REAPER has (read live), while the saved project, which the chapter list is read from, does not have it yet.
    const mapping = {
      trackGuid: WIRE_TRACKS_PROJECT.tracks[0]!.guid,
      chapterId: chapters[0]!.id,
      chapterTitle: chapters[0]!.title,
      confirmedAt: '2026-01-01T00:00:00Z',
    };
    const api = createMockApi({}, { chapterTrackMappings: [mapping] });
    vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(
      chaptersOf(chapters.map((c) => (c.id === mapping.chapterId ? { ...c, recordedSeconds: undefined, recordedUnavailable: 'track_missing' as const } : c))),
    );
    const capabilities = Object.fromEntries(Object.entries(DAW_SETUPS.reaper.capabilities).filter(([key]) => key !== 'save_project'));
    vi.spyOn(api, 'dawCapabilities').mockResolvedValue({ ...DAW_SETUPS.reaper, capabilities } as DawCapabilities);
    renderPage({ api, at: `/proof?chapter=${mapping.chapterId}`, trackState: true });
    expect(await screen.findByText('Its track is not in the saved project yet. Save the project in your DAW.', {}, { timeout: 5000 })).toBeTruthy();
    expect(within(card()).queryByRole('button', { name: /^Save in/ })).toBeNull();
  });

  it('offers Link track and no save for a track REAPER does not have either', async () => {
    const api = createMockApi();
    const { chapters } = await api.manuscriptChapters();
    vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(
      chaptersOf(chapters.map((c) => (c.id === 'chapter-4' ? { ...c, recordedSeconds: undefined, recordedUnavailable: 'track_missing' as const } : c))),
    );
    renderPage({ api, at: '/proof?chapter=chapter-4', trackState: true });
    expect(
      await within(await screen.findByRole('region', { name: 'Recording check' })).findByRole('button', { name: 'Link track' }, { timeout: 5000 }),
    ).toBeTruthy();
    expect(within(card()).queryByRole('button', { name: /^Save in/ })).toBeNull();
  });

  it.each([
    ['multiple_tracks', 'Linking one track replaces the others.'],
    ['track_missing', 'Linking a track replaces the old link.'],
  ] as const)('the dialog for %s says what linking replaces', async (recordedUnavailable, sentence) => {
    const api = unlinked();
    const { chapters } = await api.manuscriptChapters();
    vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(
      chaptersOf(chapters.map((c) => (c.id === 'chapter-4' ? { ...c, recordedSeconds: undefined, recordedUnavailable } : c))),
    );
    renderPage({ api, at: '/proof?chapter=chapter-4', trackState: true });
    await userEvent.click(
      await within(await screen.findByRole('region', { name: 'Recording check' })).findByRole('button', { name: 'Link track' }, { timeout: 5000 }),
    );
    expect(within(await screen.findByRole('dialog')).getByText(sentence)).toBeTruthy();
  });
});

// #4720: the card follows the shared chapter list, so a save made in the DAW shows without leaving the page.
describe('a chapter list that changes under Proof', () => {
  it('is what the check card shows, after the window gains the focus', async () => {
    const api = createMockApi();
    const { chapters } = await api.manuscriptChapters();
    const unsaved = chapters.map((c) => (c.id === 'chapter-4' ? { ...c, recordedSeconds: undefined, recordedUnavailable: 'unlinked' as const } : c));
    const list = vi.spyOn(api, 'manuscriptChapters').mockResolvedValue(chaptersOf(unsaved));
    renderPage({ api, at: '/proof?chapter=chapter-4', trackState: true });
    expect(await screen.findByText('No track is linked to it.', {}, { timeout: 5000 })).toBeTruthy();
    list.mockResolvedValue(chaptersOf(unsaved.map((c) => (c.id === 'chapter-4' ? { ...c, recordedSeconds: 61, recordedUnavailable: undefined } : c))));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(screen.queryByText('No track is linked to it.')).toBeNull(), { timeout: 5000 });
    expect(screen.getByRole('region', { name: 'Recording check' })).toBeTruthy();
  });
});

// #4814: a note pressed in All chapters opens its chapter, which is read again. A decision made before that answer must still step to the chapter's next note.
describe('a-decision-while-the-chapter-is-read (#4814)', () => {
  it('steps to the next note of the chapter, not to another chapter’s', async () => {
    const api = createMockApi();
    const list = api.findingsList.bind(api);
    vi.spyOn(api, 'findingsList').mockImplementation((query) => (query?.chapterId ? new Promise(() => {}) : list(query)));
    const user = userEvent.setup();
    renderPage({ api });
    const [first] = await noteRows();
    await user.click(first!);
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    const own = (await list({})).findings.filter((finding) => finding.manuscript?.chapter_id === 'chapter-1');
    await waitFor(async () => expect(await noteRows()).toHaveLength(own.length));
    await user.click(within(screen.getByRole('complementary', { name: 'Note' })).getByRole('button', { name: /^Fine as read/ }));
    await waitFor(async () => expect((await noteRows())[1]!.getAttribute('aria-current')).toBe('true'));
  });
});

// #4821: one list in hand, read for one chapter. While another chapter's read is out, or after it failed, none of it is shown.
describe('the notes of the chapter just left', () => {
  const chapterTwo = (query: { chapterId?: string } | undefined) => query?.chapterId === 'chapter-2';
  const step = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Next chapter' }));
  const listed = () =>
    within(screen.getByRole('region', { name: 'Notes' }))
      .queryAllByRole('row')
      .filter((row) => row.hasAttribute('data-row'));

  it('are not listed while the next chapter is read, and are not left there by a failed read', async () => {
    const api = createMockApi();
    const list = api.findingsList.bind(api);
    // One gate for every read of the next chapter, as below: each fails, whenever it starts.
    let held = 0;
    let fail = (_: Error) => {};
    const gate = new Promise<never>((_, reject) => (fail = reject));
    gate.catch(() => {});
    vi.spyOn(api, 'findingsList').mockImplementation((query) => {
      if (!chapterTwo(query)) return list(query);
      held += 1;
      return gate;
    });
    const user = userEvent.setup();
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    await step(user);
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    expect(listed()).toHaveLength(0);
    expect(await screen.findByText('Reading the notes…')).toBeTruthy();
    const off = within(screen.getByRole('group', { name: 'Resolution' })).getByRole('button', { name: /^Fine as read/ });
    expect(off.getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => expect(held).toBeGreaterThan(0));
    await act(async () => fail(new Error('The notes file is busy.')));
    const notes = screen.getByRole('region', { name: 'Notes' });
    expect(await within(notes).findByText('The notes could not be read')).toBeTruthy();
    expect(within(notes).getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(listed()).toHaveLength(0);
  });

  it('keep an undone note chosen while its own chapter is read again', async () => {
    const api = createMockApi();
    const list = api.findingsList.bind(api);
    // One gate for every read: the undo starts several, and under load the page's own can start after the URL has moved. Keeping only the last read's
    // release then left it held for ever, so the note never showed.
    let hold = false;
    let held = 0;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(api, 'findingsList').mockImplementation(async (query) => {
      if (hold && query?.chapterId === 'chapter-1') {
        held += 1;
        await gate;
      }
      return list(query);
    });
    const user = userEvent.setup();
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    const rows = await noteRows();
    await user.click(rows[1]!);
    const note = screen.getByRole('complementary', { name: 'Note' });
    const taken = within(note).getByRole('heading', { level: 2 }).textContent;
    await user.click(within(note).getByRole('button', { name: /^Fine as read/ }));
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Note' })).getByRole('heading', { level: 2 }).textContent).not.toBe(taken));
    await step(user);
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    hold = true;
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-1'));
    await waitFor(() => expect(held).toBeGreaterThan(0));
    await act(async () => release());
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Note' })).getByRole('heading', { level: 2 }).textContent).toBe(taken));
  });

  // #4821: an unread list is not an empty one.
  it.each(['slow', 'failed'])('draw no chapter as having none while a %s read of the book is out', async (kind) => {
    const api = createMockApi();
    const list = api.findingsList.bind(api);
    let hold = false;
    vi.spyOn(api, 'findingsList').mockImplementation((query) => {
      if (!hold || query?.chapterId) return list(query);
      return kind === 'slow' ? new Promise(() => {}) : Promise.reject(new Error('The notes file is busy.'));
    });
    const user = userEvent.setup();
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await noteRows();
    hold = true;
    await user.keyboard('{Escape}');
    const strip = await screen.findByRole('group', { name: 'Open notes by chapter' });
    if (kind === 'failed') await screen.findByText('The notes could not be read');
    const tiles = within(strip).getAllByRole('button');
    expect(tiles.length).toBeGreaterThan(1);
    for (const tile of tiles) expect(tile.getAttribute('aria-label')).not.toMatch(/no notes|open of/);
    expect([...strip.querySelectorAll('b')].filter((count) => count.dataset.text!.trim() !== '')).toHaveLength(0);
    // The palette's chapter rows say no count either.
    const hints = currentPageContext()!
      .items.filter((item: PageItem) => item.group === 'Chapters')
      .map((item: PageItem) => item.hint);
    expect(hints.filter(Boolean)).toEqual([]);
  });
});

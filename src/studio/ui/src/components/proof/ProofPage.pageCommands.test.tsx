// @vitest-environment jsdom
// What Proof offers the jump menu: its chapters, the decisions for the selected note and the recording check, read from the page's own state.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createPath, NavigationType as Action, MemoryRouter, Route, Router, Routes, useLocation, type To } from 'react-router-dom';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import type { DawCapabilities } from '../../api/contracts/daw';
import { createMockApi } from '../../api/mockApi';
import { WIRE_TRANSCRIPT } from '../../api/mockFixtures';
import { headingName } from '../../chapterHeading';
import { COMMAND_CATALOG } from '../../input/commands.catalog';
import { defaultKeymap } from '../../input/keymap';
import { currentPageContext, type PageItem } from '../../input/pageCommands';
import { CommandRouter } from '../../input/router';
import { OverlayHost } from '../../overlay/OverlayHost';
import { createOverlayService } from '../../overlay/overlayService';
import { overlay } from '../../overlay/overlayService';
import { createJournal } from '../../studio/journal/createJournal';
import { StudioProvider } from '../../studio/StudioProvider';
import type { NarrationApi } from '../../types';
import { openJumpMenu } from '../layout/JumpMenu';
import { TooltipProvider } from '../primitives/Tooltip';
import * as checkRecordings from '../recordingcheck/openCheckRecordings';
import { ProofPage } from './ProofPage';

// A question about typed text holds a move up until it is answered. With `held` set, the move is kept here for the test to let go.
const question = vi.hoisted(() => {
  const state = { held: false, run: undefined as (() => void) | undefined };
  const ask = (run: () => void) => (state.held ? void (state.run = run) : run());
  return { state, ask };
});
vi.mock('../../studio/drafts/unsavedDrafts', async (original) => ({
  ...(await original<typeof import('../../studio/drafts/unsavedDrafts')>()),
  useGuardedAction: () => question.ask,
}));

beforeEach(() => {
  question.state.held = false;
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  overlay.dismissUndo();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}
const where = () => screen.getByTestId('where').textContent;

// An address that has moved while the page still draws the one before, as the browser's router does (it moves the address, then draws). Every
// move is kept and drawn only when the test says: `draw(n)` draws the nth move, `back(n)` goes back to it (-1 is the page it opened on).
type Move = { to: string; state: unknown };
function heldRouter(at: string) {
  const moves: Move[] = [];
  let show: (drawn: { index: number; type: Action }) => void = () => {};
  const push = (to: To, state?: unknown) => void moves.push({ to: typeof to === 'string' ? to : createPath(to), state });
  const navigator = { createHref: (to: To) => (typeof to === 'string' ? to : createPath(to)), go: () => {}, push, replace: push };
  function HeldRouter({ children }: { children: ReactNode }) {
    const [drawn, setDrawn] = useState({ index: -1, type: Action.Pop });
    show = setDrawn;
    const move = moves[drawn.index];
    const { pathname, search } = new URL(move?.to ?? at, 'http://proof');
    return (
      <Router location={{ pathname, search, state: move?.state, key: `move-${drawn.index}` }} navigationType={drawn.type} navigator={navigator}>
        {children}
      </Router>
    );
  }
  return {
    HeldRouter,
    moved: () => moves.map((move) => move.to),
    draw: (index: number) => act(() => show({ index, type: Action.Push })),
    back: (index: number) => act(() => show({ index, type: Action.Pop })),
  };
}

function renderPage({ api = createMockApi(), at = '/proof', held }: { api?: NarrationApi; at?: string; held?: ReturnType<typeof heldRouter> } = {}) {
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
  const handlers = { goTo: vi.fn(), goToScript: vi.fn(), goToBooth: vi.fn(), goToEditing: vi.fn() };
  const Addressed = ({ children }: { children: ReactNode }) =>
    held ? <held.HeldRouter>{children}</held.HeldRouter> : <MemoryRouter initialEntries={[at]}>{children}</MemoryRouter>;
  const view = render(
    <Addressed>
      <ApiProvider api={api}>
        <StudioProvider journal={journal}>
          <CommandRouter>
            <TooltipProvider>
              <Routes>
                <Route
                  path="/proof"
                  element={<ProofPage hasManuscript projectFolder="/p" transcript={WIRE_TRANSCRIPT} notify={() => {}} dawFileLinked {...handlers} />}
                />
              </Routes>
              <Where />
              <OverlayHost />
            </TooltipProvider>
          </CommandRouter>
        </StudioProvider>
      </ApiProvider>
    </Addressed>,
  );
  return { api, ...handlers, ...view };
}

const items = (group?: string): readonly PageItem[] => (currentPageContext()?.items ?? []).filter((row) => group === undefined || row.group === group);
const byId = (id: string) => items().find((row) => row.id === id)!;
const ready = () => waitFor(() => expect(items('Chapters').length).toBeGreaterThan(1));
const notesLoaded = () => waitFor(() => expect(document.querySelectorAll('section[aria-label="Notes"] tr[data-row]').length).toBeGreaterThan(0));

describe('proof-page-commands', () => {
  it('stops asking for the row after a menu decision once the page is gone (#4892)', async () => {
    const api = createMockApi();
    const saved = vi.spyOn(api, 'findingsReview');
    const { unmount } = renderPage({ api, at: '/proof?chapter=chapter-1' });
    await notesLoaded();
    await waitFor(() => expect(byId('note.waive').disabledReason).toBeUndefined());
    act(() => byId('note.waive').run());
    await waitFor(() => expect(saved).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    unmount();
    const asked = vi.spyOn(document, 'querySelector');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(asked).not.toHaveBeenCalledWith('section[aria-label="Notes"] tr[aria-current="true"]');
  });

  // Chapter numbers of the moves made, as the address has them.
  const chaptersMoved = (router: ReturnType<typeof heldRouter>) => router.moved().map((to) => Number(to.split('chapter=chapter-')[1]));

  it('steps on from the chapter a row opened, and from each step, before the page has drawn it (#5159)', async () => {
    const router = heldRouter('/proof');
    renderPage({ held: router });
    await ready();
    await notesLoaded();
    const user = userEvent.setup();
    await user.click(document.querySelector('section[aria-label="Notes"] tr[data-row]')!);
    await waitFor(() => expect(router.moved()).toHaveLength(1));
    await user.keyboard('{ArrowRight}{ArrowRight}');
    const [opened] = chaptersMoved(router);
    expect(chaptersMoved(router)).toEqual([opened, opened + 1, opened + 2]);
  });

  it.each([
    // Steps to make, then what is drawn, and the chapter the next → goes to from it.
    ['an older move is drawn while a newer one is coming', '{ArrowRight}{ArrowRight}', ['draw 0'], 4],
    ['a Back follows steps that were never drawn', '{ArrowRight}', ['draw 0', 'back -1'], 2],
    ['a Back returns to a chapter passed twice in one burst', '{ArrowRight}{ArrowRight}{ArrowLeft}', ['draw 2', 'back 1'], 4],
  ])('steps from where the narrator is when %s (#5159)', async (_name, keys, drawn, next) => {
    const router = heldRouter('/proof?chapter=chapter-1');
    renderPage({ held: router });
    await ready();
    await notesLoaded();
    const user = userEvent.setup();
    await user.keyboard(keys);
    for (const step of drawn) {
      const [how, index] = step.split(' ');
      (how === 'draw' ? router.draw : router.back)(Number(index));
    }
    await user.keyboard('{ArrowRight}');
    expect(chaptersMoved(router).at(-1)).toBe(next);
  });

  // The answered question has closed and the keyboard is on nothing yet, as it sometimes is when the new chapter draws.
  it('gives the keyboard back to Next chapter after a held step, when the chapter draws before it has it (#5173)', async () => {
    renderPage({ at: '/proof?chapter=chapter-1' });
    await ready();
    await notesLoaded();
    const user = userEvent.setup();
    const next = screen.getByRole('button', { name: 'Next chapter' });
    next.focus();
    question.state.held = true;
    await user.keyboard('{Enter}');
    question.state.held = false;
    next.blur();
    act(() => question.state.run!());
    await waitFor(() => expect(where()).toBe('/proof?chapter=chapter-2'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Next chapter');
  });

  it('registers-as-Proof-replacing-the-global-chapter-rows-and-goes-when-the-page-unmounts', async () => {
    const { unmount } = renderPage();
    await ready();
    expect(currentPageContext()).toMatchObject({ id: 'proof', label: 'Proof', supersedes: ['Chapters'] });
    unmount();
    expect(currentPageContext()).toBeNull();
  });

  it('lists-All-chapters-and-each-chapter-from-the-manuscript-and-follows-the-chapter-showing', async () => {
    const api = createMockApi();
    const narration = (await api.manuscriptChapters()).chapters.filter((c) => (c.contentKind ?? 'narration') === 'narration');
    renderPage({ api });
    await ready();
    expect(items('Chapters').map((row) => row.label)).toEqual(['All chapters', ...narration.map((c) => headingName(c))]);
    expect(byId('chapter.all').disabledReason).toBe('All chapters is already showing.');
    expect(byId(`chapter.${narration[1].id}`).disabledReason).toBeUndefined();

    act(() => byId(`chapter.${narration[1].id}`).run());
    await waitFor(() => expect(where()).toBe(`/proof?chapter=${narration[1].id}`));
    await waitFor(() => expect(byId(`chapter.${narration[1].id}`).disabledReason).toBe('Already showing this chapter.'));
    expect(byId('chapter.all').disabledReason).toBeUndefined();

    act(() => byId('chapter.all').run());
    await waitFor(() => expect(where()).toBe('/proof'));
  });

  it('the-decisions-wait-for-a-selected-note-with-their-reason-and-press-the-inspector-when-there-is-one', async () => {
    const api = createMockApi();
    const review = vi.spyOn(api, 'findingsReview');
    renderPage({ api, at: '/proof?chapter=chapter-1' });
    await ready();
    await notesLoaded();
    expect(items('Selected note').map((row) => row.label)).toEqual(['Needs pickup', 'Fix in edit', 'Fine as read', 'Defer']);
    await waitFor(() => expect(byId('note.waive').disabledReason).toBeUndefined());
    act(() => byId('note.waive').run());
    await waitFor(() => expect(review).toHaveBeenCalledTimes(1));
    expect(review.mock.calls[0][0].status).toBe('dismissed');
  });

  it('with-no-notes-the-decisions-stay-listed-off-and-say-to-select-a-note', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsList').mockResolvedValue({ findings: [], total: 0 } as never);
    renderPage({ api });
    await ready();
    for (const id of ['note.pickup', 'note.edit', 'note.waive', 'note.defer']) expect(byId(id).disabledReason).toBe('Select a note first.');
  });

  it('check-recordings-opens-the-chapter-showing-or-the-ones-to-check-and-says-why-when-the-DAW-cannot', async () => {
    const open = vi.spyOn(checkRecordings, 'openCheckRecordings').mockReturnValue(() => {});
    const { unmount } = renderPage({ at: '/proof?chapter=chapter-1' });
    await ready();
    await waitFor(() => expect(byId('check').disabledReason).toBeUndefined());
    expect(byId('check').label).toMatch(/^Check recordings of /);
    act(() => byId('check').run());
    expect(open).toHaveBeenCalledWith(['chapter-1']);
    unmount();
    window.localStorage.clear(); // Proof now reopens on the chapter it was last on; this page is to open on All chapters

    const message = 'REAPER is not answering. Start it and open the project.';
    const caps: DawCapabilities = {
      daw: 'REAPER',
      reachable: false,
      capabilities: { review: { level: 'supported', available: false, reason: 'not_running', message } },
    };
    renderPage({ api: createMockApi({ dawCapabilities: async () => caps, subscribeDawCapabilities: () => () => undefined }) });
    await ready();
    await waitFor(() => expect(byId('check').disabledReason).toBe(message));
    expect(byId('check').label).toBe('Check recordings');
  });

  it('shows-under-On-this-page-in-the-jump-menu', async () => {
    renderPage();
    await ready();
    const service = createOverlayService();
    render(<OverlayHost service={service} />);
    act(() => void openJumpMenu({ service, keymap: defaultKeymap(COMMAND_CATALOG, false), runCommand: () => {} }));
    expect(await screen.findByRole('option', { name: /^Chapters\d+ ›/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /^Selected note4 ›/ })).toBeTruthy();
    // The check answers to the other words a narrator types for it (#4090 item 6).
    const user = userEvent.setup();
    for (const word of ['recheck', 'transcribe']) {
      await user.clear(screen.getByRole('combobox'));
      await user.type(screen.getByRole('combobox'), word);
      expect(await screen.findByRole('option', { name: /Check recordings/ })).toBeTruthy();
    }
    await user.keyboard('{Escape}');
  });
});

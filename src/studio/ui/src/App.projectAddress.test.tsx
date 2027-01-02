// @vitest-environment jsdom
// A page's address names a chapter of the project it was written under (`?chapter=` on the Booth, `/editing/:chapterId`). Changing project drops it, so the
// other project opens on its own remembered chapter and the first project's chapter is not written down as the other's (#4059).
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { projectStorageKey } from './projectFolder';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { typedDraft } from './components/sameWords/sameWords';
import { contextItemsFor } from './registries/context';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import { CommandRouter } from './input/router';
import { overlay } from './overlay/overlayService';
import { ThemeProvider } from './theme/ThemeContext';
import { loadChapterPlace, loadLastPlace } from './components/booth/page/lastPlace';
import { loadSharedChapter as loadEditingChapter, saveSharedChapter } from './sharedChapter';

configure({ asyncUtilTimeout: 12_000 });
/** A question over the page that nothing here answers or takes away: a Back leaves it, and the sheet would now close on one (#4771). */
const standingQuestion = (): HTMLElement => document.body.appendChild(Object.assign(document.createElement('div'), { role: 'alertdialog' }));

// These cases press Back and Forward one after another far faster than a narrator: each press stands for a later one. The half second between two is
// App.backLayers.test.tsx's (#4771).
vi.mock('./input/stepGap', () => ({ STEP_GAP_MS: 0, tooSoon: () => false, layerStepped: () => {}, forgetSteps: () => {} }));

const OTHER = 'C:/Projects/Voltage-and-the-Undercroft';

// The first mount of Editing in a process pays for loading the page and its first chapter read, far more than the 12 s a case waits (a case run alone, or first, would fail where the same case run
// after another passes). It is paid here, once, with a limit of its own, so no case depends on another having run.
beforeAll(async () => {
  window.history.replaceState(null, '', '/editing');
  const api = createMockApi();
  render(
    <ThemeProvider>
      <ApiProvider api={api}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  await screen.findByRole('region', { name: 'Script editor' });
  await screen.findByRole('button', { name: /^Chapter: /, hidden: true });
  cleanup();
  window.localStorage.clear();
}, 60_000);

beforeEach(() => {
  window.localStorage.clear();
  document.title = '';
  for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

async function openAt(address: string, seed?: () => void, prepare?: (api: ReturnType<typeof createMockApi>) => void) {
  window.history.replaceState(null, '', address);
  seed?.();
  const api = createMockApi();
  prepare?.(api);
  render(
    <ThemeProvider>
      <ApiProvider api={api}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  return { api, first: (await api.bootstrap()).projectFolder };
}

// `hidden`: a chapter with no track makes Editing say so in a dialog over the page, which takes the page's buttons out of the accessibility tree while they are still there to press.
const onChapter = (label: RegExp) => screen.findByRole('button', { name: label, hidden: true });
// A move the narrator makes inside the app (a push), through the jump menu: the Booth has no rail.
const jumpTo = async (page: string) => {
  fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
  fireEvent.change(await screen.findByRole('combobox', { name: 'Jump menu' }), { target: { value: `> Go to ${page}` } });
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^Go to ${page}`) }));
};
// An address the narrator typed or pasted (a fragment): the browser entry has no router key, and the router reads it as a POP.
const typeAddress = (path: string) =>
  act(() => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  });
// The browser's Back, resolved once the router has been told (jsdom traverses history asynchronously).
const back = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.addEventListener('popstate', () => resolve(), { once: true });
        window.history.back();
      }),
  );
// The browser's Forward, resolved the same way.
const forward = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.addEventListener('popstate', () => resolve(), { once: true });
        window.history.forward();
      }),
  );
// Runs `move` outside act, as a click and a host answer arrive in the app: React then renders a router move in a transition, after history has changed.
const sameTask = async (move: () => Promise<void>) => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    await move();
  } finally {
    env.IS_REACT_ACT_ENVIRONMENT = before;
  }
};
// Watches the page's place from now on: how many changes left it with no page of its own in it (no heading or button; a loading group does not count, so a page that only
// shows a loading frame is empty too), whether a loading frame the router or the gate draws for another reason appeared, and whether the page was drawn before the address was
// cut (when the first `replaceState` that changes the address runs, the page's place already holds an element).
const FOREIGN_FRAME = '[aria-label="Checking this link"], [aria-label="Opening this project"]';
const watchPage = () => {
  let empty = 0;
  let foreign = false;
  let drawnBeforeCut: boolean | undefined;
  const watch = new MutationObserver(() => {
    const main = document.querySelector('main');
    if (document.querySelector(FOREIGN_FRAME)) foreign = true;
    if (main && main.querySelector('h1, button') === null) empty += 1;
  });
  watch.observe(document.body, { childList: true, subtree: true });
  const replaceState = window.history.replaceState.bind(window.history);
  window.history.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
    if (
      drawnBeforeCut === undefined &&
      url !== undefined &&
      url !== null &&
      String(url) !== window.location.pathname + window.location.search + window.location.hash
    ) {
      drawnBeforeCut = document.querySelector('main')?.firstElementChild != null;
    }
    replaceState(state, unused, url);
  };
  return () => {
    watch.disconnect();
    window.history.replaceState = replaceState;
    return { empty, foreign, drawnBeforeCut };
  };
};
// The step can be pressed before the page has its chapters (it then does nothing): press it again until the chapter shows.
const stepTo = (label: RegExp) =>
  waitFor(() => {
    if (!screen.queryByRole('button', { name: label })) fireEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
    expect(screen.getByRole('button', { name: label })).toBeTruthy();
  });
const address = () => window.location.pathname + window.location.search;
// A chapter with no track makes Editing say so in a dialog over the page, once the DAW's answer has come: it holds the page (a typed address is not followed while it is open). Whether and when it
// shows depends on how long the DAW takes to answer, so a case that leaves Editing closes it first when it shows within a moment.
const dismissNotLinked = async () => {
  const dialog = await screen.findByRole('dialog', { name: /not linked to a track/ }, { timeout: 1500 }).catch(() => null);
  if (!dialog) return;
  fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /not linked to a track/ })).toBeNull());
};

describe('the chapter in the address is not carried into another project (#4059)', () => {
  // #2808: words typed in the Words treated as the same dialog and not added are the open project's.
  it('forgets the words typed and not added when the project changes', async () => {
    const { api } = await openAt('/booth?chapter=chapter-9');
    await onChapter(/^Chapter: Chapter 9:/);
    typedDraft.written = 'mad';
    typedDraft.heard = 'made';

    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(typedDraft).toEqual({ written: '', heard: '' }));
  });

  it('the Booth: A to B to A opens each project on its own chapter, and B never keeps A\u2019s', async () => {
    const { api, first } = await openAt('/booth?chapter=chapter-9');
    await onChapter(/^Chapter: Chapter 9:/);
    saveSharedChapter(first, 'chapter-9'); // the narrator's own earlier pick: opening on an address writes nothing
    // Voltage's own pick, made on an earlier visit.
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-3');

    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await onChapter(/^Chapter: Chapter 3:/);
    expect(address()).toBe('/booth?chapter=chapter-3');
    // Nothing of Alice's chapter was written down for Voltage, not even for an instant.
    expect(loadLastPlace(OTHER)?.chapterId).toBe('chapter-3');
    expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();

    await api.switchProject(first, 'Alice');
    await onChapter(/^Chapter: Chapter 9:/);
    expect(address()).toBe('/booth?chapter=chapter-9');
    expect(loadLastPlace(OTHER)?.chapterId).toBe('chapter-3');
  });

  it('Editing: A to B to A opens each project on its own chapter, and B never keeps A\u2019s', async () => {
    const { api, first } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    saveSharedChapter(first, 'chapter-7'); // the narrator's own earlier pick: opening on an address writes nothing
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-4');

    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await onChapter(/^Chapter: Chapter 4:/);
    expect(loadEditingChapter(OTHER)).toBe('chapter-4');

    await api.switchProject(first, 'Alice');
    await onChapter(/^Chapter: Chapter 7:/);
    expect(loadEditingChapter(OTHER)).toBe('chapter-4');
  });

  it('a project with nothing remembered opens on its first chapter, not on the chapter in the old address', async () => {
    const { api } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await onChapter(/^Chapter: Chapter 1:/);
    await waitFor(() => expect(address()).toBe('/editing'));
    expect(loadEditingChapter(OTHER)).toBe(''); // the first chapter it fell back to is nobody's choice, so nothing is kept
  });

  it('Back onto an entry written under the other project drops its chapter too: the Booth', async () => {
    const { api, first } = await openAt('/booth?chapter=chapter-9');
    await onChapter(/^Chapter: Chapter 9:/);
    saveSharedChapter(first, 'chapter-9'); // the narrator's own earlier pick: opening on an address writes nothing
    await jumpTo('Script');
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-3');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await back();
    await onChapter(/^Chapter: Chapter 3:/);
    expect(address()).toBe('/booth?chapter=chapter-3');
    expect(loadLastPlace(OTHER)?.chapterId).toBe('chapter-3');
    expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();
  });

  it('Back onto an entry written under the other project drops its chapter too: Editing', async () => {
    const { api } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    await dismissNotLinked();
    fireEvent.click(screen.getAllByRole('button', { name: 'Script' })[0]!);
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-4');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await back();
    await waitFor(() => expect(address()).toBe('/editing'));
    await onChapter(/^Chapter: Chapter 4:/);
    expect(loadEditingChapter(OTHER)).toBe('chapter-4');
  });

  it('a hash that points into the old project is dropped, a Settings anchor is kept', async () => {
    const { api } = await openAt('/master#file=chapter-6.wav');
    await screen.findByRole('heading', { level: 1, name: /Master/ });
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(address()).toBe('/master');
  });

  it('a Settings row anchor is a one-time ask of the old project: it is dropped across a project change (#4099)', async () => {
    const { api } = await openAt('/settings#cleanup');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await waitFor(() => expect(window.location.hash).toBe(''));
  });

  it('Settings: a jump-menu category the narrator moved off neither opens in another project nor overwrites its kept category', async () => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('settings.lastCategory', OTHER), 'delivery');
    const { api } = await openAt('/settings#category-speech');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Settings categories' })).getByRole('button', { name: /^Appearance & keys/ }));
    await screen.findByRole('heading', { level: 2, name: 'Appearance & keys' });
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    expect(await screen.findByRole('heading', { level: 2, name: 'Delivery' })).toBeTruthy();
    expect(window.localStorage.getItem(projectStorageKey('settings.lastCategory', OTHER))).toBe('delivery');
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(window.localStorage.getItem(projectStorageKey('settings.lastCategory', alice))).toBe('appearance');
  });

  it('a category picked after the jump menu\u2019s #category-<id> is the one a reload and a Back onto that entry open', async () => {
    await openAt('/settings#category-speech');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Settings categories' })).getByRole('button', { name: /^Delivery/ }));
    await screen.findByRole('heading', { level: 2, name: 'Delivery' });
    await waitFor(() => expect(window.location.hash).toBe(''));
    cleanup();
    await openAt(window.location.pathname + window.location.hash);
    expect(await screen.findByRole('heading', { level: 2, name: 'Delivery' })).toBeTruthy();
  });

  it('Proof: a Back onto the old project’s All chapters entry after a switch opens the new project’s kept chapter', async () => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', alice), 'chapter-4');
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', OTHER), 'chapter-6');
    const { api } = await openAt('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-4'));
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /All chapters/ }));
    await waitFor(() => expect(address()).toBe('/proof'));
    await jumpTo('Script');
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await back();
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-6'));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', OTHER))).toBe('chapter-6');
  });

  it('one last chapter per project: edit chapter 7 in Editing, then the Booth and Proof open on chapter 7, and the other project keeps its own', async () => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', OTHER), 'chapter-4');
    const { api } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    await dismissNotLinked();
    saveSharedChapter(alice, 'chapter-7'); // the narrator's own earlier pick: opening on an address writes nothing
    typeAddress('/booth');
    await onChapter(/^Chapter: Chapter 7:/);
    typeAddress('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-7'));
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-4'));
    expect(loadEditingChapter(alice)).toBe('chapter-7');
  });

  it('the chapter worked in Pickups is where Editing opens on a direct visit, and an address with a chapter still wins', async () => {
    const alice = await aliceFolder();
    await openAt('/pickups');
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 7/ }));
    saveSharedChapter(alice, 'chapter-7'); // the narrator's own earlier pick: opening on an address writes nothing
    typeAddress('/editing');
    await onChapter(/^Chapter: Chapter 7:/);
    await dismissNotLinked();
    typeAddress('/editing/chapter-3');
    await onChapter(/^Chapter: Chapter 3:/);
    await dismissNotLinked();
    typeAddress('/proof?chapter=chapter-2');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
  });

  it('opening a pickup session in the Booth from Pickups is where Editing opens on a direct visit (the owner’s flow)', async () => {
    const alice = await aliceFolder();
    await openAt('/pickups');
    const open = await screen.findByRole('button', { name: /^Open \d+ in Booth$/ });
    fireEvent.click(open); // the click that opens the session: the app carries out the narrator's move
    await waitFor(() => expect(address()).toContain('/booth?'));
    const chapter = loadEditingChapter(alice);
    expect(chapter).toMatch(/^chapter-\d+$/);
    typeAddress('/editing');
    await waitFor(() => expect(loadEditingChapter(alice)).toBe(chapter));
    // Editing says a chapter with no track is not linked in a dialog over the page, which hides the button from the tree: it is still there.
    await screen.findByRole('button', { name: new RegExp(`^Chapter: ${chapter.replace('chapter-', 'Chapter ')}:`), hidden: true });
  });

  // The owner's rule: opening a page never overwrites the project's last chapter. With nothing usable kept, a page opens on its own fallback and writes nothing.
  it.each([
    ['Editing', '/editing'],
    ['Booth', '/booth'],
    ['Companion', '/companion'],
    ['Proof', '/proof'],
    ['Master & QC', '/master'],
    ['Pickups', '/pickups'],
  ])('%s: opening with nothing usable kept writes nothing', async (_page, path) => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', alice), 'a-chapter-the-book-never-had');
    await openAt(path);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBe('a-chapter-the-book-never-had');
    window.localStorage.removeItem(projectStorageKey('proof.lastChapter', alice));
    cleanup();
    await openAt(path);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBeNull();
  });

  it.each([
    ['Editing', '/editing'],
    ['Booth', '/booth'],
    ['Companion', '/companion'],
    ['Proof', '/proof'],
    ['Master & QC', '/master'],
    ['Pickups', '/pickups'],
  ])('%s: opening on the kept chapter writes it zero times', async (_page, path) => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', alice), 'chapter-4');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await openAt(path);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(setItem.mock.calls.filter(([key]) => String(key).includes('proof.lastChapter'))).toEqual([]);
    setItem.mockRestore();
  });

  it('All chapters survives another page opening on the kept chapter', async () => {
    const alice = await aliceFolder();
    saveSharedChapter(alice, 'chapter-2'); // the narrator's own earlier pick
    await openAt('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /All chapters/ }));
    await waitFor(() => expect(address()).toBe('/proof'));
    typeAddress('/booth'); // opens on the kept chapter and writes nothing
    await onChapter(/^Chapter: Chapter 2:/);
    typeAddress('/proof');
    await waitFor(() => expect(address()).toBe('/proof'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(address()).toBe('/proof');
  });

  it('scoping Pickups to the chapter already kept ends All chapters, and so does picking it again in Editing; merely opening a page does not', async () => {
    const alice = await aliceFolder();
    saveSharedChapter(alice, 'chapter-2');
    await openAt('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
    const chooseAll = async () => {
      fireEvent.click(await onChapter(/^Chapter: /));
      fireEvent.click(await screen.findByRole('menuitemradio', { name: /All chapters/ }));
      await waitFor(() => expect(address()).toBe('/proof'));
    };
    await chooseAll();
    typeAddress('/pickups');
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 2/ }));
    typeAddress('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
    await chooseAll();
    typeAddress('/editing'); // opens on the kept chapter: All holds
    await onChapter(/^Chapter: Chapter 2:/);
    typeAddress('/proof');
    await waitFor(() => expect(address()).toBe('/proof'));
  });

  it('a pick made in the gap after the host re-attaches the same project lands when the app confirms it, through the real store and bootstrap', async () => {
    const alice = await aliceFolder();
    const { api } = await openAt('/pickups');
    await onChapter(/^Chapter: /);
    const real = api.bootstrap.bind(api);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    api.bootstrap = async () => {
      await held;
      return real();
    };
    await api.switchProject(alice, 'Alice in Wonderland'); // the host attaches; the bootstrap has not answered
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 3/ }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBeNull(); // unconfirmed: nothing written yet
    release();
    await waitFor(() => expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBe('chapter-3'));
  });

  it('a transcript event while a project switch waits for its bootstrap does not confirm the project being left: the pick made meanwhile is dropped, and the new project confirms and keeps its own', async () => {
    const alice = await aliceFolder();
    let hear: (state: unknown) => void = () => undefined;
    let last: unknown;
    const { api } = await openAt('/pickups', undefined, (made) => {
      const real = made.subscribeTranscript.bind(made);
      made.subscribeTranscript = (listener) =>
        real((state) => {
          hear = listener as (state: unknown) => void;
          last = state;
          listener(state);
        });
    });
    await onChapter(/^Chapter: /);
    const real = api.bootstrap.bind(api);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    api.bootstrap = async () => {
      await held;
      return real();
    };
    await api.switchProject(OTHER, 'Voltage and the Undercroft'); // the host attaches the other project; the bootstrap has not answered
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 3/ })); // made while the app still shows the first project
    act(() => hear(structuredClone(last))); // a transcript event changes the app's data, and is the host's answer to nothing
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBeNull();
    release();
    await waitFor(() => expect(screen.getByText('Voltage and the Undercroft')).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBeNull(); // dropped for good, not applied later
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 2/ }));
    await waitFor(() => expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', OTHER))).toBe('chapter-2')); // the new project is confirmed
  });

  // The structural rule: a page never writes the project's last chapter from reading its address or from opening. A Back onto an entry, and a reload or a typed deep link, write nothing.
  it.each([
    ['Editing', '/editing/chapter-2'],
    ['Booth', '/booth?chapter=chapter-2'],
    ['Companion', '/companion?chapter=chapter-2'],
    ['Proof', '/proof?chapter=chapter-2'],
    ['Master & QC', '/master#file=chapter-2'],
    ['Pickups', '/pickups'],
  ])('%s: opening on a deep link, then a Back onto its entry and a Forward, writes nothing', async (_page, path) => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', alice), 'chapter-4');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await openAt('/script');
    typeAddress(path);
    await new Promise((resolve) => setTimeout(resolve, 600));
    typeAddress('/script');
    await new Promise((resolve) => setTimeout(resolve, 100));
    await back();
    await new Promise((resolve) => setTimeout(resolve, 600));
    await forward(); // and a Forward onto /script again: no page writes for it either
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(setItem.mock.calls.filter(([key]) => String(key).includes('proof.lastChapter'))).toEqual([]);
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBe('chapter-4');
    setItem.mockRestore();
  });

  it('a Back onto a Proof entry that drew All chapters shows All chapters, not the chapter picked since: the app tells Proof it has moved', async () => {
    const alice = await aliceFolder();
    await openAt('/proof'); // nothing kept: Proof opens on All chapters, with no choice of All made
    await screen.findByText('Open notes, by chapter');
    await jumpTo('Pickups'); // the app has a second address now
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 2/ }));
    await waitFor(() => expect(loadEditingChapter(alice)).toBe('chapter-2'));
    await back();
    await screen.findByText('Open notes, by chapter');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(address()).toBe('/proof'); // the entry as it was left, not rewritten to the chapter picked since
    expect(loadEditingChapter(alice)).toBe('chapter-2'); // and nothing was written for the Back
  });

  it('the click that opens a link into a chapter page makes its chapter the last one; a typed address does not', async () => {
    const alice = await aliceFolder();
    await openAt('/production');
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    typeAddress('/booth?chapter=chapter-3'); // typed: nothing (the Booth, which has no question of its own over a chapter without a track)
    await onChapter(/^Chapter: Chapter 3:/);
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBeNull();
    typeAddress('/production');
    const table = await screen.findByRole('table', { name: 'Chapter pipeline' });
    const row = within(table).getAllByRole('row')[3]!;
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'proof')).toBeTruthy());
    act(() =>
      contextItemsFor(row)!
        .find((item) => item.key === 'proof')!
        .onSelect(),
    ); // the row menu's "Open Proof": a click that opens a link
    await waitFor(() => expect(address()).toMatch(/^\/proof\?chapter=chapter-\d+$/));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBe(address().split('=')[1]);
  });

  it('the Companion opens on the project’s last chapter; a project with none kept does not inherit it', async () => {
    const alice = await aliceFolder();
    const { api } = await openAt('/pickups');
    fireEvent.click(await onChapter(/^Chapter: /)); // the narrator's own pick of the chapter to work on
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 7/ }));
    await waitFor(() => expect(loadEditingChapter(alice)).toBe('chapter-7'));
    typeAddress('/companion');
    // The Companion draws the chapter's own heading line; the fallback chapters (the DAW's, the last read, the first) read Chapter 1.
    expect(await screen.findByText('Chapter 7: A Mad Tea-Party')).toBeTruthy();
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    typeAddress('/editing');
    await onChapter(/^Chapter: Chapter 1:/);
  });

  // One table over the pages that work in a chapter: picking the chapter already shown (or kept) is a choice on every one of them, so it ends Proof's All chapters.
  const repicks: [string, string, () => Promise<void>][] = [
    [
      'the Booth’s picker',
      '/booth?chapter=chapter-2',
      async () => {
        fireEvent.click(await onChapter(/^Chapter: Chapter 2:/));
        fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 2/ }));
      },
    ],
    [
      'the Booth’s jump menu (Ctrl+K)',
      '/booth?chapter=chapter-2',
      async () => {
        await onChapter(/^Chapter: Chapter 2:/);
        fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
        fireEvent.change(await screen.findByRole('combobox', { name: 'Jump menu' }), { target: { value: 'Chapter 2' } });
        const options = await screen.findAllByRole('option');
        fireEvent.click(options.find((o) => /^Chapter 2\b(?!\d)/.test(o.textContent ?? ''))!);
      },
    ],
    [
      'Editing’s picker',
      '/editing',
      async () => {
        await screen.findByRole('region', { name: 'Script editor' }); // Proof's chapter button reads the same until the address has moved
        await userEvent.setup().click(await screen.findByRole('button', { name: /^Chapter: Chapter 2:/, hidden: true })); // Editing's picker opens on a real pointer press
        await userEvent.setup().click(await screen.findByRole('menuitemradio', { name: /Chapter 2/ }));
        // Chapter 2 has no track, and its dialog holds the page against an address typed under it: the narrator closes it first.
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    ],
    [
      'Pickups’ scope',
      '/pickups',
      async () => {
        fireEvent.click(await onChapter(/^Chapter: /));
        fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 2/ }));
      },
    ],
    [
      'Master & QC’s table',
      '/master',
      async () => {
        fireEvent.click(await screen.findByRole('row', { name: /Chapter 2: /, selected: true }));
      },
    ],
  ];
  it.each(repicks)('re-choosing the chapter already kept on %s ends Proof’s All chapters', async (_page, path, repick) => {
    const alice = await aliceFolder();
    saveSharedChapter(alice, 'chapter-2');
    await openAt('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /All chapters/ }));
    await waitFor(() => expect(address()).toBe('/proof'));
    typeAddress(path); // opens on the kept chapter and writes nothing
    await repick();
    typeAddress('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
  });

  it('Proof’s choice of All chapters holds only until another page of the project has a choice make a chapter the last one', async () => {
    const alice = await aliceFolder();
    saveSharedChapter(alice, 'chapter-2');
    await openAt('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-2'));
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /All chapters/ }));
    await waitFor(() => expect(address()).toBe('/proof'));
    expect(loadEditingChapter(alice)).toBe('chapter-2'); // choosing All does not erase the stored chapter
    typeAddress('/pickups');
    fireEvent.click(await onChapter(/^Chapter: /));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Chapter 7/ }));
    await waitFor(() => expect(loadEditingChapter(alice)).toBe('chapter-7'));
    typeAddress('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-7'));
  });

  it('Proof: rapid A, V, A, V switches never forget either project’s kept chapter', async () => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', alice), 'chapter-4');
    window.localStorage.setItem(projectStorageKey('proof.lastChapter', OTHER), 'chapter-5');
    const { api } = await openAt('/proof');
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-4'));
    await sameTask(async () => {
      for (const [at, folder] of [OTHER, alice, OTHER, alice, OTHER, alice].map((folder, index) => [index * 15, folder] as const)) {
        await new Promise((resolve) => setTimeout(resolve, at === 0 ? 0 : 15));
        void api.switchProject(folder, folder === alice ? 'Alice in Wonderland' : 'Voltage and the Undercroft');
      }
    });
    await waitFor(() => expect(address()).toBe('/proof?chapter=chapter-4'));
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', alice))).toBe('chapter-4');
    expect(window.localStorage.getItem(projectStorageKey('proof.lastChapter', OTHER))).toBe('chapter-5');
  });

  it('Settings opens a project on its own last category, not the other project’s spot (#4099)', async () => {
    window.localStorage.setItem(`narration.settings.lastCategory.${OTHER}`, 'delivery');
    const { api } = await openAt('/settings#cleanup');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect((await screen.findByRole('heading', { level: 2, name: 'Delivery' })).textContent).toBe('Delivery');
  });

  it('Settings\u2019 Back to a page goes to the bare page after a project change, not to the old project\u2019s chapter', async () => {
    const { api } = await openAt('/booth?chapter=chapter-9');
    await onChapter(/^Chapter: Chapter 9:/);
    fireEvent.keyDown(document.body, { key: ',', code: 'Comma', ctrlKey: true });
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-3');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    fireEvent.click(await screen.findByRole('button', { name: /^Back to Booth/ }));
    await onChapter(/^Chapter: Chapter 3:/);
    expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();
  });

  // The history a reload leaves: an older entry with its router key and the project it was written under (the app stamps it into the entry), and the entry the app mounts on.
  const seedReloadedHistory = (older: string, project: string | undefined) => () => {
    window.history.replaceState({ usr: project ? { project } : null, key: 'before-the-reload', idx: 0 }, '', older);
    window.history.pushState({ usr: null, key: 'now', idx: 1 }, '', '/script');
  };
  const aliceFolder = async () => (await createMockApi().bootstrap()).projectFolder;

  it('Back after a reload, with no project change, keeps the entry\u2019s chapter', async () => {
    const alice = await aliceFolder();
    await openAt('/booth?chapter=chapter-9', seedReloadedHistory('/booth?chapter=chapter-5', alice));
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await back();
    await onChapter(/^Chapter: Chapter 5:/);
    expect(address()).toBe('/booth?chapter=chapter-5');
  });

  it('Back after a reload onto an entry stamped with the other project is dropped', async () => {
    const alice = await aliceFolder();
    const { api } = await openAt('/booth?chapter=chapter-9', seedReloadedHistory('/booth?chapter=chapter-9', alice));
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-3');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await back();
    await onChapter(/^Chapter: Chapter 3:/);
    expect(address()).toBe('/booth?chapter=chapter-3');
    expect(loadLastPlace(OTHER)?.chapterId).toBe('chapter-3');
    expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();
  });

  it('A to B to A: Back across the entries keeps each project\u2019s own chapter and cuts the other\u2019s', async () => {
    const { api, first } = await openAt('/booth?chapter=chapter-9');
    await onChapter(/^Chapter: Chapter 9:/);
    saveSharedChapter(first, 'chapter-9'); // the narrator's own earlier pick: opening on an address writes nothing
    await jumpTo('Script');
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, 'chapter-3');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await jumpTo('Booth');
    await onChapter(/^Chapter: Chapter 3:/);
    await api.switchProject(first, 'Alice');
    // B\u2019s own entry is cut in A, and A\u2019s remembered chapter opens.
    await onChapter(/^Chapter: Chapter 9:/);
    expect(loadLastPlace(OTHER)?.chapterId).toBe('chapter-3');
    await back();
    await screen.findByRole('heading', { level: 1, name: 'Script' });
    await back();
    await onChapter(/^Chapter: Chapter 9:/);
    expect(address()).toBe('/booth?chapter=chapter-9');
  });

  it('the project an entry was written under is kept in the entry, across a router replace and the cut', async () => {
    const { api, first } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    const stamp = () => (window.history.state as { usr?: { project?: string } } | null)?.usr?.project;
    await waitFor(() => expect(stamp()).toBe(first));
    // The step can be pressed before the page has its chapters (it then does nothing): press it again until it moves.
    await waitFor(() => {
      if (!screen.queryByRole('button', { name: /^Chapter: Chapter 8:/, hidden: true }))
        fireEvent.click(screen.getByRole('button', { name: 'Next chapter', hidden: true }));
      expect(screen.getByRole('button', { name: /^Chapter: Chapter 8:/, hidden: true })).toBeTruthy();
    });
    await waitFor(() => expect(stamp()).toBe(first));
    const entries = window.history.length;
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(address()).toBe('/editing'));
    await waitFor(() => expect(stamp()).toBe(OTHER));
    // The cut replaced the entry: it did not add one, and it settles (the bare address is not cut again).
    expect(window.history.length).toBe(entries);
    await onChapter(/^Chapter: Chapter 1:/);
    expect(address()).toBe('/editing');
  });

  it('an entry with no router key (a typed fragment) is the open project\u2019s own, not the first project\u2019s', async () => {
    const { api } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(address()).toBe('/editing'));
    await onChapter(/^Chapter: Chapter 1:/);
    await stepTo(/^Chapter: Chapter 2:/);
    typeAddress('/editing/chapter-2#note');
    await onChapter(/^Chapter: Chapter 2:/);
    expect(window.location.pathname + window.location.hash).toBe('/editing/chapter-2#note');
  });

  describe('a page move pending when the project changes', () => {
    // One last chapter per project, shared by every page that works in a chapter.
    const seedOther = (_page: 'editing' | 'booth', chapter: string) => window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, chapter);

    it('is kept, not cut back to the page it left: Editing', async () => {
      const { api } = await openAt('/editing/chapter-7');
      await onChapter(/^Chapter: Chapter 7:/);
      await dismissNotLinked();
      seedOther('editing', 'chapter-4');
      const script = screen.getAllByRole('button', { name: 'Script' })[0]!;
      await sameTask(async () => {
        script.click();
        await api.switchProject(OTHER, 'Voltage and the Undercroft');
      });
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      expect(window.location.pathname).toBe('/script');
      expect((window.history.state as { idx?: number }).idx).toBe(1);
      await back();
      await onChapter(/^Chapter: Chapter 4:/);
      expect(address()).toBe('/editing');
      expect(loadEditingChapter(OTHER)).toBe('chapter-4');
    });

    it('is kept, not cut back to the page it left: Booth', async () => {
      const { api } = await openAt('/booth?chapter=chapter-9');
      await onChapter(/^Chapter: Chapter 9:/);
      seedOther('booth', 'chapter-3');
      fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
      fireEvent.change(await screen.findByRole('combobox', { name: 'Jump menu' }), { target: { value: '> Go to Script' } });
      const option = await screen.findByRole('option', { name: /^Go to Script/ });
      await sameTask(async () => {
        option.click();
        await api.switchProject(OTHER, 'Voltage and the Undercroft');
      });
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      expect(window.location.pathname).toBe('/script');
      await back();
      await onChapter(/^Chapter: Chapter 3:/);
      expect(address()).toBe('/booth?chapter=chapter-3');
      expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();
    });

    it('history coming back to the entry on screen before the move commits does not leave the page blank', async () => {
      const { api } = await openAt('/booth?chapter=chapter-9');
      await onChapter(/^Chapter: Chapter 9:/);
      seedOther('booth', 'chapter-3');
      fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
      fireEvent.change(await screen.findByRole('combobox', { name: 'Jump menu' }), { target: { value: '> Go to Script' } });
      const option = await screen.findByRole('option', { name: /^Go to Script/ });
      await sameTask(async () => {
        option.click();
        window.history.back();
        await api.switchProject(OTHER, 'Voltage and the Undercroft');
      });
      await onChapter(/^Chapter: Chapter 3:/);
      expect(address()).toBe('/booth?chapter=chapter-3');
      expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();
    });

    it('a Back held by the shortcut sheet with the switch in the same tick leaves the Booth on the new project\u2019s remembered chapter', async () => {
      const { api } = await openAt('/script');
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      window.localStorage.setItem(`narration.proof.lastChapter.${await aliceFolder()}`, 'chapter-2');
      await jumpTo('Booth');
      await onChapter(/^Chapter: Chapter 2:/);
      await waitFor(() => expect(address()).toBe('/booth?chapter=chapter-2'));
      seedOther('booth', 'chapter-3');
      fireEvent.keyDown(document, { key: '?', code: 'Slash', shiftKey: true });
      await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
      const replaces: string[] = [];
      const replaceState = window.history.replaceState;
      window.history.replaceState = function (this: History, state: unknown, unused: string, url?: string | URL | null) {
        replaces.push(String(url));
        return replaceState.call(this, state, unused, url);
      };
      try {
        await sameTask(async () => {
          window.history.back();
          await api.switchProject(OTHER, 'Voltage and the Undercroft');
        });
        await onChapter(/^Chapter: Chapter 3:/);
        await new Promise((resolve) => setTimeout(resolve, 300));
      } finally {
        window.history.replaceState = replaceState;
      }
      expect(address()).toBe('/booth?chapter=chapter-3');
      // Nothing wrote the bare address over the Booth's own chapter after it.
      expect(replaces.lastIndexOf('/booth')).toBeLessThan(replaces.lastIndexOf('/booth?chapter=chapter-3'));
    });

    // The order the test above meets on a loaded machine (#4317): the host answers for the new project before the Back arrives, so the Booth writes its chapter while
    // history is on the entry behind it and the question's hold has not yet restored it.
    it('a Booth chapter written while a held Back has history away lands on the Booth\u2019s entry, and the entry behind keeps its own', async () => {
      const { api } = await openAt('/script');
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      window.localStorage.setItem(`narration.proof.lastChapter.${await aliceFolder()}`, 'chapter-2');
      await jumpTo('Booth');
      await waitFor(() => expect(address()).toBe('/booth?chapter=chapter-2'));
      seedOther('booth', 'chapter-3');
      const question = standingQuestion();
      // The order is held by hand, so no timer decides it: the address is cut for the new project, the Back arrives before the Booth has read that project's
      // chapters (so before it writes its own), and the restore of the held Back runs only once it has written.
      let restore = () => {};
      let arrived = () => {};
      const backArrived = new Promise<void>((resolve) => (arrived = resolve));
      const go = window.history.go.bind(window.history);
      const held = vi.spyOn(window.history, 'go').mockImplementation((delta) => {
        restore = () => go(delta);
        arrived();
      });
      let release = () => {};
      const released = new Promise<void>((resolve) => (release = resolve));
      const reads: Promise<unknown>[] = [];
      const chapters = api.manuscriptChapters.bind(api);
      api.manuscriptChapters = (...args: Parameters<typeof chapters>) => {
        const read = released.then(() => chapters(...args));
        reads.push(read);
        return read;
      };
      try {
        await act(() => api.switchProject(OTHER, 'Voltage and the Undercroft'));
        await waitFor(() => expect(address()).toBe('/booth'));
        window.history.back();
        await backArrived;
        // The Booth now reads the chapters and moves to its remembered one, all inside this `act`.
        await act(async () => {
          release();
          await Promise.all(reads);
        });
        await act(
          () =>
            new Promise<void>((resolve) => {
              // Capture: the guard swallows the restore's `popstate` before a later listener hears it.
              window.addEventListener('popstate', () => resolve(), { capture: true, once: true });
              restore();
            }),
        );
        await onChapter(/^Chapter: Chapter 3:/);
        await waitFor(() => expect(address()).toBe('/booth?chapter=chapter-3'));
      } finally {
        held.mockRestore();
      }
      question.remove();
      await back();
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      expect(address()).toBe('/script');
    });

    // A move made just before the Back commits while history is away: the guard must not take the entry behind for the page's own (#4317).
    it('a chapter step that commits while a held Back has history away leaves the next Back held too', async () => {
      await openAt('/script');
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      window.localStorage.setItem(`narration.proof.lastChapter.${await aliceFolder()}`, 'chapter-2');
      await jumpTo('Booth');
      await onChapter(/^Chapter: Chapter 2:/);
      await waitFor(() => expect(address()).toBe('/booth?chapter=chapter-2'));
      const next = screen.getByRole('button', { name: 'Next chapter' });
      const question = standingQuestion();
      let restore = () => {};
      let arrived = () => {};
      const backArrived = new Promise<void>((resolve) => (arrived = resolve));
      const go = window.history.go.bind(window.history);
      const held = vi.spyOn(window.history, 'go').mockImplementation((delta) => {
        restore = () => go(delta);
        arrived();
      });
      try {
        await sameTask(async () => {
          next.click();
          window.history.back();
          await backArrived;
        });
        await onChapter(/^Chapter: Chapter 3:/);
        await act(
          () =>
            new Promise<void>((resolve) => {
              window.addEventListener('popstate', () => resolve(), { capture: true, once: true });
              restore();
            }),
        );
      } finally {
        held.mockRestore();
      }
      // Not `back()`: a held Back's `popstate` never reaches a later listener. The pop and its restore are given time to run.
      await act(async () => {
        window.history.back();
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      // The question still holds the page: the Booth, not Script.
      expect(screen.queryByRole('heading', { level: 1, name: 'Script' })).toBeNull();
      expect(window.location.pathname).toBe('/booth');
      question.remove();
    });

    it('a Back the app\u2019s guard stops, with the switch landing before it restores history, leaves the page rendered', async () => {
      const { api } = await openAt('/script');
      await screen.findByRole('heading', { level: 1, name: 'Script' });
      fireEvent.click(screen.getAllByRole('button', { name: 'Editing' })[0]!);
      await stepTo(/^Chapter: Chapter 2:/); // the step is pressed again until Editing has its chapters
      expect(address()).toBe('/editing/chapter-2');
      act(() => void overlay.open({ kind: 'dialog', title: 'Open question', dismissOnOutsidePress: false, render: () => <p>A form</p> }));
      // The switch is sent as the Back arrives (a capture listener runs before the guard's), so it renders between the guard stopping the pop and its restore.
      window.addEventListener('popstate', () => void api.switchProject(OTHER, 'Voltage and the Undercroft'), { capture: true, once: true });
      const empty = watchPage();
      await sameTask(async () => {
        window.history.back();
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      // The page itself, not the shell around it: B's page is drawn at once on its own first chapter, and the address is cut when the guard restores history.
      await screen.findByRole('button', { name: /^Chapter: Chapter 1:/, hidden: true });
      await waitFor(() => expect(address()).toBe('/editing'));
      expect(empty()).toMatchObject({ empty: 0, foreign: false });
    });
  });

  // The other project's page is drawn in the first render after the switch, on its own page with no chapter in the address, never an empty page between.
  it.each([
    ['Editing', '/editing/chapter-7', /^Chapter: Chapter 7:/, 'narration.proof.lastChapter', 'chapter-4', /^Chapter: Chapter 4:/],
    ['Booth', '/booth?chapter=chapter-9', /^Chapter: Chapter 9:/, 'narration.proof.lastChapter', 'chapter-3', /^Chapter: Chapter 3:/],
  ])('%s: the new project\u2019s page is drawn at once, never an empty page', async (_page, start, chapter, key, kept, expected) => {
    const { api } = await openAt(start);
    await onChapter(chapter);
    window.localStorage.setItem(`${key}.${OTHER}`, kept);
    const empty = watchPage();
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await onChapter(expected);
    // Drawn on the first change, before the address is cut: the cut comes after, not before.
    expect(empty()).toMatchObject({ empty: 0, foreign: false, drawnBeforeCut: true });
    expect(loadChapterPlace(OTHER, 'chapter-9')).toBeNull();
    expect(loadEditingChapter(OTHER)).not.toBe('chapter-7');
  });

  it('attaching the same project again changes nothing: the address and the chapter stay', async () => {
    const { api, first } = await openAt('/booth?chapter=chapter-9');
    await onChapter(/^Chapter: Chapter 9:/);
    await api.switchProject(first, 'Alice');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await onChapter(/^Chapter: Chapter 9:/);
    expect(address()).toBe('/booth?chapter=chapter-9');
  });

  it('Master & QC opens in the new project with no file picked, not on the old address\u2019s #file=', async () => {
    const { api } = await openAt('/master#file=C%3A%2FRenders%2FChapter%2002.wav');
    expect((await screen.findByRole('status', { name: 'Link not found' })).textContent).toContain('Chapter 02.wav');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await waitFor(() => expect(address()).toBe('/master'));
    await screen.findByRole('heading', { level: 1, name: 'Master & QC' });
    expect(screen.queryByRole('status', { name: 'Link not found' })).toBeNull();
    expect(window.location.hash).toBe('');
  });

  // Each project keeps its own category (#4099), so a category link of the old project is not the new project's ask: it opens on its own, and neither project's kept one changes.
  it('a switch while Settings shows a category from the jump menu opens the new project on its own category', async () => {
    const alice = await aliceFolder();
    window.localStorage.setItem(projectStorageKey('settings.lastCategory', OTHER), 'delivery');
    window.localStorage.setItem(projectStorageKey('settings.lastCategory', alice), 'models');
    const { api } = await openAt('/settings#category-speech');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    expect(await screen.findByRole('heading', { level: 2, name: 'Delivery' })).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(window.localStorage.getItem(projectStorageKey('settings.lastCategory', OTHER))).toBe('delivery');
    expect(window.localStorage.getItem(projectStorageKey('settings.lastCategory', alice))).toBe('models');
  });

  // What the dev mock's states panel does: it rewrites the entry with no state at all, so history holds no key and no index while the router shows an entry that has both.
  it.each([
    ['Booth', 'booth', /^Chapter: Chapter 3:/, '/booth?chapter=chapter-3'],
    ['Editing', 'editing', /^Chapter: Chapter 4:/, '/editing'],
  ] as const)('%s: an entry rewritten with no state does not keep the new project\u2019s page from being drawn', async (_page, page, expected, cut) => {
    window.localStorage.setItem(`narration.proof.lastChapter.${await aliceFolder()}`, 'chapter-9');
    const { api } = await openAt(page === 'booth' ? '/booth' : '/editing/chapter-7');
    if (page === 'booth') await onChapter(/^Chapter: Chapter 9:/);
    else await stepTo(/^Chapter: Chapter 8:/);
    // The page set its own address, so the entry on screen has a router key.
    expect((window.history.state as { key?: string }).key).toBeDefined();
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    window.localStorage.setItem(`narration.proof.lastChapter.${OTHER}`, page === 'booth' ? 'chapter-3' : 'chapter-4');
    await api.switchProject(OTHER, 'Voltage and the Undercroft');
    await screen.findByRole('button', { name: expected }, { timeout: 1000 });
    await waitFor(() => expect(address()).toBe(cut), { timeout: 1000 });
  });

  // The start-up path and the recent list spell one folder two ways: choosing the open project again is no change of project.
  it.each([
    ['backslashes', (folder: string) => folder.replace(/\//g, '\\')],
    ['a trailing separator', (folder: string) => `${folder}/`],
  ])('the same folder spelled with %s keeps the address and the chapter', async (_name, spell) => {
    const { api, first } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    // Editing's "not linked" dialog (chapter 7 has no track) can still come up a moment after the chapter shows, and the attach event below would close it: it is closed first.
    await dismissNotLinked();
    await api.switchProject(spell(first), 'Alice');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await onChapter(/^Chapter: Chapter 7:/);
    expect(address()).toBe('/editing/chapter-7');
  });

  // The page is not remounted either: its node holding the page stays and no loading frame is drawn (the mock's attach still re-reads the chapters under it, so this guards the frame and the notice, not the page's own nodes; pageBoundaryKey.test.ts guards the key). (The host's attach event itself still closes what a page had open and says so: it names no folder.)
  it.each([
    ['backslashes', (folder: string) => folder.replace(/\//g, '\\')],
    ['a trailing separator', (folder: string) => `${folder}/`],
    ['the very same spelling', (folder: string) => folder],
  ])('the same folder spelled %s does not remount the page', async (_name, spell) => {
    const { api, first } = await openAt('/editing/chapter-7');
    await onChapter(/^Chapter: Chapter 7:/);
    // Chapter 7 has no track, so Editing opens its "not linked" dialog a moment after the chapter shows (about 300 ms here). The host's attach event closes what is open and
    // says so, which is right; whether that dialog was already up when the switch below landed was a race (#4253 CI, Linux 2/6). It is closed first, so the case asks
    // only what it means to: the same folder remounts nothing and says nothing.
    const notLinked = await screen.findByRole('dialog', { name: /is not linked to a track/ }, { timeout: 8000 });
    fireEvent.click(within(notLinked).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /is not linked to a track/ })).toBeNull());
    const node = document.querySelector('main > div');
    expect(node).toBeTruthy();
    const watched = watchPage();
    await api.switchProject(spell(first), 'Alice');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(watched()).toMatchObject({ empty: 0, foreign: false });
    expect(document.querySelector('main > div')).toBe(node);
    expect(
      overlay
        .getSnapshot()
        .toasts.map((toast) => toast.text)
        .join('|'),
    ).not.toMatch(/project changed/i);
  });

  it('a project at the root folder opens after no project, and closing it shows the picker', async () => {
    const { api } = await openAt('/booth');
    await onChapter(/^Chapter: /);
    await api.switchProject('', '');
    await screen.findByText('Choose your project');
    await api.switchProject('/', 'Root');
    await onChapter(/^Chapter: /);
    await api.switchProject('', '');
    await screen.findByText('Choose your project');
  });

  it('rapid A, B, A, B, A switches: the last project\u2019s Booth opens on its own kept chapter, and nothing of B is written under A', async () => {
    const { api, first } = await openAt('/booth?chapter=chapter-3');
    await onChapter(/^Chapter: Chapter 3:/);
    saveSharedChapter(first, 'chapter-3'); // the narrator's own earlier pick: opening on an address writes nothing
    // As the host sends them (jsdom shows the break only some of the time without the fix; the browser run showed it on both tries): each switch is asked without waiting for the one before to be drawn.
    const switches = [OTHER, first.replace(/\//g, '\\') + '\\', OTHER, `${first}/`];
    for (const [i, folder] of switches.entries()) {
      void api.switchProject(folder, 'x');
      if (i < switches.length - 1) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await onChapter(/^Chapter: Chapter 3:/);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await onChapter(/^Chapter: Chapter 3:/);
    expect(loadLastPlace(first)?.chapterId).toBe('chapter-3');
    expect(address()).toBe('/booth?chapter=chapter-3');
  });
});

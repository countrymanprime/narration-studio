import { afterAll, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, configure } from '@testing-library/react';
import { mockGuides } from './api/mockGuides';
import * as fc from 'fast-check';
import { resetDawToast } from './components/connection/useDawToast';
import { resetOpenOnce } from './components/connection/useOpenOnce';
import { resetPickHold } from './input/pickHold';
import { forgetAnsweredKeys } from './components/primitives/dialogClosed';
import { forgetEchoClicks } from './components/primitives/echoGuard';
import { forgetProofMemory } from './components/proof/proofMemory';
import { forgetShownBibles } from './components/storybible/chosenEntry';
import { forgetKeptText } from './studio/drafts/unsavedDrafts';
import { forgetAppMoved } from './hooks/useAppHistory';
import { forgetSharedChapter } from './sharedChapter';
import { clearToasts } from './fixtures/toasts';
import { trackIntervals } from './leakedIntervals';

// Testing Library's findBy* and waitFor give up after 1 s by default. Vitest runs test files in parallel workers, and a
// page that mounts the whole app or a long chapter in jsdom can take longer than that when the machine is busy: two of 25
// consecutive full runs on a quiet 32-core machine failed with "Unable to find ..." at about 1.1 s while the same
// tests take a few hundred milliseconds alone. A wait ends the moment its condition holds, so a longer limit costs nothing
// on a passing run and only lets a slow one finish; it stays below `testTimeout` (15 s, vite.config.ts) so a real
// hang still fails on the wait's own message rather than as a bare test timeout.
// A toast's read-out line (`data-toast-announce`, screen-reader only) says the same words as the drawn toast for a moment after it shows (`LINE_KEEP_MS`,
// `data-toast-drawn`): text queries then find the drawn toast, as a sighted reader does. A waiting toast's line is the only place its words are, and is found.
configure({ asyncUtilTimeout: 5_000, defaultIgnore: 'script, style, [data-toast-drawn]' });

// `vi.useRealTimers()` after fake ones, with the fake clock ticked once first. jsdom 31 runs `requestAnimationFrame` (and the focus fix-up after a focused
// element is removed) from one interval it starts with the global `setInterval` when the first frame is asked for, and stops it when nothing is pending.
// Started while fake timers are on, it is a fake interval that never ticks unless the test advances time; its handle stays set, so once timers are real
// jsdom never starts a real one, and no frame of any later test in the file runs (a Dialog's initial focus, a menu's open: Toast.test and
// BoothNextPage.test on jsdom 31). One tick under the fake clock runs what is pending and stops it. It cannot stop a loop a still-mounted component
// keeps asking frames for; such a test unmounts first. Every file gets this, so no test has to remember it.
const restoreRealTimers = vi.useRealTimers.bind(vi);
vi.useRealTimers = () => {
  if (vi.isFakeTimers()) vi.advanceTimersByTime(50);
  return restoreRealTimers();
};

// A page under test is the page as it is used day to day: its first-time guide is closed (`src/api/mockGuides.ts`).
// A test of a guide, or of the dismissed tips, sets `mockGuides.closed` back to false.
beforeEach(() => {
  mockGuides.closed = true;
});

// Testing Library unmounts what a test rendered on its own only when the runner's `afterEach` is a global, and this one's is not (`globals`
// is off). A file that forgot `afterEach(cleanup)` (useZoom.test.ts was one of 36) left its hooks mounted: a debounce timer then fired
// after jsdom was torn down and failed an unrelated file with "window is not defined" (quality / js on a654df8a). Unmounting after every
// test here clears each hook's timers and listeners, so no file has to remember.
afterEach(() => {
  cleanup();
  // What Proof keeps for a Back (the selected note, an unsaved decision note) is the session's, never a test's.
  forgetProofMemory();
  // Nor is what the Story Bible showed in a history entry: a memory router gives every test the same first one.
  forgetShownBibles();
  forgetKeptText();
  forgetAppMoved();
  // Nor is a last chapter held in memory (a write storage refused, one that waited for a project).
  forgetSharedChapter();
  // Nor is a toast one test raised the next test's.
  clearToasts();
  // Nor is what the DAW's toast remembers (what was said, which pages are up).
  resetDawToast();
  // Nor is a picker's pick a moment ago.
  resetPickHold();
  // Nor is which resolve dialogs opened by themselves already ("not linked to a track", "REAPER is not connected"): a test that follows another in the file would otherwise not be shown a dialog
  // the earlier one saw, whenever the page did not see the condition clear in between (a slow machine).
  resetOpenOnce();
  forgetEchoClicks();
  forgetAnsweredKeys();
  // Nor is what the app kept in storage (the Booth's, Editing's and Proof's last chapter, the theme): a test that opened a chapter would otherwise leave the next
  // test's Booth opening on it and writing it into the address (crossPage.matrix, Open Booth).
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }
});

// The Wails runtime polls from a module-level `window.setInterval` (dist/drag.js, up to 100 x 50 ms) as soon as a file imports it. A file
// that finishes inside that 5 s leaves the interval armed, and it fires after jsdom is torn down with "window is not defined"
// (quality / rename rehearsal on d64cdc65). Remember every interval a file starts and clear them when the file ends.
if (typeof window !== 'undefined') {
  const clearLeakedIntervals = trackIntervals(window);
  afterAll(clearLeakedIntervals);
}

// Vitest 4's jsdom compat layer wraps URL.createObjectURL and reads a private
// `_buffer` field off jsdom's Blob implementation, which jsdom 30 no longer
// has, so the real call throws. No test needs a real blob URL - the audio
// element is never actually loaded - so hand back a stable fake instead.
URL.createObjectURL = () => 'blob:vitest-object-url';
URL.revokeObjectURL = () => undefined;

// Property tests (fast-check) are deterministic in the gate: a fixed seed makes every run draw the
// same examples, so a red run is a real bug and never a lucky draw (docs/design/design-system.md#what-the-suites-do-not-prove: red must mean real).
// VITE_FAST_CHECK_EXPLORE=1 runs random seeds and many more runs by hand; a failing random run prints its
// seed and counterexample, and the counterexample becomes a plain example test.
fc.configureGlobal(import.meta.env.VITE_FAST_CHECK_EXPLORE === '1' ? { numRuns: 5000 } : { seed: 20260920, numRuns: 200 });

// The mock API loads the whole of Alice's Adventures in Wonderland for the demo (api/aliceManuscript.ts). Unit tests use its
// compact seed manuscript instead: building the Story Bible over the full book doubles a test's time and has timed one out.
// aliceManuscript.test.ts reads the real module and the bundled text with vi.importActual.
vi.mock('./api/aliceManuscript', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api/aliceManuscript')>()),
  loadAliceManuscript: () => Promise.resolve(undefined),
}));

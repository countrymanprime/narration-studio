import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

// React Router's `createBrowserHistory` (the `history` package) writes `{ idx, key, usr }` into
// `window.history.state` on every push, replace and pop; `idx` is the cheapest way to know where we are
// in the in-app history without the Navigation API (not consistently available across the engines the
// browser demo runs in). Falls back to 0 for the very first entry, before any push has happened.
// Whether the app has gone to a second address in this session (any location change after the first). The first address of a session is the page the app was opened on (a restart or a
// reload), which opens on what was kept; after that a Back or Forward onto an entry shows that entry as it was left, never one rewritten to the kept chapter (#4099).
let moved = false;
export const appHasMoved = (): boolean => moved;
/** For tests of a page rendered outside the app: says the app has a second address. */
export const noteAppMoved = (): void => void (moved = true);
/** For tests. */
export const forgetAppMoved = (): void => void (moved = false);

function currentIdx(): number {
  const state = window.history.state as { idx?: number } | null;
  return typeof state?.idx === 'number' ? state.idx : 0;
}

/**
 * Page-level Back/Forward for the app. Tracks only
 * in-app page moves through React Router's history `idx`:
 * - a **push** (a nav click, a "go to" link) discards any forward entries and becomes the new ceiling;
 * - a **replace** (a redirect, an anchor settling) does not move the ceiling;
 * - a **pop** (our own guarded back/forward, or a browser/mouse gesture the guard could not stop) never
 *   moves the ceiling, only the current position.
 *
 * `resetFloor()` is called once a project attaches: entries from an earlier project stay behind the
 * floor and Back stops there, because they would open that project's pages with this project's data.
 *
 * `back()`/`forward()` here are the raw moves (`navigate(-1)`/`navigate(1)`); the guards that Back and
 * Forward must run (unsaved Settings, leaving Proofing) live in `App.tsx`, which wraps these before calling
 * them, the way `guardedNavigate` wraps a path move. `unexpectedPop` covers the case a browser or mouse
 * gesture moves history without going through that wrapper (whether WebView2 needs it is unverified):
 * `App.tsx` checks the same guards when it sees one and calls `clearUnexpectedPop()` once it has.
 */
export function useAppHistory() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const [idx, setIdx] = useState(currentIdx);
  const [floor, setFloor] = useState(0);
  const [unexpectedPop, setUnexpectedPop] = useState(false);
  const ceilingRef = useRef(idx);
  // The entry a pop this hook itself started (via back()/forward()) is going to, while it is in flight, so an unrelated pop
  // (a mouse-button gesture WebView2 acted on despite preventDefault, or another popstate the app did not
  // start) can be told apart from ours. An entry and not a flag: a move with nothing there sends no pop, and the next Back must not pass for it.
  const ownPopRef = useRef<number>(undefined);
  // The entry of the page on screen. Not `currentIdx()`: history can be away from it for a moment, and a move asked for then still lands one from the page.
  const pageIdxRef = useRef(idx);
  // React Router reports the very first location as a 'POP' (there is nothing to have popped from), so the
  // first effect run must not be read as an unrelated pop.
  const firstKeyRef = useRef(location.key);
  // True once any location other than the first was reached (a later pop back onto the first entry counts). React's StrictMode runs the first effect twice, so "the effect ran before" says
  // nothing; this does.
  const leftFirstRef = useRef(false);

  // A move of our own that lands somewhere else than it was going (Back pressed as the next page was still being drawn lands on the page itself) is
  // over: left standing, its entry would let the narrator's next Back pass for ours, with no question asked. One that does land there is used up below.
  useEffect(() => {
    const drop = () => {
      if (ownPopRef.current !== currentIdx()) ownPopRef.current = undefined;
    };
    window.addEventListener('popstate', drop);
    return () => window.removeEventListener('popstate', drop);
  }, []);

  useEffect(() => {
    const next = currentIdx();
    setIdx(next);
    pageIdxRef.current = next;
    if (navigationType === 'PUSH') ceilingRef.current = next;
    else if (next > ceilingRef.current) ceilingRef.current = next;
    if (location.key !== firstKeyRef.current) leftFirstRef.current = true;
    if (navigationType === 'POP' && leftFirstRef.current) {
      if (ownPopRef.current !== next) setUnexpectedPop(true);
      ownPopRef.current = undefined;
    }
    if (leftFirstRef.current) moved = true;
  }, [location.key, navigationType]);

  /** True while a pop this hook itself started is in flight. */
  const isOwnPop = useCallback(() => ownPopRef.current === currentIdx(), []);
  const resetFloor = useCallback(() => setFloor(currentIdx()), []);
  const clearUnexpectedPop = useCallback(() => setUnexpectedPop(false), []);

  const back = useCallback(() => {
    ownPopRef.current = pageIdxRef.current - 1;
    navigate(-1);
  }, [navigate]);

  const forward = useCallback(() => {
    ownPopRef.current = pageIdxRef.current + 1;
    navigate(1);
  }, [navigate]);

  return {
    canGoBack: idx > floor,
    canGoForward: idx < ceilingRef.current,
    back,
    forward,
    resetFloor,
    isOwnPop,
    /** True once a `popstate` moved history without going through this hook's own `back()`/`forward()`. */
    unexpectedPop,
    clearUnexpectedPop,
  };
}

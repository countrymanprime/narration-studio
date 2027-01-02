/** The browser-storage key under which a browser suite says the first-time guides are already closed (`playwright.launch.ts`). */
// A test harness's key, not one of the app's own `narration.*` keys (those are the narrator's, and Settings answers for them).
const KEY = 'mock.guides';

/** The unit tests' own switch (`test-setup.ts`): they count and block browser storage, so they do not use it for this. */
export const mockGuides = { closed: false };

/** Whether the mock host starts with every first-time guide closed, so a page is seen as it is used day to day. `?mockGuide=1` shows them. */
export function mockGuidesStartClosed(): boolean {
  if (typeof window === 'undefined' || new URLSearchParams(window.location.search).has('mockGuide')) return false;
  if (mockGuides.closed) return true;
  try {
    return window.localStorage.getItem(KEY) === 'seen';
  } catch {
    return false; // blocked storage: the guides show, as for a first-time narrator
  }
}

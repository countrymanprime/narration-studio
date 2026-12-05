// Owner rule: no toast or element may cover a button (#4063). On every page with the sidebar, at 1440x900, 1100x800, 960x700 and 768x1024, in both themes, an error toast
// with Retry (one, and two stacked), the longest kind the app raises, overlaps no button, link or [role=button] of the page that is visible at that moment, and
// the toast's own buttons are at least 24 px each way (WCAG 2.2 target size). The shell keeps no room for a toast (#4227): the stack floats over the page, bottom-centre, and is placed off every
// control (`useToastPlacement`); up to three show and the rest wait with a count. A page where it cannot is listed in TOAST_COVERS_DEBT with a reason and an issue, as `layout-debt.ts` does.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage, openSettings } from './drivers/shared';
import { raiseToast, toastHookReady } from './helpers/raiseToast';

// The product's windows: 960 px wide and up (its minimum), and one tablet size; and the two the owner named for the floating stack (#4227), 960x600 and 960x400, on the Booth and
// Editing, where the bars along the bottom are tallest. Those two also save a screenshot of the page with the toasts up (`screenshots/toast-floats/`, gitignored) to look at.
const SIZES: ReadonlyArray<{ width: number; height: number; pages?: readonly string[] }> = [
  { width: 1440, height: 900 },
  { width: 1100, height: 800 },
  { width: 960, height: 700 },
  { width: 768, height: 1024 },
  // Proof, Story Bible and Master & QC: their tables' rows are pressed to open or select (designer review of ebc0c6ecb on #4253).
  { width: 960, height: 600, pages: ['Booth', 'Editing', 'Editing chapter', 'Proof', 'Story Bible', 'Master & QC'] },
  // Every page at 960x400, the smallest supported window (#4227): at or above 960 wide a toast with no clear spot waits rather than cover (#4246 designer).
  { width: 960, height: 400 },
  // Proof at 960x520 drew nothing for an error (qa-breaker on ebc0c6ecb).
  { width: 960, height: 520, pages: ['Settings (scrolled)', 'Proof'] },
  // #4246: Production's stat tiles are large buttons; at 960x400 and 360 wide no row was clear and the stack climbed off the window over the top bar. Below the 960 px
  // minimum (qa-breaker B4), checked so the fallback is seen to keep inside the page. Master & QC at 1100x700: a toast covered the clickable label of a checkbox.
  { width: 360, height: 640, pages: ['Production', 'Story Bible'] },
  // qa-breaker B10 on #4253: Story Bible's March Hare row under the toast at 360x500.
  { width: 360, height: 500, pages: ['Production', 'Story Bible'] },
  { width: 320, height: 300, pages: ['Production', 'Story Bible'] },
  { width: 1100, height: 700, pages: ['Master & QC', 'Proof', 'Story Bible'] },
  // Below the minimum, a tall phone-shaped window (designer advisory on ebc0c6ecb): Production's "No due date set".
  { width: 360, height: 740, pages: ['Production'] },
];

const LONG =
  "This chapter's audio couldn't be played. Check that its source files are still where the project expects them, then press Retry or open Settings to see where they are kept.";

type Case = { name: string; open: (page: Page) => Promise<void>; lightOnly?: boolean };
const nav = (name: Parameters<typeof goToPage>[1]): Case => ({ name, open: (page) => goToPage(page, name) });
const CASES: Case[] = [
  nav('Production'),
  nav('Schedule'),
  nav('Script'),
  nav('Story Bible'),
  nav('Booth'),
  nav('Editing'),
  nav('Proof'),
  nav('Pickups'),
  nav('Master & QC'),
  nav('Delivery'),
  nav('Settings'),
  // The Settings categories end in rows of buttons the issue names (#4063): each opens in light, where the slot is the same as in dark.
  ...['App & updates', 'Appearance & keys', 'Delivery', 'Models & downloads', 'Project', 'Recording & DAW', 'Speech to text', 'Voice & pronunciation'].map(
    (category): Case => ({ name: `Settings: ${category}`, lightOnly: true, open: (page) => openSettings(page, category) }),
  ),
  // qa-breaker B17 on #4253: Settings scrolled half way, where its "Used by" buttons stand at the bottom of the window.
  {
    name: 'Settings (scrolled)',
    lightOnly: true,
    open: async (page) => {
      await goToPage(page, 'Settings');
      await page.evaluate(() => {
        const main = document.getElementById('main-content');
        const scroller = [...(main?.querySelectorAll<HTMLElement>('*') ?? [])].find(
          (el) => el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY),
        );
        if (scroller) scroller.scrollTop = scroller.scrollHeight / 2;
      });
      await page.waitForTimeout(300);
    },
  },
  // Proof's chapter view (/proof/:chapterId): the title row's Check recordings sits where a toast stands.
  {
    name: 'Proof chapter',
    open: async (page) => {
      await page.goto('/proof/chapter-1');
      await settlePage(page);
      await page
        .getByRole('button', { name: /Check (recordings|again)/ })
        .first()
        .waitFor();
    },
  },
  {
    name: 'Editing chapter',
    open: async (page) => {
      await page.goto('/editing/chapter-1');
      await settlePage(page);
      await page.getByRole('toolbar', { name: 'Playback and selection' }).waitFor();
    },
  },
];

/** A page and the widths a toast is known to cover one of its buttons at, with why and where it is tracked. It grows only for a size added to SIZES that no spot can clear (320x300, #4252); otherwise it may only shrink. */
const TOAST_COVERS_DEBT: Array<{ page: string; widths: number[]; heights?: number[]; variants?: string[]; reason: string; issue: number }> = [
  // Below the 960 px minimum: at 320x300 no spot clears every control, so the toast stands where it covers the least, inside the page and below the top bar (an owner question).
  { page: 'Production', widths: [320], reason: 'at 320x300 the Recorded audio tile leaves no clear spot', issue: 4252 },
  { page: 'Story Bible', widths: [320], reason: 'at 320x300 the first rows leave no clear spot', issue: 4252 },
  // Below the top bar (#4246, the designer's ceiling): Production's tiles and its due-date button, and Story Bible's rows, leave no clear spot in these windows. The toast
  // stands where it covers the least, inside the page and under the bar, an owner question on #4252. Before, it stood clear only by standing over the top bar.
  { page: 'Production', widths: [360], heights: [640, 500, 740], reason: 'at 360 wide no spot under the top bar is clear', issue: 4252 },
  {
    page: 'Story Bible',
    widths: [360],
    heights: [500],
    variants: ['a Retry toast', 'focus in the stack, then two errors'],
    reason: 'at 360x500 the March Hare and Hatter rows leave no clear spot',
    issue: 4252,
  },
];

/** The buttons of the page a person can see right now (not clipped away by a scroller, not under the toast region): named by label and place in the page. */
const visibleButtons = (): string[] => {
  const seen = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    let left = Math.max(r.left, 0);
    let top = Math.max(r.top, 0);
    let right = Math.min(r.right, window.innerWidth);
    let bottom = Math.min(r.bottom, window.innerHeight);
    for (let p = el.parentElement; p; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      left = Math.max(left, b.left);
      top = Math.max(top, b.top);
      right = Math.min(right, b.right);
      bottom = Math.min(bottom, b.bottom);
    }
    return right - left >= 1 && bottom - top >= 1;
  };
  return [...document.querySelectorAll('button, a[href], [role="button"]')]
    .filter((b) => !b.closest('[data-toast-region], [hidden], [inert], [aria-hidden="true"]') && seen(b))
    .map((b) => {
      const name = `${b.getAttribute('aria-label') ?? b.textContent?.trim().slice(0, 30) ?? b.tagName}`;
      // Reachable while the toasts show: a scrolling column holds it, so a narrator scrolls to it. One with none (a fixed rail) would be lost.
      let scrolls = false;
      for (let p = b.parentElement; p && !scrolls; p = p.parentElement) scrolls = /auto|scroll/.test(getComputedStyle(p).overflowY);
      return scrolls ? name : `${name} (no scrolling column holds it)`;
    });
};

/** What is raised: the longest message the app says with a second toast, a pasted error of 1,500 characters (the qa-breaker's B2), and the four toasts the app keeps (B3). The last two run on three pages in light. */
/** Where every button the page shows stands, by label and place: a toast, one or four, must move none of them (the Booth's Record must not jump when a take's second toast arrives). */
const buttonPlaces = () =>
  [...document.querySelectorAll<HTMLElement>('button, a[href], [role="button"]')]
    .filter((b) => !b.closest('[data-toast-region], [hidden], [inert], [aria-hidden="true"]'))
    .map((b, i) => ({ key: `${i} ${b.getAttribute('aria-label') ?? b.textContent?.trim().slice(0, 30)}`, r: b.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && r.height > 0)
    .map(({ key, r }) => `${key} @${Math.round(r.left)},${Math.round(r.top)}`);

const VARIANTS: Array<{ name: string; texts: string[]; pages?: string[]; themes: ReadonlyArray<'light' | 'dark'>; focusInStack?: boolean }> = [
  { name: 'a Retry toast', texts: [LONG, 'The take could not be saved. Try again.'], themes: ['light', 'dark'] },
  {
    name: 'a pasted error of 1,500 characters',
    texts: [`${'Unexpected failure in the host: '.repeat(48)}end`],
    pages: ['Editing chapter', 'Production', 'Script'],
    themes: ['light'],
  },
  // qa-breaker B1 on b32bfd567: with focus in the stack (F6), two errors that arrived grew the stack over the page's buttons, and it stayed there for up to 20 s after
  // focus left. An information toast, F6 onto it, then the two Retry errors; checked with focus in the stack and again 500 ms after Shift+F6 has taken it out.
  {
    name: 'focus in the stack, then two errors',
    texts: ['Saved the note.', LONG, 'The take could not be saved. Try again.'],
    themes: ['light'],
    focusInStack: true,
  },
  {
    name: 'four toasts',
    texts: ['Take one failed.', 'Take two failed.', 'Take three failed.', 'Take four failed.'],
    pages: ['Editing chapter', 'Production', 'Settings'],
    themes: ['light'],
  },
];

/**
 * The windows where not even a compact toast has a clear spot, so the toast waits (read out and counted for a screen reader, drawn when F6 asks for it): an owner question
 * on #4252. An entry fails once a toast shows there, so it is deleted then.
 */
const TOAST_WAITS: Array<{ page: string; width: number; height: number }> = [];

/** The cells where no toast had a clear spot and every one waited: printed at the end for the owner (#4246). */
const waitingEverywhere: string[] = [];
test.afterAll(() => {
  if (waitingEverywhere.length > 0) console.log(`toasts that waited, no clear spot: ${waitingEverywhere.join('; ')}`);
});

/** The drawn toasts and what they cover: the page's controls under them, their own buttons under 24 px, their boxes, any outside the window or above the top bar, and the counts. */
const measureToasts = () => {
  const region = document.querySelector('[data-toast-region]')!;
  const toasts = [...region.querySelectorAll<HTMLElement>('[data-tone]')].filter((t) => t.getBoundingClientRect().width > 0);
  /** The part of a box a page can show: cut by every ancestor that clips, and by the window. */
  const visible = (el: Element): DOMRect | null => {
    const r = el.getBoundingClientRect();
    let left = Math.max(r.left, 0);
    let top = Math.max(r.top, 0);
    let right = Math.min(r.right, window.innerWidth);
    let bottom = Math.min(r.bottom, window.innerHeight);
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.display === 'none' || s.visibility === 'hidden') return null;
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      left = Math.max(left, b.left);
      top = Math.max(top, b.top);
      right = Math.min(right, b.right);
      bottom = Math.min(bottom, b.bottom);
    }
    return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
  };
  const covered: string[] = [];
  // A clickable label is a control too (#4246): a <label> bound to one, and a radio, checkbox or switch row; so is a table row a narrator presses (`Table`'s
  // `data-row`, a selectable row: designer review of ebc0c6ecb on #4253).
  for (const b of document.querySelectorAll(
    'button, a[href], [role="button"], label, [role="radio"], [role="checkbox"], [role="switch"], tr[data-row], tr[aria-selected], [role="row"][aria-selected]',
  )) {
    if (b.closest('[data-toast-region]') || b.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
    if (b instanceof HTMLLabelElement && !b.control) continue;
    const v = visible(b);
    if (!v || v.width < 1 || v.height < 1) continue;
    for (const t of toasts) {
      const tr = t.getBoundingClientRect();
      if (v.left < tr.right - 0.5 && v.right > tr.left + 0.5 && v.top < tr.bottom - 0.5 && v.bottom > tr.top + 0.5)
        covered.push(
          `${b.getAttribute('aria-label') ?? b.textContent?.trim().slice(0, 30) ?? b.tagName} @${Math.round(v.left)},${Math.round(v.top)} ${Math.round(v.width)}x${Math.round(v.height)}`,
        );
    }
  }
  const small = [...region.querySelectorAll('button')]
    .map((b) => ({ n: b.getAttribute('aria-label') ?? b.textContent, r: b.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && (r.width < 24 || r.height < 24))
    .map(({ n, r }) => `${n} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
  const boxes = toasts.map((t) => {
    const r = t.getBoundingClientRect();
    return [r.left, r.top, r.right, r.bottom].map(Math.round);
  });
  // Never outside the window, never over the top bar (#4246). `<main>` holds the top bar, so the line is the bar's bottom edge, not `<main>`'s top (the window's).
  const bar = document.querySelector('#main-content > header')?.getBoundingClientRect();
  const ceiling = bar && bar.height > 0 ? bar.bottom : 0;
  const outside = toasts
    .map((t) => t.getBoundingClientRect())
    .filter((r) => r.left < 0 || r.right > window.innerWidth || r.bottom > window.innerHeight || r.top < ceiling - 0.5)
    .map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round).join(','));
  return {
    covered,
    small,
    boxes,
    outside,
    count: toasts.length,
    announced: region.querySelectorAll('[data-toast-announce]').length,
    waitingLine: region.querySelector('[data-toast-waiting]')?.textContent ?? '',
    more: Number(region.querySelector('[data-toast-more]')?.textContent?.replace(' more', '') ?? 0),
  };
};

for (const variant of VARIANTS) {
  for (const theme of variant.themes) {
    for (const size of SIZES) {
      for (const c of CASES.filter(
        (k) => (!variant.pages || variant.pages.includes(k.name)) && (!size.pages || size.pages.includes(k.name)) && !(k.lightOnly && theme === 'dark'),
      )) {
        test(`${c.name}: ${variant.name} covers no button (${theme}, ${size.width}x${size.height})`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: theme });
          await page.setViewportSize(size);
          await page.goto('/');
          await settlePage(page);
          await c.open(page);
          // The hook is waited for before anything is measured, as it was before the helper: its arrival must not move what is measured.
          await toastHookReady(page);
          const before = await page.evaluate(visibleButtons);
          const placesBefore = await page.evaluate(buttonPlaces);
          for (const [i, text] of variant.texts.entries()) {
            if (variant.focusInStack && i === 0) {
              await raiseToast(page, text, null, 'info');
              await page.waitForFunction(() => document.querySelector('[data-toast-region] [data-tone], [data-toast-region][data-toasts-waiting]') !== null);
              await page.keyboard.press('F6');
              await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-toast-region]') !== null)).toBe(true);
              continue;
            }
            await raiseToast(page, text);
          }
          // Drawn, or waiting with every one read out: at or above 960 wide a toast with no clear spot waits (#4246).
          await page.waitForFunction(
            (n) =>
              document.querySelector('[data-toast-region] [data-tone="error"]') !== null ||
              document.querySelectorAll('[data-toast-region] [data-toast-announce]').length >= n,
            variant.texts.length,
          );
          await page.mouse.move(size.width - 2, 2);
          // Placed: `useToastPlacement` has set the region's transform.
          await page.waitForFunction(() => (document.querySelector<HTMLElement>('[data-toast-region]')?.style.transform ?? '') !== '');
          // Nothing reserves room for the toasts: the shell's <main> ends at the window's bottom edge, toasts up or not.
          const mainBottom = await page.evaluate(() => {
            const main = document.getElementById('main-content');
            return main ? Math.round(main.getBoundingClientRect().bottom) : null;
          });
          expect(mainBottom, 'the page uses the whole height').toBe(size.height);
          const placesAfter = await page.evaluate(buttonPlaces);
          await page.waitForTimeout(250);
          const after = await page.evaluate(visibleButtons);
          // A button in view before the toast that is out of view after it must be in a scrolling column, so it is still reachable.
          const lost = before.filter((name) => !after.includes(name) && name.endsWith('(no scrolling column holds it)'));
          const result = await page.evaluate(measureToasts);
          // Up to three show (fewer where no spot holds the whole stack clear of the page's controls), the rest wait with a count; no toast moves the page.
          expect(result.count, 'the stack is capped').toBeLessThanOrEqual(Math.min(variant.texts.length, 3));
          // A toast shows, at every size (TypeScript review and small-window walkthrough of ebc0c6ecb on #4253: at 960x400 on Proof none ever did): full where a spot is
          // clear, else compact, one line, in a gap. A cell where even that has no gap is listed in TOAST_WAITS (the toast waits, read out, and F6 draws it).
          const waits = TOAST_WAITS.some((w) => w.page === c.name && w.width === size.width && w.height === size.height);
          if (waits) {
            expect(result.count, `${c.name} is listed as waiting; delete the entry once a toast shows there`).toBe(0);
            expect(result.announced, 'every waiting toast is read out').toBe(variant.texts.length);
            waitingEverywhere.push(`${c.name} ${theme} ${size.width}x${size.height} (${variant.name})`);
          } else {
            expect(result.count, 'a toast shows').toBeGreaterThanOrEqual(1);
            expect(result.more, 'the rest are counted').toBe(variant.texts.length - result.count);
          }
          if (size.pages && variant.name === 'a Retry toast')
            await page.screenshot({ path: `screenshots/toast-floats/${theme}/${c.name.replace(/\W+/g, '-')}-${size.width}x${size.height}.png` });
          expect(placesAfter, 'showing toasts moves no button').toEqual(placesBefore);
          expect(result.outside, 'every toast is inside the window and below the top bar').toEqual([]);
          const debt = TOAST_COVERS_DEBT.find(
            (d) =>
              d.page === c.name &&
              d.widths.includes(size.width) &&
              (!d.heights || d.heights.includes(size.height)) &&
              (!d.variants || d.variants.includes(variant.name)),
          );
          if (debt) {
            expect(result.covered.length, `${c.name} is listed as covered (${debt.reason}, #${debt.issue}); delete the entry once it is not`).toBeGreaterThan(
              0,
            );
          } else {
            expect(result.covered, `toasts ${JSON.stringify(result.boxes)} cover: ${JSON.stringify(result.covered)}`).toEqual([]);
          }
          expect(lost, 'no button is shut out of reach').toEqual([]);
          if (variant.focusInStack) {
            // Focus leaves the stack (Shift+F6 from the top toast goes back to where it was): the stack is placed again and still covers nothing.
            for (let n = 0; n < 4 && (await page.evaluate(() => document.activeElement?.closest('[data-toast-region]') !== null)); n += 1)
              await page.keyboard.press('Shift+F6');
            await page.waitForTimeout(500);
            const left = await page.evaluate(measureToasts);
            if (!debt) expect(left.covered, `after focus left, toasts ${JSON.stringify(left.boxes)} cover: ${JSON.stringify(left.covered)}`).toEqual([]);
          }
          expect(result.small, 'the toast buttons are at least 24 px each way').toEqual([]);
        });
      }
    }
  }
}

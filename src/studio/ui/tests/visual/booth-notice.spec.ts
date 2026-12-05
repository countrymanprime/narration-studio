// The setup notice sits above the footer while Record cannot start. It must never hide the word being read, at any window size or Text size.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';
import { boothChapterReady } from './helpers/viewTop';
import { statuses } from './helpers/toastQuery';

type Case = { name: string; width: number; height: number; larger: number; query: string; chip?: false };
const CASES: Case[] = [
  { name: 'turn-on notice at 1440x900', width: 1440, height: 900, larger: 0, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 1440x500', width: 1440, height: 500, larger: 0, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 400x700', width: 400, height: 700, larger: 0, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 1440x900, Text size 72', width: 1440, height: 900, larger: 14, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 1440x500, Text size 72', width: 1440, height: 500, larger: 14, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 400x700, Text size 72', width: 400, height: 700, larger: 14, query: '?mockDaw=live', chip: false },
  { name: 'connect mark at 1440x500', width: 1440, height: 500, larger: 0, query: '?mockDawConnected=0', chip: false },
  { name: 'connect mark at 400x700', width: 400, height: 700, larger: 0, query: '?mockDawConnected=0', chip: false },
  { name: 'connect mark at 400x700, Text size 72', width: 400, height: 700, larger: 14, query: '?mockDawConnected=0', chip: false },
  // The DAW answers with another project open (the heartbeat's project is not the linked file): the open-project notice (Booth pass 3).
  { name: 'open-project notice at 1440x500', width: 1440, height: 500, larger: 0, query: '?mockDawMismatch=1' },
  { name: 'open-project notice at 800x600', width: 800, height: 600, larger: 0, query: '?mockDawMismatch=1' },
  { name: 'open-project notice at 400x700', width: 400, height: 700, larger: 0, query: '?mockDawMismatch=1' },
  { name: 'open-project notice at 400x700, Text size 72', width: 400, height: 700, larger: 14, query: '?mockDawMismatch=1' },
];

/** Rects (viewport px) of the word being read, the text scroller and the notice. */
async function geometry(page: Page) {
  return page.evaluate(() => {
    const box = (e: Element | null) => (e ? e.getBoundingClientRect() : null);
    const cursor = document.querySelector('[data-current]');
    let scroller: Element | null = cursor?.parentElement ?? null;
    while (scroller && !(/(auto|scroll|hidden)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight))
      scroller = scroller.parentElement;
    const notice = document.querySelector('#brec-setup');
    const r = (b: DOMRect | null) => (b ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height } : null);
    return { cursor: r(box(cursor)), scroller: r(box(scroller)), notice: r(box(notice)), vh: innerHeight };
  });
}

for (const c of CASES) {
  test(`the notice never hides the reading position: ${c.name}`, async ({ page }) => {
    // The DAW's connect state is a toast, not a notice above the footer (#4060): those cases check that nothing is drawn there and the reading has the whole area.
    const drawsNotice = c.chip !== false;
    await page.setViewportSize({ width: c.width, height: c.height });
    await page.goto(`/${c.query}`);
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    if (drawsNotice) await expect(page.locator('#brec-setup')).toBeVisible();
    else await expect(page.locator('#brec-setup')).toHaveCount(0);
    // The connect case is a toast and a dialog that opened by itself: the narrator closes it to read on.
    const dialog = page.getByRole('dialog');
    if (await dialog.isVisible()) {
      await dialog.getByRole('button', { name: 'Close' }).click();
      await dialog.waitFor({ state: 'detached' });
    }
    for (let i = 0; i < c.larger; i++) await page.keyboard.press('Equal');
    // Read on: move the reading position down a few phrases, as a narrator would, so the page has to follow it.
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(600);
    const g = await geometry(page);
    expect(g.cursor, 'a reading position is shown').not.toBeNull();
    expect(g.scroller).toBeTruthy();
    const cursor = g.cursor!;
    const scroller = g.scroller!;
    if (!drawsNotice) {
      expect(g.notice, 'no notice above the footer').toBeNull();
      expect(cursor.top).toBeGreaterThanOrEqual(scroller.top - 1);
      expect(cursor.bottom).toBeLessThanOrEqual(scroller.bottom + 1);
      return;
    }
    expect(g.notice).toBeTruthy();
    const notice = g.notice!;
    // The word is inside the text area, which ends where the notice begins.
    expect(cursor.top, 'cursor below the top of the text area').toBeGreaterThanOrEqual(scroller.top - 1);
    expect(cursor.bottom, 'cursor above the bottom of the text area').toBeLessThanOrEqual(scroller.bottom + 1);
    expect(cursor.bottom, 'cursor does not reach into the notice').toBeLessThanOrEqual(notice.top + 1);
    // The notice leaves room to read: the text area keeps at least the line being read and a share of the window.
    expect(scroller.height, 'the text area keeps room to read').toBeGreaterThanOrEqual(Math.min(cursor.bottom - cursor.top + 24, g.vh * 0.3));
    expect(notice.height, 'the notice stays below half the window').toBeLessThanOrEqual(g.vh * 0.5 + 1);
  });
}

// A message floats above the notice and never covers it, in the windows where the notice is nearly all there is (walkthrough 4 item 12).
for (const c of [
  { width: 800, height: 600 },
  { width: 400, height: 700 },
  { width: 1440, height: 500 },
]) {
  test(`a toast sits under the notice, not over it: ${c.width}x${c.height}`, async ({ page }) => {
    await page.setViewportSize(c);
    await page.goto('/?mockDawMismatch=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await expect(page.locator('#brec-setup')).toBeVisible();
    // The open-project dialog opens by itself; the narrator closes it and reads on with the chip above the footer.
    const dialog = page.getByRole('dialog', { name: 'REAPER has a different project open' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    // Any message will do: Next bookmark with none says so as a toast.
    await page.keyboard.press('Alt+BracketRight');
    const toast = statuses(page).getByText('No bookmarks yet.').first();
    await expect(toast).toBeVisible();
    const notice = (await page.locator('#brec-setup').boundingBox())!;
    const hit = (await toast.boundingBox())!;
    // No slot is kept for a toast (#4227): it floats over the page and stands above the bars along the bottom, the notice among them (`--toast-clear`), at every height.
    expect(hit.y + hit.height, 'the toast ends where the notice begins').toBeLessThanOrEqual(notice.y + 1);
    // Below the top bar (#4246).
    // The top bar's bottom edge, where the shell draws one (the Booth fills the window and has none: then the top of <main>).
    const barBottom = await page.evaluate(() => {
      const bar = document.querySelector('#main-content > header');
      return bar ? bar.getBoundingClientRect().bottom : document.getElementById('main-content')!.getBoundingClientRect().top;
    });
    expect(hit.y, 'the toast is below the top bar').toBeGreaterThanOrEqual(barBottom - 1);
    const topmost = await page.evaluate(() => {
      const el = document.querySelector('#brec-setup')!;
      const r = el.getBoundingClientRect();
      const points = [
        [r.left + 8, r.top + 8],
        [r.right - 8, r.top + 8],
        [r.left + 8, r.bottom - 8],
        [r.right - 8, r.bottom - 8],
      ];
      return points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
    });
    expect(topmost, 'nothing is drawn over the notice at its corners').toBe(true);
  });
}

// Alignment audit XBO-4, XBO-27, XBO-5, R4BO2-1: the notice is drawn in the text column at the page gutter, so the side panel beside it
// runs down to the footer; the footer does not draw the reason a third time; the top bar's setup chip warns as the notice does.
for (const c of [
  { width: 1440, height: 900, column: true },
  { width: 1024, height: 768, column: false },
  { width: 768, height: 1024, column: false },
]) {
  test(`the notice sits in the text column and is said once: ${c.width}x${c.height}`, async ({ page }) => {
    await page.setViewportSize(c);
    await page.goto('/?mockDawMismatch=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    const dialog = page.getByRole('dialog', { name: 'REAPER has a different project open' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    await expect(page.locator('#brec-setup')).toBeVisible();
    const g = await page.evaluate(() => {
      const r = (e: Element | null) => (e ? e.getBoundingClientRect() : null);
      const notice = r(document.querySelector('#brec-setup'));
      const panel = r(document.getElementById('booth-side'));
      const footer = r(document.getElementById('btimer')?.closest('.border-t') ?? null);
      const why = document.getElementById('brec-why');
      return {
        notice: notice && { left: notice.left, right: notice.right },
        panel: panel && { left: panel.left, bottom: panel.bottom, width: panel.width },
        footerTop: footer?.top ?? null,
        whyDrawn: why ? why.getBoundingClientRect().width > 1 : false,
        whyText: why?.textContent ?? '',
        recordDescribedBy: document.querySelector('[aria-describedby="brec-why"]') !== null,
      };
    });
    expect.soft(g.notice!.left, 'the notice starts at the page gutter, as the bars do').toBe(16);
    if (c.column) {
      expect.soft(g.panel && g.footerTop, 'the side panel and the footer are drawn').toBeTruthy();
      expect.soft(Math.abs(g.panel!.bottom - g.footerTop!), 'the side panel runs down to the footer').toBeLessThanOrEqual(1);
      expect.soft(g.notice!.right, 'the notice stays in the text column').toBeLessThanOrEqual(g.panel!.left + 1);
    }
    expect.soft(g.whyDrawn, 'the footer does not draw the reason the notice already gives').toBe(false);
    expect.soft(g.whyText, 'Record keeps its description').toContain('different project open');
    expect.soft(g.recordDescribedBy).toBe(true);
    await expect.soft(page.getByRole('button', { name: /^Recording setup: REAPER, other project/ })).toBeVisible();
  });
}

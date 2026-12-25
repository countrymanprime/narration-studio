import { expect, test, type Page } from '@playwright/test';
import { pickupsDrivers } from './drivers/pickups';
import { settlePage } from './helpers/settle';

// The Pickups page grid and its Pickup session card (alignment audit, #2251), measured in the real app: side by side the two cards end
// at one bottom edge in every state (XPK-6, R4TB-7) and the side column is 19 rem (#4362: at 380 px it left the line a fifth of the window);
// the markers button sits beside Open in Booth (XPK-4); below 1180 px the session is one band above the list (#4362).
async function open(page: Page, state: string, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await pickupsDrivers[state]!(page);
}

const cards = (page: Page) =>
  page.evaluate(() => {
    const box = (el: Element | null) => el!.getBoundingClientRect();
    const table = box(document.querySelector('section[aria-label="Pickups"]'));
    const panel = [...document.querySelectorAll('section')].find((section) => section.querySelector('h2')?.textContent === 'Pickup session')!;
    const booth = [...panel.querySelectorAll('button')].find((button) => /in Booth$/.test(button.textContent ?? ''))!;
    const markers = panel.querySelector('button[aria-label*="as markers in"]')!;
    return {
      tableBottom: Math.round(table.bottom),
      sessionBottom: Math.round(box(panel).bottom),
      sessionWidth: Math.round(box(panel).width),
      sessionHeight: Math.round(box(panel).height),
      boothTop: Math.round(box(booth).top),
      markersTop: Math.round(box(markers).top),
    };
  });

test('Pickups / side by side, the two cards share a bottom edge in every state and the side column is 19 rem / desktop', async ({ page }) => {
  for (const state of ['list', 'scoped', 'empty', 'unreadable', 'loading']) {
    await open(page, state, 1440, 900);
    const seen = await cards(page);
    expect(seen.tableBottom, `${state}: the cards end together`).toBe(seen.sessionBottom);
    expect(seen.sessionWidth, `${state}: the side column width`).toBe(304);
    expect(seen.markersTop, `${state}: the markers button is beside Open in Booth`).toBe(seen.boothTop);
  }
});

test('Pickups / stacked, the session is one band above the list / small-desktop', async ({ page }) => {
  await open(page, 'list', 1024, 768);
  const seen = await cards(page);
  expect(seen.sessionBottom, 'above the list').toBeLessThan(seen.tableBottom);
  expect(seen.sessionHeight, 'one row, title and all').toBeLessThanOrEqual(80);
  expect(seen.markersTop, 'the markers button is beside Open in Booth').toBe(seen.boothTop);
});

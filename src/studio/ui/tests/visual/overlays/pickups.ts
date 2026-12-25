import { expect, type Page } from '@playwright/test';
import { clickCase, hoverCase, type OverlayCase } from '../helpers/overlayGuardFor';

const list = (page: Page) => page.getByRole('region', { name: 'Pickups' });
const addButton = (page: Page) => list(page).getByRole('button', { name: 'Add a pickup by hand' });
const rows = (page: Page) => page.locator('tr[data-pk]');

// A point on a pickup line that nothing covers. The Add popover lies over much of the list at narrow widths, and a press aimed at a fixed corner of the first line
// landed on the popover: it went through only when Playwright's retries happened to scroll it clear, and timed out when they did not (#3326). No scroll is made
// while a line shows below or above the popover, so the popover stays where it opened.
async function pointOnAnUncoveredLine(page: Page): Promise<{ x: number; y: number }> {
  const find = () =>
    page.evaluate(() => {
      for (const row of document.querySelectorAll('tr[data-pk]')) {
        const box = row.getBoundingClientRect();
        const x = box.left + 4;
        for (let y = Math.min(box.bottom, window.innerHeight) - 4; y > Math.max(box.top, 0); y -= 4) {
          if (row.contains(document.elementFromPoint(x, y))) return { x, y };
        }
      }
      return null;
    });
  let point = await find();
  if (!point) {
    await rows(page).first().scrollIntoViewIfNeeded();
    await expect.poll(async () => (point = await find()), { message: 'a pickup line shows clear of the popover', timeout: 2000 }).not.toBeNull();
  }
  return point!;
}

// Pickups' overlays: the context menu on a line, the Add popover, the chapter stepper's menu, the Check recordings dialog and the hint on
// a line's last icon. The row menu is also opened over the Add popover. (The Add popover is not a shell overlay, so it is listed here.)
export const pickupsCases: OverlayCase[] = [
  {
    name: 'context menu on a line',
    kind: 'context-menu',
    open: async (page) => {
      await rows(page).first().click({ button: 'right' });
      await page.locator('[role="menu"]:visible').last().waitFor({ timeout: 2000 });
    },
  },
  {
    name: 'context menu on a line over the Add popover',
    kind: 'context-menu',
    over: {
      name: 'Add popover',
      open: async (page) => {
        await addButton(page).click();
        await page.locator('[data-popover-popup]').waitFor();
      },
    },
    open: async (page) => {
      const { x, y } = await pointOnAnUncoveredLine(page);
      await page.mouse.click(x, y, { button: 'right' });
      await page.locator('[role="menu"]:visible').last().waitFor({ timeout: 2000 });
    },
  },
  clickCase('Add a pickup by hand', 'popover', addButton),
  clickCase('chapter stepper menu', 'menu', (page) => list(page).getByRole('button', { name: /^Chapter: .*\. Change chapter$/ }), {
    viewports: ({ height }) => height >= 500,
  }),
  clickCase('Check recordings', 'dialog', (page) => list(page).getByRole('button', { name: /Check recordings/ })),
  hoverCase('hint on Remove from pickups', (page) => rows(page).first().getByRole('button', { name: 'Remove from pickups' })),
];

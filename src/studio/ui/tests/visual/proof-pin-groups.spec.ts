import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4799: no pin lies over another. The first note's pin is drawn inwards from the edge, so a note a little after it is grouped with it, the selected one
// among them, and the group says which notes it holds.
test.use({ viewport: { width: 1440, height: 900 } });

type Listed = { findings: { time_range?: unknown }[] };

/** Chapter 1 with its first two timed notes at 0:00 and 0:01.5, a few pixels apart as pins. */
async function chapter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const host = window as unknown as { __NARRATION_MOCK_BASE__: { findingsList: (query: unknown) => Promise<Listed> } };
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      findingsList: async (query: unknown) => {
        const listed = await host.__NARRATION_MOCK_BASE__.findingsList(query);
        let timed = 0;
        return {
          ...listed,
          findings: listed.findings.map((finding) => {
            if (!finding.time_range) return finding;
            const at = timed++;
            return at < 2 ? { ...finding, time_range: { start: at * 1.5, end: at * 1.5 + 1 } } : finding;
          }),
        };
      },
    };
  });
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
}

test('two notes close at the start are one group that names both, and each press reaches the next', async ({ page }) => {
  await chapter(page);
  const wave = page.getByRole('group', { name: /^Chapter waveform/ });
  const group = wave.locator('[data-cluster]');
  await expect(group).toHaveAccessibleName('2 notes: 00:00:00.000 (selected), 00:00:01.500');
  await expect(group).toHaveAttribute('aria-pressed', 'true');
  await group.hover();
  await expect(page.getByRole('tooltip')).toHaveText('2 notes: 00:00:00.000 (selected), 00:00:01.500');
  await group.click();
  await expect(group).toHaveAccessibleName('2 notes: 00:00:00.000, 00:00:01.500 (selected)');
  await expect(page.locator('aside[aria-label="Note"] h2')).toHaveText('00:00:01.500');
  await group.press('Enter');
  await expect(page.locator('aside[aria-label="Note"] h2')).toHaveText('00:00:00.000');
  // No pin lies over another.
  const boxes = await wave
    .locator('[data-pin], [data-cluster]')
    .evaluateAll((all) => all.map((pin) => pin.getBoundingClientRect()).map((box) => [box.left, box.right]));
  boxes.sort((a, b) => a[0]! - b[0]!);
  for (let at = 1; at < boxes.length; at += 1) expect(boxes[at]![0]! - boxes[at - 1]![0]!).toBeGreaterThanOrEqual(16);
});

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
  for (let at = 1; at < boxes.length; at += 1) expect(boxes[at]![0]! - boxes[at - 1]![0]!).toBeGreaterThanOrEqual(24);
});

/** Chapter 1 with a note every three seconds, zoomed out to the whole of its ten minutes. */
async function crowded(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Note = { id: string; time_range?: unknown };
    const host = window as unknown as { __NARRATION_MOCK_BASE__: { findingsList: (query: unknown) => Promise<{ findings: Note[] }> } };
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      findingsList: async (query: unknown) => {
        const listed = await host.__NARRATION_MOCK_BASE__.findingsList(query);
        const one = listed.findings.find((finding) => finding.time_range)!;
        return {
          ...listed,
          findings: Array.from({ length: 200 }, (_, at) => ({ ...one, id: `${one.id}-${at}`, time_range: { start: at * 3, end: at * 3 + 1 } })),
        };
      },
    };
  });
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  const zoom = page.getByRole('button', { name: 'Zoom out' });
  for (let n = 0; n < 8 && (await zoom.isEnabled()); n += 1) await zoom.click();
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test(`a crowded chapter zoomed right out keeps its groups apart and says where the selected note is, at ${size.width} x ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await crowded(page);
    // The pointer away from the navigation rail, which opens on hover.
    await page.mouse.move(size.width - 10, size.height / 2);
    const wave = page.getByRole('group', { name: /^Chapter waveform/ });
    const marks = wave.locator('[data-pin], [data-cluster]');
    const count = await marks.count();
    expect(count).toBeGreaterThan(5);
    const middles = await marks.evaluateAll((all) => all.map((mark) => mark.getBoundingClientRect()).map((box) => box.left + box.width / 2));
    for (let at = 1; at < middles.length; at += 1) expect(middles[at]! - middles[at - 1]!).toBeGreaterThanOrEqual(23.5);
    for (let at = 0; at < count; at += 1) await marks.nth(at).click({ trial: true, timeout: 4000 });
    // Press a group in the middle: the one with the selected look stands at the selected note's time, to within a target.
    await marks.nth(Math.floor(count / 2)).click();
    const selected = wave.locator('[aria-pressed="true"]');
    await expect(selected).toHaveCount(1);
    const [hours, minutes, seconds] = (await page.locator('aside[aria-label="Note"] h2').innerText()).split(':').map(Number);
    const total = Number(await page.getByRole('slider', { name: 'Window end' }).getAttribute('aria-valuemax'));
    const box = await wave.boundingBox();
    const mark = await selected.boundingBox();
    const at = box!.x + ((hours! * 3600 + minutes! * 60 + seconds!) / total) * box!.width;
    expect(Math.abs(mark!.x + mark!.width / 2 - at)).toBeLessThanOrEqual(24);
  });
}

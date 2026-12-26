import { expect, test, type Page } from '@playwright/test';

// #3732: a re-read that fails is said in a message, so the dialog's buttons do not move; an off button's reason opens below the footer.
const boxes = async (page: Page) => {
  const dialog = page.getByRole('dialog');
  return {
    dialog: (await dialog.boundingBox())!,
    again: (await dialog.getByRole('button', { name: 'Check again' }).boundingBox())!,
    link: (await dialog.getByRole('button', { name: 'Link track' }).boundingBox())!,
  };
};

async function booth(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.addInitScript(() => {
    const host = window as unknown as { __fail?: boolean; __NARRATION_MOCK_BASE__: { chapterTrackMatch: (id: string) => Promise<unknown> } };
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      chapterTrackMatch: async (id: string) => {
        if (host.__fail) throw new Error('The file was busy.');
        return host.__NARRATION_MOCK_BASE__.chapterTrackMatch(id);
      },
    };
  });
  await page.setViewportSize(size);
  await page.goto('/booth?mockReaperState=no_link');
  await page.getByRole('dialog').getByRole('combobox').waitFor({ timeout: 20_000 });
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test(`a Check again that fails twice moves nothing and covers no button, ${size.width}x${size.height}`, async ({ page }) => {
    await booth(page, size);
    const before = await boxes(page);
    await page.evaluate(() => ((window as unknown as { __fail: boolean }).__fail = true));
    const message = page.getByText('The REAPER tracks could not be read again: The file was busy. The last ones are shown.');
    for (let press = 0; press < 2; press += 1) {
      await page.getByRole('dialog').getByRole('button', { name: 'Check again' }).click();
      await expect(message).toHaveCount(1);
      await expect(page.getByRole('dialog').getByRole('combobox')).toBeVisible();
      await expect.poll(() => boxes(page)).toEqual(before);
    }
    const toast = (await message.boundingBox())!;
    for (const box of [before.again, before.link]) {
      const apart = toast.x >= box.x + box.width || box.x >= toast.x + toast.width || toast.y >= box.y + box.height || box.y >= toast.y + toast.height;
      expect(apart).toBe(true);
    }
  });
}

test("an off Link track's reason covers neither the status line nor Check again, 960x640", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      chapterTrackMatch: () => new Promise(() => {}),
    };
  });
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/booth?mockReaperState=no_link');
  const dialog = page.getByRole('dialog');
  const link = dialog.getByRole('button', { name: 'Link track' });
  await link.waitFor({ timeout: 20_000 });
  await expect(link).toHaveAttribute('aria-disabled', 'true');
  await link.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  const above = async () => {
    const hint = (await tip.boundingBox())!;
    const line = (await dialog.getByText(/Not checked yet|Last checked/).boundingBox())!;
    const again = (await dialog.getByRole('button', { name: 'Check again' }).boundingBox())!;
    return [line, again].filter(
      (box) => !(hint.x >= box.x + box.width || box.x >= hint.x + hint.width || hint.y >= box.y + box.height || box.y >= hint.y + hint.height),
    ).length;
  };
  await expect.poll(above).toBe(0);
});

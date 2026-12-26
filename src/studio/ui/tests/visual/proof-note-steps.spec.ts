import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4799: from a note with no time, Previous, Next and the arrow keys go on to its neighbours in the list, also when the zoomed waveform shows none of
// them and "In view" lists that note alone.
test.use({ viewport: { width: 1440, height: 900 } });

type Listed = { findings: { time_range?: unknown }[] };

/** Proof on chapter 1 with its note with no time at `place` in the host's list, chosen, and the waveform zoomed until the list holds it alone. */
async function aloneInView(page: Page, place: number) {
  await page.addInitScript((at) => {
    const host = window as unknown as { __NARRATION_MOCK_BASE__: { findingsList: (query: unknown) => Promise<Listed> } };
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      findingsList: async (query: unknown) => {
        const page = await host.__NARRATION_MOCK_BASE__.findingsList(query);
        // The timed notes are moved to the chapter's first seconds, so a window at its end holds none of them.
        const timed = page.findings.filter((finding) => finding.time_range).map((finding, n) => ({ ...finding, time_range: { start: n, end: n + 1 } }));
        const untimed = page.findings.filter((finding) => !finding.time_range);
        return { ...page, findings: [...timed.slice(0, at), ...untimed, ...timed.slice(at)] };
      },
    };
  }, place);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  const rows = page.locator('section[aria-label="Notes"] tbody tr[data-row]');
  const untimed = rows.filter({ has: page.getByRole('cell', { name: '—', exact: true }) });
  await untimed.click();
  const zoom = page.getByRole('button', { name: 'Zoom in' });
  for (let n = 0; n < 6 && (await zoom.isEnabled()); n += 1) await zoom.click();
  await page.getByRole('slider', { name: 'Window', exact: true }).press('End');
  await expect(rows).toHaveCount(1);
  return {
    rows,
    heading: page.locator('aside[aria-label="Note"] h2'),
    previous: page.getByRole('button', { name: 'Previous note' }),
    next: page.getByRole('button', { name: 'Next note' }),
  };
}

for (const { where, place, previous, next } of [
  { where: 'first', place: 0, previous: false, next: true },
  { where: 'in the middle', place: 2, previous: true, next: true },
  { where: 'last', place: 3, previous: true, next: false },
]) {
  test(`with a note with no time ${where}, the buttons and the arrow keys reach its neighbours`, async ({ page }) => {
    const proof = await aloneInView(page, place);
    const untimed = await proof.heading.innerText();
    await expect(proof.previous).toBeEnabled({ enabled: previous });
    await expect(proof.next).toBeEnabled({ enabled: next });
    for (const [button, key, on] of [
      [proof.previous, 'ArrowUp', previous],
      [proof.next, 'ArrowDown', next],
    ] as const) {
      if (!on) continue;
      // The button, and back by choosing the note again from the list it is in.
      await button.click();
      await expect(proof.heading).not.toHaveText(untimed);
      await (button === proof.previous ? proof.next : proof.previous).click();
      await expect(proof.heading).toHaveText(untimed);
      // The arrow key from the note's row.
      await proof.rows.filter({ hasText: '—' }).first().press(key);
      await expect(proof.heading).not.toHaveText(untimed);
      await page.keyboard.press(key === 'ArrowUp' ? 'ArrowDown' : 'ArrowUp');
      await expect(proof.heading).toHaveText(untimed);
    }
  });
}

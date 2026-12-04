import type { Locator, Page } from '@playwright/test';

/**
 * The drawn toasts stand in a stack outside the live regions (`ToastRegion`'s `data-toast-stack`); the live regions hold only their read-out lines, which say the same
 * words for a moment after a toast shows. These find what a sighted narrator sees: a drawn error toast, or the page's own alerts, never a read-out line.
 */
const DRAWN_ERRORS = '[data-toast-stack] > [data-tone="error"], [role="alert"]:not([data-toast-region] *)';
/** A drawn information toast, or the page's own status lines, never a toast's read-out line (`DRAWN_ERRORS`). */
const DRAWN_STATUSES = '[data-toast-stack] > [data-tone="info"], [role="status"]:not([data-toast-region] *)';

/** What `page.getByRole('alert')` found when the drawn toasts were in the live regions. */
export const alerts = (page: Page): Locator => page.locator(DRAWN_ERRORS);
/** What `page.getByRole('status')` found when the drawn toasts were in the live regions. */
export const statuses = (page: Page): Locator => page.locator(DRAWN_STATUSES);

/**
 * The page's controls under the drawn toasts, found by hit-testing every 4 px of each toast with the stack hidden, so what is hit is what the toast stands over. A label
 * that labels nothing, plain text and a row nobody presses are not controls; a toast may stand over them.
 */
export const controlsUnderToasts = (): string[] => {
  const region = document.querySelector<HTMLElement>('[data-toast-region]');
  if (!region) return [];
  const boxes = [...region.querySelectorAll<HTMLElement>('[data-tone]')].map((t) => t.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  const control =
    'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="slider"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"], label, tr[data-row], tr[aria-selected], [role="row"][aria-selected]';
  const was = region.style.visibility;
  region.style.visibility = 'hidden';
  const hit = new Set<string>();
  for (const r of boxes)
    for (let y = r.top + 1; y < r.bottom - 1; y += 4)
      for (let x = r.left + 1; x < r.right - 1; x += 4) {
        const el = document.elementFromPoint(x, y)?.closest(control);
        if (!el || (el instanceof HTMLLabelElement && el.control === null)) continue;
        hit.add(`${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)}`);
      }
  region.style.visibility = was;
  return [...hit];
};

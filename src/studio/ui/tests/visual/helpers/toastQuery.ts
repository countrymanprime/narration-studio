import type { Locator, Page } from '@playwright/test';

/**
 * The drawn toasts stand in a stack outside the live regions (`ToastRegion`'s `data-toast-stack`); the live regions hold only their read-out lines, which say the same
 * words for a moment after a toast shows. These find what a sighted narrator sees: a drawn error toast, or the page's own alerts, never a read-out line.
 */
export const DRAWN_ERRORS = '[data-toast-stack] > [data-tone="error"], [role="alert"]:not([data-toast-region] *)';
/** A drawn information toast, or the page's own status lines, never a toast's read-out line (`DRAWN_ERRORS`). */
export const DRAWN_STATUSES = '[data-toast-stack] > [data-tone="info"], [role="status"]:not([data-toast-region] *)';

/** What `page.getByRole('alert')` found when the drawn toasts were in the live regions. */
export const alerts = (page: Page): Locator => page.locator(DRAWN_ERRORS);
/** What `page.getByRole('status')` found when the drawn toasts were in the live regions. */
export const statuses = (page: Page): Locator => page.locator(DRAWN_STATUSES);

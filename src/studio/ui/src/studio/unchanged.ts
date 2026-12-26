/** `next`, or `held` itself when they say the same: a list or record read again unchanged starts nothing over that hangs on it, such as a selection. */
export const unchanged = <T>(held: T, next: T): T => (JSON.stringify(held) === JSON.stringify(next) ? held : next);

import { calc, type Calc } from './progress';

/** A real `Calc` with some fields set by hand, so a test fixes the dates or hours it asserts on without casting a partial object. */
export function calcOf(overrides: Partial<Calc> = {}): Calc {
  return { ...calc([], new Date(2026, 9, 1), null, 0), ...overrides };
}

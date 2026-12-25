import type { AxeDebt } from './lib/validators';

// Accessibility rules an app state is KNOWN to violate under axe (the visual suite runs axe on every captured state, see
// docs/operations/ci-and-releases.md). Each entry says which rule, why it is not fixed now and where the fix is tracked. This is an escape hatch,
// not a default: an entry hides a real failure, so the list may only shrink (`MAX_AXE_DEBT_RULES` in src/visualSuite.test.ts
// caps it), and an entry fails the run when its rule stops being reported, so it cannot outlive its violation. The baseline
// it started from (report-only, UI_AXE=1, 235 captures): 533 elements over 50 captures before two fixes made on the way (the
// unnamed chapter bookmark toggle and the project picker with no main landmark or heading), 122 elements over 44 captures after,
// all of it in four rules and none of it colour contrast. #155's nested-interactive entries (overlapping
// highlights nesting one role=button mark inside another) were fixed rather than carried as debt, and the last entry, a
// hover hint outside the landmarks (#157), is now a reasoned exemption in lib/validators.ts (`isExemptAxeNode`).
//
// Kept apart from the capture machinery under lib/, and reached by the capture through `axeDebt` in app.drivers.ts.

export const AXE_DEBT: AxeDebt[] = [];

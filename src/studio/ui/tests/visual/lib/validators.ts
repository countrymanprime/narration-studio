// Pure checks over what one visual-suite run captured. Kept free of Playwright
// and Node APIs so they are unit-tested by Vitest (src/visualSuite.test.ts) and
// reused unchanged by the whole-run checks in run-checks.ts.
import type { LayoutHit, LayoutRule } from './layoutScan';

// One axe rule that a page reported in one capture (the run's violations, grouped by rule).
export interface AxeFinding {
  // axe's rule id, for example "color-contrast".
  rule: string;
  impact: string | null;
  // What axe says to do about it (its `help` text), so a failure explains itself.
  help: string;
  // How many elements broke the rule in this capture.
  nodes: number;
  // Selectors of the first few of them (AXE_TARGET_LIMIT).
  targets: string[];
}

// Rules a state is KNOWN to violate, each with the reason and where the fix belongs: the app-state counterpart of a
// story's A11Y_DEBT. An escape hatch, not a default: an entry hides a real failure, so it needs a reason, the list may only
// shrink (the project's test caps its length), and it is checked like sameAs: it fails when the rule stops being reported.
export interface AxeDebt {
  page: string;
  state: string;
  rules: string[];
  reason: string;
  // Viewports the entry covers; omitted means every viewport the row is captured at.
  viewports?: string[];
}

// An absolutely positioned element under the app root whose containing block escaped the shell (its offsetParent is
// <body> or null, so it lays out and scrolls against the document instead of the app's own scroll container).
export interface EscapedAbsolute {
  // A short CSS-ish path to the element, for a failure to point at.
  selector: string;
  // getBoundingClientRect().bottom at capture time, in document px.
  bottom: number;
}

// Opt-in for the vertical-overflow and escaped-absolute checks. A project declares
// `documentScroll = 'locked'` from its drivers once every page scrolls inside the shell's own scroll container and the
// document itself never scrolls; there is no per-row escape hatch, because a real escape belongs to every window
// size and zoom level, not one row's problem.
export type DocumentScrollMode = 'locked';

export interface CaptureRecord {
  page: string;
  state: string;
  viewport: string;
  // sha256 of the PNG bytes. Identifies a file; it is NOT how two screenshots are
  // compared, because sub-pixel anti-aliasing changes bytes without changing the picture.
  hash: string;
  // The image shrunk to a small greyscale grid (see SIGNATURE_WIDTH/HEIGHT). Coarse on purpose:
  // it only forgives anti-aliasing jitter on declared sameAs pairs, it never proves two states differ or match.
  signature: number[];
  // Largest per-channel standard deviation of the pixels (0-255 scale). A
  // uniform image (blank page, white screen of death) has ~0.
  maxChannelStdev: number;
  // documentElement.scrollWidth - clientWidth at capture time.
  overflowPx: number;
  // documentElement.scrollHeight - clientHeight at capture time. Recorded regardless of documentScroll, like overflowPx;
  // only fails the capture when the project opts in.
  overflowYPx: number;
  // Absolutely positioned elements under the app root whose containing block is the document, found regardless of
  // documentScroll; only fails the capture when the project opts in.
  escapedAbsolutes: EscapedAbsolute[];
  // Width of the narrowest text-like control on screen at capture time, or null when there was none. Not a check on
  // its own (checkControlWidths is); it is what a threshold is calibrated from, and the teardown prints the run's minimum.
  narrowestControlPx: number | null;
  // What axe reported for this capture, grouped by rule; undefined when axe did not run (it is off unless the project
  // declares axeDebt or a run sets UI_AXE=1), an empty list when it ran and found nothing.
  axe?: AxeFinding[];
  // What the alignment rules found (lib/layoutScan.ts), declared in layout-debt.ts or not; undefined in a record written before they ran.
  layout?: LayoutHit[];
}

export interface SameAsDeclaration {
  // "<page>/<state>" this state is expected to render identically to.
  of: string;
  reason: string;
  // Viewports the equivalence holds at; omitted means every viewport.
  viewports?: string[];
}

// A visible control a person types into or picks from, as measured in the page.
export interface ControlMeasurement {
  // Its accessible name (aria-label, label text, placeholder, name), so a failure says which control.
  label: string;
  // "select", "textarea" or "input[<type>]".
  kind: string;
  // getBoundingClientRect().width in CSS px.
  width: number;
}

// Controls a row declares narrow on purpose (a two-digit number box). Checked, not trusted: it fails when the control is
// no longer narrow, like sameAs. Needs a reason.
export interface NarrowControlsDeclaration {
  // Accessible names (ControlMeasurement.label) of the controls that may be narrower than the minimum.
  labels: string[];
  reason: string;
  // Viewports the allowance covers; omitted means every viewport the row is captured at.
  viewports?: string[];
}

export interface DeclaredState {
  page: string;
  state: string;
  sameAs?: SameAsDeclaration;
}

export interface DuplicateGroup {
  viewport: string;
  states: string[];
}

export interface StaleSameAs {
  state: string;
  of: string;
  viewport: string;
}

export const SIGNATURE_WIDTH = 64;
export const SIGNATURE_HEIGHT = 36;
// Largest per-cell brightness difference (0-255) still treated as the same picture: above
// anti-aliasing noise, below a tooltip or a changed control.
const SIGNATURE_TOLERANCE = 3;
const BLANK_STDEV_THRESHOLD = 1;
export const OVERFLOW_TOLERANCE_PX = 1;
const VERTICAL_OVERFLOW_TOLERANCE_PX = 1;
// Narrower than this, a text box or select cannot show a value or be operated (a hex colour is six characters and a
// select needs its arrow). Flat, not a fraction of the container: the failure it exists for is a control squeezed to a
// sliver by a layout, and the smallest legitimate control (a colour hex box beside its swatch) is more than twice this.
export const MIN_CONTROL_WIDTH_PX = 64;
// <input> types that are not text-like: a swatch, a check box or a slider is small by design (it is not measured).
export const NON_TEXT_INPUT_TYPES: readonly string[] = ['color', 'checkbox', 'radio', 'range', 'file', 'hidden', 'button', 'submit', 'reset', 'image'];

const stateKey = (page: string, state: string): string => `${page}/${state}`;

export function isSameImage(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((cell, index) => Math.abs(cell - (b[index] ?? Number.NaN)) <= SIGNATURE_TOLERANCE);
}

export function findBlankCaptures(records: readonly CaptureRecord[]): CaptureRecord[] {
  return records.filter((record) => record.maxChannelStdev < BLANK_STDEV_THRESHOLD);
}

// Problems for one capture's vertical-overflow measurement and escaped-absolute scan. Both are recorded on every capture
// (see CaptureRecord), but only fail it when the project opts into documentScroll: 'locked' - a project that has not
// finished getting every page onto one scroll container is not held to it yet.
export function checkDocumentScroll(overflowYPx: number, escaped: readonly EscapedAbsolute[], mode: DocumentScrollMode | undefined): string[] {
  if (mode !== 'locked') return [];
  const problems: string[] = [];
  if (overflowYPx > VERTICAL_OVERFLOW_TOLERANCE_PX)
    problems.push(`the document scrolls vertically by ${overflowYPx}px - the page area should be the only scroll container`);
  for (const element of escaped)
    problems.push(
      `escaped the shell's containing block: ${element.selector} is absolutely positioned but lays out against the document (bottom ${element.bottom}px) - give its container position: relative`,
    );
  return problems;
}

function declaresSameAs(declared: readonly DeclaredState[], key: string, otherKey: string, viewport: string): boolean {
  return declared.some((entry) => {
    if (stateKey(entry.page, entry.state) !== key || entry.sameAs?.of !== otherKey) return false;
    return !entry.sameAs.viewports || entry.sameAs.viewports.includes(viewport);
  });
}

// Two states that render byte-identical at the same viewport are a screenshot
// that documents nothing new - typically a driver that silently no-ops - unless
// a catalog row says on purpose that one is the same as the other. Exact bytes,
// not a fuzzy match: a coarse comparison cannot tell a few-pixel glyph change
// (Play -> Pause) from anti-aliasing noise, and a missed real difference is worse
// than a missed duplicate.
export function findUndeclaredDuplicates(records: readonly CaptureRecord[], declared: readonly DeclaredState[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  for (const viewport of new Set(records.map((record) => record.viewport))) {
    const clusters: CaptureRecord[][] = [];
    for (const record of records.filter((candidate) => candidate.viewport === viewport)) {
      const cluster = clusters.find((members) => members[0]?.hash === record.hash);
      if (cluster) cluster.push(record);
      else clusters.push([record]);
    }
    for (const members of clusters) {
      if (members.length < 2) continue;
      const keys = members.map((member) => stateKey(member.page, member.state));
      const undeclared = keys.filter((key) => !keys.some((other) => other !== key && declaresSameAs(declared, key, other, viewport)));
      // One member is the "original"; the rest must each point at a sibling.
      if (undeclared.length > 1) groups.push({ viewport, states: undeclared });
    }
  }
  return groups;
}

// A sameAs declaration is an allowlist entry; an allowlist only stays honest if
// it fails when the two states start rendering differently. Anti-aliasing noise
// (isSameImage) is forgiven here - and only here - so a declared pair does not
// fail the run over sub-pixel jitter.
export function findStaleSameAs(records: readonly CaptureRecord[], declared: readonly DeclaredState[]): StaleSameAs[] {
  const byViewportAndKey = new Map<string, CaptureRecord>();
  for (const record of records) byViewportAndKey.set(`${record.viewport}::${stateKey(record.page, record.state)}`, record);

  const stale: StaleSameAs[] = [];
  for (const entry of declared) {
    if (!entry.sameAs) continue;
    const key = stateKey(entry.page, entry.state);
    for (const viewport of new Set(records.map((record) => record.viewport))) {
      if (entry.sameAs.viewports && !entry.sameAs.viewports.includes(viewport)) continue;
      const mine = byViewportAndKey.get(`${viewport}::${key}`);
      const theirs = byViewportAndKey.get(`${viewport}::${entry.sameAs.of}`);
      if (mine && theirs && mine.hash !== theirs.hash && !isSameImage(mine.signature, theirs.signature))
        stale.push({ state: key, of: entry.sameAs.of, viewport });
    }
  }
  return stale;
}

// A control in the layout but narrower than the minimum has collapsed: it shrinks rather than overflows, so the sideways-
// overflow check never sees it. A width of 0 counts (it is still in the layout); a control that is not rendered at all
// is never measured in the first place.
export function findCollapsedControls(
  controls: readonly ControlMeasurement[],
  allowed: readonly string[] = [],
  minWidth: number = MIN_CONTROL_WIDTH_PX,
): ControlMeasurement[] {
  return controls.filter((control) => control.width < minWidth && !allowed.includes(control.label));
}

// Two controls with one name (a repeated row of fields, or unlabelled inputs that fall back to their tag) would share an
// allowance and hide each other's collapse. The second and later ones are numbered ("Model (2)") so a failure and a
// narrowControls entry each address one control.
export function disambiguateLabels(controls: readonly ControlMeasurement[]): ControlMeasurement[] {
  const seen = new Map<string, number>();
  return controls.map((control) => {
    const count = (seen.get(control.label) ?? 0) + 1;
    seen.set(control.label, count);
    return count === 1 ? control : { ...control, label: `${control.label} (${count})` };
  });
}

// What to report for one capture: each collapsed control, and each declared-narrow control that is not narrow any more
// (or is no longer on the page). A declaration limited to other viewports is neither applied nor checked here.
export function checkControlWidths(
  controls: readonly ControlMeasurement[],
  declared: NarrowControlsDeclaration | undefined,
  viewport: string,
  minWidth: number = MIN_CONTROL_WIDTH_PX,
): string[] {
  const applies = declared !== undefined && (!declared.viewports || declared.viewports.includes(viewport));
  const allowed = applies ? declared.labels : [];
  const problems = findCollapsedControls(controls, allowed, minWidth).map(
    (control) =>
      `collapsed control: "${control.label}" (${control.kind}) is ${control.width}px wide at ${viewport}, under the ${minWidth}px minimum - fix the layout, or declare narrowControls (labels and a reason) on the row in state-catalog.ts`,
  );
  if (!applies) return problems;
  for (const label of declared.labels) {
    const stillNarrow = controls.some((control) => control.label === label && control.width < minWidth);
    if (!stillNarrow)
      problems.push(`narrowControls no longer holds at ${viewport}: "${label}" is not narrower than ${minWidth}px any more - remove it from the declaration`);
  }
  return problems;
}

// A one-line control on screen (a text box, a select, a button), measured for the row check: `parent` numbers its parent element, so
// controls with the same number are siblings.
export interface RowControl {
  name: string;
  parent: number;
  top: number;
  height: number;
}

// Two sibling controls whose centres are this close are on one row.
const ROW_CENTRE_TOLERANCE_PX = 3;
// Controls on one row differ in height by no more than this (the alignment audit's rule A6, "controls on one row have one height").
const ROW_HEIGHT_TOLERANCE_PX = 1.5;

// Sibling controls on one row whose heights differ: a 40.8 px select beside a 36 px button reads as misaligned (alignment audit cause C).
// One problem per pair, naming both and their heights.
export function findMixedRowHeights(controls: readonly RowControl[], viewport: string): string[] {
  const byParent = new Map<number, RowControl[]>();
  for (const control of controls) byParent.set(control.parent, [...(byParent.get(control.parent) ?? []), control]);
  const problems: string[] = [];
  for (const siblings of byParent.values())
    siblings.forEach((a, i) =>
      siblings.slice(i + 1).forEach((b) => {
        const oneRow = Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) <= ROW_CENTRE_TOLERANCE_PX;
        if (oneRow && Math.abs(a.height - b.height) > ROW_HEIGHT_TOLERANCE_PX)
          problems.push(
            `mixed control heights on one row at ${viewport}: "${a.name}" is ${a.height}px and "${b.name}" is ${b.height}px - give both the control height (--control-height)`,
          );
      }),
    );
  return problems;
}

// The capture whose narrowest control is the narrowest of the run (undefined when no capture had one): what the
// threshold is calibrated against, printed once by the teardown.
export function findNarrowestControl(records: readonly CaptureRecord[]): (CaptureRecord & { narrowestControlPx: number }) | undefined {
  let narrowest: (CaptureRecord & { narrowestControlPx: number }) | undefined;
  for (const record of records) {
    if (record.narrowestControlPx === null) continue;
    if (!narrowest || record.narrowestControlPx < narrowest.narrowestControlPx) narrowest = { ...record, narrowestControlPx: record.narrowestControlPx };
  }
  return narrowest;
}

// How many selectors of a rule's offending elements a finding lists (enough to find them, not a page of markup).
const AXE_TARGET_LIMIT = 3;

// The part of axe's `results.violations` this suite reads (kept structural so nothing here imports axe-core).
export interface RawAxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: { target: unknown[] }[];
}

// A node's target is a selector path: a plain array of selectors, or nested arrays where the element sits in a shadow root
// or a frame. Read it as one string.
function targetText(target: unknown[]): string {
  return target.flat(Infinity).map(String).join(' ');
}

// The two places where an axe rule is wrong about this app's popups (#157), and no wider. The suite drops these nodes before
// it counts them, so they are neither failures nor debt.
//
// - `region` ("all content should be in a landmark") on a hover hint. A hint is portalled to <body> on purpose: inside <main>
//   it would be clipped by the page's scrolling, and hidden from assistive technology behind a modal, where a dialog's own
//   hints must still show. A portal counts only when everything it holds is a `tooltip`, so a menu or any other popup still
//   fails; so does a hint with a control or a picture in it, which is more than a hint.
// - `aria-hidden-focus` on Base UI's focus guards: invisible spans that are focusable so the library can catch Tab leaving a
//   popup and move focus on, and hidden so they are never announced. Nothing can rest on one.
//
// Runs in the browser (capture.ts adds its source to the page), so it must not refer to anything outside itself.
export function isExemptAxeNode(rule: string, element: Element): boolean {
  if (rule === 'aria-hidden-focus') return element.matches('span[data-base-ui-focus-guard]');
  if (rule !== 'region') return false;
  const more = 'button, a[href], input, select, textarea, img, [role="button"], [role="img"], [tabindex]:not([data-base-ui-focus-guard])';
  // The library gives a popup itself `tabindex="-1"`, so only what is inside it, or inside the portal beside it, counts.
  if ([...element.querySelectorAll(more)].some((node) => !node.matches('[role="tooltip"]'))) return false;
  if (element.matches('[role="tooltip"]')) return true;
  if (!element.matches('[data-base-ui-portal]')) return false;
  const text = (node: Element) => (node.textContent ?? '').trim();
  const hints = [...element.querySelectorAll('[role="tooltip"]')];
  return hints.length > 0 && text(element) === hints.map(text).join('');
}

// Sorted by rule id, so two runs over the same page produce the same record.
export function summariseAxeViolations(violations: readonly RawAxeViolation[]): AxeFinding[] {
  return violations
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact ?? null,
      help: violation.help,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, AXE_TARGET_LIMIT).map((node) => targetText(node.target)),
    }))
    .sort((a, b) => a.rule.localeCompare(b.rule));
}

function debtApplies(entry: AxeDebt, page: string, state: string, viewport: string): boolean {
  return entry.page === page && entry.state === state && (!entry.viewports || entry.viewports.includes(viewport));
}

// What to report for one capture: each rule the page violates that nothing declares, and each declared rule that the page no
// longer violates (an entry is an allowlist entry, and an allowlist only stays honest if it fails when it stops being
// needed). An entry limited to other viewports is neither applied nor checked here.
export function checkAxeFindings(findings: readonly AxeFinding[], debt: readonly AxeDebt[], page: string, state: string, viewport: string): string[] {
  const declared = debt.filter((entry) => debtApplies(entry, page, state, viewport));
  const allowed = new Set(declared.flatMap((entry) => entry.rules));
  const problems = findings
    .filter((found) => !allowed.has(found.rule))
    .map(
      (found) =>
        `accessibility: axe "${found.rule}" (${found.impact ?? 'no impact given'}) on ${found.nodes} node${found.nodes === 1 ? '' : 's'} at ${viewport}: ${found.help} - e.g. ${found.targets.join(', ')} - fix the page, or declare axeDebt (rules and a reason) for this state in the project's drivers`,
    );
  const reported = new Set(findings.map((found) => found.rule));
  for (const rule of allowed) {
    if (!reported.has(rule)) problems.push(`axeDebt no longer holds at ${viewport}: axe does not report "${rule}" any more - remove it from the declaration`);
  }
  return problems;
}

export type AxeMode = 'off' | 'report' | 'gate';

// Whether axe runs on the app's states and whether a violation fails the capture. Off unless the project declares an
// `axeDebt` list in its drivers (the gate: any violation the list does not declare fails) or a run sets UI_AXE. UI_AXE=1 is
// the report-only baseline (nothing fails; the teardown prints what axe found), UI_AXE=0 skips it for a quick local run and
// UI_AXE=gate forces the gate for a project with no list yet. A mistyped value throws: a typo must not silently turn a gate off.
export function resolveAxeMode(env: string | undefined, projectDeclaresDebt: boolean): AxeMode {
  if (env === undefined || env === '') return projectDeclaresDebt ? 'gate' : 'off';
  if (env === '0') return 'off';
  if (env === '1') return 'report';
  if (env === 'gate') return 'gate';
  throw new Error(`UI_AXE must be 0 (off), 1 (report only) or gate, got "${env}"`);
}

// What is wrong with the axe mode of a run on CI: the gate a project declared (`axeDebt`) was switched off (UI_AXE=0) or
// turned into a report (UI_AXE=1), so a green run proves nothing about accessibility. Those values are for a developer's
// shell; a leftover in a CI environment must not pass quietly. `env` is the UI_AXE value, passed in to keep this pure.
export function checkAxeModeForCi(mode: AxeMode, projectDeclaresDebt: boolean, onCi: boolean, env: string | undefined): string[] {
  if (!onCi || !projectDeclaresDebt || mode === 'gate') return [];
  return [`UI_AXE=${env ?? ''} runs axe as "${mode}" on CI, but this project declares axeDebt: unset UI_AXE so the gate runs`];
}

export interface AxeRunSummary {
  // Captures axe ran on.
  captures: number;
  // Of those, the ones with at least one violation.
  withViolations: number;
  // Offending elements over the whole run.
  nodes: number;
  // Per rule, worst first: nodes over the run and how many captures reported it.
  byRule: { rule: string; nodes: number; captures: number }[];
}

// The report-only baseline (UI_AXE=1): how much axe finds across the app's states before any of it is gated.
export function summariseAxeRun(records: readonly CaptureRecord[]): AxeRunSummary {
  const measured = records.filter((record) => record.axe !== undefined);
  const byRule = new Map<string, { nodes: number; captures: number }>();
  for (const record of measured) {
    for (const found of record.axe ?? []) {
      const total = byRule.get(found.rule) ?? { nodes: 0, captures: 0 };
      byRule.set(found.rule, { nodes: total.nodes + found.nodes, captures: total.captures + 1 });
    }
  }
  return {
    captures: measured.length,
    withViolations: measured.filter((record) => (record.axe ?? []).length > 0).length,
    nodes: [...byRule.values()].reduce((sum, total) => sum + total.nodes, 0),
    byRule: [...byRule.entries()].map(([rule, total]) => ({ rule, ...total })).sort((a, b) => b.nodes - a.nodes || a.rule.localeCompare(b.rule)),
  };
}

// An alignment rule an app state is KNOWN to break (layout-debt.ts): the state, the widths, the rule, the element (the end of the
// hit's path) and the defect as measured, for whoever fixes it.
export interface LayoutDebt {
  page: string;
  state: string;
  viewports: string[];
  rule: LayoutRule;
  element: string;
  defect: string;
}

// What to report for one capture: each alignment hit no entry declares, and each entry for this capture that nothing hits any more (a
// declared defect that is gone must leave the list, as an axe entry must).
export function checkLayoutHits(hits: readonly LayoutHit[], debt: readonly LayoutDebt[], page: string, state: string, viewport: string): string[] {
  const declared = debt.filter((entry) => entry.page === page && entry.state === state && entry.viewports.includes(viewport));
  const covers = (entry: LayoutDebt, hit: LayoutHit) => entry.rule === hit.rule && hit.where.endsWith(entry.element);
  const problems = hits
    .filter((hit) => !declared.some((entry) => covers(entry, hit)))
    .map(
      (hit) =>
        `alignment rule ${hit.rule} at ${viewport}: ${hit.where}: ${hit.detail} - fix the page (docs/research/alignment-audit.md#alignment-rules), or declare it in tests/visual/layout-debt.ts`,
    );
  for (const entry of declared)
    if (!hits.some((hit) => covers(entry, hit)))
      problems.push(
        `layoutDebt no longer holds at ${viewport}: ${entry.rule} on ${entry.element} is not found any more - remove the entry from layout-debt.ts`,
      );
  return problems;
}

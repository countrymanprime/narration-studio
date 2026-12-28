import { useEffect, useRef, useState } from 'react';
import { MACRO_NAME_CHARACTERS, macroNameProblem } from '../../api/macroName';
import type { ExportPlan } from '../../types';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { Field } from '../primitives/Field';
import { Panel } from '../primitives/Panel';
import { Pill } from '../primitives/Pill';
import { SectionLabel } from '../primitives/SectionLabel';
import { StatusBadge } from '../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { Tooltip } from '../primitives/Tooltip';
import { fileName } from './useExportJobs';
import { plural } from '../../plural';
import { hasVisibleText } from '../../visibleText';
import { useExitGuard } from '../../studio/drafts/exitGuard';

const CHAIN_LABEL = 'FX chain this render runs';
const MUTED = { color: 'var(--text-muted)' };
/** What the digest binds (#2932's review): a hint, not a sentence in the dialog. Since #2995 it binds each effect's settings and
 * each track's mute, solo and routing, not only names, order and on/off. */
const CHAIN_SCOPE = "Covers effect settings, order and on/off, and tracks' mute, solo and routing; not automation or presets";

/** "N effects on M tracks and the master": what the list holds, said on screen before it scrolls (#2932's walkthrough). */
function chainCount(chain: ExportPlan['chain']): string {
  const effects = chain.reduce((sum, track) => sum + (track.fx ?? []).length, 0);
  if (effects === 0) return 'Signal order: no effects';
  const tracks = chain.filter((track) => !track.master && (track.fx ?? []).length > 0).length;
  const master = chain.some((track) => track.master && (track.fx ?? []).length > 0);
  const on = [tracks > 0 ? `${plural(tracks, 'track')}` : '', master ? 'the master' : ''].filter(Boolean).join(' and ');
  // A bypassed effect far down a long list is counted here, where it is seen first (round 2 walkthrough on #2932).
  const off = chain.reduce((sum, track) => sum + (track.fx ?? []).filter((fx) => !fx.enabled).length, 0);
  return `Signal order: ${plural(effects, 'effect')} on ${on}${off > 0 ? `, ${off} switched off` : ''}`;
}

/**
 * A name from the narrator's project as the dialog draws it: a format or control character (a bidirectional override, a zero-width
 * space) is shown as its code, so a name cannot reverse or hide what it says (the host drops them too, chain.go's chainName). A name
 * with no readable letter, number, punctuation or symbol left, or none at all, is `blank` ("Track", "(unnamed)"), as the host's rule
 * (qa on #2932, B2 and B3; round 2, N2 and N3).
 */
function visibleName(raw: string | null | undefined, blank: string): string {
  const shown = (raw ?? '').replace(/[\p{Cf}\p{Cc}]/gu, (char) => `<U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>`);
  return hasVisibleText(shown) ? shown : blank;
}

/** How much of a tall first row must show for it to count as in view: a couple of lines of its text. */
const TALL_ROW_SHOWN = 32;
/** The observer answers at every tenth of the row, so a resize that hides or shows half of it is heard. */
const VIEW_STEPS = Array.from({ length: 11 }, (_, i) => i / 10);

/**
 * The DAW chain the render runs, as the host read it for this plan (threat model row 5o, #2932), first in the dialog: it is what the
 * narrator approves. A line says how many effects on how many tracks, in signal order; then one numbered row per plug-in, every
 * track with FX top to bottom and then the master, which carries a Master badge from its flag (a track the narrator named "Master"
 * is plain text). A bypassed plug-in has an Off badge. Capped to its own scroll; with no FX anywhere one row says so.
 */
/** Which way the chain's first row lies from what the dialog shows of it: the middle of the row against the middle of the box every scrolling ancestor leaves it. */
function sideOf(row: Element): 'above' | 'below' {
  const at = row.getBoundingClientRect();
  let top = 0;
  let bottom = window.innerHeight;
  for (let node = row.parentElement; node; node = node.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(node).overflowY)) continue;
    const box = node.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  return at.top + at.height / 2 > (top + bottom) / 2 ? 'below' : 'above';
}

function ChainList({
  chain,
  onView,
}: {
  chain: ExportPlan['chain'] | null | undefined;
  /** Whether the first row is in view, and which way it lies when it is not. */
  onView: (inView: boolean, side: 'above' | 'below') => void;
}) {
  const tracks = chain ?? [];
  const rows = tracks.flatMap((track) => (track.fx ?? []).map((fx) => ({ master: track.master, track: track.name, fx })));
  // Whether the chain's first row is in view. At a small window (320x300, or 400% zoom) it is below the dialog's visible body while
  // Approve is in view, so a pointer over the body says so (round 3 on #2932: Approve is never held, since at 400% zoom the body can
  // be 0 px tall and a held Approve would be a dead end). It is watched for as long as the dialog is open, so the pointer follows a
  // resize (round 4, N3). The row counts as in view when half of it shows, or a few lines of a row taller than that (M5), never a
  // sliver (round 4, N4). Without IntersectionObserver (jsdom) nothing is reported.
  const first = useRef<HTMLSpanElement>(null);
  const report = useRef(onView);
  report.current = onView;
  useEffect(() => {
    const row = first.current?.closest('tr');
    if (!row || typeof IntersectionObserver === 'undefined') return;
    let inView = true;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        inView = entry.isIntersecting && (entry.intersectionRatio >= 0.5 || (entry.intersectionRect?.height ?? 0) >= TALL_ROW_SHOWN);
        report.current(inView, sideOf(row));
      },
      { threshold: VIEW_STEPS },
    );
    observer.observe(row);
    // The observer is silent while the row stays out of view, and a scroll or a resize can carry the row from below what shows to above it in one step: the side is read again.
    const again = () => (inView ? undefined : report.current(false, sideOf(row)));
    document.addEventListener('scroll', again, { capture: true, passive: true });
    window.addEventListener('resize', again);
    return () => {
      observer.disconnect();
      document.removeEventListener('scroll', again, { capture: true });
      window.removeEventListener('resize', again);
    };
  }, []);
  return (
    <div data-decision-critical="">
      {/* The "i" follows the count's last word, so it stays beside the text when the line wraps (round 3 ux). */}
      <SectionLabel as="p" className="mt-2 [&_button]:scroll-mb-11">
        {chainCount(tracks)}{' '}
        <span className="inline-flex align-middle normal-case">
          <Tooltip label="What this approval covers" text={CHAIN_SCOPE} />
        </span>
      </SectionLabel>
      <Panel flush scroll label={CHAIN_LABEL} className="mt-1 max-h-[min(20rem,45vh)]">
        <Table label={CHAIN_LABEL} columns={['3rem', 'minmax(0,1fr)', 'minmax(0,1.5fr)']}>
          <TableHead>
            <TableRow>
              <TableHeader>#</TableHeader>
              <TableHeader>Track</TableHeader>
              <TableHeader>Effect</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell>
                  <span ref={first} />
                </TableCell>
                <TableCell>All tracks and the master</TableCell>
                <TableCell>No FX</TableCell>
              </TableRow>
            ) : (
              rows.map(({ master, track, fx }, index) => (
                // Keyed by position: two tracks can share a name (every unnamed one is "Track").
                <TableRow key={index}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <span ref={index === 0 ? first : undefined}>{index + 1}</span>
                  </TableCell>
                  <TableCell className="break-words">
                    {master ? (
                      <>
                        <span aria-hidden="true">
                          <StatusBadge tone="info" label="Master" />
                        </span>
                        <span className="sr-only">Master track</span>
                      </>
                    ) : (
                      <bdi>{visibleName(track, 'Track')}</bdi>
                    )}
                  </TableCell>
                  <TableCell className="break-words">
                    <bdi style={fx.enabled ? undefined : MUTED}>{visibleName(fx.name, '(unnamed)')}</bdi>
                    {!fx.enabled && (
                      <>
                        {' '}
                        <span aria-hidden="true">
                          <StatusBadge tone="neutral" label="Off" />
                        </span>
                        <span className="sr-only">Off, bypassed: will not run</span>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}

// The macro name of this session's last export the host started with one, offered again the next time a row needs a macro: the
// host never keeps one (each render's approval is the narrator's own), but retyping it for every export would be a chore. A name
// the host refused is never kept.
let lastMacro = '';

/**
 * The narrator's approval of one Master & encode with a mastering row that makes their DAW render (`plan.needsApproval`). It draws
 * the host's own plan (ExportPlan): the row, and each file with the DAW region it renders from when the row renders regions, in a
 * list capped to its own scroll. For a row that applies the narrator's effect macro (`plan.needsMacro`) it asks which, and checks
 * the name with the host's rule (macroName.ts) before sending, staying open on a name the host could not run. Approve sends the
 * approval with this one start (the macro only to a row that needs one); nothing keeps it, so the next export asks again. Focus
 * opens on Cancel, the safe answer, so the question stays in view at any height; while the start waits nothing can be pressed.
 */
export function MasteringApprovalDialog({
  plan,
  pending,
  onApprove,
  onCancel,
  returnFocus,
}: {
  plan: ExportPlan;
  pending: boolean;
  /** Sends the approval; answers whether the export started. */
  onApprove: (macro: string) => Promise<boolean>;
  onCancel: () => void;
  returnFocus?: () => HTMLElement | null;
}) {
  const [offeredMacro] = useState(plan.needsMacro ? lastMacro : '');
  const [macro, setMacro] = useState(offeredMacro);
  const leave = useExitGuard(undefined, macro.trim() !== offeredMacro, 'the macro name');
  const [problem, setProblem] = useState<string>();
  // Whether the chain's first row is out of view: then a chip over the body's bottom edge names it and brings it into view.
  const [chainBelow, setChainBelow] = useState(false);
  // Which way it lies then: below what shows when the dialog opens in a short window, above once the narrator has scrolled past it.
  const [chainSide, setChainSide] = useState<'above' | 'below'>('above');
  const chainRef = useRef<HTMLDivElement>(null);
  const effects = (plan.chain ?? []).reduce((sum, track) => sum + (track.fx ?? []).length, 0);
  const off = (plan.chain ?? []).reduce((sum, track) => sum + (track.fx ?? []).filter((fx) => !fx.enabled).length, 0);
  // The pointer: how many effects are above, and how many of them are off (round 3 walkthrough), or that there are
  // none (round 4, N5). Pressing it brings the first effect itself into view, not the chain's top, which at a short body would show
  // only the count (round 4, N2), and puts the keyboard on the chain's list, which stays when the pointer goes.
  const chainList = () => chainRef.current?.querySelector<HTMLElement>('[role="group"]');
  const showChain = () => {
    chainRef.current?.querySelector('tbody tr')?.scrollIntoView({ block: 'nearest' });
    chainList()?.focus({ preventScroll: true });
  };
  // A pointer that goes while it has the keyboard (the window grew) takes the keyboard out of the dialog with it: it goes to the
  // chain's list, which the pointer named. Focus anywhere else in the dialog stays where it is (round 5, B2).
  // The pointer is drawn while the first effect is out of view, and not while the approval is being sent.
  const pointerShown = chainBelow && !pending;
  const wasBelow = useRef(pointerShown);
  useEffect(() => {
    const went = wasBelow.current && !pointerShown;
    wasBelow.current = pointerShown;
    const dialog = chainRef.current?.closest('[role="alertdialog"]');
    const active = document.activeElement;
    if (went && dialog && (active === null || !active.isConnected || !dialog.contains(active))) chainList()?.focus({ preventScroll: true });
  }, [pointerShown]);
  // What the chip over the body says, and its hint: the whole sentence the pointer used to carry as a third button.
  const where = effects === 0 ? `Chain ${chainSide}: no effects` : `${plural(effects, 'effect')} ${chainSide}${off > 0 ? `, ${off} off` : ''}`;
  const whereHint =
    effects === 0 ? `See the chain ${chainSide}: no effects` : `See the ${plural(effects, 'effect')} ${chainSide}${off > 0 ? `, ${off} switched off` : ''}`;

  const regions = plan.items.some((item) => item.region !== '');
  const count = plural(plan.items.length, 'file');
  const listLabel = regions ? 'Files and the regions they render' : 'Files to master';
  const approve = () => {
    if (!plan.needsMacro) {
      void onApprove('');
      return;
    }
    const name = macro.trim();
    const refusal = macroNameProblem(name);
    if (refusal) {
      setProblem(refusal);
      return;
    }
    void onApprove(name).then((started) => {
      if (started) lastMacro = name;
    });
  };
  return (
    <ConfirmDialog
      title="Approve this render?"
      body={`${plan.label} masters ${count} for this export only.`}
      confirmLabel="Approve and master"
      confirm={approve}
      // Once sent, the name is no longer unsaved: closing an overdue question asks nothing about it (#4913).
      cancel={() => (pending ? onCancel() : leave(onCancel))}
      pending={pending}
      focusCancel
      returnFocus={returnFocus}
    >
      {/* The chain first: it is what the narrator approves, so it is in view under the question at 360x500 (qa on #2932, B1). */}
      {plan.provider === 'daw' && (
        <div ref={chainRef}>
          <ChainList
            chain={plan.chain}
            onView={(inView, side) => {
              setChainBelow(!inView);
              setChainSide(side);
            }}
          />
        </div>
      )}
      <Panel flush scroll label={listLabel} className="mt-2 max-h-[14rem]">
        <Table label={listLabel} columns={regions ? ['minmax(0,1fr)', 'minmax(0,1fr)'] : ['minmax(0,1fr)']}>
          <TableHead>
            <TableRow>
              <TableHeader>File</TableHeader>
              {regions && <TableHeader>Region</TableHeader>}
            </TableRow>
          </TableHead>
          <TableBody>
            {plan.items.map((item) => (
              <TableRow key={item.path}>
                {/* Each name is isolated, so a direction override in a title cannot reorder the cell beside it. */}
                <TableCell className="break-words">
                  <bdi>{fileName(item.path)}</bdi>
                </TableCell>
                {regions && (
                  <TableCell className="break-words">
                    <bdi>{item.region}</bdi>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
      {plan.needsMacro && (
        <div className="mt-3">
          <Field
            label="Macro"
            value={macro}
            onChange={(value) => {
              setMacro(value);
              setProblem(undefined);
            }}
            disabled={pending}
            // While the name is refused its error says the rule, so the hint, which says it too, steps aside until the name changes.
            hint={problem ? undefined : `Its name as Audacity's Macro Manager lists it: ${MACRO_NAME_CHARACTERS}.`}
            error={problem}
          />
        </div>
      )}
      {/* Room under the last list for the pointer, always there so nothing moves when the pointer comes or goes: at the scroll's end the last file's row is whole above the chip
          (without it the chip sat on that row's region at every scroll position, qa on #3870). */}
      {plan.provider === 'daw' && <div aria-hidden="true" className="h-7" />}
      {/* The pointer to a chain that is out of view floats over the bottom edge of the body and takes no room: as a third button it wrapped the action row onto a second
          line the moment it appeared, and the body lost 42 px (#3605 item 4). A zero-height sticky row, last in the body, so it rides the body's bottom edge. */}
      {/* While the approval is being sent the pointer is not drawn: a dimmed chip over the list let the row under it show through its label. */}
      {pointerShown && (
        // 8 px above the body's bottom edge wherever the body is scrolled, as the mock drew it: at the scroll's end the row's own place is above the body's bottom padding
        // (1 rem; 0.5 rem at 400 px of height or less), so there it is moved down by the difference, with the opposite margin under it so the content's height is unchanged.
        <div
          data-chain-pointer
          className="pointer-events-none sticky bottom-2 z-10 mt-2 -mb-2 flex h-0 items-end justify-center [@media(max-height:400px)]:my-0"
        >
          <span className="pointer-events-auto">
            <Pill
              look="filter"
              action
              raised
              icon={chainSide === 'above' ? 'showAbove' : 'showBelow'}
              label={where}
              title={whereHint}
              active={false}
              onClick={showChain}
            />
          </span>
        </div>
      )}
    </ConfirmDialog>
  );
}

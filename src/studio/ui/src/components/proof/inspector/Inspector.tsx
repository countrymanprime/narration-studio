import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { QuietWindow } from '../../../quietWindow';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useToastClearance } from '../../../hooks/useToastClearance';
import { MAX_REVIEW_NOTE_LENGTH, shownFindingNoteType } from '../../../api/contracts/findings';
import type { Finding, FindingReviewStatus } from '../../../types';
import { Button } from '../../primitives/Button';
import { Field } from '../../primitives/Field';
import { SectionLabel } from '../../primitives/SectionLabel';
import { categoryLabel, noteTime, repeatOf, retakeSentence } from '../findingFormat';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { fixKindOf, savedMessage, type FixKind } from '../resolution';
import { DecisionButtons } from './DecisionButtons';
import { PutOldReadBack } from './PutOldReadBack';
import { DIFF_CLASS, quoteClass } from './quoteStyle';
import { EvidenceChangedBanner } from './EvidenceChangedBanner';
import { FindingThread, type FindingThreadApi } from './FindingThread';
import { evidenceQuotes, parseMarkup, type MarkupNode } from './evidenceQuotes';
import { InspectorActions, type InspectorActionsApi } from './InspectorActions';
import { NoteSteps } from './NoteSteps';
import { TrimGap, trimmableGap, type PressedTrim } from './TrimGap';
import { useShownEvidence, type InspectorApi } from './useShownEvidence';

/** What the Inspector asks of the host: the two reads of `useShownEvidence`, the Go to of the icon row and the thread's changes. */
export type InspectorHostApi = InspectorApi & InspectorActionsApi & FindingThreadApi;

/** A part is held in place only while what is held takes no more than this share of the window's height: more (a short window, or big text) would hide the controls scrolled behind it (#3158, #3231). */
const BAND_PIN_MAX_SHARE = 0.4;

/** Whether the band, with the head when it is held too, is short enough against the window to stay in place; follows them as their text wraps and the window as it is resized. */
function useBandPinned(band: { current: HTMLElement | null }, head?: { current: HTMLElement | null }): boolean {
  const [pinned, setPinned] = useState(true);
  useEffect(() => {
    const parts = [band.current, head?.current].filter((part): part is HTMLElement => Boolean(part));
    if (parts.length === 0) return;
    const measure = () => setPinned(parts.reduce((sum, part) => sum + part.getBoundingClientRect().height, 0) <= window.innerHeight * BAND_PIN_MAX_SHARE);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    parts.forEach((part) => observer?.observe(part));
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [band, head]);
  return pinned;
}

/** The counter shows only for the last stretch of the note's limit. */
const COUNTER_FROM = MAX_REVIEW_NOTE_LENGTH - 100;

function Markup({ nodes }: { nodes: MarkupNode[] }) {
  return nodes.map((node, index) => {
    if (typeof node === 'string') return node;
    const Tag = node.tag;
    return (
      <Tag key={index} className={node.tag === 'b' ? 'font-semibold' : node.tag in DIFF_CLASS ? DIFF_CLASS[node.tag as keyof typeof DIFF_CLASS] : undefined}>
        <Markup nodes={node.children} />
      </Tag>
    );
  });
}

/** What the script says and what was heard: read-only text on the card's raised fill, never a field's border (alignment audit R4TB-5). */
function Quote({ label, markup, which }: { label: string; markup: string; which: 'script' | 'heard' }) {
  return (
    <>
      <SectionLabel>{label}</SectionLabel>
      <p data-quote={which} className={quoteClass('raised')}>
        {markup === '' ? (
          <span className="text-[var(--text-muted)]">{which === 'heard' ? 'Nothing heard' : 'Nothing in the script'}</span>
        ) : (
          <Markup nodes={parseMarkup(markup)} />
        )}
      </p>
    </>
  );
}

/** What a press in the panel is about to do to the selected note. */
export type InspectorMove = { kind: 'decision' | 'reopen' } | { kind: 'step'; delta: -1 | 1 };

/**
 * The rebuilt Inspector for one note: the time and type, the steps, the DAW and link actions, what the script says against what was heard,
 * the decision with its optional note, and the check's confidence. It reads no store and imports no router: the note, the host
 * reads and the handlers come in as props, and `useShownEvidence` keeps what the narrator was shown against the latest evidence, so a
 * decision made after a re-check is refused until they read what changed. `around` (the note's paragraph and its neighbours, research
 * note A5) and `spot` (the takes at this note's spot, SN-Q7) render after the quotes, and `typeControl` (SN-Q44) replaces the plain type
 * label; with none of them the Inspector is complete.
 */
export function Inspector({
  finding,
  api,
  order,
  onSelect,
  onChanged,
  onOpenScript,
  onOpenBooth,
  around,
  onOpenEditing,
  spot,
  typeControl,
  decisionGuard,
  onMoving,
  onRefused,
  onHoldTrim,
  onReadAgain,
}: {
  finding: Finding;
  api: InspectorHostApi;
  /** Ids of the notes in the order the narrator steps through them. */
  order: readonly string[];
  onSelect: (id: string) => void;
  /** The note as the host now holds it; `decided` is true when a decision was saved. */
  onChanged: (finding: Finding, decided: boolean) => void;
  onOpenScript: (chapterId: string) => void;
  onOpenBooth: (chapterId: string) => void;
  around?: ReactNode;
  /** Opens a note on Editing: a line said twice is fixed there. Absent: the note offers no link. */
  onOpenEditing?: (chapterId: string, findingId?: string, passageId?: string) => void;
  spot?: ReactNode;
  typeControl?: ReactNode;
  /** The note the page last saved a decision for and the quiet window since, so a press for another note just after is ignored (a double press, a held key). The page holds it: the Inspector remounts for the next note. Absent, nothing is ignored. */
  decisionGuard?: { lastId: { current: string }; window: QuietWindow };
  /** A press that moves to another note, or means to (a decision, Reopen, Previous and Next note), before it does. The page says where the keyboard goes. */
  onMoving?: (move: InspectorMove) => void;
  /** A decision or Reopen that was not saved, once it has answered. */
  onRefused?: () => void;
  /** A trim pressed on this note, for the page to record in the decision's history entry. */
  onHoldTrim?: (id: string, trim: PressedTrim | null) => void;
  /** Reads the page's notes again: a refusal that usually means a re-check changed this one. */
  onReadAgain?: () => void;
}) {
  const overlay = useOverlay();
  const evidence = useShownEvidence({ api, finding, order, onSelect, onChanged });
  const [outcome, setOutcome] = useState<{ message: string; failed: boolean }>();
  const [saving, setSaving] = useState<{ status: FindingReviewStatus; fix?: FixKind }>();
  // Side by side with the list (1180 px and up) the card stands still and the note scrolls inside it, under the head and the icon row, which
  // stay (#4108); stacked under the list, the page scrolls and the decision band is a bar along its bottom that the toasts stand above.
  const band = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const sideBySide = useMediaQuery('(min-width: 1180px)', true);
  const pinned = useBandPinned(band, sideBySide ? head : undefined);
  useToastClearance(band, pinned && !sideBySide);
  const shown = evidence.shown;
  const inert = evidence.change !== null || evidence.isBusy;
  const fix = fixKindOf(shown);
  const quotes = evidenceQuotes(shown);
  const noteLength = [...evidence.note].length;

  const decide = async (status: FindingReviewStatus, chosen?: FixKind) => {
    // A press right after a saved decision is the second half of a double press or a held key: the page has already moved to the next note, so it
    // would decide that one too (#3114).
    if (decisionGuard && decisionGuard.lastId.current !== shown.id && decisionGuard.window.quiet()) return;
    onMoving?.(status === 'unreviewed' ? { kind: 'reopen' } : { kind: 'decision' });
    setOutcome(undefined);
    setSaving({ status, fix: chosen });
    const result = await evidence.decide(status, chosen);
    setSaving(undefined);
    if (result.ok && decisionGuard) {
      decisionGuard.lastId.current = shown.id;
      decisionGuard.window.start();
    }
    if (!result.ok) onRefused?.();
    // A failure floats, where it is seen at any size: a line in the panel can be below the window, with the keyboard on a row (#4892).
    if (!result.ok) overlay.toast(result.message, { tone: 'error', topic: 'proof-decision' });
    setOutcome(result.ok ? { message: savedMessage(status, chosen ?? fix), failed: false } : undefined);
  };
  // A re-check can land while the narrator is down at the takes: the banner that says why the row is off is at the top of the note, so go there.
  const note = useRef<HTMLDivElement>(null);
  const changed = evidence.change !== null;
  useEffect(() => {
    const scroller = note.current;
    if (!changed || !scroller) return;
    scroller.scrollTop = 0;
    if (scroller.parentElement) scroller.parentElement.scrollTop = 0;
  }, [changed]);
  const step = (delta: -1 | 1) => {
    onMoving?.({ kind: 'step', delta });
    const result = evidence.step(delta);
    setOutcome(result.ok ? undefined : { message: result.message, failed: true });
  };

  // A line said twice is a second take, fixed on Editing (issue #2251 item 30): the chapter to open it in.
  const saidTwice = onOpenEditing && repeatOf(shown) ? shown.manuscript?.chapter_id : undefined;
  const heading = shown.time_range ? noteTime(shown.time_range.start) : repeatOf(shown) ? 'Said twice' : categoryLabel(shown.category);
  const retake = Boolean(shown.evidence?.after_last_audio);
  const saidTwiceLine = saidTwice && (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span>
        {retake
          ? (retakeSentence(shown) ?? 'Said twice. The second read is after the last audio, at the end of the chapter.')
          : 'Said twice. The second take is on Editing, where you can keep both, compare them or delete one.'}
      </span>
      <Button
        variant="secondary"
        size="sm"
        disabled={inert}
        onClick={() =>
          // A retake far from its paragraph has no second read marked there: the paragraph's takes list it.
          retake ? onOpenEditing?.(saidTwice, shown.id, shown.manuscript?.span?.paragraph_id) : onOpenEditing?.(saidTwice, shown.id)
        }
      >
        Open in Editing
      </Button>
    </p>
  );

  return (
    <aside
      aria-label="Note"
      // Takes the keyboard when a control inside it goes away (Put the old read back).
      tabIndex={-1}
      // Beside the list: as tall as its card. The note scrolls under the head, or, in a window too short for that, all of it scrolls.
      // The negative margin and padding keep a focus ring at the edge of a scrolling part from being clipped. A scrolling part is positioned, so the
      // screen-reader labels inside it (absolute) scroll with it and never stretch the page.
      className={`relative flex flex-col gap-3 ${sideBySide ? `h-full min-h-0 ${pinned ? '' : '-mx-1 overflow-y-auto px-1'}` : ''}`}
    >
      <div ref={head} className="flex flex-none flex-col gap-3">
        {/* A note with no time has a long name: its head stays on one line, or a wrap would move Hear it (#4108). A time is never cut: with large text its head wraps. */}
        <div className={`flex items-center gap-2 ${shown.time_range ? 'flex-wrap' : ''}`}>
          <h2 className="min-w-0 truncate font-['IBM_Plex_Mono',ui-monospace,monospace] text-base font-semibold" title={heading}>
            {heading}
          </h2>
          {typeControl ?? <span className="text-sm text-[var(--text-muted)]">{shownFindingNoteType(shown)}</span>}
          <NoteSteps canPrev={evidence.canPrev} canNext={evidence.canNext} disabled={evidence.change !== null} onStep={step} />
        </div>
        {/* Right under the head, so Hear it stands in one place for every note, in view (#4108). */}
        <InspectorActions
          finding={shown}
          api={api}
          inert={inert}
          onOpenScript={onOpenScript}
          onOpenBooth={onOpenBooth}
          onReopen={() => void decide('unreviewed')}
          onReadAgain={() => onReadAgain?.()}
        />
      </div>
      <div
        ref={note}
        data-inspector-scroll
        className={`relative flex flex-col gap-3 ${sideBySide && pinned ? '-mx-1 min-h-0 flex-1 overflow-y-auto px-1' : 'flex-none'} ${pinned ? '[&>:not([data-decision-band])_:is(button,a,input,select,textarea)]:scroll-mb-40' : ''}`}
      >
        {evidence.change && <EvidenceChangedBanner change={evidence.change} onUseNewEvidence={evidence.useNewEvidence} />}
        {/* A retake's sentence is the reason for the note, so it stands first (#5114). */}
        {retake && !shown.evidence?.used && saidTwiceLine}
        {retake && shown.evidence?.used ? <PutOldReadBack finding={shown} disabled={inert} onDone={() => onReadAgain?.()} /> : null}
        {quotes && (
          <div className="flex flex-col gap-1">
            <Quote label="Script" markup={quotes.script} which="script" />
            <Quote label="Heard" markup={quotes.heard} which="heard" />
          </div>
        )}
        {around}
        {!retake && saidTwiceLine}
        {spot}
        {trimmableGap(shown) && (
          <TrimGap
            finding={shown}
            inert={inert}
            onTrimmed={async (trim) => {
              onHoldTrim?.(shown.id, trim);
              // The hold ends with this press, so a decision that did not take the trim never leaves it for a later one.
              try {
                await decide('accepted', 'edit');
              } finally {
                onHoldTrim?.(shown.id, null);
              }
            }}
          />
        )}
        {/* The decision is the note's main action, so it stays at the panel's bottom edge while the evidence and the takes above it scroll past (#3114), except when it (with the head, beside the list) would take over 40% of the window (a short window, or large text), where it scrolls with the panel so it never hides a focused control (#3158, #3231). The scroll part's margin keeps a control above the band, a focused one or one scrolled into view, clear of it, not under it. */}
        <div
          ref={band}
          data-decision-band
          className={`z-[1] -mb-3 flex flex-col gap-3 border-t border-[var(--border)] bg-[var(--surface)] py-3 ${pinned ? (sideBySide ? 'sticky bottom-0' : 'sticky bottom-[calc(var(--page-gutter)*-1)] shadow-[-1rem_0_0_var(--surface),1rem_0_0_var(--surface)]') : ''}`}
        >
          <SectionLabel>Decision</SectionLabel>
          <DecisionButtons
            status={shown.review.status}
            fix={fix}
            disabled={inert}
            pendingStatus={saving?.status}
            pendingFix={saving?.fix}
            onDecide={(status, chosen) => void decide(status, chosen)}
          />
        </div>
        <div data-decision-note={shown.id}>
          <Field
            label="Note with the decision (optional)"
            placeholder="Note with the decision (optional)"
            labelHidden
            compact
            textarea
            value={evidence.note}
            onChange={(value) => evidence.setNote([...value].slice(0, MAX_REVIEW_NOTE_LENGTH).join(''))}
            hint={noteLength >= COUNTER_FROM ? `${noteLength} of ${MAX_REVIEW_NOTE_LENGTH}` : undefined}
          />
        </div>
        {outcome?.failed ? (
          <p role="alert" className="text-sm text-[var(--danger-text)]">
            {outcome.message}
          </p>
        ) : (
          <p role="status" className="text-sm empty:hidden">
            {outcome?.message}
          </p>
        )}
        <p className="text-sm text-[var(--text-muted)]" title={shown.confidence == null ? shown.confidence_reason : undefined}>
          {shown.confidence == null ? `No confidence: ${shown.confidence_reason || 'the check gave none.'}` : `Confidence ${shown.confidence.toFixed(2)}`}
        </p>
        <FindingThread finding={shown} api={api} onChanged={(next) => onChanged(next, false)} />
      </div>
    </aside>
  );
}

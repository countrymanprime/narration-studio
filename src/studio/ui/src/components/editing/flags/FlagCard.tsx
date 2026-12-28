import { useEffect, type KeyboardEvent, type ReactNode, useState } from 'react';
import { clock } from '../../../clock';
import { overlay } from '../../../overlay/overlayService';
import { Button } from '../../primitives/Button';
import { Icon } from '../../primitives/Icon';
import { KindChip } from '../../primitives/KindChip';
import type { KindId } from '../../../kinds/kindMap';
import { returnToScript } from '../script/returnToScript';
import type { ChapterDoc, DocItem } from '../model';
import type { DocPara } from '../script/types';
import { AddMarkersButton } from '../../engine/AddMarkers';
import { useFlagActions } from './flagActions';
import { useFlagNote } from './useFlagNote';
import { bare, flagKindId, HEAR_MARGIN, notScoredText } from './flagText';

/** The recogniser's score for a word, as the port gave it: a number, or null with the reason it gave none. */
interface WordScore {
  conf: number | null;
  reason?: string;
}

export interface FlagCardProps {
  doc: ChapterDoc;
  /** The chapter the card is in: the Proof note on the flagged words is read from its notes. */
  chapterId: string;
  /** The paragraph the card sits under. */
  dp: DocPara;
  /** The word's key, or `dup:<paragraph>` for a doubled read. */
  flag: string;
  /** The word’s score; with none given the card says it was not scored. */
  score?: WordScore;
  /** Plays the seconds from `start` to `end` of the chapter; null while there is no audio. */
  hear: ((start: number, end: number) => void) | null;
  /** Records words as read (see `useAcceptWords`). */
  accept: (keys: string[]) => void | Promise<boolean>;
  onClose: () => void;
}

const NOT_YET = 'Not available yet';
const NO_AUDIO = 'There is no audio for this chapter to play.';

interface Shape {
  kind: KindId;
  pill: string;
  title: ReactNode;
}

function Confidence({ it, score }: { it: DocItem; score: WordScore }) {
  const heard = `heard at ${clock(it.t0 ?? 0, { full: true })}`;
  return (
    <p className="m-0 flex gap-2 text-[length:var(--font-size-sm)] text-[var(--text-muted)]">
      <span className="tracking-wide uppercase">Confidence</span>
      <span className="font-mono text-[var(--text)]">
        {score.conf === null ? `${notScoredText(score.reason)} · ${heard}` : `${Math.round(score.conf * 100)}% · ${heard}`}
      </span>
    </p>
  );
}

/** Add marker on the Proof note that names the flagged words: the note is read when the card opens, and with none there is nothing to put a marker on. */
function FlagMarker({ doc, chapterId, keys }: { doc: ChapterDoc; chapterId: string; keys: readonly string[] }) {
  const note = useFlagNote(doc, chapterId, keys);
  return (
    <AddMarkersButton
      size="sm"
      target={{ kind: 'finding', id: note && note !== 'unreadable' ? note : '' }}
      reason={
        note === undefined
          ? 'Reading the notes on Proof.'
          : note === 'unreadable'
            ? 'Could not read the notes on Proof.'
            : note === null
              ? 'No note on Proof names these words, so there is nothing to put a marker on.'
              : undefined
      }
    />
  );
}

/**
 * What the app noticed about a word, in a card under its line: a misread (what was heard, how sure), a word not read, a word the recogniser was
 * unsure of, words said and not written, a line read twice. It suggests; the narrator decides, and looking changes nothing. A button whose
 * action a later slice supplies is disabled with “Not available yet” until that slice registers it (`flagActions`).
 */
export function FlagCard({ doc, chapterId, dp, flag, score = { conf: null, reason: 'no_word_scores' }, hear, accept, onClose }: FlagCardProps) {
  const actions = useFlagActions();
  const isDup = flag.startsWith('dup:');
  const it = isDup ? undefined : dp.items.find((i) => i.key === flag);
  const kind = isDup ? 'dup' : it?.st === 'ok' ? 'low' : it?.st;

  const run = !it || it.st !== 'extra' ? [] : doc.items.filter((i) => i.pid === it.pid && i.st === 'extra' && i.run === it.run && !i.cut);
  const dupItems = dp.items.filter((i) => i.dup);

  // The card is about a flagged word: once it is cut or kept (from the card or anywhere) there is nothing left to say.
  const gone = isDup ? dupItems.length > 0 && dupItems.every((i) => i.cut) : !!(it?.cut || it?.accepted);

  const shape: Shape | null = (() => {
    if (gone) return null;
    if (isDup) return { kind: 'repeat', pill: 'Read twice', title: 'The line is read twice' };
    if (!it) return null;
    if (it.st === 'extra') return { kind: flagKindId('extra'), pill: 'Not in the script', title: `Heard “${run.map((i) => bare(i.text)).join(' ')}”` };
    if (it.st === 'miss') return { kind: flagKindId('miss'), pill: 'Not read', title: `The script has “${bare(it.text)}”, it was not heard` };
    if (it.st === 'mis') return { kind: flagKindId('mis'), pill: 'Misread', title: `Heard “${bare(it.heard ?? '')}”, the script says “${bare(it.text)}”` };
    return { kind: flagKindId('low'), pill: 'Low confidence', title: `The recogniser was unsure of “${bare(it.text)}”` };
  })();

  const label = shape ? `${shape.pill}. ${typeof shape.title === 'string' ? shape.title : ''}` : '';
  useEffect(() => {
    if (label) overlay.announce(label);
  }, [label]);

  const [keeping, setKeeping] = useState<string | null>(null);
  // Close it for real once its words are cut or kept, so an Undo brings the flag back and no card, and hand the keyboard on when the
  // card's button took it away (#4055, #4559).
  useEffect(() => {
    if (!gone) return;
    onClose();
    const at = document.activeElement;
    if (!at || at === document.body || at.tagName === 'MAIN') returnToScript()?.focus();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!shape) return null;

  const keys = it?.st === 'extra' ? run.map((i) => i.key) : it ? [it.key] : [];
  const pid = dp.p.id;
  // The card takes its buttons with it: focus goes to the flagged word where it can hold it, else to the script, whose cursor is on it (#4513).
  const close = (): void => {
    onClose();
    const word = flag.startsWith('dup:') ? undefined : document.querySelector<HTMLElement>(`[data-k="${CSS.escape(flag)}"]`);
    word?.focus();
    if (!word || document.activeElement !== word) returnToScript()?.focus({ preventScroll: true });
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  const accepted = (): void => {
    if (keeping === flag) return;
    const taken = accept(keys);
    if (!taken) return close();
    setKeeping(flag);
    // The card closes when the words read as kept (`gone`), which holds even if the page drew it afresh meanwhile. A refusal leaves it
    // open with the focus on its button. A late answer lets go of its own card's button only.
    void taken.then(() => setKeeping((held) => (held === flag ? null : held)));
  };
  const hearIt = (): void => {
    if (!hear || !it || it.t0 == null) return;
    hear(Math.max(0, it.t0 - HEAR_MARGIN), (it.t1 ?? it.t0) + HEAR_MARGIN);
  };
  const hearReason = !hear ? NO_AUDIO : it?.t0 == null ? 'Nothing was recorded for this word.' : undefined;
  // Both reads of a doubled line: the second read with as long again on either side (the first read is next to it, before or after), kept
  // inside the line.
  const second = dupItems.filter((i) => i.t0 != null && !i.cut);
  const bothReason = !hear ? NO_AUDIO : second.length ? undefined : 'Nothing was recorded for the second read.';
  const hearBoth = (): void => {
    if (!hear || !second.length) return;
    const a = second[0].t0 ?? 0;
    const b = second[second.length - 1].t1 ?? a;
    hear(Math.max(dp.start ?? 0, a - (b - a) - HEAR_MARGIN), Math.min(dp.end ?? b, b + (b - a) + HEAR_MARGIN));
  };
  const slot = <T extends unknown[]>(fn: ((...a: T) => void) | undefined, ...args: T): (() => void) | undefined => (fn ? () => fn(...args) : undefined);

  const deleteWords = slot(actions.deleteWords, isDup ? dupItems.map((i) => i.key) : keys);
  const pickup = slot(actions.markForPickup, keys);
  const stack = slot(actions.stackAsTakes, pid);
  const gated = (fn: (() => void) | undefined, then?: () => void) => ({
    disabled: !fn,
    title: fn ? undefined : NOT_YET,
    onClick: () => {
      fn?.();
      then?.();
    },
  });

  return (
    <div
      role="note"
      data-flagcard={kind}
      onKeyDown={onKeyDown}
      className="my-1 ml-[82px] flex max-w-[1000px] flex-col gap-2 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)]"
    >
      <div className="flex flex-nowrap items-center gap-2">
        <KindChip kind={shape.kind} label={shape.pill} />
        <b>{shape.title}</b>
      </div>
      {isDup ? (
        <p className="m-0 text-[var(--text-muted)]">
          {dp.take?.id ?? 'The recording'} reads the line twice. The second read starts at {clock(dupItems[0]?.t0 ?? 0, { full: true })}.
        </p>
      ) : null}
      {it && it.st !== 'miss' ? <Confidence it={it} score={score} /> : null}
      <div className="flex flex-wrap gap-2">
        {isDup ? (
          <>
            <Button size="sm" {...gated(stack)}>
              Stack as 2 takes
            </Button>
            <Button size="sm" variant="secondary" disabled={!!bothReason} title={bothReason} onClick={hearBoth}>
              <Icon name="play" /> Hear both reads
            </Button>
            <Button size="sm" variant="secondary" onClick={close}>
              Leave in place
            </Button>
            <Button size="sm" variant="ghost" {...gated(deleteWords)}>
              Delete second read…
            </Button>
          </>
        ) : (
          <>
            {it?.st !== 'miss' ? (
              <Button size="sm" variant="secondary" disabled={!!hearReason} title={hearReason} onClick={hearIt}>
                <Icon name="play" /> {it?.st === 'extra' ? 'Hear it' : 'Hear the word'}
              </Button>
            ) : null}
            {it?.st === 'extra' ? (
              <>
                <Button size="sm" variant="secondary" pending={keeping === flag} onClick={accepted}>
                  Keep this addition
                </Button>
                <Button size="sm" variant="danger" {...gated(deleteWords)}>
                  Delete words and audio…
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="secondary" pending={keeping === flag} onClick={accepted}>
                  It is right, accept
                </Button>
                <Button size="sm" {...gated(pickup, close)}>
                  Mark for pickup
                </Button>
              </>
            )}
            {/* The one Add marker every page mounts, an icon button where the row is short of room (owner, #2830). */}
            <FlagMarker doc={doc} chapterId={chapterId} keys={keys} />
          </>
        )}
      </div>
    </div>
  );
}

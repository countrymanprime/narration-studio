import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ChapterStatus } from '../../../api/contracts/manuscript';
import { statusTone, type StatusId } from '../../../kinds/statusTone';
import { Button } from '../../primitives/Button';
import { toneColors } from '../../primitives/StatusBadge';
import { SpokenFigure } from '../../primitives/SpokenFigure';
import { hm } from '../../schedule/dates';
import { rankNextUp, type NextItem, type NextUpInputs } from './nextUpRanking';
import type { GoTarget } from './pipelineRows';
import { nameList, plural } from '../../../plural';
import { ChapterNames } from '../ChapterNames';
import { useKeepFocusInside } from '../../../hooks/useKeepFocusInside';
import { isolatedIfRtl } from '../../../visibleText';
import { UNTITLED_CHAPTER } from '../../../chapterHeading';
import { hasVisibleText } from '../../../visibleText';

type Props = {
  inputs: NextUpInputs;
  /** The pickup list could not be read, so an empty list does not mean nothing is left to do. */
  pickupsUnread?: boolean;
  /** The same for the delivery check, whose first failing chapter is an item. */
  deliveryUnread?: boolean;
  /** A list an item comes from is not answered yet, so an empty card does not mean nothing is left to do. */
  reading?: boolean;
  onGo: (target: GoTarget, chapterId?: string) => void;
  /** The stage timer. A timer is started from the item of the chapter being recorded and hidden while one runs. */
  timer: { running: boolean; unavailable?: string; starting?: string; onStart: (chapterId: string, stage: ChapterStatus) => void };
};

/** The Pickup session row spells chapters out only while they are at most this many and read in one line (this many characters); past either it says a count that opens the list. */
const NAMES_SHOWN = 3;
const NAMES_FIT = 40;
const AMBIGUOUS = /\sand\s|\s&\s|,|،|\sو\s/i;

/**
 * The chapters a pickup session covers: named in a sentence while that reads in one line, otherwise a count ("6 chapters") that opens the full headings.
 * A single name too long for the line is shown cut to two lines, so the narrator sees which chapter it is, with the whole of it behind "Full name".
 */
function PickupChapters({ chapters, titles }: { chapters: readonly string[]; titles?: readonly string[] }) {
  // One name for each chapter in the sentence: a blank heading is called what the Script page calls it, and two chapters that would read the same make it a count.
  const spoken = (name: string) => (hasVisibleText(name) ? name.trim() : UNTITLED_CHAPTER);
  const distinct = [...new Set(chapters.map(spoken))];
  const named = nameList(distinct, 'chapter', NAMES_SHOWN);
  // Among two or more, a name that holds the joiner of a list (" and ", a comma, the Arabic "و" and "،") makes "War and Peace and Pride and Prejudice" read as 2, 3 or 4 chapters: that is a count.
  // The sentence names every chapter once: when two chapters would read the same ("Chapter 1" for "Chapter 1 — Part Two" and "Part Three"), it is the count.
  const unambiguous = distinct.length === chapters.length && (chapters.length === 1 || !distinct.some((name) => AMBIGUOUS.test(name)));
  const short = Array.from(named.replace(/[\u2066-\u2069]/g, '')).length <= NAMES_FIT;
  if (unambiguous && short && distinct.length <= NAMES_SHOWN) return <>{named}</>;
  const full = titles && titles.length === chapters.length ? titles : chapters;
  const alone = chapters.length === 1;
  return (
    <span className="flex flex-col items-start gap-0.5">
      {alone ? <LoneName name={distinct[0]!} full={full} /> : <ChapterNames value={plural(chapters.length, 'chapter')} names={full} listLabel={LIST_LABEL} />}
    </span>
  );
}

const LIST_LABEL = 'Chapters with open pickups';

/** One chapter's long name, cut to two lines, with "Full name" only while something is cut: what fits depends on the card's width. */
function LoneName({ name, full }: { name: string; full: readonly string[] }) {
  const text = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const element = text.current!;
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [name]);
  return (
    <>
      <span ref={text} className="line-clamp-2">
        {isolatedIfRtl(name)}
      </span>
      {cut && <ChapterNames value="Full name" names={full} listLabel={LIST_LABEL} />}
    </>
  );
}

/** The status each item is, so its disc is drawn in the tone that status has everywhere: recording is in progress, a pickup session is an open pickup (D10), a failed check fails, a changed chapter is changed. */
const DISC: Record<string, StatusId> = { rec: 'in_progress', pick: 'open_pickup', fail: 'fail' };

function Item({ icon, status, title, sub, children }: { icon: string; status: keyof typeof DISC; title: ReactNode; sub: ReactNode; children: ReactNode }) {
  const tone = statusTone(DISC[status]);
  const colors = toneColors(tone);
  return (
    <li className="flex gap-3 border-t border-[var(--border)] py-3 first:border-t-0">
      <span
        aria-hidden="true"
        data-tone={tone}
        className="mt-0.5 flex size-[1.875rem] flex-none items-center justify-center rounded-lg text-[0.8rem] font-bold"
        style={{ background: colors.fill, color: colors.text }}
      >
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div>
          {/* A heading of any length keeps the item short; the pipeline names the chapter in full. */}
          <span className="line-clamp-3 text-[0.9375rem] leading-[1.35] font-semibold [overflow-wrap:anywhere]">{title}</span>
          <div className="text-[0.8125rem] leading-[1.4] [overflow-wrap:anywhere] text-[var(--text-muted)]">{sub}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </li>
  );
}

function Rendered({ item, onGo, timer }: Omit<Props, 'inputs' | 'pickupsUnread' | 'deliveryUnread' | 'reading'> & { item: NextItem }) {
  switch (item.kind) {
    case 'rec': {
      // "about" belongs before a figure, not before "<": under a minute reads "<0h 01m of finished audio left".
      const leftText = item.hoursLeft === null ? '' : hm(item.hoursLeft);
      const left =
        item.hoursLeft === null ? (
          'recording in progress'
        ) : item.hoursLeft <= 0 ? (
          // The measured length has reached the estimate: there is no time left to give (the percent stays under 100, as the Record cell's does).
          `${item.percent ?? 0}% recorded`
        ) : (
          <>
            {item.percent ?? 0}% recorded · {leftText === '<0h 01m' ? '' : 'about '}
            <span className="whitespace-nowrap">
              <SpokenFigure text={leftText} />
            </span>{' '}
            of finished audio left
          </>
        );
      return (
        <Item icon="●" status="rec" title={`Finish recording ${item.name}`} sub={left}>
          {/* Opening the Booth to read and prepare is navigation; only Record needs the capability (the Booth gates that itself), and why it is
              off is said once, under the header's Start session (alignment audit XPR2-9), not between these two buttons. */}
          <Button variant="primary" size="sm" onClick={() => onGo('booth', item.chapterId)}>
            Open Booth
          </Button>
          {!timer.running && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Start timer on ${item.name}`}
              pending={timer.starting === item.chapterId}
              disabledReason={timer.unavailable ?? ''}
              disabled={timer.starting !== undefined && timer.starting !== item.chapterId}
              onClick={() => timer.onStart(item.chapterId, item.chapterStage)}
            >
              Start timer
            </Button>
          )}
        </Item>
      );
    }
    case 'pick':
      return (
        <Item
          icon="↺"
          status="pick"
          title={`Pickup session · ${plural(item.lines, 'line')}`}
          sub={<PickupChapters chapters={item.chapters} titles={item.titles} />}
        >
          <Button variant="secondary" size="sm" data-focus-fallback onClick={() => onGo('pickups')}>
            Review pickups
          </Button>
        </Item>
      );
    case 'fail':
      return (
        <Item icon="◠" status="fail" title={`${item.tag} fails ${plural(item.fails.length, 'ACX check')}`} sub={item.fails.join(' · ')}>
          <Button variant="secondary" size="sm" onClick={() => onGo('master', item.chapterId)}>
            Inspect failed check
          </Button>
        </Item>
      );
  }
}

/** What to do next, ranked by risk to the due date (the mock's NextUp). */
export function NextUp({ inputs, pickupsUnread = false, deliveryUnread = false, reading = false, onGo, timer }: Props) {
  const unread = [pickupsUnread && 'pickups', deliveryUnread && 'delivery check'].filter(Boolean).join(' and the ');
  const items = rankNextUp(inputs);
  // With Next up empty, focus kept here lands on the wrapper, which shows the global ring (#4309).
  const card = useRef<HTMLDivElement>(null);
  // A narrator who scrolled away stays there when the card takes the keyboard back.
  useKeepFocusInside(card, { preventScroll: true });
  return (
    // As tall as its one line when empty, whichever sentence that is.
    <div ref={card} tabIndex={-1} className="min-h-15">
      {items.length === 0 ? (
        <p className="py-5 text-center text-[0.875rem] text-[var(--text-muted)]">
          {reading ? 'Reading what is next…' : unread ? `The ${unread} could not be read.` : 'Nothing needs you right now.'}
        </p>
      ) : (
        <ol aria-label="Next up">
          {items.map((item) => (
            <Rendered key={item.kind} item={item} onGo={onGo} timer={timer} />
          ))}
        </ol>
      )}
    </div>
  );
}

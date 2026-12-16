import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ChapterStatus } from '../../../api/contracts/manuscript';
import { statusTone, type StatusId } from '../../../kinds/statusTone';
import { Button } from '../../primitives/Button';
import { toneColors } from '../../primitives/StatusBadge';
import { SpokenFigure } from '../../primitives/SpokenFigure';
import { hm } from '../../schedule/dates';
import { rankNextUp, type NextItem, type NextUpInputs } from './nextUpRanking';
import type { GoTarget } from './pipelineRows';
import { nameList, plural } from '../../../plural';
import { Disclosure } from '../../primitives/Disclosure';
import { isolatedIfRtl } from '../../../visibleText';
import { UNTITLED_CHAPTER } from '../../../chapterHeading';
import { hasVisibleText } from '../../../visibleText';

type Props = {
  inputs: NextUpInputs;
  onGo: (target: GoTarget, chapterId?: string) => void;
  /** The stage timer. A timer is started from the item of the chapter being recorded and hidden while one runs. */
  timer: { running: boolean; starting?: string; onStart: (chapterId: string, stage: ChapterStatus) => void };
};

/** The Pickup session row spells chapters out only while they are at most this many and read in one line (this many characters); past either it says a count that opens the list. */
const NAMES_SHOWN = 3;
const NAMES_FIT = 40;
const AMBIGUOUS = /\sand\s|\s&\s|,|،|\sو\s/i;

/**
 * The chapters a pickup session covers: named in a sentence while that reads in one line, otherwise a count ("6 chapters") that opens the full headings,
 * one to a line in a list that scrolls inside the card. Opened by the narrator, never by a hover, so it covers nothing and a screen reader hears the list.
 */
function PickupChapters({ chapters, titles }: { chapters: readonly string[]; titles?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  // One name for each chapter in the sentence and in the list: a blank heading is called what the Script page calls it, and two chapters that would read the same make it a count.
  const spoken = (name: string) => (hasVisibleText(name) ? name.trim() : UNTITLED_CHAPTER);
  const distinct = [...new Set(chapters.map(spoken))];
  const named = nameList(distinct, 'chapter', NAMES_SHOWN);
  // A name that holds the joiner of a list (" and ", a comma, the Arabic "و" and "،") makes "War and Peace and Pride and Prejudice" read as 2, 3 or 4 chapters: that is a count.
  // The sentence names every chapter once: when two chapters would read the same ("Chapter 1" for "Chapter 1 — Part Two" and "Part Three"), it is the count.
  const fits =
    distinct.length === chapters.length &&
    distinct.length <= NAMES_SHOWN &&
    !distinct.some((name) => AMBIGUOUS.test(name)) &&
    Array.from(named.replace(/[\u2066-\u2069]/g, '')).length <= NAMES_FIT;
  // A list that was open does not come back open when the count returns.
  if (fits && open) setOpen(false);
  if (fits) return <>{named}</>;
  const full = titles && titles.length === chapters.length ? titles : chapters;
  return (
    <Disclosure
      title={plural(chapters.length, 'chapter')}
      open={open}
      onOpenChange={setOpen}
      panelFocusable
      scrollCue
      panelClassName="max-h-40 overflow-y-auto"
    >
      <ul aria-label="Chapters with open pickups" className="m-0 list-none p-0 pt-1">
        {full.map((name, at) => (
          <li key={at} className="[overflow-wrap:anywhere]">
            {isolatedIfRtl(spoken(name))}
          </li>
        ))}
      </ul>
    </Disclosure>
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
          <span className="block text-[0.9375rem] leading-[1.35] font-semibold [overflow-wrap:anywhere]">{title}</span>
          <div className="text-[0.8125rem] leading-[1.4] [overflow-wrap:anywhere] text-[var(--text-muted)]">{sub}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </li>
  );
}

function Rendered({ item, onGo, timer }: Omit<Props, 'inputs'> & { item: NextItem }) {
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
            <SpokenFigure text={leftText} /> of finished audio left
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
export function NextUp({ inputs, onGo, timer }: Props) {
  const items = rankNextUp(inputs);
  // Focus inside Next up survives the data changing under it: when the part that had focus leaves (the list closes because the chapters dropped to three, the row goes
  // because the pickups were cleared), focus moves to the row's Review pickups button (a real control with the global ring), else the first button here, else Next up itself, never to the page body.
  const keeper = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  useEffect(() => {
    if (held.current && (document.activeElement === document.body || document.activeElement === null))
      (keeper.current?.querySelector<HTMLElement>('[data-focus-fallback]') ?? keeper.current?.querySelector<HTMLElement>('button') ?? keeper.current)?.focus({
        preventScroll: true,
      });
  });
  return (
    <div
      ref={keeper}
      tabIndex={-1}
      onFocus={() => (held.current = true)}
      onBlur={(event) => {
        if (event.relatedTarget) held.current = false;
      }}
      className="outline-none"
    >
      {items.length === 0 ? (
        <p className="py-5 text-center text-[0.875rem] text-[var(--text-muted)]">Nothing needs you right now.</p>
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

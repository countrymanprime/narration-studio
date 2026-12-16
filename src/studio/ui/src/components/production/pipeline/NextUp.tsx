import { useState, type ReactNode } from 'react';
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

type Props = {
  inputs: NextUpInputs;
  onGo: (target: GoTarget, chapterId?: string) => void;
  /** The stage timer. A timer is started from the item of the chapter being recorded and hidden while one runs. */
  timer: { running: boolean; starting?: string; onStart: (chapterId: string, stage: ChapterStatus) => void };
};

/** The Pickup session row spells chapters out only while they are at most this many and read in one line (this many characters); past either it says a count that opens the list. */
const NAMES_SHOWN = 3;
const NAMES_FIT = 40;

/**
 * The chapters a pickup session covers: named in a sentence while that reads in one line, otherwise a count ("6 chapters") that opens the full headings,
 * one to a line in a list that scrolls inside the card. Opened by the narrator, never by a hover, so it covers nothing and a screen reader hears the list.
 */
function PickupChapters({ chapters, titles }: { chapters: readonly string[]; titles?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  // A heading that is blank is skipped, and two chapters with one short label are named once, so the sentence never has a gap or says "Chapter 1 and Chapter 1".
  const distinct = [...new Set(chapters.map((name) => name.trim()).filter(Boolean))];
  const named = nameList(distinct, 'chapter', NAMES_SHOWN);
  const fits = distinct.length > 0 && distinct.length <= NAMES_SHOWN && Array.from(named.replace(/[\u2066-\u2069]/g, '')).length <= NAMES_FIT;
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
            {isolatedIfRtl(name.trim()) || 'Untitled chapter'}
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
          <Button variant="secondary" size="sm" onClick={() => onGo('pickups')}>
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
  if (items.length === 0) return <p className="py-5 text-center text-[0.875rem] text-[var(--text-muted)]">Nothing needs you right now.</p>;
  return (
    <ol aria-label="Next up">
      {items.map((item) => (
        <Rendered key={item.kind} item={item} onGo={onGo} timer={timer} />
      ))}
    </ol>
  );
}

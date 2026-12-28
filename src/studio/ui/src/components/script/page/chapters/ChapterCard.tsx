import { Fragment } from 'react';
import type { ManuscriptChapter } from '../../../../api/contracts/manuscript';
import { BoundaryMarker } from '../../../primitives/BoundaryMarker';
import { IconButton } from '../../../primitives/IconButton';
import { InsetCard } from '../../../primitives/InsetCard';
import { SectionLabel } from '../../../primitives/SectionLabel';
import { TitleSubtitle } from '../../../primitives/TitleSubtitle';
import { useChapterFacts } from '../data/useScriptData';
import { Icon } from '../../../primitives/Icon';
import { SPLIT_ADVICE, minutesOverLimit, overLimitHeadline, type FileLengthLimit } from '../../../master/fileLength';
import { chapterParts } from '../../../../chapterName';
import { endedName, headingName, UNTITLED_CHAPTER } from '../../../../chapterHeading';
import { PrepSegment } from './PrepSegment';

const words = (n: number): string => n.toLocaleString('en-US');

/**
 * A card's facts line ("2,140 words · about 14 min finished audio · 0 notes · …"): it wraps between facts, never inside one, so
 * a count stays on the line of its label (alignment audit XSC-10). The dot is held to the fact before it.
 */
export function CardFacts({ facts }: { facts: readonly string[] }) {
  return (
    <p className="m-0 text-sm text-[var(--text-muted)]">
      {facts.map((fact, i) => (
        <Fragment key={i}>
          {i > 0 && '\u00a0· '}
          <span className="whitespace-nowrap">{fact}</span>
        </Fragment>
      ))}
    </p>
  );
}

/** "about 13 min finished audio", or "less than 1 min finished audio" where the floor would say none. */
function finishedAudio(wordCount: number, wph: number | undefined): string {
  if (wph === undefined) return 'about … min finished audio';
  // Multiplied first, so a whole number of minutes is not read one short for the double's sake.
  const minutes = Math.floor((wordCount * 60) / wph);
  return minutes < 1 ? 'less than 1 min finished audio' : `about ${minutes} min finished audio`;
}

/**
 * The facts of a card with `words` words, then the chapter's own (`useChapterFacts`, one string joined by " · "). The finished minutes are at
 * `wph`, the pace Production and the Schedule estimate with (#3735), floored like every other time, and read "…" until it is read.
 */
export const cardFacts = (wordCount: number, chapterFacts: string, wph: number | undefined): string[] => [
  `${words(wordCount)} words`,
  finishedAudio(wordCount, wph),
  ...chapterFacts.split(' · '),
];

/** What the boundary above a card names: the chapter (or the credits) before it and its words. */
export type Ended = { name: string; words: number };

/** The mock's dashed "End of {name} · N words" line between two chapters, the same marker a Booth page break draws. */
export function EndOf({ ended }: { ended: Ended }) {
  return (
    <BoundaryMarker variant="chapterEnd" className="pb-3.5">
      End of {ended.name} · {words(ended.words)} words
    </BoundaryMarker>
  );
}

/** The card's heading: the chapter's label over its title. A jump focuses it. */
function CardHeading({ chapter }: { chapter: ManuscriptChapter }) {
  return (
    <h2
      tabIndex={-1}
      // A title of only spaces draws nothing, but a jump still focuses this heading, so it keeps a name.
      aria-label={headingName(chapter).trim() ? undefined : UNTITLED_CHAPTER}
      className="m-0 min-w-0 font-['Barlow_Condensed',sans-serif] text-[1.5rem] [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
    >
      <TitleSubtitle layout="stacked" {...chapterParts(chapter)} />
    </h2>
  );
}

/** The height held for the card of a chapter away from the view: a card is 188 to 284 px from a 1440 px window down to a 420 px one. */
const HELD_CARD_PX = 200;

/**
 * The card of a chapter away from the reader's view: its heading alone in a block of a card's height, so the chapter keeps its place, its
 * name for a search of the page and its heading for a screen reader, without the card's controls and facts. The reader asks for the
 * whole card once the chapter is near (`Reader`, `renderChapterCard`).
 */
export function HeldChapterCard({ chapter }: { chapter: ManuscriptChapter }) {
  return (
    <div data-chapter-id={chapter.id} data-held-card="" className="px-4 pt-3" style={{ minHeight: HELD_CARD_PX }}>
      <CardHeading chapter={chapter} />
    </div>
  );
}

// The mock's chapter boundary in the reader: "End of {previous} · N words", then the card with the label and Record in Booth, the
// title, the words, the finished minutes and the facts line and the "My prep" control. Record in Booth is the
// host's: no `onRecord`, no button (a chapter that is not narration).
export function ChapterCard({
  chapter,
  previous,
  ended,
  onRecord,
  wph,
  lengthLimit,
}: {
  chapter: ManuscriptChapter;
  /** The longest file the delivery profile takes (`useFileLengthLimit`); undefined while unread or when it sets none. */
  lengthLimit?: FileLengthLimit;
  /** Words per finished hour (`useChosenWph`); undefined while unread. */
  wph: number | undefined;
  previous?: ManuscriptChapter;
  /** The boundary above a card with no chapter before it: the opening credits drawn above the first chapter. */
  ended?: Ended;
  onRecord?: (chapterId: string) => void;
}) {
  const facts = useChapterFacts();
  return (
    <div data-chapter-id={chapter.id} className="flex flex-col">
      {previous ? <EndOf ended={{ name: endedName(previous), words: previous.wordCount }} /> : ended && <EndOf ended={ended} />}
      <InsetCard
        as="section"
        fill
        frame="roomy"
        aria-label={`${headingName(chapter)}, chapter card`}
        className="@container/card flex flex-col gap-2 font-['IBM_Plex_Sans',ui-sans-serif,sans-serif]"
      >
        <div className="flex items-start justify-between gap-2">
          <CardHeading chapter={chapter} />
          {onRecord && <IconButton action="recordInBooth" onClick={() => onRecord(chapter.id)} />}
        </div>
        <CardFacts facts={cardFacts(chapter.wordCount, facts(chapter.id), wph)} />
        {lengthLimit && minutesOverLimit(chapter, wph, lengthLimit) !== undefined && (
          <p className="m-0 text-sm">
            <Icon name="problem" /> <strong className="font-semibold">{overLimitHeadline(lengthLimit)}</strong> {SPLIT_ADVICE}
          </p>
        )}
        {/* In a card under 20 rem (the 390 px reader) the label sits above the group, which wraps under it; beside it the wrapped options would stack in a column next to the label (#2642). */}
        <div className="flex flex-wrap items-center gap-3 @max-[20rem]/card:flex-col @max-[20rem]/card:items-start @max-[20rem]/card:gap-1">
          <SectionLabel>My prep</SectionLabel>
          <PrepSegment chapter={chapter} />
        </div>
      </InsetCard>
    </div>
  );
}

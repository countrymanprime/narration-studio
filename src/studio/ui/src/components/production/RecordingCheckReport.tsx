import { useEffect, useState, type ReactNode } from 'react';
import { useApi } from '../../api/ApiContext';
import { useCapability } from '../../useCapability';
import type { CoverageJudgement, CoverageReport, CoverageRegionKind } from '../../types';
import { Button } from '../primitives/Button';
import { Disclosure } from '../primitives/Disclosure';
import { InsetCard } from '../primitives/InsetCard';
import { SectionLabel } from '../primitives/SectionLabel';
import { StatTile } from '../primitives/StatTile';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { openPickups } from '../pickups/list/pickupRows';
import { usePickupList } from '../pickups/useOpenPickups';
import { PickupListCount } from './PickupListCount';
import { REGION_LABEL, describePosition, describeRegion, paragraphRefs, recordedTo, verdict } from './recordingCheckText';
import { ProofPickupNotes } from './ProofPickupNotes';
import { clock } from '../../clock';
import { plural } from '../../plural';
import type { ChapterWithLines } from '../../api/contracts/manuscript';

// A pickup is one of the check's own interior gaps: a place worth reading
// on its own. An unread start or end is unfinished recording, not a pickup - recordedTo() states it in the
// summary instead, so a chapter that is a third unread reads as "not finished", not as "3 pickups".
const PICKUP_KINDS: ReadonlySet<CoverageRegionKind> = new Set(['skip', 'short_read', 'different_text']);

/**
 * A stored recording check read out as a chapter summary first: the headline
 * (the host's judgement, src/studio/desktop/internal/coverage/judgement.go - the same rule the stage signal uses), the chapter figures, an unread start or end
 * stated as "recorded to" rather than listed, then the check's own interior gaps as one-line Pickups, with the full
 * paragraph table folded away since every pickup already names and links to its paragraphs.
 */
export function RecordingCheckReport({
  chapter,
  report,
  judgement,
  goToParagraph,
  actionsSlot,
  openWorkspace,
  onNavigate,
}: {
  chapter: ChapterWithLines;
  report: CoverageReport;
  /** The host's pass/fail for this report; absent falls back to the plain word count. */
  judgement?: CoverageJudgement;
  /** Opens the manuscript at a paragraph (its index in the whole manuscript). */
  goToParagraph: (index: number) => void;
  /** Check again, placed after the chapter figures and before Pickups ): the one action the panel has, kept close to the figures it refreshes. */
  actionsSlot?: ReactNode;
  /** "Open in Editing" (the summary component is shared and the dialog gets it). Undefined when there is none to open. */
  openWorkspace?: () => void;
  /** Runs when a link in the report (Open Proof, Open pickups) is followed: the dialog that holds it closes. */
  onNavigate?: () => void;
}) {
  const { complete, headline, detail } = verdict(report, judgement);
  const refs = paragraphRefs(
    chapter,
    report.paragraphs.map((paragraph) => paragraph.id),
  );
  const rows = report.paragraphs.map((paragraph, index) => ({ paragraph, number: refs[index].number, missing: paragraph.tokens - paragraph.present }));
  const short = rows.filter((row) => row.missing > 0);
  const fullyRead = rows.length - short.length;
  // With text missing, the table holds only the paragraphs that are short, so they are read without scrolling past the rest;
  // a complete chapter keeps every paragraph. Either way it stays folded by default: a pickup already names its own
  // paragraphs, and largestGap's thin-read case (a paragraph with no region of its own) is the one reason to open it.
  const listed = short.length > 0 ? short : rows;
  const [paragraphsOpen, setParagraphsOpen] = useState(false);
  const pickups = report.regions.filter((region) => PICKUP_KINDS.has(region.kind));
  const api = useApi();
  // The chapter's other pickups - its unreviewed pickup notes on Proof (the Booth's read-aloud restarts, and any group the
  // retired take review saved), a different kind from the check's own gaps above. A background count with nothing to guard or retry, so
  // a failure is silent (SILENT_CATCHES) and just leaves it out of the list.
  const [otherPickups, setOtherPickups] = useState<number>();
  useEffect(() => {
    setOtherPickups(undefined);
    let current = true;
    void api
      .findingsList({ category: 'pickup', chapterId: chapter.id, status: 'unreviewed' })
      .then((page) => {
        if (current) setOtherPickups(page.total);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api, chapter.id]);
  // The Pickups page's list, project-wide: the figure is the length of the list the link opens.
  const pickupsCapability = useCapability('pickups');
  const pickupList = usePickupList();
  const pickupsRemaining = pickupList ? openPickups(pickupList).length : undefined;
  const to = recordedTo(report, chapter);
  const presentPercent = report.bodyTokens > 0 ? Math.round((report.presentTokens / report.bodyTokens) * 100) : 100;
  const pace = report.playedSeconds > 0 ? Math.round((report.presentTokens / report.playedSeconds) * 60) : undefined;
  const mutedItems = report.items.filter((item) => item.status === 'muted').length;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold" style={{ color: complete ? 'var(--text)' : 'var(--danger-text)' }}>
          {headline}
        </h3>
        {detail && (
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            {detail}
          </p>
        )}
        {to && (
          <p className="mt-1 text-sm">
            {to.kind === 'tail'
              ? `Recorded to paragraph ${to.paragraph} of ${to.total} (${plural(to.wordsLeft, 'word')} left).`
              : `Start not read: paragraphs 1 to ${to.paragraph} (${plural(to.wordsLeft, 'word')}).`}
          </p>
        )}
      </div>
      {/* Two tiles a row whatever the window: the panel is 20 rem at every width, so a viewport breakpoint would put four in 300 px. */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <StatTile label="Text present" value={`${presentPercent}%`} hint={`${report.presentTokens.toLocaleString()} of ${plural(report.bodyTokens, 'word')}`} />
        <StatTile label="Paragraphs" value={`${fullyRead} of ${rows.length}`} hint="fully read" />
        <StatTile
          label="Audio checked"
          value={clock(report.playedSeconds)}
          hint={`in ${plural(report.items.length, 'item')}${mutedItems > 0 ? ` (${mutedItems} muted)` : ''}`}
        />
        {pace !== undefined && <StatTile label="Pace" value={pace.toLocaleString()} unit="/min" hint="words a minute" />}
      </div>
      {report.extraTokens > 0 && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {plural(report.extraTokens, 'extra word')} heard (retakes, asides, a spoken title); extra words never count against the reading.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {actionsSlot}
        {openWorkspace && (
          <Button variant="secondary" onClick={openWorkspace}>
            Open in Editing
          </Button>
        )}
      </div>
      <section aria-labelledby="recording-check-pickups">
        <SectionLabel as="h3" id="recording-check-pickups">
          Pickups ({pickups.length})
        </SectionLabel>
        {pickups.length === 0 ? (
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            None from this check.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {pickups.map((region, index) => {
              const regionRefs = paragraphRefs(chapter, region.paragraphIds);
              const first = regionRefs.find((ref) => ref.index !== undefined);
              const position = describePosition(region);
              return (
                <InsetCard as="li" key={`${region.kind}-${index}`} fill className="flex flex-wrap items-start justify-between gap-2 text-sm">
                  <div className="min-w-0 flex-1 basis-60">
                    <div>
                      <strong>{REGION_LABEL[region.kind]}</strong> · {describeRegion(region, regionRefs)}
                    </div>
                    {position && (
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        {position}
                      </div>
                    )}
                    {report.recheck && (
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        Confirmed missing by the {report.recheck.model} Whisper model.
                      </div>
                    )}
                  </div>
                  {first?.index !== undefined && (
                    <Button size="sm" variant="secondary" onClick={() => goToParagraph(first.index!)}>
                      Go to paragraph {first.number}
                    </Button>
                  )}
                </InsetCard>
              );
            })}
          </ul>
        )}
        <ProofPickupNotes chapterId={chapter.id} count={otherPickups ?? 0} onNavigate={onNavigate} />
        <PickupListCount available={pickupsCapability.available} remaining={pickupsRemaining} onNavigate={onNavigate} />
      </section>
      {report.paragraphs.length > 0 && (
        <Disclosure
          title="Paragraph detail"
          summary={`${fullyRead} of ${report.paragraphs.length} fully read`}
          open={paragraphsOpen}
          onOpenChange={setParagraphsOpen}
        >
          <div className="mt-1 overflow-x-auto">
            {short.length > 0 && fullyRead > 0 && (
              <p className="mb-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                The paragraphs with missing words. The other {fullyRead} are fully read.
              </p>
            )}
            <Table label="Paragraphs">
              <TableHead>
                <TableRow>
                  <TableHeader>Paragraph</TableHeader>
                  <TableHeader>Recorded</TableHeader>
                  <TableHeader>Missing</TableHeader>
                  <TableHeader>Longest gap</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {listed.map(({ paragraph, number, missing }) => {
                  return (
                    <TableRow key={paragraph.id}>
                      <TableCell>{number}</TableCell>
                      <TableCell numeric>
                        {paragraph.present} of {paragraph.tokens}
                      </TableCell>
                      <TableCell numeric style={missing > 0 ? { color: 'var(--danger-text)' } : undefined}>
                        {missing > 0 ? missing : '—'}
                      </TableCell>
                      <TableCell numeric>{paragraph.longestMissingRun > 0 ? paragraph.longestMissingRun : '—'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Disclosure>
      )}
    </div>
  );
}

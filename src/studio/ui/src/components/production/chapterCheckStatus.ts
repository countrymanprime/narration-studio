// A narration chapter's recording-check status without a click:
// The Production board's Record cell reads this instead of pressing Check. It leads with the track link's own trouble when there is one (a
// chapter with no confident, confirmed track has nothing for a check's freshness to mean yet), and only once the
// chapter is linked does it show the check's own freshness (current / stale, with why / never), from
// `ChapterSyncState.chapters[]` (already computed on the host, docs/guides/using-the-app/navigation.md#chapter-sync-0211; reading it never starts a check).
import type { ShownLayout } from '../engine/voiceLayout';
import type { ChapterSyncChapter, ChapterTrackLink } from '../../types';
import { chapterTrackButtonState } from './chapterTrackButtonState';
import { plural } from '../../plural';
import { linkStateLabel, uncheckedSpoken, type Unchecked } from '../chapterTracks/chapterLink';
import { destinationFor, READING_TRACKS } from '../engine/destination';

export type ChapterCheckStatus =
  | { kind: 'checking'; percent?: number; background?: boolean }
  | { kind: 'current'; checkedAt: string }
  | { kind: 'stale'; reason: string; changedAt: string | null }
  | { kind: 'never'; changedAt: string | null }
  | { kind: 'needs_track'; count: number }
  | { kind: 'suggested'; trackName: string }
  | { kind: 'missing'; unchecked?: Unchecked }
  | { kind: 'unlinked' }
  /** The links have not answered yet: nothing is known about this chapter's track, which is not the same as none being linked (#4303). */
  | { kind: 'reading' }
  /** The links could not be read: nothing is known about this chapter's track. */
  | { kind: 'unread' };

/**
 * `link` is this chapter's row from `ChapterTrackLinks` (undefined while that read is still in flight, or the
 * project is not `ready`); `sync` is its row from `ChapterSyncState.chapters` (undefined before the first sync, or
 * for a project with no chapter-sync data yet); `checking` covers both a check this page started and one the
 * background scheduler started (`sync.checking`) or is already running when the page opens (`coverage`).
 * `background` is `CoverageState.background`: the host started this run on its own, so the label says so.
 * `options.reading` is that the links read is still in flight: a chapter with no `link` row then says so, not that no track is linked;
 * `options.unread` is that it failed.
 */
export function chapterCheckStatus(
  link: ChapterTrackLink | undefined,
  sync: ChapterSyncChapter | undefined,
  checking: boolean,
  percent?: number,
  background?: boolean,
  { reading = false, unread = false }: { reading?: boolean; unread?: boolean } = {},
): ChapterCheckStatus {
  if (checking) return { kind: 'checking', percent, background };
  if (!link) return { kind: reading ? 'reading' : unread ? 'unread' : 'unlinked' };
  const button = chapterTrackButtonState(link);
  switch (button.kind) {
    case 'missing':
      return { kind: 'missing', ...(button.unchecked ? { unchecked: button.unchecked } : {}) };
    case 'ambiguous':
      return { kind: 'needs_track', count: button.count };
    case 'suggested':
      return { kind: 'suggested', trackName: button.trackName };
    case 'unlinked':
      return { kind: 'unlinked' };
    case 'linked':
    case 'renamed':
      // A confirmed track: the check's own freshness is what the row shows now.
      if (!sync || sync.freshness === 'never') return { kind: 'never', changedAt: sync?.lastChanged ?? null };
      if (sync.freshness === 'stale') return { kind: 'stale', reason: shownReason(sync.reasons), changedAt: sync.lastChanged };
      return { kind: 'current', checkedAt: sync.checkedAt ?? '' };
  }
}

/** The one reason a row names. The host lists an app update to the check first (`analyzer_changed`, and the parameters it
 * changes with it), so a change to the text or the recording is named over it, as Proof's card does. */
export function shownReason(reasons: readonly string[]): string {
  if (!reasons.includes('analyzer_changed')) return reasons[0] ?? '';
  return reasons.find((reason) => reason !== 'analyzer_changed' && reason !== 'params_changed') ?? 'analyzer_changed';
}

const SHORT_REASON: Record<string, string> = {
  item_added: 'item added',
  item_removed: 'item removed',
  item_trimmed: 'item trimmed',
  item_moved: 'item moved',
  item_muted: 'item muted or unmuted',
  take_switched: 'take switched',
  source_changed: 'audio changed',
  mapping_changed: 'track changed',
  mapped_track_missing: 'track missing',
  analyzer_changed: 'check updated',
  params_changed: 'settings changed',
  project_unreadable: 'project unreadable',
};

/** The reason word for the row's second line ("item added", "take switched"); an unrecognised code is humanised. */
export function shortReasonText(reason: string): string {
  return SHORT_REASON[reason] ?? reason.replace(/_/g, ' ');
}

/** "just now", "5 min ago", "2h ago", "yesterday", "3 days ago". */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const diffMs = Math.max(0, now - then);
  if (diffMs < 60_000) return 'just now';
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(diffMs / 3_600_000);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(diffMs / 86_400_000);
  return days === 1 ? 'yesterday' : `${plural(days, 'day')} ago`;
}

/** The row's bold label and its small muted line under it (04-row-check-status-replaces-check.webp), and the
 * accessible name that reads both, since colour is never the only signal (WCAG 1.4.1). */
export function chapterCheckStatusText(
  chapterTitle: string,
  status: ChapterCheckStatus,
  now?: number,
  layout: ShownLayout = 'flat',
): { label: string; detail?: string; name: string } {
  const { noun, folders } = destinationFor(layout);
  switch (status.kind) {
    case 'checking': {
      const base = status.percent !== undefined ? `Checking ${Math.floor(status.percent)}%` : 'Checking';
      const label = status.background ? `${base} (background)` : base;
      return { label, name: `${label}, recording of ${chapterTitle}` };
    }
    case 'current': {
      const detail = `checked ${relativeTime(status.checkedAt, now)}`;
      return { label: 'Current', detail, name: `Recording check for ${chapterTitle}: current, ${detail}` };
    }
    case 'stale': {
      // The age is the last change to the audio: beside an app update to the check it would read as the update's age.
      const changed = status.reason === 'analyzer_changed' ? null : status.changedAt;
      const parts = [status.reason && shortReasonText(status.reason), changed && relativeTime(changed, now)].filter(Boolean);
      const detail = parts.join(' · ') || undefined;
      return { label: 'Out of date', detail, name: `Recording check for ${chapterTitle}: out of date${detail ? `, ${detail}` : ''}` };
    }
    case 'never': {
      const detail = status.changedAt ? `changed ${relativeTime(status.changedAt, now)}` : undefined;
      return { label: 'Never checked', detail, name: `Recording check for ${chapterTitle}: never checked${detail ? `, ${detail}` : ''}` };
    }
    case 'needs_track': {
      const detail = `${plural(status.count, `possible ${noun}`)}`;
      return { label: `Needs a ${noun}`, detail, name: `Recording check for ${chapterTitle}: needs a ${noun}, ${detail}` };
    }
    case 'suggested': {
      const detail = `confirm “${status.trackName}”`;
      return { label: `Suggested ${noun}`, detail, name: `Recording check for ${chapterTitle}: suggested ${noun}, ${detail}` };
    }
    case 'missing':
      if (status.unchecked)
        return {
          label: status.unchecked.label,
          detail: status.unchecked.why,
          name: `Recording check for ${chapterTitle}: ${uncheckedSpoken(status.unchecked)}`,
        };
      return {
        label: linkStateLabel('missing', folders),
        detail: 'not in the saved project',
        name: `Recording check for ${chapterTitle}: linked ${noun} is missing`,
      };
    case 'reading':
      return { label: READING_TRACKS, name: `Recording check for ${chapterTitle}: reading the ${noun} links` };
    case 'unread':
      return { label: 'Not read', name: `Recording check for ${chapterTitle}: not read` };
    case 'unlinked':
      return { label: linkStateLabel('unlinked', folders), name: `Recording check for ${chapterTitle}: no ${noun} linked yet` };
  }
}

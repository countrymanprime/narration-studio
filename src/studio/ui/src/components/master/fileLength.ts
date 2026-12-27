// The warning that a chapter's estimate is over the longest file the delivery profile takes (#3788): for planning where to split it, on
// the pages that list chapters with their estimate. Nothing is measured here; Master & QC checks the rendered file.
import { useMemo } from 'react';
import { stageDone } from '../../chapterStatus';
import { isCreditsChapter, isNarrationChapter } from '../../chapterKinds';
import { usePort } from '../../ports/usePort';
import type { DeliveryProfile, DeliveryProfilesState, ManuscriptChapter } from '../../types';
import { useHostRead } from '../delivery/page/useHostRead';
import { deliveryProfileKey } from './deliveryProfile';

/** The longest file the active profile takes, in minutes, and whose limit it is as a sentence says it. */
export type FileLengthLimit = { minutes: number; owner: string };

/** The profile the project is judged against: the one the project chose, else the first the host lists (the Global default). */
export const activeProfile = (state: DeliveryProfilesState): DeliveryProfile | undefined =>
  state.profiles.find((profile) => deliveryProfileKey(profile) === state.projectProfile) ?? state.profiles[0];

/** Nothing when there is no profile, or it has no longest-file rule that is on. */
export function fileLengthLimit(profile: DeliveryProfile | undefined): FileLengthLimit | undefined {
  const rule = profile?.rules.find((candidate) => candidate.scope === 'file' && candidate.metric === 'duration_seconds' && !candidate.off);
  if (!profile || !rule || rule.max === null) return undefined;
  return { minutes: Number((rule.max / 60).toFixed(2)), owner: profile.builtIn ? `${profile.platform}’s` : 'the delivery profile’s' };
}

/** `fileLengthLimit` of the project's profile; nothing while it is being read or when it cannot be read. */
export function useFileLengthLimit(): FileLengthLimit | undefined {
  const port = usePort('deliveryProfiles');
  const read = useHostRead<DeliveryProfilesState>(
    () => port.deliveryProfiles(),
    () => false,
  );
  // The same object until the profiles are read again, so a memo can depend on it.
  return useMemo(() => fileLengthLimit(read.value && activeProfile(read.value)), [read.value]);
}

/**
 * The chapter's estimate in whole minutes when that is over the limit, else nothing: "About 120 min, over 120 min" is never said. Only
 * a narration chapter still to be recorded: once Record is done the real length counts.
 */
export function minutesOverLimit(
  chapter: Pick<ManuscriptChapter, 'wordCount' | 'status' | 'isCredits'> & { contentKind?: ManuscriptChapter['contentKind'] | '' },
  wph: number | undefined,
  limit: FileLengthLimit | undefined,
): number | undefined {
  if (!limit || !wph || !isNarrationChapter(chapter) || isCreditsChapter(chapter) || stageDone(chapter.status, 'rec')) return undefined;
  const minutes = Math.floor((chapter.wordCount * 60) / wph);
  return minutes > limit.minutes ? minutes : undefined;
}

/** "Over ACX’s 120 min limit for one file." */
export const overLimitHeadline = (limit: FileLengthLimit): string => `Over ${limit.owner} ${limit.minutes} min limit for one file.`;
export const SPLIT_ADVICE = 'Plan where to split it.';

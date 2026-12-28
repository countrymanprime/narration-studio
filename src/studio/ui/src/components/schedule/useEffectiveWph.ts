import { useEffect, useMemo, useState } from 'react';
import type { ManuscriptContentKind } from '../../api/contracts/manuscript';
import type { ProductionRateBasis } from '../../api/contracts/production';
import type { Measured } from '../../api/schemas/base';
import { isNarrationChapter } from '../../chapterKinds';
import { usePort } from '../../ports/usePort';
import { useChapters } from '../../studio/useChapters';
import { chapterLengthsOf } from '../../recordedThrough';
import { ownRate, wphOf, type PaceChapter } from '../production/target/pace.selectors';
import { MIN_OWN_RATE_CHAPTERS, WPH } from './estimates';

type Basis = ProductionRateBasis | undefined;
type Lengths = Measured<Readonly<Record<string, number>>>;

const listeners = new Set<(basis: Basis) => void>();

/** Tells every open `useRateBasis` which rate basis was just saved, so the hours on the open pages follow the toggle without a reload. */
export function announceRateBasis(basis: Basis): void {
  for (const listener of [...listeners]) listener(basis);
}

/** Calls `listener` with each basis saved from now on, from any page; returns how to stop. The Settings row follows the popover through it. */
export function subscribeRateBasis(listener: (basis: Basis) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The chapters the pace is worked out over: the narrated ones, as the target popover lists them. */
export const paceChapters = (chapters: readonly { id: string; title: string; wordCount: number; contentKind?: ManuscriptContentKind | '' }[]): PaceChapter[] =>
  chapters.filter(isNarrationChapter).map((c) => ({ id: c.id, tag: c.title, words: c.wordCount }));

/** The basis the plan chose, from the plan the page already read; one saved from the toggle replaces it at once, until a different plan is read. */
export function useRateBasis(planBasis: Basis): Basis {
  const [saved, setSaved] = useState<{ over: Basis; basis: Basis }>();
  useEffect(() => {
    return subscribeRateBasis((basis) => setSaved({ over: planBasis, basis }));
  }, [planBasis]);
  return saved && saved.over === planBasis ? saved.basis : planBasis;
}

/**
 * Words per finished hour under the basis the plan chose (docs/research/ui-function-audit.md, cluster 5): the narrator's own rate when it was
 * chosen and is measured, else the standard `WPH`. Every hours figure on Production and Schedule divides by this one value, so the Schedule
 * basis toggle changes all of them. While the lengths are unread it is the standard.
 */
export const effectiveWph = (basis: Basis, chapters: readonly PaceChapter[], lengths: Lengths | undefined): number =>
  wphOf(basis, ownRate(chapters, lengths ?? { ok: false, reason: 'Reading the measured lengths…' }, MIN_OWN_RATE_CHAPTERS), WPH);

/** `effectiveWph` for a page that reads neither the overview nor the lengths itself (Schedule): the shared chapter list gives the chapters and their measured lengths. Unread or failed, the hours use the standard rate. */
export function useEffectiveWph(planBasis: Basis): number {
  const shared = useChapters().chapters;
  const chapters = useMemo(() => paceChapters(shared ?? []), [shared]);
  return effectiveWph(useRateBasis(planBasis), chapters, chapterLengthsOf(shared));
}

/**
 * `useEffectiveWph` for a page that does not read the plan itself (Proof): it reads the basis the plan chose and follows a choice made on another
 * page. `undefined` until the plan answers, so no estimate is drawn at a rate the narrator did not choose; a plan that cannot be read leaves the standard.
 */
export function useChosenWph(): number | undefined {
  const production = usePort('production');
  const [plan, setPlan] = useState<{ basis: Basis }>();
  useEffect(() => {
    let live = true;
    production.productionPlan().then(
      (read) => live && setPlan({ basis: read.rateBasis }),
      () => live && setPlan({ basis: undefined }),
    );
    return () => {
      live = false;
    };
  }, [production]);
  const wph = useEffectiveWph(plan?.basis);
  return plan ? wph : undefined;
}

import type { DawResult } from '../../../api/contracts/daw';
import type { DawClient } from '../../../ports/daw';
import type { Result } from '../../../studio/journal/createJournal';
import type { Range } from '../model';
import { cutWordsOf, tokensOf, type RangeLocator } from '../range/common/locate';
import { beforeCut, type BeforeCutStep } from '../range/cut/cutCommand';
import { beforeFx, type BeforeFxStep } from '../range/fx/fxCommand';
import { NO_BACKUP, NO_WORDS } from './backupsText';

/** The first and last alignment tokens of the words a backup is made around. */
type BackupTokens = { firstToken: number; lastToken: number; said?: number[] };

/** What a backup needs of the DAW: the clone itself, and the table it lands in so the record can name it. */
export type BackupDaw = Pick<DawClient, 'backupAround' | 'backups'>;

/** Where the page's words are, for a backup: the chapter's locator for words. */
export interface BackupPlaces {
  locator(chapterId: string): RangeLocator | null;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const failed = (e: unknown): DawResult => ({ ok: false, changed: false, message: why(e), undoSteps: 0, refused: why(e) });
const refusal = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });

/**
 * Clones the audio around the words before an edit changes it (the research mock's `backupBefore`). The page sends the words' tokens and the
 * label the Backups list shows; the DAW adds the narrator's window either side and never goes past the audio there is. A DAW that keeps no
 * backups refuses with its own sentence, and so does a failed clone: either way the edit is stopped with nothing changed. The answer carries the
 * new backup's id when the table lists it, so the edit's record can name it.
 */
async function backupBefore(daw: BackupDaw, chapterId: string, tokens: BackupTokens | null, label: string): Promise<Result<{ backupId: string }>> {
  if (!tokens) return refusal('no_backup', `${NO_BACKUP} ${NO_WORDS}`);
  const res = await daw.backupAround({ chapterId, ...tokens, label }).catch(failed);
  if (!res.ok) return refusal('no_backup', `${NO_BACKUP} ${res.refused ?? res.message}`);
  const listed = await daw.backups().catch(() => []);
  const made = listed.find((b) => b.chapterId === chapterId && b.label === label);
  return { ok: true, value: { backupId: made?.id ?? '' } };
}

/** The tokens of all the words of every range, first to last, and their added words; null when nothing in them has a place in the audio. */
function spanOf(locator: RangeLocator, ranges: readonly Range[]): BackupTokens | null {
  const all = ranges.map((r) => cutWordsOf(locator, r)).filter((t) => t !== null);
  if (!all.length) return null;
  const script = all.filter((t) => t.firstToken >= 0);
  const said = all.flatMap((t) => t.said ?? []);
  return {
    firstToken: script.length ? Math.min(...script.map((t) => t.firstToken)) : -1,
    lastToken: script.length ? Math.max(...script.map((t) => t.lastToken)) : -1,
    ...(said.length ? { said } : {}),
  };
}

const STEP = 'Back up the audio';

/** The backup step for a delete: one clone around every range of the cut. */
const cutBackupStep = (daw: BackupDaw, places: BackupPlaces): BeforeCutStep => ({
  name: STEP,
  run: ({ chapterId, ranges, label }) => {
    const locator = places.locator(chapterId);
    return backupBefore(daw, chapterId, locator ? spanOf(locator, ranges) : null, label);
  },
});

/** The backup step for an effect on words. */
const fxBackupStep = (daw: BackupDaw, places: BackupPlaces): BeforeFxStep => ({
  name: STEP,
  run: ({ chapterId, range, label }) => {
    const locator = places.locator(chapterId);
    return backupBefore(daw, chapterId, locator ? tokensOf(locator, range) : null, label);
  },
});

function drop<T>(list: T[], step: T): void {
  const i = list.indexOf(step);
  if (i >= 0) list.splice(i, 1);
}

/**
 * Puts the backup step in the delete and effect slots, so a DAW that changes the audio itself backs it up before each of them, and
 * returns the function that takes them out again. The page that mounts the editor calls it once with its DAW client and the places of its
 * words (`EditingBody`). The prep steps (#1271) and the split have no slot that takes it yet.
 */
export function installBackupSteps(daw: BackupDaw, places: BackupPlaces): () => void {
  const cut = cutBackupStep(daw, places);
  const fx = fxBackupStep(daw, places);
  beforeCut.push(cut);
  beforeFx.push(fx);
  return () => {
    drop(beforeCut, cut);
    drop(beforeFx, fx);
  };
}

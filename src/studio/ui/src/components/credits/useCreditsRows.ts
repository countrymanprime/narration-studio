import { useCallback, useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import type { CreditsRenderResult } from '../../api/contracts/credits';
import type { SystemApi } from '../../api/contracts/system';
import { usePort } from '../../ports/usePort';
import type { ChapterStatus, CreditTemplate, RecordedUnavailable } from '../../types';
import { estimateCreditsSeconds, roomToneSeconds } from '../../state';

// The one template of a kind: the first in the library.
const firstOfKind = (templates: CreditTemplate[], kind: string) => templates.find((template) => template.kind === kind);

// The room tone setting (General > "Room tone per credits file"): a secondary
// read, 0 when it cannot be read.
async function readRoomTone(system: SystemApi): Promise<number> {
  try {
    const settings = await system.settingsForScope('global');
    return roomToneSeconds(settings.General?.find((field) => field.key === 'credits_room_tone_seconds')?.effectiveValue);
  } catch {
    return 0;
  }
}

export type CreditsKind = 'opening' | 'closing';

export type CreditsRow = {
  kind: CreditsKind;
  template?: CreditTemplate;
  words?: number;
  estimatedSeconds?: number;
  unresolved: string[];
  /** The template rendered: its text and the [Tokens] still to fill in. */
  preview?: CreditsRenderResult;
  status: ChapterStatus;
  /** The row's confirmed track's recorded audio in the saved project, in seconds: the same never-an-estimate measurement a manuscript chapter's own Recorded column shows. */
  recordedSeconds?: number;
  /** Set instead of `recordedSeconds` when the row has none, saying why. */
  recordedUnavailable?: RecordedUnavailable;
};

/**
 * The Production board's Opening/Closing credits rows. Reads the first template of each kind, each rendered
 * with its own room tone and status from the project manifest. `template` is undefined when the library
 * has none of that kind (the page draws no row for it). Undefined while loading and after a read that failed: `failure` says
 * why, and `retry` reads again.
 *
 * `setStatus` calls the host's `setCreditsStatus` (never `manuscriptSetChapterStatus`, and it never touches stage
 * suggestions - credits are not assessed by the stage engine) and updates the row in place on success.
 */
export function useCreditsRows(
  refreshKey: string | undefined,
  onError: (error: unknown, retry: () => void) => void,
): {
  rows?: Record<CreditsKind, CreditsRow>;
  /** Why the rows could not be read, when they could not; it stays until a read works. */
  failure?: string;
  /** Reads the rows again; it settles when that read has answered or failed, with whether the rows are read. */
  retry: () => Promise<boolean>;
  setStatus: (kind: CreditsKind, status: ChapterStatus) => Promise<void>;
} {
  const credits = usePort('credits');
  const system = usePort('system');
  const [rows, setRows] = useState<Record<CreditsKind, CreditsRow>>();
  const [failure, setFailure] = useState<string>();
  // The newest read's number: only its answer is shown.
  const newest = useRef(0);
  const read = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const [templates, statuses, roomTone, recordedLengths] = await Promise.all([
        credits.creditsTemplates(),
        credits.creditsStatuses(),
        readRoomTone(system),
        credits.creditsRecordedLengths(),
      ]);
      const build = async (kind: CreditsKind): Promise<CreditsRow> => {
        const status = (statuses[kind] as ChapterStatus | undefined) ?? 'not_started';
        const recorded = recordedLengths[kind];
        const template = firstOfKind(templates, kind);
        if (!template) return { kind, unresolved: [], status, ...recorded };
        const preview = await credits.creditsPreview(template.body);
        return {
          kind,
          template,
          words: preview.words,
          estimatedSeconds: estimateCreditsSeconds([preview.words], roomTone),
          unresolved: preview.unresolved,
          preview,
          status,
          ...recorded,
        };
      };
      const [opening, closing] = await Promise.all([build('opening'), build('closing')]);
      if (mine === newest.current) {
        setRows({ opening, closing });
        setFailure(undefined);
      }
      return true;
    } catch (error) {
      if (mine === newest.current) {
        setRows(undefined);
        setFailure(apiErrorMessage(error));
      }
      return false;
    }
  }, [credits, system]);
  useEffect(() => {
    void read();
    return () => {
      newest.current += 1;
    };
  }, [read, refreshKey]);
  const setStatus = async (kind: CreditsKind, status: ChapterStatus): Promise<void> => {
    try {
      await credits.setCreditsStatus(kind, status);
      setRows((current) => (current ? { ...current, [kind]: { ...current[kind], status } } : current));
    } catch (error) {
      // Setting the same status again writes the same value, so the failure's toast can offer Retry (issue #2919).
      onError(error, () => void setStatus(kind, status));
    }
  };
  return { rows, failure, retry: read, setStatus };
}

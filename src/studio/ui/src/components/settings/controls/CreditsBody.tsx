import { useCallback, useEffect, useState } from 'react';
import { usePort } from '../../../ports/usePort';
import { apiErrorMessage } from '../../../api/errorMessage';
import type { CreditsRenderResult, CreditTemplate, RetailSample } from '../../../types';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { InsetCard } from '../../primitives/InsetCard';
import { StatusBadge } from '../../primitives/StatusBadge';
import { useGuardedAction } from '../../../studio/drafts/unsavedDrafts';
import { CreditsPanel, type NarratorInUse } from '../CreditsPanel';
import { useSettingsHost } from '../row/SettingsHost';
import { useSettingsNav } from '../row/SettingsNav';
import { useSettingsStore } from '../data/SettingsStore';
import { overrideValue, projectValue } from '../data/values';
import { ROWS } from '../registry/rows';
import { clock } from '../../../clock';

type Summary = {
  opening?: { template: CreditTemplate; result?: CreditsRenderResult };
  closing?: { template: CreditTemplate; result?: CreditsRenderResult };
  sample: RetailSample | null;
};

// The summary is one small table: a label column, a status badge, then the detail, so the three lines share their x positions and the labels
// are the row text size, not bigger than the row's own title (alignment audit XSE2-12, XSE1-23).
const SUMMARY_LINE = 'grid grid-cols-subgrid col-span-3 items-center';
const SUMMARY_LABEL = 'text-[0.875rem] font-semibold';

function CreditsLine({ title, part }: { title: string; part: Summary['opening'] }) {
  const unresolved = part?.result?.unresolved ?? [];
  return (
    <div className={SUMMARY_LINE} data-credits={title}>
      <span className={SUMMARY_LABEL}>{title}</span>
      {!part ? (
        <>
          <StatusBadge tone="neutral" label="No template" />
          <span />
        </>
      ) : unresolved.length > 0 ? (
        <>
          <StatusBadge tone="warning" label={`Needs ${unresolved.map((token) => token.replace(/^\[|\]$/g, '').toLowerCase()).join(', ')}`} />
          <span />
        </>
      ) : (
        <>
          <StatusBadge tone="success" label="Ready" />
          <span className="min-w-0 text-[0.8125rem] text-[var(--text-muted)]">Template “{part.template.name}”</span>
        </>
      )}
    </div>
  );
}

const NARRATOR_ROW = ROWS.find((row) => row.id === 'project.narrator')!;

/** The narrator name the credits use, from the Narrator name row; undefined until the settings are read. */
function useNarratorInUse(): NarratorInUse | undefined {
  const { global, project } = useSettingsStore().fieldsOf(NARRATOR_ROW);
  if (!global) return undefined;
  return { name: projectValue(NARRATOR_ROW, global, project).trim(), own: overrideValue(NARRATOR_ROW, project) !== undefined };
}

/**
 * Credits: whether the opening and closing credits can be read as they stand (every token filled), the retail sample, and Edit credits…,
 * which opens the real editor in place: the template library, this project's values with a live preview, and the retail sample range.
 */
export function CreditsRowBody() {
  const api = usePort('credits');
  const { notify } = useSettingsHost();
  const [editing, setEditing] = useState(false);
  const guarded = useGuardedAction();
  const [summary, setSummary] = useState<Summary>();
  const [problem, setProblem] = useState('');
  const narrator = useNarratorInUse();
  const { showRow } = useSettingsNav();

  const read = useCallback(async () => {
    try {
      const [templates, sample] = await Promise.all([api.creditsTemplates(), api.creditsRetailSample()]);
      const part = async (kind: string) => {
        const template = templates.find((candidate) => candidate.kind === kind);
        if (!template) return undefined;
        const result = await api.creditsPreview(template.body).catch(() => undefined);
        return { template, result };
      };
      setSummary({ opening: await part('opening'), closing: await part('closing'), sample: sample.sample });
      setProblem('');
    } catch (failure) {
      setProblem(apiErrorMessage(failure));
    }
  }, [api]);

  // The summary is read again each time the editor closes, so it says what the editor just saved.
  useEffect(() => {
    if (!editing) void read();
  }, [editing, read, narrator?.name]);
  const sayUnread = useErrorToast(problem ? `The credits summary could not be read: ${problem}` : '', () => void read());

  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      {!editing && (
        <>
          {summary ? (
            <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-2" data-credits-summary>
              <CreditsLine title="Opening credits" part={summary.opening} />
              <CreditsLine title="Closing credits" part={summary.closing} />
              <div className={SUMMARY_LINE} data-credits="Retail sample">
                <span className={SUMMARY_LABEL}>Retail sample</span>
                <StatusBadge tone={summary.sample ? 'success' : 'neutral'} label={summary.sample ? 'Chosen' : 'Not chosen'} />
                <span className="min-w-0 text-[0.8125rem] text-[var(--text-muted)]">
                  {summary.sample ? `${summary.sample.words.toLocaleString('en-US')} words, ${clock(summary.sample.seconds)}` : ''}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex min-h-8 items-center gap-2">
              <span className="text-[var(--text-muted)]">{problem ? 'No credits summary to show.' : 'Reading the credits…'}</span>
              {problem && <IconButton action="retry" size="sm" onClick={() => void read().then(sayUnread)} />}
            </div>
          )}
        </>
      )}
      <div>
        <Button variant="secondary" size="sm" aria-expanded={editing} onClick={() => (editing ? guarded(() => setEditing(false)) : setEditing(true))}>
          {editing ? 'Close credits editor' : 'Edit credits…'}
        </Button>
      </div>
      {editing && (
        <InsetCard fill className="w-full min-w-0">
          <CreditsPanel notify={notify} narrator={narrator} onChangeNarrator={() => showRow(NARRATOR_ROW.cat, NARRATOR_ROW.id)} />
        </InsetCard>
      )}
    </div>
  );
}

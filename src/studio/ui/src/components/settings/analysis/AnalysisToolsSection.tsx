import { useErrorToast } from '../../../hooks/useErrorToast';
import { useReadAgain } from '../../layout/useReadAgain';
import { useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import type { AssetItem } from '../../../types';
import { IconButton } from '../../primitives/IconButton';
import { OnOffSwitch } from '../row/OnOffSwitch';
import { ConfirmDialog } from '../../primitives/ConfirmDialog';
import { Panel } from '../../primitives/Panel';
import { SectionLabel } from '../../primitives/SectionLabel';
import { offerable } from './components';
import { ConsentDialog } from './ConsentDialog';
import { ToolRow } from './ToolRow';
import { useAnalysisPrompt } from './useAnalysisPrompt';
import { useAnalysisTools, useComponentsPort } from './useAnalysisTools';
import { useSameQuestion } from '../../../hooks/useSameQuestion';
import { useOverlay } from '../../../overlay/OverlayProvider';

/**
 * Settings > Story Bible analysis, the mock's panel of that name after Story Bible types: the optional tools that make the Story Bible scan better, from the asset registry. Nothing downloads until the
 * narrator agrees in the consent; several start one after another. Below them, whether a scan offers them first
 * (`ManuscriptGuide.analysis_prompt`). `bare` draws it under a section label, in an untitled card, below the Models & downloads list.
 */
export function AnalysisToolsSection({ bare = false }: { bare?: boolean }) {
  const tools = useAnalysisTools(useComponentsPort());
  const prompt = useAnalysisPrompt();
  useErrorToast(prompt.error);
  const listFailed = Boolean(tools.loadError && !tools.tools);
  useReadAgain(listFailed, () => tools.reload(), { name: 'the analysis tools', why: tools.loadError });
  const [consent, setConsent] = useState<AssetItem[]>();
  const [removing, setRemoving] = useState<AssetItem>();
  // The tool whose removal is out, which outlives its question once that is closed (#4913).
  const [removingId, setRemovingId] = useState<string>();
  const [removeFailures, setRemoveFailures] = useState<Record<string, string>>({});
  const sameQuestion = useSameQuestion(removing);
  const overlay = useOverlay();

  const openConsent = (ids: string[]) => {
    const offered = offerable(tools.tools ?? [], ids);
    if (offered.length > 0) setConsent(offered);
  };
  const confirmRemove = async () => {
    if (!removing || removingId !== undefined) return;
    const { id, displayName } = removing;
    const stillAsked = sameQuestion();
    setRemovingId(id);
    try {
      await tools.remove(id);
      setRemoveFailures(({ [id]: _gone, ...rest }) => rest);
    } catch (error) {
      const failure = `Could not remove ${displayName}: ${apiErrorMessage(error)}`;
      setRemoveFailures((current) => ({ ...current, [id]: failure }));
      // The question was left, and maybe the page: the row alone would not be seen.
      if (!stillAsked()) overlay.toast(failure, { tone: 'error' });
    } finally {
      setRemovingId(undefined);
      if (stillAsked()) setRemoving(undefined);
    }
  };

  return (
    <div id="settings-analysis" className={`scroll-mt-4 ${bare ? 'mt-2' : ''}`}>
      {bare && (
        <SectionLabel as="h3" className="mb-1.5">
          Story Bible analysis tools
        </SectionLabel>
      )}
      <Wrap bare={bare}>
        <div className="space-y-3">
          {listFailed ? (
            // The toast says so; the way to ask again stays where the list goes.
            <IconButton action="retry" onClick={() => void tools.reload()} />
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {(tools.tools ?? []).map((tool) => {
                const status = tools.statusFor(tool);
                const failure = tools.failureFor(tool.id) || removeFailures[tool.id] || (tools.jobFor(tool.id) ? tools.cancelFailure : '');
                const failureDetail = tools.failureFor(tool.id) ? tools.failureDetailFor(tool.id) : '';
                return (
                  <ToolRow
                    key={tool.id}
                    tool={tool}
                    status={status}
                    job={tools.jobFor(tool.id)}
                    failure={failure}
                    failureDetail={failureDetail}
                    download={() => openConsent([tool.id])}
                    cancel={() => tools.cancel(tool.id)}
                    retry={() => tools.install([tool.id])}
                    dismiss={() => tools.dismiss(tool.id)}
                    remove={() => setRemoving(tool)}
                  />
                );
              })}
            </ul>
          )}
          <OnOffSwitch
            name="Offer better analysis when scanning"
            showName
            checked={prompt.ask ?? false}
            disabled={prompt.ask === undefined}
            onChange={(checked) => void prompt.change(checked)}
          />
          {consent && (
            <ConsentDialog
              tools={consent}
              cancel={() => setConsent(undefined)}
              download={(ids) => {
                setConsent(undefined);
                tools.install(ids);
              }}
            />
          )}
          {removing && (
            <ConfirmDialog
              title={`Remove ${removing.displayName}?`}
              // The row's Remove goes with the tool: focus goes to the button the row offers now (#4468).
              returnFocus={() => document.querySelector<HTMLElement>(`[data-component="${removing.id}"] button`)}
              body="It is deleted from this computer. You can download it again."
              confirmLabel="Remove"
              confirmVariant="danger"
              pending={removingId === removing.id}
              blocked={removingId !== undefined && removingId !== removing.id ? 'Another removal is still running.' : ''}
              confirm={() => void confirmRemove()}
              cancel={() => setRemoving(undefined)}
            />
          )}
        </div>
      </Wrap>
    </div>
  );
}

/** The tools in the panel the page of their own draws, or an untitled card under a section label of the Models & downloads list. */
function Wrap({ bare, children }: { bare: boolean; children: React.ReactNode }) {
  return bare ? <Panel label="Story Bible analysis tools">{children}</Panel> : <Panel title="Story Bible analysis">{children}</Panel>;
}

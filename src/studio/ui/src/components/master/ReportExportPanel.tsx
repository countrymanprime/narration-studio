import { useId, useState } from 'react';
import { useApi } from '../../api/ApiContext';
import { apiErrorMessage } from '../../api/errorMessage';
import type { DeliveryReportExport } from '../../types';
import { CHECK_UNREAD } from '../masterqc/page/MeasureRun';
import { useErrorToast } from '../../hooks/useErrorToast';
import { Button } from '../primitives/Button';
import { Checkbox } from '../primitives/Checkbox';
import { HelpButton } from '../primitives/HelpButton';
import { Panel } from '../primitives/Panel';
import { brand } from '../../brand.gen';
import { plural } from '../../plural';

const MUTED = { color: 'var(--text-muted)' };

/**
 * The report export: an explicit action that writes an HTML page a reviewer can open
 * without the app and a JSON file with the same finding IDs, covering the last measurement and diagnostics check, into the project's
 * sidecar folder. File locations stay out unless the narrator ticks the box. The host refuses while a job runs, without a project, or
 * with nothing measured; the button is off while a job runs or nothing is measured, and any refusal that remains is shown.
 */
export function ReportExportPanel({
  busy,
  measured,
  unread = false,
}: {
  busy: boolean;
  measured: boolean;
  /** The last check could not be read, so whether files are measured is not known. */
  unread?: boolean;
}) {
  const api = useApi();
  const [includePaths, setIncludePaths] = useState(false);
  const [pending, setPending] = useState(false);
  const [written, setWritten] = useState<DeliveryReportExport>();
  const [problem, setProblem] = useState<string>();
  useErrorToast(problem && `The report was not written: ${problem}`);
  const reasonId = useId();

  const exportReport = async () => {
    setPending(true);
    setProblem(undefined);
    try {
      setWritten(await api.deliveryExportReport(includePaths));
    } catch (error) {
      setWritten(undefined);
      setProblem(apiErrorMessage(error));
    } finally {
      setPending(false);
    }
  };

  // The option, the button and why it is off sit together at the foot of the card, in the order they are used (R4TB-4, R4MS1-11,
  // R4MS2-3): the reason is the line beside the dead button, and the option that only changes what it writes is off with it.
  const off = busy || unread || !measured;
  const reason = busy
    ? 'Wait for the running check to end.'
    : unread
      ? CHECK_UNREAD
      : !measured
        ? 'Check some files first: the report covers the files measured here.'
        : undefined;
  return (
    <Panel
      title="Report"
      actions={
        <HelpButton label="About exporting">
          {`Writes an HTML page anyone can open and a JSON file with the same findings, of the files measured and checked here, into this project’s ${brand.identity.projectFolder}/delivery folder. Every open finding and every file not measured is listed. It is a measurement, not a distributor’s approval, and your audio is never changed. Without the full location, only file names are written.`}
        </HelpButton>
      }
    >
      <div className="mt-3">
        <Checkbox checked={includePaths} onChange={setIncludePaths} disabled={off} aria-describedby={reason ? reasonId : undefined}>
          Include each file’s full location
        </Checkbox>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button onClick={() => void exportReport()} pending={pending} disabledReason={reason ?? ''} aria-describedby={reason ? reasonId : undefined}>
          Export report
        </Button>
        {reason && (
          <span id={reasonId} className="text-sm" style={MUTED}>
            {reason}
          </span>
        )}
      </div>
      {written && (
        <div aria-live="polite" className="mt-2 text-sm">
          <p>
            Wrote <span className="font-medium [overflow-wrap:anywhere]">{written.htmlFile}</span> and{' '}
            <span className="font-medium [overflow-wrap:anywhere]">{written.jsonFile}</span> to {written.folder}.
          </p>
          <p className="mt-1" style={MUTED}>
            {plural(written.files, 'file', 'files')}, {plural(written.openFindings, 'open finding', 'open findings')} of {written.findings};{' '}
            {written.pathsIncluded ? 'full file locations included.' : 'file names only, no locations.'}
          </p>
        </div>
      )}
    </Panel>
  );
}

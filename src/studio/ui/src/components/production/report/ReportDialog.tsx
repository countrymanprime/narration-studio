import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ProductionReportExport, ProductionReportInclude, ProductionReportPreview } from '../../../api/contracts/production';
import { apiErrorMessage } from '../../../api/errorMessage';
import { overlay } from '../../../overlay/overlayService';
import { useOwnToasts } from '../../../hooks/useErrorToast';
import { saveOrAsk } from '../../layout/saveOrAsk';
import { usePort } from '../../../ports/usePort';
import { askFocus } from '../../../hooks/focusIsLost';
import { msSinceTab } from '../../primitives/echoGuard';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import { Checkbox } from '../../primitives/Checkbox';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import { amountOffered, DEFAULT_INCLUDE, REPORT_SECTIONS, reportPath, type ReportFormat, type ReportSection } from './reportModel';
import { SectionLabel } from '../../primitives/SectionLabel';
import { DialogHeader } from '../../primitives/Dialog';
import { TitleSubtitle } from '../../primitives/TitleSubtitle';
import { OVERLAY_TITLE_CLASS } from '../../primitives/panelStyles';

const MUTED = { color: 'var(--text-muted)' };
const DANGER = { color: 'var(--danger-text)' };
/** How long after a Tab key the keyboard it moves may still be on its way into the preview. */
const TAB_LANDS_MS = 500;
const FORMATS = [
  { value: 'html', label: 'HTML' },
  { value: 'json', label: 'JSON' },
] as const;

export type ReportDialogProps = {
  projectName: string;
  /** The date the report is "as of", already worded for the narrator. */
  asOf: string;
  onClose: () => void;
};

/**
 * The keys after a click in the preview (#4937). The preview is a page of its own that runs no script, so a key pressed in it never reaches the dialog:
 * Escape did nothing. A click gives the keyboard to the box around it instead; Tab still goes in, for the arrow keys to scroll it, and out again.
 */
function useKeysBackFromFrame() {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // The keyboard came into the preview by Tab and is still there: the box draws the focus ring, which no selector can for a frame in its own process.
  const [inside, setInside] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The window loses the keyboard when a frame takes it: by a click, unless a Tab was just pressed. The pointer cannot say which, as the frame is a
    // process of its own and the app need not hear the pointer on it; nor can `tabIsMovingFocus`, as its focus arrives after the Tab's task.
    const taken = () => {
      const byTab = msSinceTab() < TAB_LANDS_MS;
      // A task later, as the frame is not yet the active element.
      timer = setTimeout(() => {
        if (document.activeElement !== frame.current) return;
        if (byTab) return setInside(true);
        const asked = askFocus();
        asked.give(() => box.current, { quiet: true });
        asked.cancel();
      });
    };
    const back = () => setInside(false);
    window.addEventListener('blur', taken);
    window.addEventListener('focus', back);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('blur', taken);
      window.removeEventListener('focus', back);
    };
  }, []);
  // From the box, Tab goes on past the preview: the next stop in the page's order would be the frame inside it, where the keys are lost again.
  const passFrame = (event: KeyboardEvent) => {
    const held = frame.current;
    if (event.key !== 'Tab' || event.shiftKey || event.target !== box.current || !held) return;
    held.tabIndex = -1;
  };
  // Back as a stop once the keyboard has left the box, not on a timer: a key a few ms later would be handled first.
  const restoreFrame = () => frame.current?.removeAttribute('tabindex');
  return { box, frame, passFrame, restoreFrame, inside };
}

/**
 * "Export status report" (the mock's ReportDialog): two panes, the form (an Include checkbox per section, the format, the path an
 * export would write) beside a tall live preview, then Cancel / Export. Nothing is rebuilt here: the preview is
 * `productionStatusReportPreview(include)` and Export calls the existing writer with the same sections, so what is drawn is what the
 * file holds. The money section is off on open and offered only to a per-finished-hour plan with an amount.
 */
export function ReportDialog({ projectName, asOf, onClose }: ReportDialogProps) {
  const production = usePort('production');
  const [offered, setOffered] = useState(false);
  const [include, setInclude] = useState<ProductionReportInclude>(DEFAULT_INCLUDE);
  const [format, setFormat] = useState<ReportFormat>('html');
  const [preview, setPreview] = useState<ProductionReportPreview>();
  const [previewProblem, setPreviewProblem] = useState<string>();
  const [written, setWritten] = useState<ProductionReportExport>();
  const [exportProblem, setExportProblem] = useState<string>();
  const [writing, setWriting] = useState(false);
  const [opening, setOpening] = useState(false);
  const latest = useRef(0);
  const keys = useKeysBackFromFrame();

  useEffect(() => {
    let live = true;
    production
      .productionPlan()
      .then((plan) => live && setOffered(amountOffered(plan)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [production]);

  // Each ask replaces the last: an answer for an earlier choice never lands on a later one.
  useEffect(() => {
    const ask = ++latest.current;
    setPreview(undefined);
    setPreviewProblem(undefined);
    production
      .productionStatusReportPreview(include)
      .then((answer) => ask === latest.current && setPreview(answer))
      .catch((error: unknown) => ask === latest.current && setPreviewProblem(apiErrorMessage(error)));
  }, [production, include]);

  const exportReport = async () => {
    setWriting(true);
    setExportProblem(undefined);
    try {
      setWritten(await production.productionStatusReport(include));
    } catch (error) {
      setWritten(undefined);
      setExportProblem(apiErrorMessage(error));
    } finally {
      setWriting(false);
    }
  };

  // Opening a folder changes nothing: a failure is tried once more by itself, then asked about (#5046).
  const { alive } = useOwnToasts();
  const openFolder = () => {
    setOpening(true);
    void saveOrAsk(overlay, {
      of: 'reports-folder',
      failed: 'The folder could not be opened',
      wanted: () => alive.current,
      save: () => production.productionOpenReportsFolder(),
    }).finally(() => setOpening(false));
  };

  const changeSection = (section: ReportSection, next: boolean) => {
    setWritten(undefined);
    setInclude((current) => ({ ...current, [section]: next }));
  };

  return (
    // At most the dialog's own cap (Dialog's 80dvh, less its 1 px border): the title and the action row stay put and only the form and preview between them scroll, so Export is never
    // below the first screen at 390 px or on the bottom edge of a short window (alignment audit XPR2-24, R3PR2-2). It spans the dialog's width
    // (XPR2-23).
    <div className="flex max-h-[calc(80dvh-2px)] w-full flex-col">
      <DialogHeader onClose={onClose}>
        <h2 className={`min-w-0 flex-1 ${OVERLAY_TITLE_CLASS}`} title={`Export status report: ${projectName} · as of ${asOf}`}>
          <TitleSubtitle layout="stacked" inHeader truncate title="Export status report" subtitle={`${projectName} · as of ${asOf}`} />
        </h2>
      </DialogHeader>
      <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-[1.1rem] md:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-3.5">
          <fieldset className="flex flex-col gap-2.5">
            <SectionLabel as="legend" className="mb-2">
              Include
            </SectionLabel>
            {REPORT_SECTIONS.filter((section) => section.id !== 'money' || offered).map((section) => (
              <Checkbox key={section.id} checked={include[section.id]} onChange={(next) => changeSection(section.id, next)}>
                {section.label}
              </Checkbox>
            ))}
          </fieldset>
          <p className="text-xs" style={MUTED}>
            Writes an HTML page anyone can open and a JSON file with the same figures into this project’s reports folder. The contracted amount and effective
            rate are left out unless you include them.
          </p>
          <div className="flex flex-col gap-1.5">
            <SectionLabel>Format</SectionLabel>
            <div>
              <ToggleGroup label="Format" value={format} onChange={(value) => setFormat(value as ReportFormat)} options={FORMATS} look="segmented" />
            </div>
          </div>
          {preview && <code className="text-xs [overflow-wrap:anywhere] select-text">{reportPath(preview.folder, preview.stem, format)}</code>}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          {/* What the export did comes first: under a tall preview it would be out of sight. */}
          {exportProblem && (
            <p role="alert" className="text-sm" style={DANGER}>
              The report was not written: {exportProblem}
            </p>
          )}
          {written && (
            <div aria-live="polite" className="text-sm">
              {/* The sentence and the folder button share a line, as the Delivery built list does. */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <p className="min-w-0 [overflow-wrap:anywhere]">
                  Wrote <span className="font-medium [overflow-wrap:anywhere]">{written.htmlFile}</span> and{' '}
                  <span className="font-medium [overflow-wrap:anywhere]">{written.jsonFile}</span> to {written.folder}.
                </p>
                <IconButton action="openFolder" onClick={openFolder} pending={opening} />
              </div>
              <p className="mt-1" style={MUTED}>
                {written.contractedAmountIncluded
                  ? 'The contracted amount and effective rate are included.'
                  : 'The contracted amount and effective rate are left out.'}
              </p>
            </div>
          )}
          {previewProblem ? (
            <p role="alert" className="text-sm" style={DANGER}>
              The report could not be previewed: {previewProblem}
            </p>
          ) : (
            // Only around the page: as text, the box scrolls and is a Tab stop of the browser's own, which a tabindex of -1 would take away.
            <div
              ref={keys.box}
              {...(format === 'html' && {
                tabIndex: -1,
                role: 'group',
                'aria-label': 'Preview of the report',
                onKeyDown: keys.passFrame,
                onBlur: keys.restoreFrame,
              })}
              className={`h-[min(34rem,58dvh)] overflow-auto rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg)] ${format !== 'html' ? '' : keys.inside ? 'outline-2 outline-offset-2 outline-[var(--focus)]' : 'outline-none'}`}
            >
              {preview === undefined ? (
                <p className="p-3 text-sm" style={MUTED} aria-live="polite">
                  Building the preview…
                </p>
              ) : format === 'html' ? (
                // The body is made a Tab stop: a frame holding nothing that takes the keyboard is passed over by Tab, and the arrows never reach it.
                // No fill of its own: the page draws its background, light or dark as the app's theme (the frame takes the root's color-scheme, XPR2-46).
                <iframe
                  ref={keys.frame}
                  title="Preview of the report"
                  sandbox=""
                  srcDoc={preview.html.replace('<body>', '<body tabindex="0">')}
                  className="size-full border-0"
                />
              ) : (
                <pre aria-label="Preview of the report" className="p-3 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {preview.json}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
      <div data-report-actions="" className="flex flex-none flex-wrap justify-end gap-2 border-t border-[var(--border)] px-[1.1rem] pt-3 pb-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        {written ? (
          <Button key="done" variant="primary" replacesPressed onClick={onClose}>
            Done
          </Button>
        ) : (
          <Button key="export" variant="primary" onClick={() => void exportReport()} pending={writing} disabled={preview === undefined || writing}>
            Export
          </Button>
        )}
      </div>
    </div>
  );
}

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ReactNode } from 'react';
import { expect, fn, within } from 'storybook/test';
import type { ExtractionScanJob, ExtractionSuggestion } from '../../../../api/contracts/extraction';
import { createMockApi } from '../../../../api/mockApi';
import { Table, TableBody } from '../../../primitives/Table';
import { ActionsMenu } from '../../ActionsMenu';
import { EntryVerifyPill } from './EntryVerifyPill';
import { LooseSuggestionRows } from './LooseSuggestionRows';
import { ScanStatus } from './ScanStatus';
import { unattached } from '../row/selectors';
import type { ExtractionScan } from './useSuggestions';

// SN-X42: the pieces of the Story Bible page that come from extraction, drawn with props and the mock host's fixture suggestions. The
// mock page they follow is Bible.tsx in the research mock (the header buttons, the "Needs verification · N" filter, the loose rows).

const meta = { title: 'Story Bible/Extraction panel', component: EntryVerifyPill, args: { verify: 3, flagged: true } } satisfies Meta<typeof EntryVerifyPill>;
export default meta;
type Story = StoryObj<typeof meta>;

function Surface({ children }: { children: ReactNode }) {
  return <div className="max-w-md rounded-[var(--radius-card)] bg-[var(--surface)] p-4">{children}</div>;
}

export const EntryPills: Story = {
  render: () => (
    <Surface>
      <div className="flex gap-2">
        <EntryVerifyPill verify={3} flagged />
        <EntryVerifyPill verify={0} flagged />
      </div>
    </Surface>
  ),
};

function Loose({ pick }: { pick?: boolean }) {
  const [list, setList] = useState<ExtractionSuggestion[]>();
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    void createMockApi()
      .extractionList()
      .then((all) => setList(unattached(all)));
  }, []);
  if (!list) return null;
  return (
    <Surface>
      {/* The entry table's fixed columns (Name, Kind, the Hear button) in its container, as the rows are drawn on the page. */}
      <div className="@container">
        <Table label="Suggestions with no entry yet" columns={['auto', '8rem', '2.75rem']}>
          <TableBody>
            <LooseSuggestionRows suggestions={list} selectedId={pick ? (chosen ?? list[0]?.id ?? null) : chosen} onSelect={setChosen} />
          </TableBody>
        </Table>
      </div>
    </Surface>
  );
}

// Suggestions with no entry yet, above the entries: summary, a percent or "No score", and the kind line.
export const LooseRows: Story = { render: () => <Loose /> };
export const LooseRowChosen: Story = { render: () => <Loose pick /> };

const job = (over: Partial<ExtractionScanJob>): ExtractionScanJob => ({
  id: 'scan-1',
  kind: 'extraction_scan',
  phase: 'idle',
  message: 'Ready to scan the manuscript.',
  percent: 0,
  logs: [],
  elapsed: 0,
  sources: ['rules'],
  added: 0,
  skipped: 0,
  ...over,
});
const scanOf = (j: ExtractionScanJob | null, over: Partial<ExtractionScan> = {}): ExtractionScan => ({
  job: j,
  starting: false,
  running: j?.phase === 'running',
  unansweredSince: null,
  start: fn(async () => {}),
  cancel: fn(async () => {}),
  ...over,
});
const scanStory = (scan: ExtractionScan): Story => ({
  render: () => (
    <Surface>
      <div className="flex items-start gap-2">
        <ActionsMenu scan={scan} onImport={fn()} onVoiceData={fn()} />
        <div className="min-w-0 flex-1">
          <ScanStatus scan={scan} />
        </div>
      </div>
    </Surface>
  ),
});

export const ScanIdle: Story = {
  ...scanStory(scanOf(job({}))),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'More actions' })).toBeVisible();
    await expect(within(canvasElement).queryByRole('button', { name: 'Cancel scan' })).toBeNull();
  },
};
// The host's own percent and message, with Cancel.
export const ScanRunning: Story = scanStory(scanOf(job({ phase: 'running', percent: 40, message: 'Scanning with Rules (1 of 2).' })));
// Nothing has changed for over three minutes: the line says so, in place. The second render is five minutes of the scan later.
function QuietScan() {
  const [elapsed, setElapsed] = useState(10);
  useEffect(() => setElapsed(310), []);
  return <ScanStatus scan={scanOf(job({ id: 'scan-quiet', phase: 'running', percent: 66, message: 'Finding the quoted lines', elapsed }))} />;
}
export const ScanQuiet: Story = {
  render: () => (
    <Surface>
      <QuietScan />
    </Surface>
  ),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No change for 5 min')).toBeVisible();
  },
};
export const ScanNotAnswering: Story = scanStory(
  scanOf(job({ phase: 'running', percent: 40, message: 'Pronunciations: 50 of 120', elapsed: 95 }), { unansweredSince: 0 }),
);
// Running, quiet for too long and not answering are the same height, so the table under the line never moves while a scan runs.
const LONG_STAGE = 'Waiting for BookNLP to finish';
export const ScanStatesKeepTheirHeight: Story = {
  render: () => (
    <Surface>
      <div className="flex w-72 flex-col gap-4">
        {[
          scanOf(job({ id: 'scan-a', phase: 'running', percent: 66, message: LONG_STAGE, elapsed: 95 })),
          scanOf(job({ id: 'scan-b', phase: 'running', percent: 66, message: LONG_STAGE, elapsed: 3725 }), { unansweredSince: 0 }),
        ].map((scan) => (
          <ScanStatus key={scan.job?.id} scan={scan} />
        ))}
      </div>
    </Surface>
  ),
  play: async ({ canvasElement }) => {
    const [running, silent] = [...canvasElement.querySelectorAll<HTMLElement>('[data-scan="running"]')];
    await expect(silent.offsetHeight).toBe(running.offsetHeight);
  },
};
// The narrowest the list column gets beside an entry is 292 px: every line a long scan shows is whole beside an hour and a half.
function ShowsWhole() {
  const [elapsed, setElapsed] = useState(3600);
  useEffect(() => setElapsed(5585), []);
  const lines = [
    scanOf(job({ id: 'whole-parts', phase: 'running', percent: 31, message: 'GLiNER: 1,150 of 1,200 parts', elapsed: 5585 })),
    scanOf(job({ id: 'whole-silent', phase: 'running', percent: 66, message: 'Adding entries: 1,150 of 1,200', elapsed: 5585 }), {
      unansweredSince: 0,
    }),
    scanOf(job({ id: 'whole-quiet', phase: 'running', percent: 66, message: 'Finding the quoted lines', elapsed })),
  ];
  return (
    <div className="flex w-[292px] flex-col gap-4">
      {lines.map((scan) => (
        <ScanStatus key={scan.job?.id} scan={scan} />
      ))}
    </div>
  );
}
export const ScanLinesShowWhole: Story = {
  render: () => (
    <Surface>
      <ShowsWhole />
    </Surface>
  ),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No change for 33 min')).toBeVisible();
    for (const line of canvasElement.querySelectorAll<HTMLElement>('[data-scan="running"] p[title]'))
      await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
  },
};
export const ScanCancelling: Story = scanStory(scanOf(job({ phase: 'running', percent: 40, message: 'Stopping the scan.' })));
export const ScanFailedSource: Story = scanStory(
  scanOf(job({ phase: 'success', percent: 100, message: '4 suggestions added.', logs: ['Skipped GLiNER: the model could not be loaded.'] })),
);

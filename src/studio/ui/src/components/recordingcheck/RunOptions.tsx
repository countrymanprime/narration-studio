import { useState } from 'react';
import { clamp } from '../../clamp';
import type { CoverageEngine, CoverageEngines } from '../../api/contracts/coverage';
import { Checkbox } from '../primitives/Checkbox';
import { Disclosure } from '../primitives/Disclosure';
import { Select } from '../primitives/Select';
import { Slider } from '../primitives/Slider';
import { choiceLabel } from '../settings/data/values';
import { rowOf } from '../settings/registry/rows';
import { engineOptionLabel } from './checkSelection';
import { CHAPTERS_AT_ONCE, DOUBT_SHARES, runProblem, runSummary, withChoice, type RunChoices } from './runChoices';
import { useWorkerPlan, workerPlanSentences } from './workerPlan';
import { FIELD_LABEL_CLASSES } from '../primitives/Field';

const engineOptions = (engines: readonly CoverageEngine[]) => engines.map((candidate) => ({ value: candidate.id, label: engineOptionLabel(candidate) }));

/** The chunk lengths Settings offers for Recording check piece length (0 is the whole-recording checkbox), so the dialog and the setting can show the same values. */
const CHUNK_ROW = rowOf('stt.chunk');
const CHUNK_CHOICES = Object.keys(CHUNK_ROW?.options ?? {})
  .map(Number)
  .filter((seconds) => seconds > 0);
/** The slider ranges of the Check recordings dialog. A stored setting outside one is shown as it is and the thumb rests at the end. */
const OVERLAP_RANGE = { min: 0, max: 10, step: 1 };
const WORKER_RANGE = { min: 1, max: 8, step: 1 };
/** Where the chunk length lands when "Transcribe each recording whole" is turned off. */
const UNWHOLE_CHUNK_DEFAULT = 60;

/**
 * How a recording check is made: the speech model, whether a larger model looks again and at what, and how a long recording is cut up and shared
 * between processes and chapters. The Check recordings dialog draws it; it starts from the host's defaults (the narrator's
 * settings, `startChoices`) and only reports changes; the dialog sends them with `startOptions`.
 *
 * "Chapters at once" is how many checks of the run may be in progress together.
 */
export function RunOptions({ engines, choices, onChange }: { engines: CoverageEngines; choices: RunChoices; onChange: (patch: Partial<RunChoices>) => void }) {
  const [advanced, setAdvanced] = useState(false);
  const whole = choices.chunkSeconds === 0;
  const automatic = choices.workers === 0;
  const cpus = typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4;
  const { plan, error: planError } = useWorkerPlan({
    model: choices.model,
    recheck: choices.recheck,
    recheckModel: choices.recheckModel,
    workers: whole ? 1 : choices.workers,
    chapters: choices.chapters,
  });
  const planned = plan && workerPlanSentences(plan);
  const problem = runProblem(choices, engines);
  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL_CLASSES}>Transcription model</span>
        <Select
          label="Transcription model"
          fullWidth
          value={choices.model}
          onChange={(model) => onChange({ model })}
          options={engineOptions(engines.engines)}
        />
      </label>
      <Checkbox checked={choices.recheck} onChange={(recheck) => onChange({ recheck })}>
        Look again with a larger model
        <span className="block text-[var(--text-muted)]">Only what is missing or unclear is transcribed again.</span>
      </Checkbox>
      {choices.recheck ? (
        <div className="flex flex-col gap-3 pl-6">
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASSES}>Larger model</span>
            <Select
              label="Larger model"
              fullWidth
              value={choices.recheckModel}
              onChange={(recheckModel) => onChange({ recheckModel })}
              options={engineOptions(engines.engines)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={FIELD_LABEL_CLASSES}>Also look again at words less certain than</span>
            <Select
              label="Also look again at words less certain than"
              fullWidth
              value={String(choices.recheckBelow)}
              onChange={(value) => onChange({ recheckBelow: Number(value) })}
              options={withChoice(DOUBT_SHARES, choices.recheckBelow).map((share) => ({
                value: String(share),
                label: share === 0 ? 'Never: only what is missing' : `${Math.round(share * 100)}%`,
              }))}
            />
          </label>
        </div>
      ) : null}
      {/* How a recording is cut up and shared out is rarely the narrator's to think about (#4090 item 10): closed on every opening. The summary
          under it says what it is set to, and the values are sent either way. */}
      <Disclosure
        title="Advanced"
        open={advanced}
        onOpenChange={setAdvanced}
        className="border-t border-[var(--border)] pt-2"
        panelClassName="flex min-w-0 flex-col gap-3 pt-2"
      >
        <Checkbox checked={whole} onChange={(on) => onChange({ chunkSeconds: on ? 0 : UNWHOLE_CHUNK_DEFAULT })}>
          Do not cut recordings into pieces
        </Checkbox>
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL_CLASSES}>Piece length</span>
          <Select
            label="Piece length"
            fullWidth
            disabled={whole}
            value={String(choices.chunkSeconds)}
            onChange={(value) => onChange({ chunkSeconds: Number(value) })}
            options={(whole ? [0] : withChoice(CHUNK_CHOICES, choices.chunkSeconds)).map((seconds) => ({
              value: String(seconds),
              label: choiceLabel(CHUNK_ROW, String(seconds)),
            }))}
          />
        </label>
        <Slider
          label={<span className={FIELD_LABEL_CLASSES}>Overlap between pieces</span>}
          aria-label="Overlap between pieces"
          valueText={`${choices.overlapSeconds} s`}
          min={OVERLAP_RANGE.min}
          max={OVERLAP_RANGE.max}
          step={OVERLAP_RANGE.step}
          disabled={whole}
          value={clamp(choices.overlapSeconds, OVERLAP_RANGE.min, OVERLAP_RANGE.max)}
          onValueChange={(overlapSeconds) => onChange({ overlapSeconds })}
        />
        {/* Each hint sits under the controls it explains (alignment audit XPF-20). */}
        <p className="m-0 text-sm text-[var(--text-muted)]">Pieces overlap so that no word is cut in half.</p>
        <Slider
          label={<span className={FIELD_LABEL_CLASSES}>Transcriptions at once</span>}
          aria-label="Transcriptions at once"
          valueText={whole ? '1' : automatic ? 'Automatic' : String(choices.workers)}
          min={WORKER_RANGE.min}
          max={WORKER_RANGE.max}
          step={WORKER_RANGE.step}
          disabled={whole || automatic}
          value={clamp(whole ? 1 : choices.workers, WORKER_RANGE.min, WORKER_RANGE.max)}
          onValueChange={(workers) => onChange({ workers })}
        />
        <Checkbox
          checked={automatic && !whole}
          disabled={whole}
          onChange={(on) => onChange({ workers: on ? 0 : clamp(cpus, WORKER_RANGE.min, WORKER_RANGE.max) })}
        >
          Automatic: as many as this computer can run
        </Checkbox>
        {/* A reserved slot: the plan arrives after the dialog opens and changes with the choices, so it holds three lines and moves nothing. */}
        <p className="m-0 min-h-[3lh] text-sm text-[var(--text-muted)]" data-live="workerPlan" aria-live="polite">
          {planError
            ? `Could not work out how many run at once: ${planError}`
            : planned
              ? `${planned.summary} ${planned.reason}`
              : 'Working out how many run at once…'}
        </p>
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL_CLASSES}>Chapters at once</span>
          <Select
            label="Chapters at once"
            fullWidth
            value={String(choices.chapters)}
            onChange={(value) => onChange({ chapters: Number(value) })}
            options={withChoice(CHAPTERS_AT_ONCE, choices.chapters).map((count) => ({ value: String(count), label: String(count) }))}
          />
        </label>
        <p className="m-0 text-sm text-[var(--text-muted)]">
          Chapters share the processors and the memory, so more chapters at once means fewer transcriptions for each.
        </p>
      </Disclosure>
      <p className="m-0">{runSummary(choices, engines)}</p>
      {problem ? (
        <p role="status" className="m-0 text-[var(--text-muted)]">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

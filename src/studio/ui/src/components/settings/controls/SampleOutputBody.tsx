import { useCallback, useEffect, useState } from 'react';
import type { RecordingEngine } from '../../../api/contracts/recording';
import { usePort } from '../../../ports/usePort';
import { Button } from '../../primitives/Button';
import { HelpButton } from '../../primitives/HelpButton';
import { OutputSelect } from '../../editing/output/OutputSelect';
import { useOutputDevices } from '../../editing/output/useOutputDevices';
import { setSampleOutput } from '../../voicesamples/samplePlayerStore';
import { playTestSound } from '../../voicesamples/testSound';
import { overlay } from '../../../overlay/overlayService';
import { onEngineChanged } from '../data/engineSignal';
import { useSettingsStore } from '../data/SettingsStore';
import { useProjectDaw } from '../data/useProjectDaw';
import { rowOf } from '../registry/rows';
import { FIELD_WIDTH } from './MicBody';

/** The words behind the control's "?": what it changes and what it does not. */
const NOTE = 'Where voice samples play. Takes and read-aloud keep using the microphone and output you chose elsewhere.';
/** The "?" beside Test sound. */
const HELP_LABEL = 'About where samples play';
/** What the row says with a DAW: samples play in the app, and the DAW's own audio device is left alone. */
export const dawSentence = (daw: string): string => `Voice samples play on this computer's default output. ${daw}'s own audio device is not used or changed.`;
export const DAW_SENTENCE = dawSentence('REAPER');

/**
 * The body of "Voice sample output" (the approved mock's section 4, docs/research/mockups/voice-samples/): where this project's voice samples play,
 * a choice of this computer's outputs for the built-in recorder, saved with the project. With a DAW connected the DAW keeps its own audio device and
 * a sample still plays in the app's own audio, so the row only says where, with a test sound. A saved output that is not connected stays chosen
 * and said so (`OutputSelect`); samples play on the default meanwhile.
 */
export function SampleOutputBody() {
  const row = rowOf('daw.sampleOutput')!;
  const store = useSettingsStore();
  const daw = useProjectDaw('REAPER');
  const recording = usePort('recording');
  const [engine, setEngine] = useState<RecordingEngine | undefined>();
  const [hasProject, setHasProject] = useState(true);
  const { project } = store.fieldsOf(row);
  const value = project?.effectiveValue ?? '';
  // Read with the row; with a DAW there is no choice, so no saved name to watch for.
  const devices = useOutputDevices(engine === 'builtin' ? value : '');
  // The engine is read when the row opens and again whenever "Record with" is changed on this page.
  const readEngine = useCallback(() => {
    recording.recorderState().then(
      (state) => {
        setEngine(state.engine);
        setHasProject(state.hasProject);
      },
      () => setEngine('builtin'),
    );
  }, [recording]);
  useEffect(() => {
    readEngine();
    return onEngineChanged(readEngine);
  }, [readEngine]);
  // The player follows what this row shows: the project's output with the built-in recorder, the system default with a DAW.
  useEffect(() => {
    if (engine !== undefined) setSampleOutput(engine === 'builtin' ? value : '');
  }, [engine, value]);

  const choose = (next: string) => {
    setSampleOutput(next);
    void store.write(row, 'project', next === '' ? null : next);
  };
  const [sounding, setSounding] = useState(false);
  const test = () => {
    setSounding(true);
    // A tone that never ends (a stalled output) must not leave the button busy for good: the tone is half a second long.
    window.setTimeout(() => setSounding(false), 3000);
    void playTestSound(engine === 'builtin' ? value : '', () => setSounding(false)).then((problem) => problem && overlay.toast(problem));
  };
  // The tone is the result, and it is half a second of sound: the button shows it is sounding for as long as it lasts, so a press never looks dead.
  const testButton = (
    <Button variant="secondary" pending={sounding} onClick={test}>
      Test sound
    </Button>
  );

  // With a DAW the row is the Test sound button and, under it, the muted note of where samples play, like every other note in the card (R3SE2-16).
  if (engine === 'daw' && hasProject) {
    return (
      <div className="flex w-full min-w-0 flex-col items-start gap-2">
        <div className="flex items-center gap-2">
          {testButton}
          <HelpButton label={HELP_LABEL}>{dawSentence(daw)}</HelpButton>
        </div>
      </div>
    );
  }

  // The select at the settings' field width, Test sound on one row under it (the Microphone row's arrangement), then the notes.
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-2">
      <OutputSelect
        listing={devices}
        label="Voice sample output"
        id={`set-${row.id}`}
        className={FIELD_WIDTH}
        value={engine === 'builtin' ? value : ''}
        onChange={choose}
        disabled={engine === undefined || !hasProject}
      />
      <div className="flex flex-wrap items-center gap-2">
        {testButton}
        <HelpButton label={HELP_LABEL}>{NOTE}</HelpButton>
      </div>
      {!hasProject && <span className="text-[0.8125rem] text-[var(--text-muted)]">Open a project to choose where its voice samples play.</span>}
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { DawCapabilitySupport } from '../../../api/contracts/daw';
import type { RecordingEngine, RecorderDevice } from '../../../api/contracts/recording';
import type { TeleprompterDevice } from '../../../api/contracts/teleprompter';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { usePort } from '../../../ports/usePort';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import type { Keymap } from '../../../input/keymap';
import { TakeKeyHint } from './TakeKeyHint';
import { LevelMeter } from '../../primitives/LevelMeter';
import { Popover } from '../../primitives/Popover';
import { RadioGroup } from '../../primitives/RadioGroup';
import { SplitSide } from '../../primitives/SplitButton';
import { Select } from '../../primitives/Select';
import { NumberInput } from '../../primitives/NumberInput';
import { Slider } from '../../primitives/Slider';
import { Badge } from '../../primitives/StatusBadge';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../../primitives/Collapsible';
import type { InputLevel } from './useLevels';
import { useDawMeters, type DawMetersState } from './useDawMeters';
import { useMonitorLevel } from './useMonitorLevel';
import { usePunchPreroll } from './usePunchPreroll';
import { useDawPreroll } from './useDawPreroll';
import { useRecorderMeter } from './useRecorderMeter';
import type { RecorderMeterView } from './recorderMeter';
import type { ListeningMic } from '../listening/useListeningMic';
import { plural } from '../../../plural';
import { SectionLabel } from '../../primitives/SectionLabel';

export type ListenProps = {
  devices: readonly TeleprompterDevice[];
  mic: Pick<ListeningMic, 'origin' | 'candidates' | 'dawInput' | 'note' | 'overridden'> & { outputDevice?: string };
  /** One of the DAW's candidates: listened on while the DAW's input still decides. */
  onPick: (device: string) => void;
  /** "Choose a different one": the narrator's microphone, kept over the DAW's input. */
  onChooseOverDaw: (device: string) => void;
  /** Back to the DAW's own input. */
  onFollowDaw: () => void;
};

export type LevelsMenuProps = {
  /** The narrator's keymap, for the take key the popup names (`TakeKeyHint`); the default keymap where absent. */
  keymap?: Keymap;
  /** Which engine records: with a DAW the microphone is chosen in the DAW, with the built-in recorder here. */
  engine: RecordingEngine;
  /** The DAW's name from its capabilities ("REAPER"), used in "Chosen in REAPER". */
  dawName: string;
  /** Whether the DAW is answering; with it off the levels are disabled and `offReason` is the sentence to show. */
  reachable: boolean;
  offReason?: string;
  device: string;
  onDevice: (device: string) => void;
  /**
   * With a DAW, the microphone the Booth listens to so the text follows the voice: the DAW's own input by default (`mic.origin` `daw`),
   * one of the `candidates` its input could be (`uncertain`, a one-click pick), or the narrator's own choice, with the host's `note` on
   * why. `device` is the microphone listened on.
   */
  listen?: ListenProps;
  /** With the built-in recorder: why the microphone shown is the one shown, when the narrator did not choose it (it is the one this project last recorded with). */
  micNote?: string;
  /**
   * What the DAW says about setting the levels (its `monitor_level` and `input_level` capabilities): the two sliders the mock's menu has, and
   * about reading its own meters (`daw_meters`), shown under them. Absent until the capabilities are read, and then there are no sliders to
   * show.
   */
  levels?: {
    monitor: DawCapabilitySupport | undefined;
    input: DawCapabilitySupport | undefined;
    preroll?: DawCapabilitySupport | undefined;
    meters?: DawCapabilitySupport | undefined;
  };
  /**
   * The built-in recorder records this project (#2732): its own meter shows under the microphone while the menu is open, on the device
   * chosen there. Off for a project with no recorder at all.
   */
  recorderMeter?: boolean;
  /** A take records: the built-in meter is not started, and the take's own level moves its row. */
  recording?: boolean;
  /**
   * What the main button does, chosen at the top of the menu: Record, or a cold read (listen and follow with the ghost, record nothing). The
   * side button takes the cold read's outline while it is chosen. Absent, the menu offers no choice. `locked` while a take or a cold read runs.
   */
  mainButton?: { cold: boolean; onChange: (cold: boolean) => void; locked: boolean; reason?: string };
  /** Why listening needs attention: a dot on the side button, so it is seen with the menu closed, and this sentence in the button's tooltip. */
  warn?: string;
  level: InputLevel | null;
  error: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** The built-in recorder's microphones, listed when the menu opens: null while listing; a listing problem is the result's own sentence. */
function useRecorderDevices(): { devices: RecorderDevice[] | null; problem: string | null } {
  const recording = usePort('recording');
  const [listed, setListed] = useState<{ devices: RecorderDevice[] | null; problem: string | null }>({ devices: null, problem: null });
  useEffect(() => {
    let cancelled = false;
    const read = () =>
      void recording
        .recorderDevices()
        .then((result) => {
          if (!cancelled) setListed({ devices: result.devices, problem: result.error });
        })
        .catch((reason: unknown) => {
          // A listing that fails says why, with an empty list, rather than leaving "Listing microphones…" up for good.
          if (!cancelled) setListed({ devices: [], problem: apiErrorMessage(reason) });
        });
    read();
    // The narrator may plug a microphone in or out and come back: the window's focus lists them again.
    window.addEventListener('focus', read);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', read);
    };
  }, [recording]);
  return listed;
}

function Devices({
  devices,
  problem,
  device,
  onDevice,
}: {
  devices: RecorderDevice[] | null;
  problem: string | null;
  device: string;
  onDevice: (device: string) => void;
}) {
  if (devices === null) return <p className="text-sm text-[var(--text-muted)]">Listing microphones…</p>;
  if (devices.length === 0)
    return (
      <p role="alert" className="text-sm text-[var(--danger-text)]">
        {problem || 'No microphone found'}
      </p>
    );
  const options = [
    ...(device === '' ? [{ value: '', label: 'Choose a microphone…' }] : []),
    ...devices.filter((d) => d.name.trim() !== '').map((d) => ({ value: d.name, label: d.name })),
    ...(device !== '' && !devices.some((d) => d.name === device) ? [{ value: device, label: `${device} (not found)` }] : []),
  ];
  return <Select label="Microphone" fullWidth value={device} options={options} onChange={onDevice} />;
}

/** The recorder's microphones in the picker, for a built-in engine with no meter of its own to show. */
function BuiltinDevices({ device, onDevice }: { device: string; onDevice: (device: string) => void }) {
  const { devices, problem } = useRecorderDevices();
  return <Devices devices={devices} problem={problem} device={device} onDevice={onDevice} />;
}

/**
 * Recording levels and the microphone, together, in one menu at the foot of the Booth beside Record (the mock's `LevelsMenu`):
 * an icon button with a tooltip. The room tone is not repeated here; it stays in the footer.
 */
/** The microphone picker over the teleprompter's devices; a chosen name the list no longer holds stays shown as not found. */
function MicSelect({ device, devices, onChange }: { device: string; devices: readonly TeleprompterDevice[]; onChange: (device: string) => void }) {
  const options = [
    ...(device === '' ? [{ value: '', label: 'Choose a microphone…' }] : []),
    ...devices.map((d) => ({ value: d.name, label: d.name })),
    ...(device !== '' && !devices.some((d) => d.name === device) ? [{ value: device, label: `${device} (not found)` }] : []),
  ];
  return <Select label="Microphone" fullWidth value={device} options={options} onChange={onChange} />;
}

const MUTED = 'text-xs [overflow-wrap:anywhere] text-[var(--text-muted)]';

/**
 * The microphone the Booth listens to while a DAW records. By default it is the DAW's own input, shown read-only ("Same as REAPER");
 * when that input could be one of several microphones, one button each picks it; "Choose a different one" keeps the narrator's own
 * microphone over the DAW's until "Use REAPER's input". With no DAW input to follow, the narrator's pick from the listed devices.
 */
function Listening({ dawName, device, listen }: { dawName: string; device: string; listen: ListenProps }) {
  const { mic, devices } = listen;
  const [choosing, setChoosing] = useState(false);
  const plays = mic.outputDevice ? <p className={MUTED}>{`${dawName} plays on ${mic.outputDevice}.`}</p> : null;
  const records = mic.dawInput ? <p className={MUTED}>{`${dawName} records from ${mic.dawInput}.`}</p> : null;
  if (devices.length === 0)
    return (
      <>
        <p role="alert" className="text-sm text-[var(--danger-text)]">
          No microphone found
        </p>
        {mic.note ? <p className={MUTED}>{mic.note}</p> : null}
      </>
    );
  if (mic.overridden || choosing)
    return (
      <>
        <MicSelect
          device={device}
          devices={devices}
          onChange={(next) => {
            setChoosing(false);
            listen.onChooseOverDaw(next);
          }}
        />
        <p className={MUTED}>{`Your choice, kept over ${dawName}'s input.`}</p>
        {records}
        {plays}
        <span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setChoosing(false);
              listen.onFollowDaw();
            }}
          >
            {`Use ${dawName}'s input`}
          </Button>
        </span>
      </>
    );
  const different = (
    <span>
      <Button variant="ghost" size="sm" onClick={() => setChoosing(true)}>
        Choose a different one
      </Button>
    </span>
  );
  const picks =
    mic.candidates.length > 1 ? (
      <div role="group" aria-label={`Which microphone ${dawName} records from`} className="flex flex-wrap gap-1.5">
        {mic.candidates.map((candidate) => (
          <Button
            key={candidate}
            variant={candidate === device && mic.origin === 'daw' ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={candidate === device && mic.origin === 'daw'}
            onClick={() => listen.onPick(candidate)}
          >
            <span className="[overflow-wrap:anywhere]">{candidate}</span>
          </Button>
        ))}
      </div>
    ) : null;
  if (mic.origin === 'daw')
    return (
      <>
        <div className="text-sm text-[var(--text)]">
          <b className="[overflow-wrap:anywhere]">{device}</b>
          <div className="text-[var(--text-muted)]">{`Same as ${dawName}`}</div>
        </div>
        {records}
        {picks}
        {plays}
        {different}
      </>
    );
  if (mic.origin === 'uncertain')
    return (
      <>
        <p role="status" className="text-sm [overflow-wrap:anywhere] text-[var(--warn-text)]">
          {mic.note ?? `${dawName}'s input could be any of these microphones. Pick the one it uses.`}
        </p>
        {picks}
        <p className={MUTED}>{`Listening to ${device} until you pick.`}</p>
        {plays}
        {different}
      </>
    );
  return (
    <>
      <MicSelect device={device} devices={devices} onChange={listen.onPick} />
      <p className={MUTED}>
        {mic.origin === 'first' ? 'The first microphone listed, until you choose one. ' : ''}The Booth listens to it to follow your reading.
      </p>
      {mic.note ? <p className={MUTED}>{mic.note}</p> : null}
      {plays}
    </>
  );
}

/** One slider of the menu: its name, the level it shows (or a dash), and the sentence that says why it is off or what went wrong. */
function LevelRow({
  label,
  value,
  shown,
  onChange,
  disabled,
  note,
  alert = false,
}: {
  label: string;
  value: number;
  shown: string;
  onChange?: (value: number) => void;
  disabled: boolean;
  note?: string;
  alert?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Slider label={label} valueText={shown} value={value} onValueChange={onChange ?? (() => undefined)} disabled={disabled} />
      {note ? (
        <span
          role={alert ? 'alert' : undefined}
          className={`text-xs [overflow-wrap:anywhere] ${alert ? 'text-[var(--danger-text)]' : 'text-[var(--text-muted)]'}`}
        >
          {note}
        </span>
      ) : null}
    </div>
  );
}

/** The DAW's own meter for one side, under its slider: the level in dBFS on the shared meter, or why there is none. */
function DawMeter({ caption, label, db, why }: { caption: string; label: string; db: number | null; why?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="shrink-0 text-xs text-[var(--text-muted)]">
          {caption}
        </span>
        <div className="min-w-0 flex-1">
          <LevelMeter label={label} peak={db} rms={db} size="compact" />
        </div>
      </div>
      {why ? <span className="text-xs [overflow-wrap:anywhere] text-[var(--text-muted)]">{why}</span> : null}
    </div>
  );
}

/**
 * The built-in meter's one line, under the meter: the held peak while it reads, else a short sentence that always fits one line at the
 * narrowest menu (390 px), so the menu never changes height between states. A refusal's own words, which can run long (a device's name),
 * go in an error toast instead (docs/design/design-system.md#errors).
 */
function recorderLine(view: RecorderMeterView, listed: boolean): string | undefined {
  // With no microphone listed, the picker under the meter already says so.
  if (view.status === 'none') return listed ? 'No microphone chosen.' : undefined;
  if (view.status === 'starting' || view.status === 'take') return view.level === null ? 'Opening the microphone…' : undefined;
  if (view.status === 'paused') return 'Paused while the app is in the background.';
  if (view.status === 'refused') return 'The meter did not start.';
  return undefined;
}

/** The held peak as the line under the meter shows it: "Peak −14.2 dB", with a real minus sign. */
const peakText = (peak: number): string => `Peak ${peak.toFixed(1).replace('-', '−')} dB`;

/**
 * The menu's Input and Microphone with the built-in recorder (#2732): the one input meter is the recorder's own level for the microphone the
 * picker shows (the mock's Input meter, "the real level comes from the recorder"), started only on a microphone the recorder lists. Under it,
 * one line of fixed height: the held peak while it reads, else what it is doing (opening, paused) or why it shows none, with Check again
 * after a refusal, whose own words are an error toast with Retry. A meter with no reading yet is drawn dimmed and hidden from screen
 * readers, so an opening microphone never reads as a silent one. Mounted only while the menu is open.
 */
function BuiltinInput({ device, onDevice, recording }: { device: string; onDevice: (device: string) => void; recording: boolean }) {
  const { devices, problem } = useRecorderDevices();
  const listedDevice = devices === null ? null : devices.some((d) => d.name === device) ? device : '';
  const view = useRecorderMeter(listedDevice, recording);
  const reading = (view.status === 'live' || view.status === 'take') && view.level !== null ? view.level : null;
  const refused = view.status === 'refused';
  useErrorToast(refused ? view.message : null, view.retry);
  const line = recorderLine(view, (devices?.length ?? 0) > 0);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <SectionLabel>Input</SectionLabel>
        <div data-testid="input-meter" className={reading === null ? 'opacity-50' : ''}>
          <LevelMeter label="Input level" peak={reading?.peak ?? null} rms={reading?.rms ?? null} size="regular" decorative={reading === null} />
        </div>
        {/* One line of fixed height, Check again's included: the menu keeps its height whatever the meter is doing. */}
        <div data-testid="input-line" className="flex h-7 items-center gap-2 text-xs whitespace-nowrap">
          {reading ? (
            <span aria-hidden="true" className="font-mono text-[var(--text-muted)] tabular-nums">
              {peakText(reading.peak)}
            </span>
          ) : null}
          <span role="status" className={`min-w-0 flex-1 truncate ${refused ? 'text-[var(--danger-text)]' : 'text-[var(--text-muted)]'}`} title={line}>
            {line}
          </span>
          {refused ? <IconButton action="retry" label="Check again" size="xs" onClick={view.retry} /> : null}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <SectionLabel>Microphone</SectionLabel>
        <Devices devices={devices} problem={problem} device={device} onDevice={onDevice} />
      </div>
    </>
  );
}

/** What the DAW's meters say about one side: its level, or the sentence for a meter that is loading, off or quiet. */
function meterFor(state: DawMetersState, side: 'input' | 'output', dawName: string): { db: number | null; why?: string } {
  if (state.kind === 'loading') return { db: null, why: `Reading the levels from ${dawName}…` };
  if (state.kind === 'off' || state.kind === 'quiet') return { db: null, why: side === 'input' ? state.message : undefined };
  if (side === 'output') return { db: state.meters.output };
  if (state.meters.input === null) return { db: null, why: `No track is armed in ${dawName}: its input level shows once one is.` };
  return { db: state.meters.input, why: `Heard on “${state.meters.inputTrack}” in ${dawName}.` };
}

/** The monitor level while the DAW can set it: read when the menu opens, sent when the drag rests, refused in the DAW's own sentence. */
function MonitorLevelRow() {
  const { state, set } = useMonitorLevel();
  if (state.kind === 'loading') return <LevelRow label="Monitor level (output)" value={0} shown="…" disabled note="Reading the level from the DAW…" />;
  if (state.kind === 'ready')
    return (
      <LevelRow label="Monitor level (output)" value={state.level} shown={String(state.level)} onChange={set} disabled={false} note={state.problem} alert />
    );
  return (
    <LevelRow
      label="Monitor level (output)"
      value={state.level ?? 0}
      shown={state.level === null ? '—' : String(state.level)}
      disabled
      note={state.message}
      alert
    />
  );
}

/**
 * The mock's two sliders under the microphone: Input level and Monitor level (output), each off with the reason when the DAW cannot set it,
 * and under each the DAW's own meter for that side (`daw_meters`) when the DAW can read them: the armed track's input and the output.
 */
function LevelSliders({ levels, dawName, ownMeter }: { levels: NonNullable<LevelsMenuProps['levels']>; dawName: string; ownMeter: boolean }) {
  const { monitor, input, meters } = levels;
  const state = useDawMeters();
  const reading = meters?.available === true;
  const inputMeter = reading ? meterFor(state, 'input', dawName) : null;
  const outputMeter = reading ? meterFor(state, 'output', dawName) : null;
  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>Levels</SectionLabel>
      <div className="flex flex-col gap-1">
        <LevelRow label="Input level" value={0} shown="—" disabled note={input?.message ?? 'The input level cannot be set from here.'} />
        {inputMeter ? <DawMeter caption={`${dawName} input`} label={`${dawName} input level`} db={inputMeter.db} why={inputMeter.why} /> : null}
      </div>
      <div className="flex flex-col gap-1">
        {monitor?.available ? (
          <MonitorLevelRow />
        ) : (
          <LevelRow label="Monitor level (output)" value={0} shown="—" disabled note={monitor?.message ?? 'The monitor level cannot be set from here.'} />
        )}
        {outputMeter ? <DawMeter caption={`${dawName} output`} label={`${dawName} output level`} db={outputMeter.db} why={outputMeter.why} /> : null}
      </div>
      {/* The built-in recorder's own input level shows under the microphone, so "its own levels are not available" would contradict it. */}
      {meters && !meters.available && !ownMeter ? (
        <span className="text-xs [overflow-wrap:anywhere] text-[var(--text-muted)]">
          {dawName}&rsquo;s own input and output levels: {meters.message}
        </span>
      ) : null}
    </div>
  );
}

// The popover's sections (Input, Microphone, Levels, Punch) share one label style and one rhythm: 16 px between sections, 6 px from a
// label to its controls; a control's own label (Input level, Monitor level) is the sentence-case label under it (alignment audit XBO-21).

/** How far before a word "Punch from here" starts: a computer-wide number, set here because only punching reads it. Offered with a DAW that has no pre-roll of its own. */
function AppPrerollRow() {
  const { preroll, error, set } = usePunchPreroll();
  return (
    <>
      {preroll ? (
        <NumberInput label="Punch pre-roll (seconds)" value={preroll.value} min={preroll.min} max={preroll.max} step={preroll.step} onValueChange={set} />
      ) : null}
      <span className="text-xs text-[var(--text-muted)]">Seconds before the word that “Punch from here” starts, for every project. Also in Settings.</span>
      {error ? (
        <span role="alert" className="text-xs [overflow-wrap:anywhere] text-[var(--danger-text)]">
          {error}
        </span>
      ) : null}
    </>
  );
}

const oneDecimal = (seconds: number): string => seconds.toFixed(1);
const measuresText = (measures: number): string => plural(measures, 'measure');

/**
 * The menu scrolls in a short window: a note opened under its last row is brought into view, with the line and button it belongs to, or only its
 * first line would show. Where both do not fit, the button's row stays at the top.
 */
const showInView = (node: HTMLElement | null) => node?.closest('section')?.scrollIntoView?.({ block: 'nearest' });

/**
 * The DAW's own pre-roll (#2251 item 11): the one the Booth punches with, so the app shows it rather than a number of its own that could disagree. It
 * is read, never set: one short line with its state and length, and an "i" that opens, inside the menu, what it does and where to change it in the
 * DAW. The note is a disclosure, not a popup: a popup portalled out of the menu would sit outside its dialog.
 */
function DawPrerollRow({ dawName }: { dawName: string }) {
  const state = useDawPreroll();
  const [about, setAbout] = useState(false);
  if (state.kind === 'loading') return <span className="text-xs text-[var(--text-muted)]">Reading the pre-roll from {dawName}…</span>;
  if (state.kind !== 'ready')
    return (
      <span role="alert" className="text-xs [overflow-wrap:anywhere] text-[var(--danger-text)]">
        {state.message}
      </span>
    );
  const { preroll } = state;
  const length = measuresText(preroll.measures);
  return (
    <Collapsible open={about} onOpenChange={setAbout} className="flex flex-col gap-1">
      <span className="flex items-center gap-2 text-sm text-[var(--text)]">
        {`Pre-roll ${preroll.onRecord ? 'on' : 'off'} · ${length} (${oneDecimal(preroll.measures * preroll.measureSeconds)} s)`}
        <CollapsibleTrigger label={`About ${dawName}’s pre-roll`}>
          <span aria-hidden="true" className="font-serif text-sm leading-none font-bold italic">
            i
          </span>
        </CollapsibleTrigger>
      </span>
      <CollapsiblePanel className="text-xs text-[var(--text-muted)]">
        <span ref={showInView} className="block">
          {`${dawName}’s own pre-roll, the lead-in a punch uses. One measure is ${oneDecimal(preroll.measureSeconds)} s at the edit cursor. `}
          {`On, ${dawName} plays from the bar line ${length} or more before the word, then records from the word. Off, a punch records from the word with no lead-in. `}
          {`Change it in ${dawName}, for every project: “Pre-roll: Toggle pre-roll on record” turns it on or off.`}
        </span>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** The punch pre-roll, offered with a DAW, the only recorder that punches: the DAW's own when it has one (read only), else the app's. */
function PunchPrerollRow({ dawName, support }: { dawName: string; support: DawCapabilitySupport | undefined }) {
  // A DAW that declares a pre-roll of its own punches with it, so the app's seconds would only disagree with it: its refusal is shown instead.
  const own = support && support.level !== 'unsupported' && support.level !== 'not_yet_available';
  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>Punch</SectionLabel>
      {own && support.available ? <DawPrerollRow dawName={dawName} /> : null}
      {own && !support.available ? <span className="text-xs [overflow-wrap:anywhere] text-[var(--text-muted)]">{support.message}</span> : null}
      {own ? null : <AppPrerollRow />}
    </div>
  );
}

export function LevelsMenu({
  keymap,
  engine,
  dawName,
  reachable,
  offReason,
  device,
  onDevice,
  listen,
  micNote,
  levels,
  recorderMeter = false,
  recording = false,
  mainButton,
  warn,
  level,
  error,
  open,
  onOpenChange,
}: LevelsMenuProps) {
  const off = engine === 'daw' && !reachable;
  // With the built-in recorder recording, the menu's one input meter is the recorder's own (#2732).
  const ownMeter = engine === 'builtin' && recorderMeter;
  return (
    <Popover
      label="Record options"
      side="top"
      // In a window as small as 320x300 the Booth's own bars leave a strip a few lines tall: the popup is measured against the window and scrolls
      // inside itself instead of being cut down to that strip.
      fitToWindow
      // A control in the menu can leave the Booth (Turn on in Settings): a footswitch Enter right after opening must not press it.
      focusPopup
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <SplitSide
          label="Record options"
          id="blevels"
          aria-haspopup="dialog"
          aria-describedby={warn ? 'blisten-why' : undefined}
          tone={mainButton?.cold && !recording ? 'cold' : 'primary'}
          badge={Boolean(warn)}
          hint={warn}
        />
      }
    >
      <div className="flex w-max max-w-[min(26rem,calc(100vw-5.5rem))] min-w-[min(18rem,100%)] flex-col gap-4">
        {/* The take key beats this popup (#4175): a Space on a control in it starts the take, and the line says so where the narrator is. It is a line above the menu's sections, not one of them (each section starts with its label). */}
        <TakeKeyHint keymap={keymap} />
        <div className="flex flex-col gap-4">
          {mainButton ? (
            <div className="flex flex-col gap-1.5">
              <SectionLabel>Main button</SectionLabel>
              <RadioGroup
                label="Main button"
                value={mainButton.cold ? 'cold' : 'record'}
                onChange={(next) => mainButton.onChange(next === 'cold')}
                options={[
                  { value: 'record', label: 'Record', disabled: mainButton.locked, reason: mainButton.reason ?? '' },
                  { value: 'cold', label: 'Cold read', disabled: mainButton.locked, reason: mainButton.reason ?? '' },
                ]}
              />
            </div>
          ) : null}
          {ownMeter ? (
            <>
              <BuiltinInput device={device} onDevice={onDevice} recording={recording} />
              {micNote ? <p className={MUTED}>{micNote}</p> : null}
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <SectionLabel>Input</SectionLabel>
                <LevelMeter label="Input level" peak={off ? null : (level?.peak ?? null)} rms={off ? null : (level?.rms ?? null)} size="regular" />
              </div>
              <div className="flex flex-col gap-1.5">
                <SectionLabel>Microphone</SectionLabel>
                {engine === 'builtin' ? (
                  <>
                    <BuiltinDevices device={device} onDevice={onDevice} />
                    {micNote ? <p className={MUTED}>{micNote}</p> : null}
                  </>
                ) : (
                  <>
                    {off ? <div className="text-sm text-[var(--text)]">{offReason ?? `${dawName} is not running`}</div> : null}
                    {listen ? (
                      <Listening dawName={dawName} device={device} listen={listen} />
                    ) : off ? null : (
                      <div className="text-sm text-[var(--text)]">Chosen in {dawName}</div>
                    )}
                  </>
                )}
                {error ? (
                  <span role="alert" className="text-xs text-[var(--danger-text)]">
                    {error}
                  </span>
                ) : null}
              </div>
            </>
          )}
          {levels ? <LevelSliders levels={levels} dawName={dawName} ownMeter={ownMeter} /> : null}
          {engine === 'daw' ? <PunchPrerollRow dawName={dawName} support={levels?.preroll} /> : null}
        </div>
      </div>
    </Popover>
  );
}

/** The meter and the room tone chip at the right of the footer (the mock's `.lvl-inline`, `margin-left: auto`). */
export function LevelsInline({
  level,
  roomTone,
  roomToneOk,
  roomToneHint,
}: {
  level: InputLevel | null;
  roomTone: string;
  roomToneOk: boolean;
  roomToneHint?: string;
}) {
  return (
    <div role="group" aria-label="Input" className="flex min-w-0 items-center gap-3">
      <div className="w-28">
        <LevelMeter label="Input level" peak={level?.peak ?? null} rms={level?.rms ?? null} size="compact" />
      </div>
      {/* A flex box, not an inline span: the chip is centred on the meter's line, not set on a text baseline 2 px off it (XBO-28). */}
      <span className="inline-flex whitespace-nowrap" title={roomToneHint}>
        <Badge
          label={roomTone}
          look="outline"
          colors={{ fill: 'var(--surface)', text: roomToneOk ? 'var(--ok-text)' : 'var(--text-muted)', line: 'var(--btn-line)' }}
        />
      </span>
    </div>
  );
}

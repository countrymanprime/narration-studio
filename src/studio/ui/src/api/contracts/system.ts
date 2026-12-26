import type { TranscriptState } from './transcript';

export type Scope = 'global' | 'project';

/**
 * Script.definition_source: where the Words tab reads a word's definition. `web` opens the dictionary site (nothing inline), `local` reads
 * the offline dictionary, `api` asks the online pronunciation service. The host reads a stored value outside the three as `web`.
 */
export type DefinitionSource = 'web' | 'local' | 'api';
export type ScopedSettingField = {
  key: string;
  label: string;
  // A `bool` is stored as the string "true" or "false" (every setting value is a string) and shown as a Switch.
  // A `number` is stored as its decimal text ("-3.5"); clearing one saves `null`, never "". Its range is in `number`.
  // A `tags` field is a comma-joined list of terms (a term never holds a comma; TagInput.tsx), shown as chips.
  kind: 'text' | 'choice' | 'color' | 'bool' | 'number' | 'tags';
  choices: string[];
  value: string;
  isSet: boolean;
  effectiveValue: string;
  effectiveSource: string;
  /** The range of a `number` field (present on every one, absent on every other kind); a null bound or step is unbounded. */
  number?: NumberSettingRange;
};
export type NumberSettingRange = { min: number | null; max: number | null; step: number | null; unit: string };
export type Bootstrap = {
  apiVersion: number;
  diagnosticId: string;
  /** The application's own version, bare semver (`0.2.7`); a development build reports `0.0.0-dev`. */
  version: string;
  projectFolder: string;
  projectName: string;
  daw: string;
  /** Whether the project's manifest records a DAW project file that still resolves to a file on disk. */
  dawFileLinked: boolean;
  /**
   * Whether a running DAW can be confirmed reachable right now, from the bridge's live heartbeat. `false`
   * means "unknown", including when no heartbeat has arrived.
   */
  dawReachable: boolean;
  /**
   * Whether the DAW project currently open matches the linked file. `false` means "unknown", for the same reason as `dawReachable`.
   */
  dawProjectMatches: boolean;
  /** The chapter of the DAW take this app started and has not stopped; absent when there is none. A page that was reloaded knows its own take by it (#4769). */
  takeChapterId?: string;
  manuscript: { id: string; format: string; sourceName: string; importedAt: string; narratableWordCount: number; narratableChapterCount: number } | null;
  /** A manuscript file found in the project folder that has not been imported yet. Offered, never imported automatically. */
  manuscriptCandidate?: { path: string; name: string } | null;
  runtime: Record<string, Record<string, string>>;
  transcript: TranscriptState;
};
export type HostReady = { apiVersion: number; diagnosticId: string };
export type ProjectAttachState = { attached: boolean; reason?: string };
/**
 * A host job that just ended, sent once per job on the `job:ended` event. `kind` is `story_bible`, `manuscript_import`, `tts_install`,
 * `whisper_install`, `app_update`, `transcript_compare` or `recording_coverage` (a newer host may add more, so it is a string). `message` is a sentence for the narrator: the
 * failure text for an error. `durationMs` is how long the job ran, for the notification work to decide whether the narrator was waiting.
 */
export type JobEnded = { id: string; kind: string; outcome: 'success' | 'error' | 'cancelled'; message: string; durationMs: number };

/** SystemTraceBatch's answer: how many events the host wrote and how many it refused. */
export type TraceBatchResult = { accepted: number; refused: number };

/** SystemSaveDiagnostics's answer: the .zip it saved. Empty when the narrator cancelled the folder picker — no file was written. */
export type SaveDiagnosticsResult = { path: string };

/**
 * SystemDiagnosticsPreview's answer, and the manifest.json inside the saved zip: each file with its line and byte counts, what is left out
 * and why, and how many lines the leak check dropped (`terms` is how many names it searched for, never the names).
 */
export type DiagnosticsPreview = {
  format: number;
  createdAt: string;
  appVersion: string;
  redactionVersion: number;
  traceEnabled: boolean;
  files: { name: string; lines: number; bytes: number; source: string }[];
  excluded: { name: string; reason: string }[];
  leakCheck: { terms: number; linesDropped: number };
  note: string;
};

/** The window's real webview zoom level as a fraction (1.25 is 125%), whatever set it. */
export type WindowZoom = { level: number };

export interface SystemApi {
  ready(): Promise<HostReady>;
  bootstrap(): Promise<Bootstrap>;
  saveSettings(tool: string, scope: Scope, values: Record<string, string | null>): Promise<Bootstrap>;
  settingsForScope(scope: Scope): Promise<Record<string, ScopedSettingField[]>>;
  reportClientDiagnostic(kind: string, message: string): Promise<void>;
  /**
   * Asks the host to raise one OS notification (N1-N4). The host silently does nothing when General.notifications is
   * off, and never surfaces a failed or unavailable sender: call this only after deciding the window is unfocused and
   * the job ran long enough to be worth interrupting the narrator for (see `shouldNotifyForJobEnd` in `jobEnded.ts`).
   */
  systemNotify(kind: string, title: string, body: string): Promise<void>;
  subscribeProjectAttach(onUpdate: (state: ProjectAttachState) => void): () => void;
  /** Calls `onNotice` with text the host wants the narrator to read (a file it could not read and kept aside, for one). */
  subscribeNotices(onNotice: (text: string) => void): () => void;
  /** Calls `onEnded` when a host job ends, whatever page the narrator is on. */
  subscribeJobEnded(onEnded: (event: JobEnded) => void): () => void;
  /** Calls `onDegraded` once when live updates from the host have been failing, so the app can say what is on screen may be out of date. */
  subscribeLiveUpdateHealth(onDegraded: () => void): () => void;
  /** Shows the run log's folder in the file manager. */
  systemOpenLogFolder(): Promise<void>;
  /**
   * Hands the host the activity-trace events the page collected, as `{"events":[{"event":"ui.nav","fields":{...}}]}` JSON. The host checks each
   * against its registry and refuses what it does not list. Called only by the tracing layer (`api/tracing.ts`), never by a page.
   */
  systemTraceBatch(batch: string): Promise<TraceBatchResult>;
  /** What a saved diagnostics bundle would hold, and what it leaves out. Writes nothing. */
  systemDiagnosticsPreview(): Promise<DiagnosticsPreview>;
  /** Saves the diagnostics bundle (a zip with a manifest) in a folder the narrator chooses and answers its path so the UI can copy
   * it to the clipboard; the path is empty when the narrator cancelled. Nothing is sent anywhere. */
  systemSaveDiagnostics(): Promise<SaveDiagnosticsResult>;
  /** Narrows the app's one window to the companion width and pins it always-on-top, remembering its size and position
   * (src/studio/desktop/bindings_companion.go: never a second window). Entering twice keeps the first
   * saved bounds. */
  companionModeEnter(): Promise<void>;
  /** Puts the window back where `companionModeEnter` found it and un-pins it; a no-op when companion mode is not on. */
  companionModeExit(): Promise<void>;
  /** Reads the window's current real zoom level (docs/guides/using-the-app/navigation.md#zoom):
   * the UI calls this when it sees the page's own zoom change (a devicePixelRatio or resize event), since Wails v3
   * surfaces no zoom-changed callback on Windows. */
  windowZoom(): Promise<WindowZoom>;
  /** Sets the window's zoom, snapped to the nearest of the header's steps and clamped to [1.0, 2.0] host-side
   * regardless of what factor is sent. Called from the header's buttons, Ctrl+=/-/0, reset, and the
   * "set back to 200%" clamp the UI runs when it sees an external (Ctrl+wheel or pinch) zoom above the ceiling. */
  windowSetZoom(factor: number): Promise<WindowZoom>;
  /** Persists the window's zoom level so the next launch opens at it
   * (one app-wide level, not per project). Called from the header's useZoom hook, debounced, whenever the
   * level settles - a button, a shortcut, or the resize re-read that picks up an external Ctrl+wheel/pinch change. */
  windowSaveZoom(level: number): Promise<void>;
  /** Tells the host whether the page holds a draft that closing the window would drop (`pageHolds` in App.tsx). While it does, a close of the
   * window is cancelled by the host and put to the page as `window:close-requested`; with nothing held a close goes straight through (#3526). */
  windowCloseGuard(held: boolean): Promise<void>;
  /** The page received `window:close-requested` and is asking the narrator: the host then waits for the answer instead of closing the window on its own after a few seconds. */
  windowCloseAsked(): Promise<void>;
  /** The narrator's answer to the close question: true closes the window now (they saved, or chose Discard & continue), false keeps it open. */
  windowCloseAnswer(closeWindow: boolean): Promise<void>;
  /** The `window:close-requested` event: the host cancelled a close of the window because the page holds a draft, and wants the unsaved-changes question put. */
  subscribeWindowCloseRequested(onRequested: (request?: WindowCloseRequested) => void): () => void;
}

/** The payload of `window:close-requested`: whether the host holds a take of this app's, running or starting, and whether it is only starting (#4769). */
export type WindowCloseRequested = { taking?: boolean; starting?: boolean };

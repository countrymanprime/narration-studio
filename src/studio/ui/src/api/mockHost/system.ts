// The mock host (mockApi.ts): the system bindings.
import { parseWire } from '../wire/parseWire';
import { chapterListSchema } from '../schemas/manuscript';
import { productionOverviewSchema } from '../schemas/production';
import { guideEntitiesSchema } from '../schemas/storyBible';
import { bootstrapSchema } from '../schemas/system';
import type { NarrationApi, TranscriptState } from '../../types';
import { DESKTOP_HOST_API_VERSION } from '../../hostApi';
import { wireClone } from '../mockFixtures';
import type { AssetInstallState } from '../contracts/assets';
import { mockDictionaryLookup } from '../dictionaryMock';
import { type MockApiSeed, type MockState, mockDocumentId, wireContext } from './state';
import type { ProjectMock } from './project';
import { clamp } from '../../clamp';

const MOCK_AUDIO_SECONDS = 600;
let mockAudioUrl: string | undefined;

/**
 * Browser mock mode has no /media route, so play, skip, and the time readout
 * would have nothing to act on. This serves a real, silent WAV from memory
 * instead. It's built lazily and only where object URLs exist (not jsdom).
 */
export function mockAudioSource(): string | undefined {
  if (typeof URL.createObjectURL !== 'function') return undefined;
  if (!mockAudioUrl) {
    const sampleRate = 8000;
    const dataBytes = sampleRate * MOCK_AUDIO_SECONDS;
    const wav = new Uint8Array(44 + dataBytes).fill(128); // unsigned 8-bit silence
    const view = new DataView(wav.buffer);
    const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    text(36, 'data');
    view.setUint32(40, dataBytes, true);
    mockAudioUrl = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  }
  return mockAudioUrl;
}

export /** Answers that go through the real `parseWire` with a payload of the wrong shape, so the failure screens can be seen without a host. */
function invalidPayloadOverrides(which: 'bootstrap' | 'manuscript' | 'storybible' | 'production', base: NarrationApi): Partial<NarrationApi> {
  switch (which) {
    case 'bootstrap':
      return { bootstrap: async () => parseWire(bootstrapSchema, { ...(await base.bootstrap()), projectName: null }, wireContext('Bootstrap')) };
    case 'manuscript':
      return {
        manuscriptChapters: async () =>
          parseWire(
            chapterListSchema,
            { project: (await base.bootstrap()).projectFolder, chapters: [{ id: 'c-0001', title: 'Chapter One', index: 'first' }] },
            wireContext('ManuscriptChapters'),
          ),
      };
    case 'production':
      return { productionOverview: async () => parseWire(productionOverviewSchema, { chapters: 'none' }, wireContext('ProductionOverview')) };
    case 'storybible':
      return { guideEntities: async () => parseWire(guideEntitiesSchema, [{ id: 7, canonical_name: 'Alice' }], wireContext('GuideEntities')) };
  }
}

/** The system bindings: the handshake, bootstrap, notices and job ends, diagnostics and media. */
export function createSystemMock(
  s: MockState,
  initial: MockApiSeed,
  {
    version,
    project,
    transcript,
    dictionaryState,
    dawFacts,
    manuscriptReady,
    manuscriptImported,
  }: {
    version: () => string;
    project: ProjectMock;
    transcript: () => TranscriptState;
    dictionaryState: () => AssetInstallState;
    dawFacts: () => { reachable: boolean; projectMatches: boolean; bridge: boolean };
    /** Settles once the bundled manuscript has replaced the seed chapters, so the summary below counts the chapters the pages list. */
    manuscriptReady: Promise<unknown>;
    /** Whether an import has committed in this session: a project that booted with no manuscript (`noManuscript`) has one from then on, as the host's bootstrap reports. */
    manuscriptImported: () => boolean;
  },
) {
  let zoom = initial.zoom ?? 1.0;
  const bindings = {
    ready: async () => ({ apiVersion: DESKTOP_HOST_API_VERSION, diagnosticId: 'mock' }),
    bootstrap: async () => {
      await manuscriptReady;
      const narratable = s.chapters.filter((chapter) => chapter.contentKind !== 'reference');
      return {
        apiVersion: DESKTOP_HOST_API_VERSION,
        diagnosticId: 'mock',
        version: version(),
        projectFolder: project.projectFolder(),
        projectName: project.projectName(),
        daw: project.daw(),
        // Its own mutable state, not derived from `daw`: the real host computes this from the project's
        // manifest link, independent of the DAW label.
        dawFileLinked: project.dawFileLinked(),
        // Its own mutable state, not derived from `daw`: the real host computes this from a live
        // heartbeat. The mock never grows one on its own; `dawEngineMismatch` simulates the one case anything reads today - the engine chip's
        // mismatch state - without pretending to a full heartbeat.
        dawReachable: initial.dawEngineMismatch ?? dawFacts().reachable,
        dawProjectMatches: initial.dawEngineMismatch ? false : dawFacts().projectMatches,
        manuscript:
          (initial.noManuscript && !manuscriptImported()) || initial.manuscriptCandidate
            ? null
            : {
                // The id the host's links answer names (the real host's is the manuscript's documentId too), so a copy of the links is kept for it.
                id: mockDocumentId,
                format: 'docx',
                sourceName: 'Alice.docx',
                importedAt: '2026-01-01T00:00:00Z',
                // The page's own figures (the Production header sums the same chapters), so the two never disagree.
                narratableWordCount: narratable.reduce((sum, chapter) => sum + chapter.wordCount, 0),
                narratableChapterCount: narratable.length,
              },
        manuscriptCandidate: initial.manuscriptCandidate ?? null,
        runtime: {},
        transcript: wireClone(transcript()),
      };
    },
    reportClientDiagnostic: async () => {},
    systemNotify: async () => {},
    systemLookup: async (word) => mockDictionaryLookup(word, dictionaryState()),
    systemOpenLogFolder: async () => {
      // update.OpenFolder's refusal when explorer.exe cannot be started.
      if (initial.logFolderRefused) throw new Error('The folder could not be opened.');
    },
    // The mock has no window to resize or pin (the browser's own is the whole viewport): both succeed and do nothing.
    companionModeEnter: async () => {},
    companionModeExit: async () => {},
    systemDiagnosticsPreview: async () => ({
      format: 1,
      createdAt: '2026-09-26T12:00:00Z',
      appVersion: '0.0.0-dev',
      redactionVersion: 1,
      traceEnabled: true,
      files: [
        { name: 'trace.jsonl', lines: 412, bytes: 61234, source: 'logs/trace.jsonl and its backups' },
        { name: 'run.jsonl', lines: 38, bytes: 4120, source: 'logs/run.jsonl, allow-listed keys only' },
      ],
      excluded: [
        { name: 'sidecar stderr (plain lines)', reason: 'free text from the Python tools; only the lines a sidecar wrote as typed events are kept' },
        { name: 'host.log', reason: 'free-text messages; folded in when the host logs through the trace' },
        { name: 'bridge.jsonl (free-text values)', reason: "a record's value that is not a number, a flag or a single word is dropped" },
      ],
      leakCheck: { terms: 6, linesDropped: 0 },
      note: 'Nothing is sent anywhere. Attach this file to a GitHub issue by hand.',
    }),
    systemTraceBatch: async () => ({ accepted: 0, refused: 0 }),
    systemSaveDiagnostics: async () => ({ path: 'C:/Users/narrator/Documents/diagnostics-20260926T120000.zip' }),
    // The mock has no real webview zoom to read, so it keeps its own level in memory (`?mockZoom=`). Unlike the real host it does not snap to the header's steps: the mock only ever
    // sees the exact values the UI's own hook computes.
    windowZoom: async () => ({ level: zoom }),
    windowSetZoom: async (factor) => {
      zoom = clamp(factor, 1, 2);
      return { level: zoom };
    },
    // The mock has no disk to persist to: it only proves the UI
    // calls it, the same way companionModeEnter/Exit do nothing for a mock with no real window.
    windowSaveZoom: async () => {},
    // The mock has no window to close: the guard, the receipt and the answer do nothing, and nothing asks (App.test.tsx drives the event through an override).
    windowCloseGuard: async () => {},
    windowCloseAsked: async () => {},
    windowCloseAnswer: async () => {},
    subscribeWindowCloseRequested: () => () => {},
    subscribeNotices: (onNotice) => {
      const text = initial.notice;
      if (!text) return () => {};
      const timer = setTimeout(() => onNotice(text), 0);
      return () => clearTimeout(timer);
    },
    subscribeJobEnded: (onEnded) => {
      s.jobEndListeners.add(onEnded);
      return () => void s.jobEndListeners.delete(onEnded);
    },
    subscribeLiveUpdateHealth: (onDegraded) => {
      if (!initial.liveUpdatesDegraded) return () => {};
      const timer = setTimeout(onDegraded, 0);
      return () => clearTimeout(timer);
    },
    mediaUrl: (sourceFile) => mockAudioSource() ?? sourceFile,
  } satisfies Partial<NarrationApi>;
  return { bindings };
}

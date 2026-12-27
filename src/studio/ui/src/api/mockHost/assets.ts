// The mock host (mockApi.ts): downloaded assets.
import type { NarrationApi } from '../../types';
import { createTeleprompterMock } from '../teleprompterMock';
import { createInstallMock, installSeedFor, LOCAL_ASSETS_SEEDS } from '../assetInstallMock';
import type { AssetInstallState, AssetMoveState } from '../contracts/assets';
import type { CoverageEngines } from '../contracts/coverage';
import { MOCK_DICTIONARY, MOCK_DICTIONARY_DISK_SIZE, MOCK_DICTIONARY_DOWNLOAD_SIZE } from '../dictionaryMock';
import { MOCK_ANALYSIS_TOOLS } from './analysisTools';
import type { MockApiSeed } from './state';
import { brand } from '../../brand.gen';

type AssetFactsSource = {
  id: string;
  displayName: string;
  version: string;
  publisher: string;
  license: string;
  licenseUrl: string;
  modelCardUrl: string;
  provenanceUrl: string;
  attribution: string;
  downloadSize: number;
};

const PIPER_VOICES = 'https://huggingface.co/rhasspy/piper-voices';
const PIPER_PIN = '5041a7a49ae5b3a0f30e6837769eb03fdbb231bd';
const librivoxVoice = (id: string, path: string, displayName: string, downloadSize: number): AssetFactsSource & { locale: string } => ({
  id,
  displayName,
  locale: id.slice(0, 5),
  version: PIPER_PIN,
  publisher: 'rhasspy',
  license: 'Public domain training data (LibriVox); Piper Voices repository MIT',
  licenseUrl: 'https://librivox.org',
  modelCardUrl: `${PIPER_VOICES}/blob/${PIPER_PIN}/${path}/MODEL_CARD`,
  provenanceUrl: `${PIPER_VOICES}/tree/${PIPER_PIN}/${path}`,
  attribution: 'Public domain LibriVox recordings; dataset and Piper voice model by Bryce Beattie, published by rhasspy.',
  downloadSize,
});

/** The approved voices after LJ Speech, as config/tts-assets.json lists them. */
const MOCK_OTHER_VOICES: ReadonlyArray<AssetFactsSource & { locale: string }> = [
  librivoxVoice('en_GB-cori-high', 'en/en_GB/cori/high', 'Cori (British English)', 114219352 + 4963),
  librivoxVoice('en_US-kristin-medium', 'en/en_US/kristin/medium', 'Kristin (U.S. English)', 63531379 + 4968),
  librivoxVoice('en_US-norman-medium', 'en/en_US/norman/medium', 'Norman (U.S. English)', 63531379 + 4968),
];

/** Where the mock says downloaded assets are kept. */
export const MOCK_ASSET_ROOT = `C:/Users/narrator/AppData/Local/${brand.identity.dataFolder}/assets`;

/** The folder the mock's picker answers with, and where `?mockMove=moved` boots. */
export const MOCK_MOVED_ROOT = 'D:/Audio/Narration models';

const IDLE_MOVE: AssetMoveState = { id: '', startedAt: '', phase: 'idle', target: '', message: '', percent: 0, bytesDone: 0, bytesTotal: 0, error: '' };
const MOVE_FAILURE = 'The disk filled up while the models were being copied. Free some space or choose another folder. Your models are still where they were.';

/** The asset bindings: the preview voice, the Whisper and Moonshine models, the language model and the dictionary. */
export function createAssetsMock(initial: MockApiSeed) {
  let ttsInstalled = false;
  // What the host says about a voice that is not installed yet (Go's previewVoice); the install state and download size are separate keys.
  const mockVoiceIdentity = {
    id: 'en_US-ljspeech-high',
    provider: 'piper',
    displayName: 'LJ Speech (U.S. English)',
    locale: 'en_US',
    version: '1.0.0',
    publisher: 'rhasspy',
    license: 'Public domain training data; Piper Voices repository MIT',
    licenseUrl: 'https://keithito.com/LJ-Speech-Dataset/',
    modelCardUrl: 'https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/en/en_US/ljspeech/high/MODEL_CARD',
    provenanceUrl: 'https://huggingface.co/rhasspy/piper-voices/tree/v1.0.0/en/en_US/ljspeech/high',
    attribution: 'LJ Speech Dataset (public domain); Piper voice model by rhasspy contributors.',
  };
  const mockVoice = { ...mockVoiceIdentity, downloadSize: 114203981, installState: 'not_installed' as const };
  // The catalog's other voices (config/tts-assets.json; mockApi.test.ts keeps the ids equal): listed, downloaded and removed one by one,
  // never installed at the start, so the voice list shows one installed voice among several that are not.
  const otherVoices = MOCK_OTHER_VOICES.map((identity) => {
    const voice = { ...identity, installed: false };
    const install = createInstallMock({
      total: identity.downloadSize,
      noun: 'voice',
      idPrefix: `mock-other-voice-${identity.id}`,
      extra: { kind: 'tts', assetId: identity.id },
      onInstalled: () => {
        voice.installed = true;
      },
    });
    return { voice, install };
  });
  const otherVoice = (id: string) => otherVoices.find(({ voice }) => voice.id === id);
  const otherVoiceJob = (jobId: string) => otherVoices.find(({ voice }) => jobId.startsWith(`mock-other-voice-${voice.id}-`));
  // Whisper defaults to already installed so existing setup/run flows are not
  // gated in every test; a dedicated scenario removes it first (assetsRemove) to
  // exercise the asset_required prompt.
  // A download seed boots without the model, so a page that needs it asks to download it.
  // The seeds for the Local assets page (installing, checking, damaged) keep it installed, so the page shows a mix of states.
  const localAssetsSeed = initial.assets !== undefined && LOCAL_ASSETS_SEEDS.includes(initial.assets);
  let whisperInstalled = initial.assets === undefined || localAssetsSeed;
  // Damaged: the files are there but no longer match, which is what `verification_failed` (Needs repair) says. A repair or a removal ends it.
  let whisperDamaged = initial.assets === 'damaged';
  const whisperState = (): AssetInstallState => (!whisperInstalled ? 'not_installed' : whisperDamaged ? 'verification_failed' : 'installed');
  // The Story Bible language model is installed by default for the same reason; a download seed boots without it, so the build asks first.
  let spacyInstalled = initial.assets === undefined || localAssetsSeed;
  const mockWhisperIdentity = {
    id: 'small',
    provider: 'faster-whisper',
    displayName: 'Small',
    version: '536b0662742c02347bc0e980a01041f333bce120',
    publisher: 'Systran',
    license: 'MIT',
    licenseUrl: 'https://huggingface.co/Systran/faster-whisper-small',
    modelCardUrl: 'https://huggingface.co/Systran/faster-whisper-small',
    provenanceUrl: 'https://huggingface.co/Systran/faster-whisper-small',
    attribution: 'CTranslate2 conversion of OpenAI Whisper small, published by Systran.',
  };
  const voiceInstall = createInstallMock({
    total: 114203981,
    noun: 'voice',
    extra: { kind: 'tts', assetId: 'en_US-ljspeech-high' },
    seed: installSeedFor(initial.assets),
    onInstalled: () => {
      ttsInstalled = true;
    },
  });
  // A page opened while the voice downloads follows the job through the list's `activeJobId` (the Local assets page, `?mockAssets=installing|checking`).
  if (initial.assets === 'installing' || initial.assets === 'checking') void voiceInstall.start();
  const modelInstall = createInstallMock({
    total: 483546902 + 2370 + 2203239 + 459861,
    noun: 'transcription model',
    extra: { kind: 'whisper', assetId: 'small' },
    // The Local assets seeds hold the voice download and nothing else: the Whisper model is repaired and reinstalled to the end.
    seed: localAssetsSeed ? undefined : initial.assets,
    onInstalled: () => {
      whisperInstalled = true;
      whisperDamaged = false;
    },
  });
  const mockLanguageModel = {
    id: 'en_core_web_sm',
    provider: 'spacy',
    displayName: 'English, small (fast)',
    description: 'The default: a small download that runs on any computer.',
    version: '3.8.0',
    publisher: 'Explosion',
    license: 'MIT',
    licenseUrl: 'https://spacy.io/models/en#en_core_web_sm',
    modelCardUrl: 'https://github.com/explosion/spacy-models/releases/tag/en_core_web_sm-3.8.0',
    provenanceUrl: 'https://github.com/explosion/spacy-models/releases/tag/en_core_web_sm-3.8.0',
    attribution: 'spaCy English pipeline by Explosion (MIT). Trained on OntoNotes 5, the ClearNLP dependency conversion and WordNet 3.0.',
  };
  const languageModelInstall = createInstallMock({
    total: 12806118,
    noun: 'language model',
    extra: { kind: 'spacy', assetId: 'en_core_web_sm' },
    seed: localAssetsSeed ? undefined : initial.assets,
    onInstalled: () => {
      spacyInstalled = true;
    },
  });
  // The Teleprompter's second live engine: the real catalog's tiny model
  // (config/moonshine-assets.json), installed or not on the same seeds as the Whisper model.
  let moonshineInstalled = initial.assets === undefined || localAssetsSeed;
  const MOONSHINE_TINY_BYTES = 77748675;
  const mockMoonshineIdentity = {
    id: 'tiny',
    provider: 'moonshine',
    displayName: 'Tiny',
    version: 'quantized_26_08_21',
    publisher: 'Moonshine AI',
    license: 'MIT',
    licenseUrl: 'https://github.com/moonshine-ai/moonshine/blob/main/LICENSE',
    modelCardUrl: 'https://github.com/moonshine-ai/moonshine',
    provenanceUrl: 'https://download.moonshine.ai/model/tiny-streaming-en/quantized_26_08_21',
    attribution: 'Moonshine tiny-streaming-en, published by Moonshine AI (Useful Sensors), MIT licensed.',
  };
  const moonshineInstall = createInstallMock({
    total: MOONSHINE_TINY_BYTES,
    noun: 'Moonshine model',
    extra: { kind: 'moonshine', assetId: 'tiny' },
    seed: localAssetsSeed ? undefined : initial.assets,
    onInstalled: () => {
      moonshineInstalled = true;
    },
  });
  // The dictionary is installed by default like the language model, and a download seed boots without it; `damaged` is an index that fails its check.
  let dictionaryState: AssetInstallState =
    initial.dictionary === 'damaged'
      ? 'verification_failed'
      : initial.dictionary === 'missing' || (initial.assets !== undefined && !localAssetsSeed)
        ? 'not_installed'
        : 'installed';
  const dictionaryInstall = createInstallMock({
    total: MOCK_DICTIONARY_DOWNLOAD_SIZE,
    noun: 'dictionary',
    extra: { kind: 'dictionary', assetId: MOCK_DICTIONARY.id },
    seed: localAssetsSeed ? undefined : initial.assets,
    onInstalled: () => {
      dictionaryState = 'installed';
    },
  });
  // Moving the downloads: the folder in use, the old copy awaiting an answer, and the one move. One step for each time it is asked how it is
  // going, as the scripted installs are; the seeds hold it at copying or checking, or fail it.
  let root = initial.assetMove === 'moved' ? MOCK_MOVED_ROOT : MOCK_ASSET_ROOT;
  let previousRoot = initial.assetMove === 'moved' ? MOCK_ASSET_ROOT : '';
  let move: AssetMoveState = IDLE_MOVE;
  let moveStep = 0;
  // What the move copies: what the page says is used, set when a move starts (listUsed).
  let moveBytes = 495_000_000;
  let listUsed: () => Promise<number> = async () => moveBytes;
  const moveAt = (phase: AssetMoveState['phase'], percent: number, message: string, error = ''): AssetMoveState => ({
    ...move,
    phase,
    percent,
    message,
    error,
    bytesDone: Math.floor((moveBytes * percent) / 100),
    bytesTotal: moveBytes,
  });
  const installMockFor = (jobId: string) =>
    otherVoiceJob(jobId)?.install ??
    (jobId.startsWith('mock-voice')
      ? voiceInstall
      : jobId.startsWith('mock-language')
        ? languageModelInstall
        : jobId.startsWith('mock-Moonshine')
          ? moonshineInstall
          : jobId.startsWith('mock-dictionary')
            ? dictionaryInstall
            : modelInstall);
  const mockWhisperModel = {
    ...mockWhisperIdentity,
    ...(initial.assetNames === 'long'
      ? { displayName: 'Small, multilingual, int8 weights for CTranslate2 (faster-whisper-small-ct2-int8-multilingual-2026-release)' }
      : {}),
    downloadSize: 483546902 + 2370 + 2203239 + 459861,
    installState: 'not_installed' as const,
  };
  // What Check the files found, by `kind/id`, over the state the booleans above give: `?mockAssetsVerify=damaged|absent` sets it, and an
  // install that succeeds or a removal clears it. The time of the last check that found the files whole, for `verifiedAt`.
  const found = new Map<string, AssetInstallState>();
  const checkedAt = new Map<string, string>();
  // The first-use gate every Whisper start has (teleprompter, recording coverage): undefined once the model is installed.
  const whisperAssetRequired = () =>
    whisperInstalled
      ? undefined
      : {
          status: 'asset_required' as const,
          model: mockWhisperIdentity,
          installState: 'not_installed' as const,
          downloadSize: mockWhisperModel.downloadSize,
          diskSize: mockWhisperModel.downloadSize,
          installPath: MOCK_ASSET_ROOT + '/whisper/faster-whisper/small',
        };
  // The Teleprompter's first-use gate, for either live engine.
  const teleprompterAssetRequired: TeleprompterAssetRequired = (engine) => {
    if (engine === 'moonshine') {
      return moonshineInstalled
        ? undefined
        : {
            status: 'asset_required',
            engine,
            model: mockMoonshineIdentity,
            installState: 'not_installed',
            downloadSize: MOONSHINE_TINY_BYTES,
            diskSize: MOONSHINE_TINY_BYTES,
            installPath: MOCK_ASSET_ROOT + '/moonshine/moonshine/tiny/quantized_26_08_21',
          };
    }
    return whisperInstalled
      ? undefined
      : {
          status: 'asset_required',
          engine,
          model: mockWhisperIdentity,
          installState: 'not_installed',
          downloadSize: mockWhisperModel.downloadSize,
          diskSize: mockWhisperModel.downloadSize,
          installPath: MOCK_ASSET_ROOT + '/whisper/faster-whisper/small',
        };
  };
  // What a check of every byte finds on this mock computer.
  const whatIsThere = (kind: string, id: string): AssetInstallState => {
    const earlier = found.get(`${kind}/${id}`);
    if (earlier) return earlier;
    if (kind === 'dictionary') return dictionaryState;
    const other = kind === 'tts' ? otherVoice(id) : undefined;
    if (other) return other.voice.installed ? 'installed' : 'not_installed';
    if (kind === 'whisper') return whisperState();
    const installed = kind === 'tts' ? ttsInstalled : kind === 'spacy' ? spacyInstalled : kind === 'moonshine' && moonshineInstalled;
    return installed ? 'installed' : 'not_installed';
  };
  const bindings = {
    ttsInstall: async (voiceId) => {
      const other = otherVoice(voiceId);
      if (other) return { ...(await other.install.start()), voiceId };
      if (voiceId !== mockVoice.id) throw new Error('Unknown approved TTS voice.');
      return { ...(await voiceInstall.start()), voiceId };
    },
    ttsInstallState: async (jobId) => {
      const other = otherVoiceJob(jobId);
      return other ? { ...(await other.install.state(jobId)), voiceId: other.voice.id } : { ...(await voiceInstall.state(jobId)), voiceId: mockVoice.id };
    },
    ttsInstallCancel: async (jobId) => {
      const other = otherVoiceJob(jobId);
      return other ? { ...(await other.install.cancel(jobId)), voiceId: other.voice.id } : { ...(await voiceInstall.cancel(jobId)), voiceId: mockVoice.id };
    },
    whisperInstall: async (modelId) => {
      if (modelId !== mockWhisperModel.id) throw new Error('Unknown approved transcription model.');
      return { ...(await modelInstall.start()), modelId };
    },
    whisperInstallState: async (jobId) => ({ ...(await modelInstall.state(jobId)), modelId: mockWhisperModel.id }),
    whisperInstallCancel: async (jobId) => ({ ...(await modelInstall.cancel(jobId)), modelId: mockWhisperModel.id }),
    assetsList: async () => {
      if (initial.assetsList === 'loading') return new Promise<never>(() => {});
      if (initial.assetsList === 'fails') throw new Error('The list of downloads could not be read from this computer.');
      const item = (kind: string, kindLabel: string, model: AssetFactsSource, listed: AssetInstallState, activeJobId: string) => {
        const installState = found.get(`${kind}/${model.id}`) ?? listed;
        return {
          kind,
          kindLabel,
          id: model.id,
          displayName: model.displayName,
          version: model.version,
          publisher: model.publisher,
          license: model.license,
          licenseUrl: model.licenseUrl,
          modelCardUrl: model.modelCardUrl,
          provenanceUrl: model.provenanceUrl,
          attribution: model.attribution,
          downloadSize: model.downloadSize,
          installState,
          diskSize: kind === 'spacy' ? 15251718 : model.downloadSize,
          path: `${MOCK_ASSET_ROOT}/${kind}/${model.id}`,
          installedAt: installState === 'not_installed' ? '' : '2026-09-20T09:30:00Z',
          verifiedAt: installState === 'installed' ? (checkedAt.get(`${kind}/${model.id}`) ?? '2026-09-20T09:30:00Z') : '',
          activeJobId,
        };
      };
      const voice = item('tts', 'Preview voice', mockVoice, ttsInstalled ? 'installed' : 'not_installed', voiceInstall.activeId());
      const others = otherVoices.map(({ voice: other, install }) =>
        item('tts', 'Preview voice', other, other.installed ? 'installed' : 'not_installed', install.activeId()),
      );
      const language = item(
        'spacy',
        'Story Bible language model',
        { ...mockLanguageModel, downloadSize: 12806118 },
        spacyInstalled ? 'installed' : 'not_installed',
        languageModelInstall.activeId(),
      );
      const model = item('whisper', 'Transcription model', mockWhisperModel, whisperState(), modelInstall.activeId());
      const dictionary = {
        ...item('dictionary', 'Dictionary', { ...MOCK_DICTIONARY, downloadSize: MOCK_DICTIONARY_DOWNLOAD_SIZE }, dictionaryState, dictionaryInstall.activeId()),
        diskSize: MOCK_DICTIONARY_DISK_SIZE,
      };
      // None is installable yet (the host's catalog pins no tool's every file), so each is listed not installed, with its reason.
      const analysis = MOCK_ANALYSIS_TOOLS.map((tool) => ({
        ...tool,
        kind: 'analysis',
        kindLabel: 'Analysis tool',
        path: `${MOCK_ASSET_ROOT}/analysis/${tool.id}`,
        installState: 'not_installed' as const,
        installedAt: '',
        verifiedAt: '',
        activeJobId: '',
      }));
      return {
        cacheRoot: root,
        defaultRoot: MOCK_ASSET_ROOT,
        custom: root !== MOCK_ASSET_ROOT,
        previousRoot,
        folderNote: '', // Only what verifies counts: a damaged asset is not one the app can use.
        totalInstalledBytes: [voice, ...others, model, language, dictionary].reduce(
          (sum, listed) => sum + (listed.installState === 'installed' ? listed.diskSize : 0),
          0,
        ),
        assets: [voice, ...others, model, language, dictionary, ...analysis],
      };
    },
    assetsInstall: async (kind, id) => {
      if (kind === 'tts' && id === mockVoice.id) return voiceInstall.start();
      if (kind === 'tts' && otherVoice(id)) return otherVoice(id)!.install.start();
      if (kind === 'whisper' && id === mockWhisperModel.id) return modelInstall.start();
      if (kind === 'spacy' && id === mockLanguageModel.id) return languageModelInstall.start();
      if (kind === 'moonshine' && id === mockMoonshineIdentity.id) return moonshineInstall.start();
      if (kind === 'dictionary' && id === MOCK_DICTIONARY.id) return dictionaryInstall.start();
      throw new Error(`"${id}" is not in the approved catalog of ${kind}`);
    },
    assetsInstallState: async (jobId) => {
      const job = await installMockFor(jobId).state(jobId);
      if (job.phase === 'success') found.delete(`${job.kind}/${job.assetId}`);
      return job;
    },
    assetsInstallCancel: async (jobId) => installMockFor(jobId).cancel(jobId),
    assetsVerify: async (kind, id) => {
      const key = `${kind}/${id}`;
      const seed = initial.assetsVerify;
      if (seed === 'hangs') return new Promise<never>(() => {});
      // A real check reads every byte; a short wait lets the busy row be seen.
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (seed === 'fails') throw new Error('Access is denied to model.bin.');
      if (seed === 'silent') throw new Error('');
      if (seed === 'damaged' || seed === 'absent') {
        found.set(key, seed === 'damaged' ? 'verification_failed' : 'not_installed');
        return { kind, id, installState: found.get(key)! };
      }
      const answer = { kind, id, installState: whatIsThere(kind, id) };
      if (answer.installState === 'installed') checkedAt.set(key, new Date().toISOString());
      return answer;
    },
    assetsOpenFolder: async () => {},
    assetsFolderPick: async () => ({ path: initial.assetMove === 'cancel' ? '' : MOCK_MOVED_ROOT }),
    assetsMoveStart: async (target) => {
      if (previousRoot) throw new Error(`The old copy in ${previousRoot} is still on this computer: delete it or keep it before moving the models again.`);
      if (move.phase === 'copying' || move.phase === 'verifying') throw new Error('The models are already being moved.');
      const to = target === '' ? MOCK_ASSET_ROOT : target;
      if (!/^([A-Za-z]:[\\/]|\/)/.test(to)) throw new Error('Choose a folder by its full path.');
      if (to === root) throw new Error('The models are already in that folder.');
      moveStep = 0;
      moveBytes = await listUsed();
      move = { ...IDLE_MOVE, id: `mock-move-${Date.now()}`, startedAt: new Date().toISOString(), target: to };
      move = moveAt('copying', 0, 'Copying the models…');
      return move;
    },
    assetsMoveState: async () => {
      if (move.phase !== 'copying' && move.phase !== 'verifying') return move;
      moveStep += 1;
      const seed = initial.assetMove;
      if (seed === 'copying') move = moveAt('copying', 40, 'Copying the models…');
      else if (seed === 'verifying') move = moveAt('verifying', 80, 'Checking the copy…');
      else if (seed === 'fails') move = moveAt('error', 40, MOVE_FAILURE, MOVE_FAILURE);
      else if (moveStep === 1) move = moveAt('copying', 30, 'Copying the models…');
      else if (moveStep === 2) move = moveAt('verifying', 70, 'Checking the copy…');
      else {
        previousRoot = root;
        root = move.target;
        // Moving back to the default folder is no longer a custom location.
        move = moveAt('success', 100, 'The models are in the new folder and in use.');
      }
      return move;
    },
    assetsMoveCancel: async () => {
      if (move.phase === 'copying' || move.phase === 'verifying') {
        move = moveAt('cancelled', 0, 'The move was cancelled. Your models are still where they were.');
      }
      return move;
    },
    assetsMoveDeleteOld: async () => {
      if (!previousRoot) throw new Error('There is no old copy to answer for.');
      previousRoot = '';
    },
    assetsMoveKeepOld: async () => {
      if (!previousRoot) throw new Error('There is no old copy to answer for.');
      previousRoot = '';
    },
    assetsRemove: async (kind, id) => {
      found.delete(`${kind}/${id}`);
      const other = kind === 'tts' ? otherVoice(id) : undefined;
      if (other) other.voice.installed = false;
      else if (kind === 'tts') ttsInstalled = false;
      else if (kind === 'spacy') spacyInstalled = false;
      else if (kind === 'moonshine') moonshineInstalled = false;
      else if (kind === 'dictionary') dictionaryState = 'not_installed';
      else {
        whisperInstalled = false;
        whisperDamaged = false;
      }
    },
  } satisfies Partial<NarrationApi>;
  listUsed = async () => (await bindings.assetsList()).totalInstalledBytes;
  return {
    bindings,
    ttsInstalled: () => ttsInstalled,
    spacyInstalled: () => spacyInstalled,
    whisperInstalled: () => whisperInstalled,
    dictionaryState: () => dictionaryState,
    whisperAssetRequired,
    coverageEngines: (): CoverageEngines => ({
      engines: [{ id: mockWhisperIdentity.id, label: mockWhisperIdentity.displayName, family: 'whisper', installState: whisperState() }],
      default: mockWhisperIdentity.id,
      // The shipped settings (config/defaults.json): the cascade off, five-minute chunks with a six second crossover, workers chosen from the model.
      defaults: { recheck: false, recheckModel: mockWhisperIdentity.id, recheckBelow: 0.5, workers: 0, chunkSeconds: 60, overlapSeconds: 6, chapters: 1 },
    }),
    teleprompterAssetRequired,
    mockVoiceIdentity,
    mockVoice,
    mockWhisperIdentity,
    mockWhisperModel,
    mockLanguageModel,
  };
}

export type AssetsMock = ReturnType<typeof createAssetsMock>;
type TeleprompterAssetRequired = Parameters<typeof createTeleprompterMock>[0]['assetRequired'];

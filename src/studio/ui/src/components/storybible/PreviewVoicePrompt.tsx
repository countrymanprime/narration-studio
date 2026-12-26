import { useAssetInstall } from '../../hooks/useAssetInstall';
import { usePort } from '../../ports/usePort';
import type { GuidePreview, TtsInstallJob } from '../../types';
import { AssetFacts } from '../assets/AssetFacts';
import { AssetInstallPrompt } from '../assets/AssetInstallPrompt';

export type PreviewAssetRequired = Extract<GuidePreview, { status: 'asset_required' }>;

/**
 * "Download local preview voice?" for one name the narrator asked to hear, and the download itself: the open entry draws it for its own play buttons, and the
 * entry list for a Hear, which leaves the open entry alone (#3495). `onInstalled` carries on with the preview asked for.
 */
export function PreviewVoicePrompt({
  preview,
  name,
  onInstalled,
  dismiss,
}: {
  preview: PreviewAssetRequired;
  name: string;
  onInstalled: () => void | Promise<void>;
  dismiss: () => void;
}) {
  const tts = usePort('tts');
  const install = useAssetInstall<TtsInstallJob>({
    start: () => tts.ttsInstall(preview.voice.id),
    state: (jobId) => tts.ttsInstallState(jobId),
    cancel: (jobId) => tts.ttsInstallCancel(jobId),
    onSuccess: onInstalled,
  });
  return (
    <AssetInstallPrompt
      ask={{
        title: 'Download local preview voice?',
        body: `This local voice is needed to play “${name}”. It is not bundled with the app and will be stored in your per-user asset cache.`,
        confirmLabel: 'Download voice',
      }}
      workTitle="Downloading preview voice"
      install={install}
      dismiss={dismiss}
    >
      <AssetFacts
        label="Voice"
        name={`${preview.voice.displayName} · ${preview.voice.locale}`}
        version={preview.voice.version}
        publisher={preview.voice.publisher}
        license={preview.voice.license}
        licenseUrl={preview.voice.licenseUrl}
        modelCardUrl={preview.voice.modelCardUrl}
        provenanceUrl={preview.voice.provenanceUrl}
        downloadSize={preview.downloadSize}
        diskSize={preview.diskSize}
        installPath={preview.installPath}
      />
    </AssetInstallPrompt>
  );
}

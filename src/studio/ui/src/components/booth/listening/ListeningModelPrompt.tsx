import { AssetFacts } from '../../assets/AssetFacts';
import { AssetInstallPrompt } from '../../assets/AssetInstallPrompt';
import type { TeleprompterSession } from '../useTeleprompterSession';

/**
 * The live model question, asked when a session found its model missing (`session.prompt`): nothing downloads until the
 * narrator confirms, and a finished download starts the session. The Companion's frozen `ReadAlongView` keeps its own copy (DQ-13).
 */
export function ListeningModelPrompt({ session }: { session: Pick<TeleprompterSession, 'prompt' | 'modelInstall' | 'closeModelPrompt'> }) {
  const { prompt } = session;
  if (!prompt) return null;
  return (
    <AssetInstallPrompt
      ask={{
        title: 'Download the live model?',
        body: `The ${prompt.model.displayName} model follows your voice as you read. It is not bundled with the app and will be stored in your per-user asset cache.`,
        confirmLabel: 'Download model',
      }}
      workTitle="Downloading the live model"
      install={session.modelInstall}
      dismiss={session.closeModelPrompt}
    >
      <AssetFacts
        label="Model"
        name={prompt.model.displayName}
        version={prompt.model.version}
        publisher={prompt.model.publisher}
        license={prompt.model.license}
        licenseUrl={prompt.model.licenseUrl}
        modelCardUrl={prompt.model.modelCardUrl}
        provenanceUrl={prompt.model.provenanceUrl}
        downloadSize={prompt.downloadSize}
        diskSize={prompt.diskSize}
        installPath={prompt.installPath}
      />
    </AssetInstallPrompt>
  );
}

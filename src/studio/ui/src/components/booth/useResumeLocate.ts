import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/ApiContext';
import { apiErrorMessage } from '../../api/errorMessage';
import { useAssetInstall } from '../../hooks/useAssetInstall';
import type { TeleprompterLocateResult, WhisperInstallJob } from '../../types';

export type LocateState = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'answered'; result: TeleprompterLocateResult };

/**
 * Asks the host where the chapter's recording ends (`TeleprompterLocate`) once when the read-aloud dialog opens,
 * again for a track the narrator picks, and again after the transcription model it needed was downloaded. It only reads; the
 * model download it may need waits for the narrator's confirm (`modelInstall` behind `WhisperModelPrompt`).
 *
 * `enabled` false holds every lookup back (the Companion offers the recorded position first and asks the recording only when the narrator
 * wants a different start); `locate` and `retry` do nothing until it is true.
 *
 * `model` is the session's transcription model, read when a lookup starts: changing it later does not re-run the transcription.
 */
export function useResumeLocate(chapterId: string, model: string, enabled = true) {
  const api = useApi();
  const [state, setState] = useState<LocateState>({ kind: 'loading' });
  const [asking, setAsking] = useState(false);
  const modelRef = useRef(model);
  useEffect(() => {
    modelRef.current = model;
  }, [model]);
  // Every lookup gets a number, and only the latest one may set the state: a slow answer for a track the narrator has
  // since changed (or for a dialog that closed) is dropped.
  const latest = useRef(0);
  const trackRef = useRef<string | undefined>(undefined);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const locate = useCallback(
    (trackGuid?: string, again = false) => {
      if (!enabledRef.current) return Promise.resolve();
      const id = ++latest.current;
      trackRef.current = trackGuid;
      // A read again keeps the failure said until it answers, so its Retry keeps its place and the keyboard.
      setState((held) => (again && held.kind === 'failed' ? held : { kind: 'loading' }));
      const options = { model: modelRef.current, ...(trackGuid ? { trackGuid } : {}) };
      // The promise settles with the read, so a Retry stays busy until then.
      return api
        .teleprompterLocate(chapterId, options)
        .then((result) => id === latest.current && setState({ kind: 'answered', result }))
        .catch((reason) => id === latest.current && setState({ kind: 'failed', message: apiErrorMessage(reason) }));
    },
    [api, chapterId],
  );

  useEffect(() => {
    void locate();
    return () => {
      latest.current += 1;
    };
  }, [locate, enabled]);

  const prompt = state.kind === 'answered' && state.result.status === 'asset_required' ? state.result : undefined;
  const modelInstall = useAssetInstall<WhisperInstallJob>({
    start: () => (prompt ? api.whisperInstall(prompt.model.id) : Promise.reject(new Error('Nothing to download.'))),
    state: (jobId) => api.whisperInstallState(jobId),
    cancel: (jobId) => api.whisperInstallCancel(jobId),
    onSuccess: () => {
      setAsking(false);
      void locate(trackRef.current);
    },
  });

  const askForModel = () => {
    modelInstall.reset();
    setAsking(true);
  };
  const closeModelPrompt = () => {
    setAsking(false);
    modelInstall.reset();
  };
  // Stable, so a subscription can hold it (ResumePrompt re-runs the lookup when REAPER's cursor settles).
  const retry = useCallback(() => locate(trackRef.current, true), [locate]);

  // A locate only ever runs Whisper; the shared model prompt names the engine it installs for.
  const modelPrompt = asking && prompt ? { ...prompt, engine: 'whisper' as const } : undefined;
  return { state, locate, retry, prompt: modelPrompt, askForModel, closeModelPrompt, modelInstall };
}

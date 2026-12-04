import { ACTIVE_PHASES, type TeleprompterSession } from '../useTeleprompterSession';

type Session = Pick<TeleprompterSession, 'error' | 'canStart' | 'startReason' | 'device' | 'devicesLoading' | 'settingsLoaded'> & {
  /** The last start found the speech model missing and the question about it has been answered. */
  modelMissing?: boolean;
  /** The catalog of downloads says the speech model is not on this computer, before any start has asked for it. */
  modelNotInstalled?: boolean;
  prompt?: unknown;
  /** A take is running: Space would stop it, not ask about the model again. */
  recording?: boolean;
  /** The host's own state of the session: a session that ended in an error (a microphone unplugged mid-take) says so here, not in `error`. */
  host?: Pick<TeleprompterSession['host'], 'phase' | 'message'>;
};

const NO_MIC = 'Choose a microphone first.';

/**
 * Why the text cannot follow the narrator's voice, for the Booth's footer, or nothing when it can. A take does not begin without it
 * (the Booth starts listening first); a session that fails later leaves the take running. Nothing is said while the microphones and the saved choice are still being read.
 */
export function listeningProblem(session: Session): string | undefined {
  // A start refused because a session was already up, when none is up now, is old news (the session it met has ended): the page that adopted a take says
  // what to do in its own sentence, and this line would only say something that is no longer true.
  const staleRefusal =
    /already running/i.test(session.error) && !!session.host && !ACTIVE_PHASES.includes(session.host.phase) && session.host.phase !== 'error';
  if (session.error && !staleRefusal) return `The text cannot follow your voice: ${session.error}`;
  if (session.host?.phase === 'error')
    return `The text cannot follow your voice: ${session.host.message.trim() || 'the listening session ended with an error.'}`;
  if (session.modelMissing && !session.prompt && session.recording)
    return 'The text cannot follow your voice: the speech model is not downloaded. The take is still recording; the next take asks again, or download it in Settings.';
  if (session.modelMissing && !session.prompt)
    return 'The text cannot follow your voice: the speech model is not downloaded. Start a take to be asked again, or download it in Settings.';
  if (session.modelNotInstalled && !session.prompt)
    return 'The text cannot follow your voice yet: the speech model is not downloaded. Download it in Settings, or start a take and you will be asked.';
  if (session.canStart || session.devicesLoading || !session.settingsLoaded) return undefined;
  if (session.device === '' && session.startReason === NO_MIC)
    return 'Choose the microphone the Booth listens to in Record options, so the text follows your voice.';
  return `The text cannot follow your voice: ${session.startReason}`;
}

import { recordsInApp } from '../../../studio/dawNames';
import { hasVisibleText, isolatedIfRtl } from '../../../visibleText';
import { shortName } from '../../../studio/drafts/draftSentence';
import { trackName as readable } from '../../tracks/trackName';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DawCapabilities, DawResult } from '../../../api/contracts/daw';
import type { BoothPunch } from '../../../api/contracts/voiceTracks';
import type { OverlayService } from '../../../overlay/overlayService';
import { apiErrorMessage } from '../../../api/errorMessage';
import { PRESS_NOTE_TOPIC } from '../record/pressLimits';
import { sentenceOr } from '../record/sentenceOr';
import { rollConfirmSpec } from './rollConfirm';
import { rollPlan } from './rollPlan';
import { HELD_TOPIC } from '../record/useRecordControl';
import { createTakeHold, type TakeControls } from './takeHold';
import { clamp } from '../../../clamp';
import { heldInDawSentence, ROLL_REFUSED } from '../toastSentences';

/** The roll itself, typed here until `DawClient.roll` exists (SN-D6x). `confirmed` is true when the narrator answered the question. */
type RollFn = (phrase: number, options: { confirmed: boolean }) => Promise<DawResult>;

/** What the Booth knows of the chapter and the take. Read when a command runs, so a stale render cannot roll from the wrong phrase. */
export type RollSession = {
  capabilities: DawCapabilities | null;
  recording: boolean;
  /** False for a take the DAW started (adopted): the bridge rolls only a take it started, so R says where to roll and sends nothing. */
  startedByApp?: boolean;
  phraseCount: number;
  /** The phrase the reading position is on. */
  phrase: number;
  /** The phrase the narrator chose (a move of the reading), or null. */
  punchAt: number | null;
  /** The chosen start read right now, for a press that comes in the same task as the move that chose it (before the page has rendered it). */
  chosen?: () => number | null;
  /** The paragraph (0-based) a phrase belongs to. */
  paragraphOf: (phrase: number) => number;
  /** Whether the chapter has audio: with none there is nothing a take could be said to go after. */
  hasAudio?: () => boolean;
  /** Where the phrase was recorded before (the host reads it from the recording check and the DAW's items), on which track. */
  punchTarget: (phrase: number) => Promise<BoothPunch>;
  /** Seconds into the running take. */
  takeSeconds: number;
};

/** What the Booth does when a command settles. */
export type RollActions = TakeControls & {
  roll: RollFn;
  /** Starts a take, at `punchAt` seconds when it is a punch. */
  /** `'end'` takes from after the last audio wherever the DAW's cursor stands: a plain start may go on from a cursor with later audio after it. */
  beginTake: (punchAt?: number | 'end') => void | Promise<void>;
  /** True when the take just begun at a place went after the last audio instead: the DAW would not have kept the old audio there (#5060). */
  wentToTheEnd?: () => boolean;
  /** True when a start pressed now is the echo of a Stop (#3633): the press ends here, before the lookup of a chosen phrase or any other wait. */
  echoesStop?: () => boolean;
  /** Makes the voice the passage was recorded on the one the take records on; false (with the reason said) when it could not. */
  chooseVoice?: (trackGuid: string) => Promise<boolean>;
  /** Null when no voice choice is out. Otherwise whether the press may go on once it is answered: false when it was refused or never answered (said
   * already), or the Booth was left. A press waits for it before anything is looked up, so a take is never on a voice the narrator was leaving. */
  settleVoice?: () => Promise<boolean> | null;
  /** Null once the chapter's text is drawn; else whether the press may go on once it is (#4543). What is chosen is only known then. */
  settleText?: () => Promise<boolean> | null;
  /** The press waiting for the text was dropped: its wait and message go. */
  dropTextWait?: () => void;
  /** The press that had `chooseVoice` set the passage's voice has ended, started or not: the narrator may choose a voice again. */
  releaseVoice?: () => void;
  /** Lets go of the phrase the narrator chose. */
  clearStart?: () => void;
  /** Moves the reading position to the phrase a roll started from. */
  moveTo: (phrase: number) => void;
  /** The punch for the passage map: the paragraph rolled from and the seconds into the take. */
  logPunch: (punch: { paragraph: number; seconds: number }) => void;
  notify: (sentence: string, topic?: string) => void;
  /** Says why the press ended without a take (a refusal, a lookup that failed or ran out): one message that stays until dismissed or its 20 s are up and takes the press's notes away. */
  refuse: (sentence: string) => void;
  /** A chosen start is being asked about again: the refusal before it goes, with its button. */
  dropRefusal?: () => void;
};

/** How long the Booth waits for the host to say where a passage was recorded (the host's own limit is shorter): then the take goes after the last audio. */
export const LOOKUP_MS = 8000;

/** What a press at a chosen start says when the take goes after the audio instead. No reason: the take has started, and there is nothing to do
 * about it now. The built-in recorder writes a take of its own file, so there is no audio it goes after (#5039). */
function afterTheAudio(capabilities: DawCapabilities | null, paragraph: number): string {
  return recordsInApp(capabilities?.daw) ? NEW_TAKE_INSTEAD : `Recording a new take of ¶ ${paragraph}, after the last audio.`;
}

/** Said on the built-in recorder for a press at a chosen start: it cannot punch, and each take is its own file (#5039). */
const NEW_TAKE_INSTEAD = 'Recording a new take; the old takes are kept.';

/** Said for a punch at the start of the chapter's audio, found with no recording check (#5039). */
export const RECORDING_OVER_FROM_START = 'Recording over the chapter from the start of its audio.';
/** Said when a press (R, Punch and roll, Space, a marked start) is not the one already under way before a take; nothing is changed. */
export const START_BUSY = 'A take is already starting, so that press was ignored.';

/** Said when the narrator tries to move the reading (the arrow keys, Next or Back one phrase, a word) while a press is under way: the take records where the press chose, so the reading stays there. */
export const START_BUSY_MOVE = 'A take is already starting, so the reading stays where it is.';

/** How long after a roll went through another is ignored (milliseconds). */

const ROLL_PAUSE_MS = 700;

/** The one button on a refused start (#3320): it lets the chosen start go and takes from where the recording ends. */
export const RECORD_FROM_END = 'Record from the end';

/**
 * Roll again and a punch-in over the DAW's roll. One plan (`rollPlan`) decides every path: a roll the DAW keeps as a
 * take just runs, a destructive one asks once with the take held, a refused one
 * shows the capability's sentence. Answering no resumes the take and rolls nothing.
 */
export function useRoll(session: RollSession, actions: RollActions, { overlay }: { overlay: Pick<OverlayService, 'confirm'> }) {
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const asking = useRef(false);
  // The open question is about a press on this chapter: dropping the press closes it, so it never stands over another page (#3320).
  const questionOver = useRef(new AbortController());
  // The press waiting for the chapter's text, by its number; a dropped one no longer matches `latestStart`.
  const textWait = useRef<number | null>(null);
  const hold = useRef(createTakeHold({ pause: () => actionsRef.current.pause(), resume: () => actionsRef.current.resume() }));

  const ask = useCallback(
    async (title: string, confirmLabel: string, dawName: string): Promise<boolean> => {
      if (asking.current) return false;
      asking.current = true;
      const { recording } = sessionRef.current;
      const release = recording ? hold.current() : null;
      try {
        questionOver.current = new AbortController();
        return await overlay.confirm(rollConfirmSpec({ title, confirmLabel, dawName, recording }), questionOver.current.signal);
      } finally {
        release?.();
        asking.current = false;
      }
    },
    [overlay],
  );

  // One roll at a time, and a short pause after one went through: a key that repeats, or a narrator pressing R again to be sure, must not
  // stop and restart the DAW's take ten times in a second. A roll the DAW refused leaves no pause: the next press may try again.
  const rolling = useRef(false);
  const lastRollAt = useRef(0);
  const doRoll = useCallback(async (to: number, confirmed: boolean) => {
    const s = sessionRef.current;
    if (!s.recording) return;
    if (rolling.current || Date.now() - lastRollAt.current < ROLL_PAUSE_MS) return;
    rolling.current = true;
    try {
      const seconds = s.takeSeconds;
      const result = await actionsRef.current.roll(to, { confirmed }).catch((error: unknown): DawResult => {
        // A call that fails (the bridge broke) is a sentence, never a silent press or an unhandled error.
        return { ok: false, changed: false, undoSteps: 0, message: `Rolling again did not go through: ${apiErrorMessage(error)}` };
      });
      // The take ended while the roll was out (Stop): nothing is said, logged or moved for a take that is over, whatever the roll answered.
      if (!sessionRef.current.recording) return;
      if (!result.ok) {
        // No refusal and an empty message is a failure the Booth already said (the roll's limit). Any other answer says a sentence: a refusal or message that
        // draws nothing (an invisible character) is not that mark, so it says the default and never nothing.
        if (result.refused === undefined && result.message === '') return;
        actionsRef.current.refuse(sentenceOr(result.refused, sentenceOr(result.message, ROLL_REFUSED)));
        return;
      }
      lastRollAt.current = Date.now();
      actionsRef.current.logPunch({ paragraph: s.paragraphOf(to), seconds });
      actionsRef.current.moveTo(to);
      actionsRef.current.notify(`Rolling again from ¶ ${s.paragraphOf(to) + 1}`, PRESS_NOTE_TOPIC);
    } finally {
      rolling.current = false;
    }
  }, []);

  const rollFrom = useCallback(
    async (from: number) => {
      const s = sessionRef.current;
      if (s.recording && s.startedByApp === false) return actionsRef.current.notify(heldInDawSentence(s.capabilities?.daw, 'roll again'), HELD_TOPIC);
      const to = clamp(from, 0, s.phraseCount - 1);
      const plan = rollPlan(s.capabilities);
      if (plan.kind === 'refused') return actionsRef.current.refuse(plan.reason);
      if (plan.kind === 'confirm') {
        if (!(await ask(`Roll again from ¶ ${s.paragraphOf(to) + 1}?`, 'Roll again', plan.dawName))) return;
        return doRoll(to, true);
      }
      return doRoll(to, false);
    },
    [ask, doRoll],
  );

  /**
   * The host's answer for a phrase, or a refusal that says why there is none: a failed read and one that never comes back are both sentences.
   * A second ask for a phrase whose answer is still out joins it (one host call per phrase, however many presses); the entry ends with the
   * answer or at LOOKUP_MS, so a retry after a call that never came asks the host again.
   */
  const inFlight = useRef(new Map<number, Promise<BoothPunch>>());
  const lookUp = useCallback((phrase: number): Promise<BoothPunch> => {
    const joined = inFlight.current.get(phrase);
    if (joined) return joined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<BoothPunch>((resolve) => {
      timer = setTimeout(() => resolve({ outcome: 'refused', reason: 'timeout' }), LOOKUP_MS);
    });
    // An async wrapper: a `punchTarget` that throws at once is a failed read like any other.
    const asked = (async () => sessionRef.current.punchTarget(phrase))().catch((): BoothPunch => ({
      outcome: 'refused',
      reason: 'failed',
    }));
    const answer: Promise<BoothPunch> = Promise.race([asked, slow]).finally(() => {
      clearTimeout(timer);
      // Only its own entry: a cancel may have cleared the map and a newer ask for this phrase may be there now.
      if (inFlight.current.get(phrase) === answer) inFlight.current.delete(phrase);
    });
    inFlight.current.set(phrase, answer);
    return answer;
  }, []);
  /** Each start gets a number; an answer that comes back after a newer start (or after a take began, or after the Booth was left) is dropped, so a slow lookup never starts a take. */
  const latestStart = useRef(0);
  /** True from a start's press until its take is handed to the Booth, or it is refused or dropped: Record shows it. */
  const [lookingUp, setLookingUp] = useState(false);
  /** The start in flight (its number and phrase), from the press to its end: take handed over, refused, cancelled or past the lookup's limit. A press for the same phrase meanwhile is that press. */
  const pressing = useRef<{ mine: number; at: number | null; joined?: boolean } | null>(null);
  const alive = useRef(true);
  /** Drops every start still waiting: the Booth was left, or the chapter changed. Nothing they were waiting for may begin a take. */
  const cancelStart = useCallback(() => {
    latestStart.current += 1;
    inFlight.current.clear();
    pressing.current = null;
    setLookingUp(false);
    questionOver.current.abort();
    actionsRef.current.dropTextWait?.();
  }, []);
  useEffect(() => {
    alive.current = true;
    const lookups = inFlight.current;
    return () => {
      alive.current = false;
      latestStart.current += 1;
      lookups.clear();
      questionOver.current.abort();
    };
  }, []);
  /** Ends the wait of start `mine`, unless a newer start owns it now. */
  const endWait = useCallback((mine: number) => {
    // The press's own entry ends with the press, whatever start was chosen meanwhile.
    if (pressing.current?.mine === mine) pressing.current = null;
    if (mine !== latestStart.current || !alive.current) return;
    setLookingUp(false);
  }, []);
  const punchable = useCallback(() => rollPlan(sessionRef.current.capabilities).kind !== 'refused', []);
  /**
   * True when a press is already under way before a take: the same phrase is that press (nothing is looked up, chosen or said twice); another
   * phrase, or any phrase during a plain press (`at` null), is refused with a sentence, before it can look anything up, move the reading,
   * choose a voice or say it starts there.
   */
  const joinsOrRefuses = useCallback(
    (at: number) => {
      if (sessionRef.current.recording || !pressing.current) return false;
      if (pressing.current.at === at) return true;
      // Only where the DAW can punch: there a different phrase is a different spot to record over. A DAW that cannot punch keeps its own way (#3329).
      if (!punchable()) return false;
      actionsRef.current.notify(START_BUSY);
      return true;
    },
    [punchable],
  );
  /**
   * True while a press is under way before a take and the DAW can punch: the reading must stay on the spot the press chose, because the take
   * records there. Controls that move the reading or the chosen start ask this before they change anything. During a take the reading follows
   * the voice and this is false; a DAW that cannot punch keeps its own way (#3329), as `joinsOrRefuses` does.
   */
  const pressUnderway = useCallback(() => !sessionRef.current.recording && pressing.current !== null && punchable(), [punchable]);
  /** This start is out of date: a newer one was chosen, a take began (the Space key, the DAW's own Record) or the Booth was left. */
  const outdated = (mine: number) => mine !== latestStart.current || sessionRef.current.recording;

  const startTakeRef = useRef<(from?: number) => Promise<void>>(async () => {});

  /** R: while a take runs, roll again from the current phrase; before one it is Record (#3858: one start rule). */
  const punchAndRoll = useCallback(async () => {
    const s = sessionRef.current;
    if (!s.recording) return startTakeRef.current();
    return rollFrom((s.chosen ? s.chosen() : s.punchAt) ?? s.phrase);
  }, [rollFrom]);

  /**
   * Starts the take. A phrase the narrator chose is looked up (the host reads where it was recorded before): found, the take records
   * over exactly that spot, on the voice that read it, and follows the plan; never recorded, it is not a punch and the take goes on from the end
   * of the chapter; refused, the sentence is shown and nothing starts (a start is never guessed).
   */
  const startTake = useCallback(
    async (from?: number) => {
      if (!sessionRef.current.recording && actionsRef.current.echoesStop?.()) return;
      const text = sessionRef.current.recording ? null : actionsRef.current.settleText?.();
      if (text) {
        if (pressing.current || textWait.current === latestStart.current) return;
        // Not `pressing`: nothing is chosen yet, so the chapter's own placement must still move the reading (`pressUnderway`).
        const wait = (textWait.current = ++latestStart.current);
        setLookingUp(true);
        let read: boolean;
        try {
          read = await text;
        } finally {
          if (textWait.current === wait) textWait.current = null;
          endWait(wait);
        }
        if (!read || outdated(wait)) return;
      }
      // Read after the wait for the text: the chapter opens at its place only then.
      const s = sessionRef.current;
      const at = from ?? (s.chosen ? s.chosen() : s.punchAt);
      const waiting = s.recording ? null : actionsRef.current.settleVoice?.();
      if (waiting) {
        // Another press while one waits is that press.
        if (pressing.current) return;
        const wait = ++latestStart.current;
        pressing.current = { mine: wait, at: at ?? null };
        setLookingUp(true);
        let go: boolean;
        try {
          go = await waiting;
        } finally {
          endWait(wait);
        }
        if (!go || outdated(wait)) return;
      }
      if (at == null || at >= s.phraseCount) {
        // A plain press is a press too: it joins another plain press (Space again), and a move to another phrase meanwhile is refused.
        if (s.recording) return actionsRef.current.beginTake();
        if (pressing.current) {
          // Another plain press (Space again) is that press. A plain press during a press for a phrase is told so on a DAW that can punch (it never
          // drops silently); on one that cannot it is that press too, whose lookup answers once (#3329), not a take at once from the end.
          if (pressing.current.at !== null) {
            if (punchable()) actionsRef.current.notify(START_BUSY);
            else pressing.current.joined = true;
          }
          return;
        }
        // A DAW that cannot punch has no spot to wait for: the press goes straight to the Booth's own one-at-a-time guard.
        if (!punchable()) return actionsRef.current.beginTake();
        const plain = ++latestStart.current;
        pressing.current = { mine: plain, at: null };
        try {
          return await actionsRef.current.beginTake();
        } finally {
          endWait(plain);
        }
      }
      if (!punchable() && pressing.current?.at === at) pressing.current.joined = true;
      if (joinsOrRefuses(at)) return;
      const mine = ++latestStart.current;
      pressing.current = { mine, at };
      setLookingUp(true);
      actionsRef.current.dropRefusal?.();
      try {
        const target = await lookUp(at);
        // A newer start was chosen meanwhile, a take began (the Space key, the DAW's own Record) or the Booth was left: this answer is out of date.
        if (outdated(mine)) return;
        // With no audio there is nothing to speak of: the take just starts.
        const newTake = () => {
          if (s.hasAudio?.() ?? true) actionsRef.current.notify(afterTheAudio(s.capabilities, s.paragraphOf(at) + 1), PRESS_NOTE_TOPIC);
        };
        if (target.outcome === 'never_recorded') {
          newTake();
          return await actionsRef.current.beginTake('end');
        }
        if (target.outcome !== 'found' || target.start === undefined) {
          // Where the passage was recorded cannot be told (no check, an old one, the words not in it, no answer). The narrator can always start a
          // take (#5045): it goes after the last audio, which records over nothing, and the mark is let go so no press asks the same again. A DAW
          // that cannot record refuses the start itself, with its own sentence; with the DAW not read the mark is kept, so the press after it is
          // opened asks again, and that one is never refused for the place either.
          newTake();
          if (target.reason !== 'no_daw') actionsRef.current.clearStart?.();
          return await actionsRef.current.beginTake('end');
        }
        const plan = rollPlan(s.capabilities);
        if (plan.kind === 'refused') {
          // A punch the DAW cannot do must not leave the narrator unable to record at all: the chosen start is let go and the take goes after the
          // last audio.
          newTake();
          actionsRef.current.clearStart?.();
          return await actionsRef.current.beginTake('end');
        }
        if (plan.kind === 'confirm' && !(await ask(`Punch in at ¶ ${s.paragraphOf(at) + 1}?`, 'Punch in', plan.dawName))) return;
        if (outdated(mine)) return;
        const voiced = !target.trackGuid || !actionsRef.current.chooseVoice || (await actionsRef.current.chooseVoice(target.trackGuid));
        if (outdated(mine)) return;
        if (!voiced) {
          // The voice that read it cannot be set: the take still starts, on the voice chosen now, after the last audio.
          newTake();
          actionsRef.current.clearStart?.();
          return await actionsRef.current.beginTake('end');
        }
        // The narrator is told which track is recorded over before the take starts, never only after.
        actionsRef.current.notify(
          // With no recording check the host answers the chapter's first word with the start of its audio, not with where the passage was (#5039).
          target.reason === 'chapter_start'
            ? RECORDING_OVER_FROM_START
            : `Recording over ¶ ${s.paragraphOf(at) + 1}${hasVisibleText(target.trackName) ? ` on ${isolatedIfRtl(shortName(readable(target.trackName as string), 40))}` : ''}.`,
          PRESS_NOTE_TOPIC,
        );
        await actionsRef.current.beginTake(target.start);
        // Said as soon as the DAW says so, over the note that named the place: nothing was recorded over.
        if (actionsRef.current.wentToTheEnd?.()) actionsRef.current.notify(afterTheAudio(s.capabilities, s.paragraphOf(at) + 1), PRESS_NOTE_TOPIC);
        return;
      } finally {
        endWait(mine);
        // A punch called off and replaced by a newer one must not let go of the newer one's voice.
        if (mine === latestStart.current) actionsRef.current.releaseVoice?.();
      }
    },
    [ask, lookUp, endWait, joinsOrRefuses, punchable],
  );
  startTakeRef.current = startTake;

  /** `hold` is the one switch for the take: the page holds it for an open menu too, so neither resumes what the other still holds. */
  return { punchAndRoll, startTake, cancelStart, pressUnderway, lookingUp, hold: hold.current };
}

import type { TrackMapping } from '../../types';
import { readableFailure } from '../../api/errorMessage';
import { shortened } from '../../visibleText';

/**
 * A chapter's link to a REAPER track, read one way for every screen (#3363). The host can hold several confirmed mappings for one chapter
 * (a link made by track upserts, it does not replace), and the screens used to read that list five ways: the first mapping, no link at all
 * when there were two, or every chapter per track. `several` is the one answer: the chapter has more than one link, so it is not linked to
 * one track; `trackGuid` is still the first of them, for a screen that plays what the chapter has (Editing, Proof, Pickups) and can go on,
 * while one that must pick a single track to act on (the Booth's record target) refuses.
 */
/** The one vocabulary for a chapter's link to a track, on every screen (#3368). `missing` is a link to a track the project no longer has; the
 * wire's own words for the same states (`unlinked`, `several_links`, `unmapped_track`) stay the host's and are read once, where they arrive. */
export type ChapterLinkState = 'unlinked' | 'linked' | 'missing' | 'several';

/** What each state is called wherever it is named, so a page does not write its own ("Missing", "Track missing", "not linked"). */
const LINK_STATE_LABEL: Record<ChapterLinkState, string> = {
  unlinked: 'Not linked',
  linked: 'Linked',
  missing: 'Track missing',
  several: 'Several tracks',
};

export type ChapterLink = {
  state: Exclude<ChapterLinkState, 'missing'>;
  /** The chapter's track: the one link, or the first of several; undefined when unlinked. */
  trackGuid?: string;
  /** Every confirmed mapping of the chapter, in the host's order. */
  mappings: TrackMapping[];
};

/** The chapter `chapterId`'s link among `mappings` (the host's confirmed mappings, every chapter's). */
export function chapterLink(mappings: readonly TrackMapping[], chapterId: string): ChapterLink {
  const mine = mappings.filter((mapping) => mapping.chapterId === chapterId);
  if (mine.length === 0) return { state: 'unlinked', mappings: mine };
  return { state: mine.length === 1 ? 'linked' : 'several', trackGuid: mine[0].trackGuid, mappings: mine };
}

/** The chapter's state once the project's tracks are known: `missing` when it is linked to one track and the project no longer has it. One place
 * decides it, for the Engine rows and the Editing source alike. */
export function linkStateOf(link: ChapterLink, trackExists: boolean): ChapterLinkState {
  if (link.state === 'linked' && !trackExists) return 'missing';
  return link.state;
}

/** Said beside Linked for a track the DAW has and the saved project file does not yet (#3416), on every surface that draws the link. */
export const NOT_SAVED_YET = 'Not saved yet';

/**
 * Why a link whose track is not in the list shown cannot be called missing, said instead of Track missing (#3416): the track may well be in the
 * DAW. `label` is the chip's words, `why` the reason after it.
 */
export type Unchecked = {
  label: string;
  why: string;
  /** What the narrator can do about it, for the screen with room to say it. */
  step?: string;
  /** Said plainly, with no warning colour: nothing is wrong yet. */
  muted?: true;
};

const CANT_TELL = 'Can’t tell';
const untold = (why: string, step: string): Unchecked => ({ label: CANT_TELL, why, step });
const NO_ANSWER = untold('REAPER did not answer', 'Open the project in REAPER to check');
const NOT_CONNECTED = untold('REAPER is not connected to this app', 'Open the project in REAPER to check');
const CANNOT_LIST = untold('REAPER cannot list its tracks to this app', 'Open the project in REAPER to check');
const OUTDATED = untold('the app’s script in REAPER is out of date', 'Import the script again from this app’s REAPER folder');
const TOO_MANY = untold('REAPER has more tracks than the app can list', 'Save the project in REAPER and read the tracks again');
const OTHER_PROJECT = untold('REAPER has another project open', 'Open this project in REAPER to check');
// `label` where only a label fits, `SENTENCE` where there is room for one.
const STILL_CHECKING: Unchecked = { label: 'Checking…', why: '', muted: true };
const STILL_CHECKING_SENTENCE = 'Checking the tracks…';

/**
 * Null when the list shown can be judged: it is REAPER's own, or the project has no list to ask for (Audacity, whose `unsupported` carries no
 * message). "Track missing" is said only then.
 */
export function uncheckedList(live: {
  reason: string;
  message: string;
  error: string;
  readAt: number | null;
  busy: boolean;
  unanswered?: true;
}): Unchecked | null {
  if (live.reason === 'not_running' || live.reason === 'failed' || ((!!live.error || live.unanswered) && live.readAt === null)) return NO_ANSWER;
  if (live.reason === 'standalone') return NOT_CONNECTED;
  if (live.reason === 'unsupported') return live.message ? CANNOT_LIST : null;
  if (live.reason === 'outdated') return OUTDATED;
  if (live.reason === 'too_many') return TOO_MANY;
  if (live.reason === 'other_project') return OTHER_PROJECT;
  return live.busy && live.readAt === null ? STILL_CHECKING : null;
}

/** The whole sentence, naming what may or may not be there ("track “Vocals”", "folder"). */
export const uncheckedSentence = (unchecked: Unchecked, what: string): string =>
  unchecked.why ? `${CANT_TELL} whether the linked ${what} is still there: ${unchecked.why}` : STILL_CHECKING_SENTENCE;

/** The sentence closed, for one that goes on: the first read's ends in its own "…". */
export const uncheckedLead = (unchecked: Unchecked, what: string): string => `${uncheckedSentence(unchecked, what)}${unchecked.why ? '.' : ''}`;

/** The label and the reason as one phrase, for a tooltip. */
export const uncheckedPhrase = (unchecked: Unchecked): string => (unchecked.why ? `${unchecked.label}: ${unchecked.why}` : STILL_CHECKING_SENTENCE);

/** The same inside an accessible name, after what it is about. */
export const uncheckedSpoken = (unchecked: Unchecked): string =>
  unchecked.why ? `${unchecked.label.toLowerCase()}, ${unchecked.why}` : unchecked.label.toLowerCase();

/** The labels while the project's voice setup could not be read, which name neither a track nor a folder (#3295). */
export const UNREAD_LINK_LABEL: Record<Exclude<ChapterLinkState, 'linked'>, string> = {
  unlinked: 'Not linked',
  missing: 'Link missing',
  several: 'Linked more than once',
};

/** The state's name as a label, in the project's words: a Voice folders chapter is linked to folders, not tracks. Every surface words a state through this. */
export function linkStateLabel(state: ChapterLinkState, folders: boolean): string {
  if (folders && state === 'several') return 'Several folders';
  if (folders && state === 'missing') return 'Folder missing';
  return LINK_STATE_LABEL[state];
}

const MAX_WHY = 200;

/** The host's words in a sentence, cut so a huge message cannot push a page's content out of view (an in-page sentence or a toast). */
export const cutHostWords = (text: string): string => shortened(text, MAX_WHY);

/**
 * Why the shared track state has no tracks to show, when it has none because the read failed: the one sentence every page that needs the tracks
 * says (Pickups' refusal, Editing's note, Proof's timeline slot, the Engine panel's status line), or null when the tracks were read, are still
 * being read, or an earlier read is still shown (that case is the Saved project mark and "Last read"). #3394.
 */
/** What a page says when the chapter links could not be read and nothing else says what is on the chapter. */
export const LINKS_UNREAD = 'The chapters’ track links could not be read';
export const LINKS_UNREADABLE = `${LINKS_UNREAD}.`;
/** The same with why, for a message. */
export const linksUnreadSentence = (reason: unknown): string =>
  reason instanceof Error && reason.message === LINKS_UNREADABLE
    ? LINKS_UNREADABLE
    : `${LINKS_UNREAD}: ${cutHostWords(readableFailure(reason, 'The host gave no reason.'))}`;

export function tracksUnreadable(state: { project?: unknown; live: { error: string } }): string | null {
  if (state.project !== undefined || !state.live.error) return null;
  return `The tracks could not be read: ${cutHostWords(state.live.error)}`;
}

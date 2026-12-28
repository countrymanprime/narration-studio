// The narrator's Editing records, kept in the project's <app>/editing/ folder
// (src/studio/desktop/internal/editlog). This file holds the accepted words: flagged words the narrator kept as read ("It is
// right", "Keep this addition"), so they are no longer flagged. A word is named by its key, `paragraphId:ordinal` (its place
// among the paragraph's whitespace-separated words), together with the text it had; a record whose word changed comes back
// stale, never moved, and a stale word is not accepted: its flag shows again.

export type AcceptedWordStaleReason = 'paragraph_missing' | 'word_missing' | 'text_changed';

/** A word said and not in the script, as an accept names it: its key (`paragraphId:xN`), what was heard, and its place among the
 * alignment's added words (`index`) or the token it was heard as, from one of which the host keeps where it is. */
export type AddedWordAsk = { key: string; text: string; index?: number; token?: number };

export type AcceptedWord = {
  /** `paragraphId:ordinal`, the reader's word key; `paragraphId:xN` for a word said and not in the script. */
  key: string;
  paragraphId: string;
  /** The word's place among the paragraph's words, from 0. */
  ordinal: number;
  /** The word as it was when accepted. */
  text: string;
  acceptedAt: string;
  /** Where an added word was heard, in seconds of its item's source. The page matches it on this and the text, never on N.
   * Absent for a word of the script. */
  at?: { itemGuid?: string; start?: number; end?: number };
  /** The line's manuscript index (`ManuscriptParagraph.index`), or null when the line is no longer in the chapter. */
  paragraph: number | null;
  stale: boolean;
  staleReason?: AcceptedWordStaleReason;
};

/** One chapter's accepted words, in reading order. */
export type AcceptedWords = {
  chapterId: string;
  words: AcceptedWord[];
};

/** What an accept or unaccept answers: the chapter's words after the call and the keys it changed (empty when none). */
export type AcceptedWordsChange = AcceptedWords & {
  changed: string[];
};

export interface EditLogApi {
  /** A chapter's accepted words in reading order, each checked against the current manuscript. */
  editingAcceptedList(chapterId: string): Promise<AcceptedWords>;
  /** Accepts words of a chapter: script words by `keys`, words said and not in the script by `said`. Every key must name a
   * word of its current text and every added word a place in the recording, or nothing is saved; a word already accepted is
   * not recorded twice. */
  editingAccept(chapterId: string, keys: string[], said: AddedWordAsk[]): Promise<AcceptedWordsChange>;
  /** Removes words of a chapter from the accepted list, stale ones included, so their flags show again. */
  editingUnaccept(chapterId: string, keys: string[]): Promise<AcceptedWordsChange>;
}

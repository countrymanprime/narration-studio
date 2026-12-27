// The first look a source guard takes before it parses a file: parsing every file of the app is slow on a busy runner (#4942). `word` is matched
// bare, since anything, a comment included, may stand between it and the punctuation around it.

/** A name or a string written with `\u` or `\x` escapes reads as the word to the parser and not to a search of the text, so such a file is parsed. */
const ESCAPED = /\\[ux]/;

/** False only when `source` cannot spell what `word` matches. */
export const mayHold = (source: string, word: RegExp): boolean => word.test(source) || ESCAPED.test(source);

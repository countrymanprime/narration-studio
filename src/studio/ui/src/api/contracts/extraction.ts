// The Story Bible's extraction suggestions: what a source offered, each with the quote that backs it and the
// status the 75% rule gave it. They are kept in the project's ManuscriptGuide/suggestions.json (src/studio/desktop/internal/extraction/store)
// and applied to the Story Bible through its own commands (src/studio/desktop/internal/extraction/apply), so a locked entry is never changed.
// The shapes follow the research mock's src/domain/extraction.ts.

export const SUGGESTION_KINDS = ['entry', 'alias', 'property', 'relationship', 'claim', 'speaker'] as const;
export const SUGGESTION_STATUSES = ['accepted-auto', 'needs-verification', 'accepted', 'rejected'] as const;
export const SUGGESTION_SOURCES = ['rules', 'imported', 'local-model', 'gliner', 'booknlp'] as const;
export const CLAIM_KINDS = ['talk', 'act', 'know'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];
export type SuggestionSource = (typeof SUGGESTION_SOURCES)[number];
export type ClaimKind = (typeof CLAIM_KINDS)[number];

/** The most UTF-8 bytes one text holds (the store's field cap); the host refuses a longer edit. */
export const SUGGESTION_TEXT_MAX_BYTES = 8192;

/** A quoted stretch of one paragraph. start and end are UTF-16 units into its text, computed by the host, never by a source. */
export type SuggestionEvidence = { paragraphId: string; start: number; end: number; text: string };

/** What each kind offers. An entry reference is an entry's id, name or any of its names. Empty lists are left out. */
export type SuggestionPayload =
  | { kind: 'entry'; name: string; type?: string; aliases?: string[]; description?: string; appearsIn?: string[] }
  | { kind: 'alias'; entry: string; alias: string }
  | { kind: 'property'; entry: string; key: string; value: string }
  | { kind: 'relationship'; entry: string; to: string; relation: string }
  | { kind: 'claim'; entry: string; claim: ClaimKind; text: string }
  | { kind: 'speaker'; quote: string; speaker: string };

/** What applying a suggestion changed in the Story Bible, so rejecting it can take that back. */
export type SuggestionApplied = {
  entryId?: string;
  created?: boolean;
  aliases?: string[];
  relId?: number;
  phraseKey?: string;
  /** The quoted line as it was before a speaker was put on it. */
  prior?: { speakerId?: string; source: string; corrected?: boolean; reason?: string };
  made?: string;
  description?: string;
  toId?: string;
  lost?: boolean;
};

export type ExtractionSuggestion = {
  id: string;
  kind: SuggestionKind;
  payload: SuggestionPayload;
  /** What `payload` was before the narrator's edit, kept so that the undo of accepting it puts it back. */
  suggested?: SuggestionPayload;
  /** The entry this belongs to, once the Story Bible has one. */
  entryId: string | null;
  /** The entry the suggestion's name first found; unlike `entryId`, a merge never repoints it. */
  fromId?: string;
  /** The entry a relationship points at, once the Story Bible has it. */
  toId?: string;
  evidence: SuggestionEvidence[];
  /** 0..1, or null when the source gave none (never made up). */
  confidence: number | null;
  source: SuggestionSource;
  status: SuggestionStatus;
  /** The quote a source gave that is not in the manuscript. */
  unverifiedQuote?: string;
  /** Why it needs verification, or why it could not be applied. */
  reason?: string;
  /** The fingerprint of what was first offered: a rejected one stays as a tombstone so it is not offered again. */
  fp: string;
  /** The source thinks it repeats something else; the note says what. */
  flag?: 'duplicate';
  note?: string;
  /** The chapter a claim holds in. */
  chapterId?: string;
  applied?: SuggestionApplied;
  createdAt: string;
};

/** What a decision did: the suggestion as it is now, the other suggestions it settled (a new entry lets a waiting claim attach), and the
 * ids of the Story Bible entries it changed. */
export type ExtractionDecision = {
  suggestion: ExtractionSuggestion;
  settled: ExtractionSuggestion[];
  entryIds: string[];
};

/** One extraction source as the scan sees it, in the registry's order (rules first). `runs` is false for a source the narrator does not
 * start (an imported file); `reason`, when it is not available, is a sentence that says why ("GLiNER is not downloaded."). */
export type ExtractionSource = { id: SuggestionSource; label: string; icon: string; runs: boolean; available: boolean; reason?: string };

/** The scan as a host job, in the shape of the other host jobs (`WorkJob`): `percent` is the sources done over the sources it runs and
 * reads 100 only once it has ended; `sources` are the ones it runs, rules first; `added` and `skipped` count the suggestions
 * stored and the ones dropped as offered or rejected before. It ends with one `job:ended` event of kind `extraction_scan`. */
export type ExtractionScanJob = {
  id: string | null;
  kind: 'extraction_scan';
  phase: 'idle' | 'running' | 'success' | 'cancelled' | 'error';
  message: string;
  percent: number;
  logs: string[];
  elapsed: number;
  error?: string;
  sources: SuggestionSource[];
  added: number;
  skipped: number;
};

/** The import formats (docs/reference/storybible-import-format.md). */
export const IMPORT_FORMATS = ['csv', 'json'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];
export const IMPORT_RECORDS = ['entry', 'property', 'relationship', 'claim', 'speaker'] as const;
export type ImportRecord = (typeof IMPORT_RECORDS)[number];
export const IMPORT_ACTIONS = ['add', 'merge', 'skip'] as const;
export type ImportAction = (typeof IMPORT_ACTIONS)[number];

/** One row of an import preview: where it is in the file, what it is about, what importing it does, the status the 75% rule gives it
 * (left out for a skipped row), its confidence (null when the file gave none) and why it is skipped, what a merge adds or why it needs
 * verification. */
export type ExtractionImportLine = {
  row: number;
  where: string;
  kind: ImportRecord;
  label: string;
  action: ImportAction;
  status?: 'accepted-auto' | 'needs-verification';
  confidence: number | null;
  note: string;
};

/** A row that cannot be read, or the refusal of the whole file (row 0: over the size cap, not UTF-8 text, a NUL, nothing to import). */
export type ExtractionImportError = { row: number; where: string; reason: string };

/** What importing a text would do, worked out by the host from the text with the code the commit runs. `format` is the one it was read
 * as, left out for a file refused before it was read; `offered` counts the lines that add or merge, which is what a commit adds. */
export type ExtractionImportPlan = { format?: ImportFormat; lines: ExtractionImportLine[]; errors: ExtractionImportError[]; offered: number };

/** What a commit did: the suggestions it stored, as they are after the accepted ones were applied, the ids of the Story Bible entries it
 * changed, and how many lines it skipped. One undo step. */
export type ExtractionImportResult = { suggestions: ExtractionSuggestion[]; entryIds: string[]; skipped: number };

/** What the undo of an import did: the ids of the suggestions it removed (no tombstone is left, so the same file offers them again), the
 * other suggestions it settled (a claim about an entry the import made waits again), and the ids of the Story Bible entries it changed. */
export type ExtractionImportUndone = { removed: string[]; settled: ExtractionSuggestion[]; entryIds: string[] };

/** The prompt the narrator copies into an LLM of their choice, the example it contains, and the size the page checks a chosen file
 * against before reading it (the host refuses a longer text anyway). */
export type ExtractionImportPrompt = { format: ImportFormat; prompt: string; example: string; maxBytes: number };

/** A refusal (a locked entry, a name another entry owns, an unknown id) rejects with the sentence and changes nothing. */
export interface ExtractionApi {
  /** Every suggestion, rejected ones included: entries first, then names, relationships, properties and claims, speakers. */
  extractionList(): Promise<ExtractionSuggestion[]>;
  /** Makes a suggestion the narrator's and applies it. `text`, when given, replaces what it says (an entry's name, a name, a value, a
   * relation, a claim or a speaker), trimmed. */
  extractionAccept(id: string, text?: string): Promise<ExtractionDecision>;
  /** Takes back what a suggestion changed and keeps it as a tombstone. */
  extractionReject(id: string): Promise<ExtractionDecision>;
  /** Makes an automatic acceptance the narrator's and clears the Review flag it set; refused on one that needs verification. */
  extractionReview(id: string): Promise<ExtractionDecision>;
  /** The undo of accept, reject and review: back to the status the rule gives it now, an automatic acceptance applied and flagged
   * Review, one that needs verification with what the decision applied taken back. An accepted text the narrator had edited goes back to
   * the suggested one. */
  extractionReopen(id: string): Promise<ExtractionDecision>;
  /** Every extraction source, rules first, with whether it can run now and why not. */
  extractionSources(): Promise<ExtractionSource[]>;
  /** Starts a scan: the rules, then each of `sourceIds` in the registry's order; one that cannot run is skipped with its reason in the
   * job's logs. While a scan runs this returns that scan. An id that is not a source a scan can start is refused before anything starts. */
  extractionScan(sourceIds: SuggestionSource[]): Promise<ExtractionScanJob>;
  /** The running or last scan, or an idle one. */
  extractionScanState(): Promise<ExtractionScanJob>;
  /** Stops the running scan and the source it is running; what the sources that finished added is kept. */
  extractionScanCancel(): Promise<ExtractionScanJob>;
  /** What importing `text` (the chosen file's text, or what was pasted) would do; `hint` is the format, or undefined to work it out from
   * the text. Writes nothing. The host never takes a path: the page reads the file. */
  extractionImportPreview(text: string, hint?: ImportFormat): Promise<ExtractionImportPlan>;
  /** Plans `text` again on the host and adds the rows that add or merge as imported suggestions, all or none; the ones the 75% rule
   * accepts are applied and flagged for Review. A file refused before it is read rejects with the sentence. */
  extractionImportCommit(text: string, hint?: ImportFormat): Promise<ExtractionImportResult>;
  /** The undo of a commit, given the ids of the suggestions it stored: what each applied is taken back (an entry it made and nobody has
   * reviewed goes) and the suggestions are removed. An id that is gone is passed over; one that was not imported, or one about a locked
   * entry, rejects with the sentence and changes nothing. */
  extractionImportUndo(ids: string[]): Promise<ExtractionImportUndone>;
  /** The prompt for one format; Copy puts exactly `prompt` on the clipboard. */
  extractionImportPrompt(format: ImportFormat): Promise<ExtractionImportPrompt>;
}

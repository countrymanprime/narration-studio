// The `production` rows of STATE_CATALOG (see state-catalog.ts), in the order they are captured.
import type { StateEntry } from '../lib/types';
import { KEEPS_DESKTOP_SCROLL, REFLOW, LIVE_PROGRESS_MOVES_ON, TOAST_FADES_OUT, wholePage } from './shared';

export const productionStates: StateEntry[] = [
  {
    page: 'production',
    state: 'load-error',
    description: 'Production when its plan could not be read (?mockPlan=fails): the title, "This page could not be loaded" with Retry; navigation still works',
  },
  {
    page: 'production',
    state: 'overview-failed',
    description:
      'Production when only its overview could not be read (?mockInvalidPayload=production): the page is drawn, a message with no button says the stage timer and hours could not be read and that the app keeps trying, Start timer is off, and the pipeline title row has Read again',
  },
  {
    page: 'production',
    state: 'chapters-load-failed',
    description:
      'Production when the shared chapter list could not be read but the overview could (?mockChapters=fails): the same title, "This page could not be loaded" with the read\'s own sentence and Retry as when the overview fails, and no toast',
  },
  // The Production home at `/` (mock 01)
  {
    page: 'production',
    state: 'no-data',
    description:
      "Production before anything is logged or set - every undefined figure a dash with why (no measured time, no contracted amount, no delivery date), the chapter pipeline from the chapters' statuses and stage suggestions with Prep and Delivery a dash, and Next up with Start timer",
  },
  {
    page: 'production',
    state: 'on-pace',
    reloadPerViewport: true,
    description:
      'Production with a time log, a delivery date 18 days out and a contracted amount (?mockProduction=on-pace) - hours by stage, PFH and the effective rate from logged hours and measured audio only, the running timer on Chapter 6 with Stop timer, and no Start timer while it runs',
  },
  {
    page: 'production',
    state: 'at-risk',
    reloadPerViewport: true,
    description:
      'Production 3 days from its delivery date with chapters unfinished (?mockProduction=at-risk) - the delivery date as a warning, a higher PFH from more hours logged, and Next up led by the chapters whose stage is held back',
  },
  {
    page: 'production',
    state: 'next-up-pickup-chapters',
    description:
      'Production with open pickups in every chapter (12) (?mockPickupChapters=many): Next up\'s "Pickup session · 12 lines" row says "12 chapters" on a button that opens the headings one to a line in a list that scrolls inside the card, in one line with no instruction prose (#4304)',
  },
  {
    page: 'production',
    state: 'recorded-linked',
    description:
      'Production with every chapter linked to its track and no stage moved on (?mockProduction=linked): the Recorded audio tile sums the measured audio, and each pipeline row shows its Rec. length beside its Est. length - recorded in full, part-way, under a minute ("<0h 01m"), "None yet" for a linked track with nothing on it, and "No track", "Several tracks", "Track gone" and "No project" for the four that measure nothing - with Record under way from the audio while the stage still says not started',
  },

  // Home's surfaces, opened from the board
  {
    page: 'production',
    state: 'no-manuscript',
    description:
      'Production with no imported manuscript (?mockNoManuscript=1): the page is the import - "No imported manuscript" with Import manuscript, and no figures or board (which replaced Home)',
  },
  // The track slide-over, from a chapter's Recorded cell.
  // The renamed state (04) has no host or mock simulation yet (nothing records a track's name at confirm time to compare
  // against), so it is not captured here.
  {
    page: 'production',
    state: 'chapter-track-panel-linked',
    description: 'Production, chapter track panel open on a confirmed link, showing its facts and how it was found (?mockChapterLink=confirmed)',
  },
  {
    page: 'production',
    state: 'chapter-track-panel-ambiguous',
    description: 'Production, chapter track panel open on a chapter confirmed to two tracks at once, offering to keep one (?mockChapterLink=ambiguous, TL6)',
  },
  {
    page: 'production',
    state: 'chapter-track-panel-several-folders',
    description:
      'The same panel in a Voice folders project (?mockVoiceFolders=1&mockChapterLink=ambiguous): the header word reads "Several folders" and the list is the chapter linked to 2 folders to keep one of (#3363)',
  },
  {
    page: 'production',
    state: 'chapter-track-panel-missing-folders',
    description:
      'The chapter track panel on a chapter whose linked folder is gone, in a Voice folders project (?mockVoiceFolders=1&mockChapterLink=missing): the header word reads "Folder missing" (#3363)',
  },
  {
    page: 'production',
    state: 'chapter-track-panel-missing',
    description: 'Production, chapter track panel open on a confirmed link whose track is no longer in the project (?mockChapterLink=missing)',
  },
  {
    page: 'production',
    state: 'chapter-track-panel-suggested',
    description:
      'Production, chapter track panel open on a chapter with a suggested track that is not linked yet: Show in REAPER is off, as in the row menu (?mockChapterLink=none)',
  },
  {
    page: 'production',
    state: 'chapter-remove-confirm',
    description: 'Production, "Remove from recording?" open from a chapter\'s track slide-over',
  },
  {
    page: 'production',
    state: 'chapter-removed-list',
    description: 'Production, the board with the last narration chapter already removed from recording, listed under it with Restore (?mockRemoved=1)',
    // The list is under the board: on the first screen beside Next up at 1440 px, below it when Next up stacks above the board.
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'production',
    state: 'chapter-sync-toast-undo',
    description: 'Production, the toast for a chapter-sync batch that just linked a track, with Undo (?mockChapterSync=linked)',
    ...TOAST_FADES_OUT,
  },
  { page: 'production', state: 'manuscript-candidate-offer', description: 'Production, offer to import a manuscript file found in the project folder' },
  {
    page: 'production',
    state: 'credits-setup-dialog',
    description:
      'Production, "Set up the credits" dialog (?mockCredits=setup): Title and Author prefilled from the detected front matter with their source captions, Narrator empty with "Use for all my projects" checked since no global default is set, "Don\'t ask for this project" alongside Not now and Save',
  },
  {
    page: 'production',
    state: 'credits-setup-dialog-narrator-default',
    description:
      'Production, "Set up the credits" dialog when the narrator token already has a value (?mockCredits=setup-narrator-default): only Title and Author are asked, with no Narrator field or checkbox - the state a returning narrator with a saved default sees',
  },
  {
    page: 'production',
    state: 'credits-setup-banner',
    description: 'Production, the credits-setup banner after "Not now" - naming the unresolved tokens, "Don\'t ask for this project" and "Fill in"',
  },
  { page: 'production', state: 'import-activity-log', description: 'Production, manuscript import finished with its live activity log populated' },
  {
    page: 'production',
    state: 'import-failed',
    description: 'Production, a first import that failed (?mockNoManuscript=1&mockImportFails=1): the window says the manuscript was not imported, and why',
  },
  {
    page: 'production',
    state: 'import-failed-replace',
    description: 'A replacement that failed before anything was cleared (?mockImportFails=1): the window says nothing was changed, and why',
  },
  {
    page: 'production',
    state: 'import-review-waiting',
    description:
      'Production, Import pressed and the host silent (?mockNoManuscript=1&mockImportHangs=1): the review with Back and Close switched off and the import button busy',
  },
  {
    page: 'production',
    state: 'import-review-overdue',
    description: 'Production, the same after 10 s without an answer: the line saying it is taking longer, Close on again and Back still off',
    reloadPerViewport: true,
  },
  {
    page: 'production',
    state: 'import-confirm',
    description:
      'Production, import manuscript confirm dialog with format/paragraph/chapter preview (reached via Settings > Manuscript, "Replace manuscript…", since a manuscript is already loaded)',
    sameAs: {
      of: 'settings/manuscript',
      reason:
        'The Manuscript row moved to Settings > Project (#1834), so a loaded project reaches the import confirm through Replace manuscript… there: the same dialog over the same page, not one over Production.',
    },
  },
  {
    page: 'production',
    state: 'import-confirm-markdown',
    description: 'Production, import review dialog for a Markdown file: the same review plus the chapter heading level choice in an options group',
  },
  {
    page: 'production',
    state: 'import-reset-question',
    description:
      'Production, the host holds a manuscript the page had not heard of (?mockNoManuscript=1&mockUnseenManuscript=1): the question that replaces it, over the review, with the keyboard on Keep the current manuscript',
  },
  {
    page: 'production',
    state: 'import-review-collapsed',
    description: 'Production, import review with every group folded: the summary and one line per group say what was found',
  },
  {
    page: 'production',
    state: 'import-review-characters',
    description: 'Production, import review with the character suggestions open and one unchecked: the summary and the group count both say 2 of 3',
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'production',
    state: 'import-review-repaired',
    description: 'Production, import review of a Word file whose headings the importer repaired: the repairs are listed as a group',
  },
  {
    page: 'production',
    state: 'import-review-subtitles-off',
    description: "Production, import review with Subtitles turned off: every heading's second line is joined to its title and none is drawn on a second line",
  },
  {
    page: 'production',
    state: 'import-review-text-subtitle',
    description: 'Production, import review of a plain-text file with Subtitles turned off: the epigraph under the first heading is read as text',
  },

  {
    page: 'production',
    state: 'live-updates-degraded',
    description: 'Production, the notice that live updates from the desktop host could not be read and the page may be out of date',
    ...TOAST_FADES_OUT,
  },
  {
    page: 'production',
    state: 'daw-not-linked',
    description:
      'Production with no linked REAPER project file (?mockNoDaw=1): the header engine chip reads REAPER with a quiet dot, its tooltip pointing to the engine panel',
  },

  // The recording check (docs/utilities/recording-coverage.md) from a chapter's row menu: Check recordings, the one dialog every page opens,
  // with the row's chapter ticked; a row's Show result (and a single chapter's finished run) shows that chapter's full result in it. The mock's
  // chapters 1-3 have a current check with every word, 4-6 a current check with a third of the text missing, the rest were never checked.
  {
    page: 'production',
    state: 'recording-check-never',
    description:
      "Production, Check recordings opened from Chapter 7's row menu (never checked): the run options, the chapter ticked with Not checked yet, and Check 1 chapter",
  },
  {
    page: 'production',
    state: 'recording-check-running',
    description:
      'Production, a recording check running (?mockCoverage=hold) in the Check recordings dialog: the chapter with the real percent from the host, and Stop checking',
    ...LIVE_PROGRESS_MOVES_ON,
  },
  {
    page: 'production',
    state: 'recording-check-complete',
    description:
      'Production, Check recordings showing the result of a chapter read in full (Show result): the chapter summary (text present, paragraphs, audio checked), no pickups, the paragraph detail folded, Check again, Back to chapters and Done',
  },
  {
    page: 'production',
    state: 'recording-check-incomplete',
    description:
      'Production, Check recordings showing the result of a chapter not finished: the summary states "Recorded to paragraph N of M" rather than listing the unread end as a pickup, with no pickups from this check',
  },
  {
    page: 'production',
    state: 'recording-check-pickups',
    description:
      'Production, Check recordings showing a result with interior gaps (?mockCoverage=pickups): a skip and a short read listed one per line under Pickups, each with Go to paragraph, alongside a small unread tail stated in the summary, not listed',
  },
  {
    page: 'production',
    state: 'recording-check-pickup-notes',
    description:
      "Production, Check recordings for Chapter 4 (?mockCoverage=pickups) scrolled to the Pickup notes (Proof) row: the count of the chapter's pickup notes not reviewed yet and Open Proof, which opens Proof on the chapter",
    // Driven per viewport so the scrolled-to row is in frame at each width.
    reloadPerViewport: true,
  },
  {
    page: 'production',
    state: 'recording-check-stale',
    description:
      'Production, Check recordings showing a stored check that is out of date (?mockCoverage=stale): the plain-language reason and the old counts labelled as from then',
  },
  {
    page: 'production',
    state: 'recording-check-cascade',
    description:
      'Production, Check recordings showing a result from the model cascade (?mockCoverage=cascade): the summary names both models and the re-checked passage, and each pickup it confirmed missing says so (MC5)',
  },
  {
    page: 'production',
    state: 'report-dialog',
    description:
      'Production, Export status report: two panes, the Include checkboxes (with the contracted amount and rate, off) and the format beside a tall live preview, under the dialog title with "project · as of date" as its subtitle',
  },
  {
    page: 'production',
    state: 'report-written',
    description:
      'Production, Export status report after Export: "Wrote <html> and <json> to <folder>" with the open-folder icon button at the end of the line, the amount note under it, and Done in place of Export',
  },
  {
    page: 'production',
    state: 'report-open-folder-failed',
    ...TOAST_FADES_OUT,
    description:
      'Production, Export status report written, then the open-folder button pressed while the file manager refuses (?mockOpenFolder=fail): an error toast in the host words with Retry; Retry asks the host again and the toast returns',
  },
  {
    page: 'production',
    state: 'recording-check-rules',
    description:
      "Production, the Recording check rules dialog opened from the jump menu: the note that the values are proposed, then the share of each paragraph, the missing and misread runs, the shortest match and the background switch, this project's values",
  },
  {
    page: 'production',
    state: 'recording-check-refused',
    description:
      "Production, a recording check refused because the chapter has no confirmed track (?mockCoverageRefusal=unmapped): the row in the Check recordings dialog says why in plain words, with the host's detail and Open the audio engine panel",
  },
  {
    page: 'production',
    state: 'recording-check-model-required',
    description:
      "Production, Check recordings started with a transcription model that is not installed (?mockAssets=missing): the first-use download question with the model's facts, over the dialog, never a silent download",
  },
  {
    page: 'production',
    state: 'recording-check-recheck-model-required',
    description:
      'Production, Check recordings started with a second look whose larger model needs downloading first (?mockCoverage=recheck-required): the same first-use question as the first-pass model, with "Check with <first model> only" beside the download',
  },
  // Stage suggestions, on `?mockStages=mixed`: Chapter 4 read in
  // full (suggested), Chapter 5 with no track linked (can't tell), Chapter 6 short (not ready), Chapter 7 confirmed into Editing and since
  // found short (evidence changed), Chapter 8 confirmed on evidence that still holds.
  {
    page: 'production',
    state: 'stage-suggestion-options',
    description:
      "Production, the Stage suggestion options dialog opened from the jump menu (?mockStages=mixed): the switch and each readiness signal as Required or Ignored, this project's values",
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'production',
    state: 'stage-evidence-recommended',
    description:
      'Production, the evidence of a suggestion in its slide-over: the verdict, Confirm and Dismiss, the recording check met with its evidence, the saved-project basis and its age, Check now',
  },
  {
    page: 'production',
    state: 'stage-evidence-not-ready',
    description: 'Production, the evidence of a chapter not ready: the check not met, its reason, the missing region with Go to paragraph',
  },
  {
    page: 'production',
    state: 'stage-evidence-unknown',
    description: 'Production, the evidence of a chapter that can’t tell yet: the cause (no track linked), what resolves it and Check recordings',
  },
  {
    page: 'production',
    state: 'stage-evidence-changed',
    description:
      'Production, "Evidence changed since you confirmed": when it was confirmed, the check now not met, and Revert to Recording; nothing moved on its own',
  },

  // Editing check panel, opened from SR's evidence popover's "Open
  // editing check" (?mockEditingSignal=, main.tsx). The panel never starts a scan on its own, so every state but
  // running/partial is reached with no click at all, straight from the signal or the seeded findings.
  {
    page: 'production',
    state: 'editing-check-never-checked',
    description:
      'Production, editing check panel: empty space "Can’t tell yet: not checked yet", click and breath always "Not yet validated on the corpus" (not validated yet), the source-audio caveat, Check editing (?mockEditingSignal=never)',
  },
  {
    page: 'production',
    state: 'editing-check-running',
    description:
      'Production, editing check panel: Check editing pressed, real progress and Cancel over the last scan’s counts (?mockEditing=hold&mockEditingSignal=not-met&mockEditingCandidates=1)',
    ...LIVE_PROGRESS_MOVES_ON,
  },
  {
    page: 'production',
    state: 'editing-check-partial',
    description:
      'Production, editing check panel: Cancel pressed mid-run - the items already checked stay cached, and Check again offers a fresh run (?mockEditing=hold&mockEditingSignal=not-met&mockEditingCandidates=1)',
  },
  {
    page: 'production',
    state: 'editing-check-complete-candidates',
    description:
      'Production, editing check panel: empty space "Not met" with its open candidates, which Clean up in Editing opens on the Editing page’s Clean up tab, and Match levels (?mockEditingCandidates=1&mockEditingSignal=not-met)',
  },
  {
    page: 'production',
    state: 'editing-check-complete-clean',
    description: 'Production, editing check panel: empty space "Met. Checked; no open empty-space candidate remains." (?mockEditingSignal=met)',
  },
  {
    page: 'production',
    state: 'editing-check-gain-match-confirm',
    description:
      "Production, editing check panel: \"Match levels…\" (CapabilityGate('item_gain')) opened, its ConfirmDialog previewing the linked track's one gain candidate (?mockEditingSignal=met)",
  },
  {
    page: 'production',
    state: 'editing-check-stale',
    description:
      'Production, editing check panel: empty space "Can’t tell yet: Check editing again: since the last check an item on this chapter’s track changed." (?mockEditingSignal=stale)',
  },
  {
    page: 'production',
    state: 'editing-check-settings-unset',
    description:
      'Production, editing check panel: empty space "Can’t tell yet: No maximum gap is set for empty space." with a link to Settings > Editing (?mockEditingSignal=settings-unset)',
  },
  {
    page: 'production',
    state: 'editing-check-unsupported',
    description:
      'Production, editing check panel: empty space "Can’t tell yet: An item on this chapter’s track is not a WAV file the check can analyze." (?mockEditingSignal=unsupported)',
  },
  // A credits row's slide-over (moved from Home's table rows)
  {
    page: 'production',
    state: 'credits-panel',
    description:
      'Production, the Opening credits row opened from its Edit cell in the pipeline: its template, words and estimated length, Open in Script, its status select and why credits are not checked yet',
  },
  {
    page: 'production',
    state: 'credits-closing-not-set-up',
    description:
      'Production with no closing template in the library (?mockCreditsMissing=1): the pipeline has the Opening credits row and no Closing credits row (the template is added in Settings > Credits), scrolled to the foot of the pipeline',
    ...KEEPS_DESKTOP_SCROLL,
  },
  {
    page: 'production',
    state: 'chapter-sync-consent',
    description: 'Production, "Sync chapters to tracks?" (?mockChapterSync=ask) - it shows from every link path, not only Tracks',
  },
  {
    page: 'production',
    state: 'loading',
    description:
      'Production while the plan is still being read (?mockPlan=loading): the page header with its title and buttons, and grey blocks where the chapter and word counts, the due date and the verdict will be (never "0 chapters" or "No due date set"), and grey blocks in place of the KPI row, the three cards, the chapter pipeline and the side panels, with one polite "Reading the production log…" status',
  },
  {
    page: 'production',
    state: 'many-chapters',
    // 5002 chapters: each width loads the book afresh (the scroll position must not carry over), and a load takes seconds, not tens.
    reloadPerViewport: true,
    timeoutFactor: 2,
    ...REFLOW,
    description:
      'Production for a 5002-chapter book (?mockBooth=many-chapters) scrolled to the Chapter pipeline: only the rows in view and a margin are drawn (one 52 px row each, names clamped to two lines), the rest held by spacer rows, so the page opens in seconds',
  },
  {
    page: 'production',
    state: 'many-chapters-unbroken',
    // Each width loads the book afresh, as the other many-chapters rows do.
    reloadPerViewport: true,
    timeoutFactor: 2,
    ...REFLOW,
    description:
      'The windowed pipeline of 200 chapters, some titled with 10,000 characters (?mockBooth=many-unbroken, one with no break opportunity, one with spaces): every name is held to its two-line clamp inside its column, the scroll area is no wider than the table, and the tip of such a name fits the window',
  },
  {
    page: 'production',
    state: 'many-chapters-scrolled',
    // 5002 chapters: each width loads the book afresh (the scroll position must not carry over), and a load takes seconds, not tens.
    reloadPerViewport: true,
    timeoutFactor: 2,
    ...REFLOW,
    description:
      'The 5002-chapter pipeline scrolled to chapter 2400: the window has followed the scroll, rows from there on are drawn with the spacer above holding the 2400 before them',
  },
  {
    page: 'production',
    state: 'many-chapters-focus',
    // 5002 chapters: each width loads the book afresh (the scroll position must not carry over), and a load takes seconds, not tens.
    reloadPerViewport: true,
    timeoutFactor: 2,
    ...REFLOW,
    description:
      'The 5002-chapter pipeline scrolled to chapter 2400 with keyboard focus on a stage cell: the focus ring is drawn on the cell and its row stays drawn',
  },
  {
    page: 'production',
    state: 'pipeline-cell-focus-first',
    // The view is scrolled to the pipeline, and a resize would keep the first width's scroll position.
    reloadPerViewport: true,
    description:
      'The chapter pipeline with keyboard focus on the first stage cell of a row: the focus ring is drawn whole beside the pinned chapter names, the one Tab stop of the cells',
  },
  {
    page: 'production',
    state: 'pipeline-cell-focus-last',
    // The view is scrolled to the pipeline, and a resize would keep the first width's scroll position.
    reloadPerViewport: true,
    description:
      'The chapter pipeline with keyboard focus moved to the last control of a row with End: the focus ring is drawn whole at the right end, not cut by the scroll area',
  },
];
productionStates.push(wholePage(productionStates, 'on-pace'));

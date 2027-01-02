# Recording Check (recording coverage)

**Status: Implemented.** The Production board's check, the stored result, the measured recorded length and the `recording` stage
signal all work. The four settings ship with values chosen on synthetic fixtures and are labelled uncalibrated on real
narration.
The model cascade (a fast first pass, then a stronger re-check of what it reports missing and, with a score line set, of the passages it was unsure of) also ships, opt-in
and off by default until a real corpus confirms the first pass never gives a false "met" (see
[The model cascade](#the-model-cascade)). A long chapter is transcribed in overlapping chunks by parallel processes ([Long chapters](#long-chapters)).

`<app>` stands for values in `config/brand.json` ([Product and technical names](../architecture/codebase-map.md#product-and-technical-names)).

## User problem

A chapter is recorded when all of its text is on the track, in order, even with mistakes. Before this check the app
could not say whether that was true. Transcript Compare finds mistakes inside what was read, and by design ignores what
was never read. Home's breakdown (now the Production board) guessed the recorded length from the chapter's status. So a narrator decided "done
recording" from memory. The cost of a wrong call is an editing pass started on a chapter with a hole in it.

## Workflow

Save the REAPER project. Every narration chapter's Record cell on the Production board already shows its check without a click
a bold label ("Current", "Out of date", "Never checked", "Needs a track", "Suggested track",
"Track missing" or "No track yet") and, under it, when it was checked or last changed. Every entry that starts a check (the
Recording check card, a row's menu, a credits row, the readiness panel, and Proof, Pickups and Editing) opens the one **Check
recordings** dialog (`openCheckRecordings`) with its chapters ticked; Proof's Recording check card shows the stored result. The check reads the chapter's confirmed REAPER track from the saved project
file. It transcribes each item's played range that it has not transcribed before, and then aligns the chapter's text
to the words in order. The result reads "Text present: N of M words" and lists each missing region: which paragraphs,
how many words, the first and last missing words, and where the gap sits in the audio. When every paragraph passes the
two thresholds, the chapter's `recording` signal is `met`, and the stage recommendations can suggest moving it on. The
narrator always confirms. See [Using the app: Production](../guides/using-the-app/production.md#checking-a-chapters-recording) for
the screens and [Settings](../guides/using-the-app/settings.md) for the four numbers.

Each chapter's status is known without a click for exactly this reason. Chapter sync's `chaptersync:state` event
carries one row per narration
chapter: its track, whether its check is `current`, `stale` (with the reasons above) or `never` run, when the check
finished, whether one is running, and when the track last changed. The row is this evaluation of the stored result
against the saved project, so reading it still never starts a check (Q14, below). The event is sent after each sync, each
save the watcher picks up, and each check that ends; the Production board re-reads its chapter list and stage suggestions on the same
event, so the row and the rest of the page never disagree.

A chapter with no confirmed track yet reads its link trouble instead of a freshness word ("Needs a track", "Suggested
track", "Track missing" or "No track yet"), since a check's freshness means nothing
until there is a track to check. The row is still clickable in every state: opening the panel on an unlinked chapter
shows the same in-place track-link prompt a refused check always has.

A chapter whose recording changed since its check is also re-checked in the background
([coverage_background.go](../../src/studio/desktop/coverage_background.go), [background.go](../../src/studio/desktop/internal/coverage/background.go)):
one at a time, the oldest change first, and only when the setting **Check recordings in the background** is on, the narrator has
answered its first-time notice (`RecordingCoverage.background_checks_confirmed`; until then `background.wait` is `confirm` and
nothing starts), no other job the narrator started runs, the model is installed, the computer is on mains power, REAPER is closed
or its heartbeat says it is not recording ([The REAPER bridge and its test harness](../architecture/reaper-bridge.md); a REAPER
that is running but has not sent the transport yet counts as recording), and nothing has changed for 45 seconds
(`coverage.BackgroundQuiet`). The Booth's live tracking does not hold it off: a check runs between takes while the teleprompter
follows a reading.

A background check is not the narrator's own Check recording:

- It runs its own model pair, `background_first_pass_model` (tiny) with `background_recheck_model` (small) double-checking the
  passages the first doubts, pipelined in one sidecar process; `none` runs the first model alone. The narrator's cascade settings
  apply only to their own checks.
- It plans for `background_processors` processors, or, at 0, half the computer's, a quarter while the Booth follows a reading
  (`coverage.BackgroundCPUs`, the sidecar's `--cpus`), and its sidecar runs below normal priority
  (`process.WithLowPriority`: `BELOW_NORMAL_PRIORITY_CLASS` on Windows, nice 10 elsewhere).
- A check the narrator starts in **Check recordings** pre-empts it.

**A take stops every running check** (`Host.giveWayToTake`, #5062): a press of Record in the app (DAW or built-in
recorder) and a take REAPER's heartbeat reports ask each run to stop through its `.cancel` file, and return at once, so
Record never waits; a check that starts while a take runs is stopped the same way (`coverage.Config.TakeRunning`). The
transcribed items stay cached and the run ends as cancelled with `forTake`. A background check is started again later by
itself. The page keeps a narrator's run, with its chapter first in line and "Waits for your take", until the host sends
`coverage:state` with `resume`, once no take has run for at least 45 seconds (up to about a minute). A run the narrator cancelled is never started again.
The first-time notice is not raised while a take runs.

`chaptersync:state`'s `background` says why none runs (`wait`), how many changed chapters wait (`queued`) and the model pair
(`firstPassModel`, `recheckModel`). The app shows a running background check, and the chapters that wait with their reason, at
the bottom left of every page with Pause (turns background checks off) and Cancel (this check; it starts again only when the chapter
changes) ([BackgroundChecks.tsx](../../src/studio/ui/src/components/recordingcheck/background/BackgroundChecks.tsx)).

A check, background or not, transcribes only audio no check has covered with the same models: [Incremental checks](#incremental-checks).

## Incremental checks

A check never sends audio to a model that has already transcribed it with the same settings:

- **The ledger is the words files.** Each item's words are cached per source and played range in the evidence cache under a key that names both
  models, the language, the hotwords and the VAD setting (`wordsParamHash`, [params.go](../../src/studio/desktop/internal/coverage/params.go)). A first pass
  reuses a cached file that covers the item's range (`covers`), so only new or widened items are transcribed. A changed model is a new key and a changed
  recording a new source, so either is checked again.
- **What the larger model checked is recorded and kept.** A re-check splice gives its range to the larger model in the file's `spans`; a whole-chapter
  re-check leaves files that model made. `checked_ranges` ([coverage_mode.py](../../src/studio/sidecars/transcript-compare/core/coverage_mode.py)) and
  `readCheckedRanges` ([checked.go](../../src/studio/desktop/internal/coverage/checked.go)) read them back, and:
  - the pipeline asks the larger model only for doubtful passages outside those ranges, and its whole-chapter escalation skips items it already checked
    whole ([coverage_pipeline.py](../../src/studio/sidecars/transcript-compare/core/coverage_pipeline.py));
  - a first pass that is not the pipeline names the larger model with `--checked-by`, so it reuses that model's whole-chapter words and does not report
    passages it re-checked as unsure again;
  - the host's planner drops windows already checked before it weighs the whole-chapter fallback (`planRecheckUnchecked`,
    [plan.go](../../src/studio/desktop/internal/coverage/plan.go)), and the windows-only `--recheck` skips them too.

  A passage the larger model is still unsure of stays as it heard it: its doubt is final until the audio or a model changes.

## How it works

```mermaid
flowchart LR
  home["Production: Check recording"] -->|CoverageStart| svc["src/studio/desktop/internal/coverage"]
  svc -->|reads| rpp["saved .rpp, confirmed track map"]
  svc -->|manifest, words files| side["compare.py --coverage"]
  side -->|words files, words report| svc
  svc -->|aligns| align["src/studio/desktop/internal/recordingcoverage"]
  align -->|COVERAGE lines| svc
  svc --> ledger["ledger record, stored report"]
  ledger -->|thresholds on read| out["Production result, recordedFraction, recording signal"]
```

- **The manifest comes from the saved project, not from REAPER.** `src/studio/desktop/internal/coverage` reads the `.rpp`
  the audio engine panel selected, the chapter's one confirmed track (`chapter-track-map.json`, analysis evidence ledger) and,
  when that track is a REAPER folder of voices, every track inside it except one marked as not a voice (a music bed or room tone,
  `tracks.Project.ChapterMembers`, `voice-tracks.json`), and
  each item's active take and played range, `[SOFFS, SOFFS + LENGTH × PLAYRATE]`, in position order. Muted items are
  listed and skipped. A chapter that cannot be checked gets a typed reason and nothing runs: not linked, several
  tracks, the linked track missing, a missing or non-audio source, an empty range, not a narration chapter, or no
  project file.
- **Words are kept per source range.** The sidecar keeps one words file per item. The host moves them between the
  run's `--words-dir` and the evidence cache (`<app>/analysis/cache/`). The cache is keyed by source identity,
  model, language and hints, so a trim that narrows a range reuses the words and only a changed item is transcribed
  again.
- **The sidecar transcribes, the host aligns.** `compare.py --coverage` writes the words files and a words report
  (`words-report.txt` in the run folder): one `COVERAGE_WORDS` line per playing item saying whether its words were
  `reused` or `transcribed`, then any `COVERAGE_UNSURE` and `COVERAGE_RECHECKED` lines. The host then aligns the chapter
  to the words and writes the results (`src/studio/desktop/internal/recordingcoverage`, a port of what the sidecar's
  `recording_coverage.py` and `coverage_mode.py` did before they were deleted, held byte for byte to the lines they wrote; see
  [Go versus Python for the sidecars](../research/sidecar-go-vs-python.md), step 1).
- **The alignment is the take markers' own.** The host aligns with Transcript Compare's tokenizing and `SequenceMatcher`
  opcodes (`src/studio/desktop/internal/compare`, a port of `compare.py`'s), so coverage and the markers cannot disagree;
  `tests/fixtures/compare-parity/cases.json` holds the port to Python's answers. `SequenceMatcher` was kept over a
  word-level LCS DP (Q2), measured by `coverage_spike.py` on 2026-09-23 at the values `SPIKE_PARAMS` and
  `SPIKE_THRESHOLDS` keep: neither gives a false verdict on the 16 fixture cases or on 104 generated stress cases, but
  the DP agrees on fewer paragraph labels (40/41 tuning, 451/461 stress, against 41/41 and 455/461) and region kinds
  (47/53 against 50/53 on stress), and on a 6,020-token chapter against a 5,705-token transcript it took 118 ms and a
  66 MiB score matrix where `SequenceMatcher` (`autojunk=False`) took 62 ms. Every `SequenceMatcher` miss is a long
  pickup, a paragraph read again at the end that is longer than the text after its place: the verdict is right but the
  region names the wrong paragraph, and no in-order aligner can do better.
- **The host measures, then judges on read.** The results are counts only: `COVERAGE`, `COVERAGE_ITEM`,
  `COVERAGE_PARAGRAPH` and `COVERAGE_REGION` lines, each with a JSON payload. A region names its kind, paragraphs,
  word count and first and last words, and three points in the audio, each `{itemIndex, itemGuid, sourceTime}` in
  source seconds: `position`, where the missing text would sit; `before`, the end of the last matched word before it;
  and `after`, the start of the first matched word after it. A read title never bounds a region, so `before` is `null`
  for a head and `after` for a tail, and all three are `null` when nothing was said. A result stored before the bounds
  existed reads with none, and is still current
.
  After those lines comes the word alignment the edit and proof workspace reads
:
  - one `COVERAGE_TOKEN` per chapter token: its paragraph, the ordinal of its word in the paragraph's text, and its status,
    which is `read`, `misread`, `heading` or the region kind the check counted it as; plus the item and source seconds
    where it was heard;
  - one `COVERAGE_EXTRA` per run of heard words the chapter does not account for. Its `repeatOf` is set when the run says
    the chapter text beside it again, a second take (issue #2251 item 30, `RepeatOf`): the run ends
    with the words up to the last token heard before it (a retake, an aside such as "once more" may come first) or begins
    with the words from the first token heard after it (a restart, an aside may follow), at least 3 words or a whole
    paragraph. It names those chapter tokens (`start`, `end`), the run's own words that say them (`first`, `last`) and the
    chapter text. The host files an extra gap with `repeatOf` as a `duplicate_read` (an edit), not a pickup, and Editing
    shows it as **Read twice**. `null` for an aside and absent from a result stored before it.

A run **after the last audio heard** is also matched against the whole chapter (`retakeOf`, #5114): it is tied to the one
stretch of at least 5 words it reads (80% of the run), when that stretch was read before. It becomes an extra gap on
that paragraph with `repeatOf` and `afterLastAudio`. When two stretches of the chapter would fit, it is not guessed at,
and it stays unreported with the other words after the last audio.

  A realign is the host's alone: it re-aligns from the cached words files, starts no sidecar and never transcribes. The host reads the lines through the `WorkspaceAlignment` binding
  (`src/studio/desktop/bindings_coverage.go`, `coverage.AlignmentView`). A chapter with no stored result answers state `never` with the
  chapter's paragraphs and no tokens, extras or items, so the Editing page can show the script before any check has run.
  Every run writes one ledger record
  (`complete`, `partial` on cancel, or `failed`). A complete run's report is stored under
  `<app>/analysis/coverage/results/` with a hash of the chapter's text, and its counts, paragraph lines and
  gaps again under `<app>/analysis/coverage/summaries/`, which is what the chapter list reads. The host applies
  the thresholds when it reads a report, so a threshold change never transcribes or aligns again.
- **Progress is real and a check runs only on a press.** Progress is the seconds transcribed over the seconds to
  transcribe. Cancel keeps the finished items. One check runs at a time, and a run ends with one `job:ended` event
  ([bindings_coverage.go](../../src/studio/desktop/bindings_coverage.go),
  [Checking a chapter's recording](../guides/using-the-app/production.md#checking-a-chapters-recording)).
- **A result is current, stale or never.** The check reads the same tracks the run did (the linked track, or for a folder of voices the tracks inside it less one marked as not a voice), so marking a music bed moves it between current and stale only if the run had read the bed. It goes stale when the saved project changes under it: an item added,
  removed, trimmed, moved, muted or switched to another take, or an audio file changed. It also goes stale when the
  chapter's text, the equivalences, the vocabulary hints or an alignment setting changes, and when an app update changes
  what the check measures (`coverage.AnalyzerVersion`); the words already transcribed are reused. A different Whisper model or
  language keeps it current and labelled with the model (Q13).
- **Three readers.** Check recordings' result view (`recordingcheck/CheckResult.tsx`) and Proof's Recording check card (`proof/checkcard/CheckCard.tsx`) show the stored report. The `CoverageResult` payload also
  carries `judgement`: met or not met by the narrator's thresholds, with the gap that fails first. It comes from
  `coverage.Judge`, the same function the stage signal uses, so the two cannot disagree. It is set for any complete
  result with a report, a stale one included (as of the last check)
  ([judgement.go](../../src/studio/desktop/internal/coverage/judgement.go)). `recordedFraction` on the chapter
  payload is the present share of a current complete check only; it no longer feeds the board's **Recorded** column,
  which instead reads `recordedSeconds`, a real duration from the chapter's linked track in the saved project, unrelated
  to any check (superseding Q12 below).
  `coverage.RecordingSignal` gives the stage recommendations engine the tri-state
  `recording.text_present` signal
  (
  [stage recommendations](../architecture/stage-recommendations.md)).

### What counts as read

- **Body tokens** are the chapter's paragraph words after `compare.py`'s tokenizing: homophones, number words,
  equivalences and hyphen fusing all apply, and a quotation mark beside a word is not part of it. The title and subtitle are optional heading tokens. They are never in the
  denominator and never extra (Q11). Nor is anything said before the chapter's first word heard: that is the heading in
  the narrator's own words ("Chapter two" for "Chapter II"), so it is never an extra run or a pickup (#2251 item 7). A
  script with no heading, such as the credits, has no such words.
- **Present.** An `equal` block of at least `min_anchor_run` tokens is read text. A shorter block counts only at either
  end of the alignment or next to another `equal` block. Elsewhere it is a chance match and joins the gap around it.
  In a gap of up to `max_misread_run` body tokens, up to as many tokens as were said count as present. That is a
  misread, and misreads count as read, so a paragraph that short replaced by other speech counts as present. The rule
  is applied per gap between anchors, not per opcode, because `SequenceMatcher` splits unrelated speech around a shared
  "the" or "of" into small blocks that would each pass as a misread; the `unrelated_speech` and `misread` stress cases
  of `coverage_spike.py` test it.
- **Missing** is everything else, including an unread head and tail (which the take markers ignore). The regions are
  `head`, `tail`, `skip` (not said, or said again as a retake), `short_read` (fewer words said than written) and
  `different_text` (a larger gap of other speech).
- **Extra** speech, such as retakes, false starts and asides, is counted and never held against the narrator. A
  paragraph read only out of place, like a pickup recorded at the end, is missing where it belongs.
- **Gaps** are derived on read from the stored report ([gaps.go](../../src/studio/desktop/internal/coverage/gaps.go)),
  as `gaps` and `unfinished` on the result. Only a gap between the first and last read paragraph is a line to redo.

  | Region kind | Gap kind |
  | --- | --- |
  | `skip` | `missing` |
  | `different_text`, `short_read` | `misread` |
  | `head`, `tail` | none: `unfinished.start` and `unfinished.end` count the unread paragraphs, and unfinished is not a pickup |
  | any other kind | `other` |

  An extra run between the first and last read word is an `extra` gap. Every gap has `confidence: null` and
  `confReason: "no_word_scores"`: the words file keeps Whisper's word probabilities, but they only choose passages to re-check
, and no calibrated mapping scores a gap from them. On the Editing page's wire (`WorkspaceAlignment`) every token is
  unscored the same way except a misread, whose `conf` is how likely it is a real misread by how alike the script's and
  the heard word sound (`internal/soundalike`, #2251 item 27).
- **A chapter is complete** when every paragraph has at least `min_paragraph_present` of its words present, and no run
  of missing words, counted across paragraph boundaries and including the head and tail, is longer than
  `max_missing_run`.

### Settings

The `RecordingCoverage` settings tool, layered project over global over the built-in defaults like every other tool
([settings_number.go](../../src/studio/desktop/settings_number.go)):

| Setting | Default | Kind | What it decides |
| --- | --- | --- | --- |
| `min_paragraph_present` | 0.8 | threshold, applied on read | The share of each paragraph that must be read. This sets how much transcriber error is tolerated |
| `max_missing_run` | 3 | threshold, applied on read | The longest run of missing words allowed. This is the check's resolution: a skipped phrase of 4 or more words always fails |
| `max_misread_run` | 8 | alignment, stale on change | The largest gap of words that still counts as a misread. More than this said as other text is `different_text` |
| `min_anchor_run` | 3 | alignment, stale on change | The shortest match that counts as read on its own. At 2, common word pairs inside unrelated speech count |
| `cascade_enabled` | off | switch | Turns the model cascade on (MC1). Off, `CoverageStart` reads `TranscriptCompare.model_size` exactly as it always has |
| `cascade_first_pass_model` | `tiny` | Whisper model, cascade only | The fast first pass's own model (MC2), independent of `TranscriptCompare.model_size` |
| `cascade_recheck_model` | `large-v3-turbo` | Whisper model, cascade only | The model that re-checks anything the first pass reports missing (MC2) |
| `cascade_unsure_below` | 0.5 | number, cascade only | The Whisper word score under which a passage is re-checked even when its text is all there. 0 re-checks only what is missing |
| `cascade_pipeline` | on | switch, cascade only | The re-check model works on each item as soon as the first pass has finished it, in one process ([design](../design/recording-check-pipeline.md)). Needs `cascade_unsure_below` above 0; off, the stages run one after the other |
| `parallel_workers` | 0 | number | Transcriptions at once: items checked side by side, or a long item's chunk processes, each a copy of the model. The host plans the number it sends as `--parallel-workers` ([Long chapters](#long-chapters)); 0 is Automatic |
| `chunk_seconds` | 300 | choice | Each chunk's length. 0 transcribes an item whole, in one process |
| `chunk_overlap_seconds` | 6 | number | The crossover: how much neighbouring chunks overlap, where their words are joined |
| `parallel_chapters` | 1 | number | Chapters a Check recordings run checks at once. Each is its own run; with workers left to the host they share the processors |

The Settings page labels them **Proposed values, not yet calibrated**. They were chosen by a calibration:
the synthetic fixtures run through the shipped path, 600 candidates, and five levels of simulated transcriber error.
The shipped values give no false "met" on the held-out cases at any level. They pass every complete chapter under
light error, where the owner's starting value of 0.95 failed 7 of 35. On Piper renders of the committed cases,
transcribed by the real sidecar with `small` and `tiny`, all 16 cases come out right. A second Piper take compared
`small` with `large-v3-turbo`: neither passed an unread chapter, `small` failed one complete chapter with a
repeated passage, and `large-v3-turbo` got all 16 right at about twice the time. `medium` was slower than
`large-v3-turbo` and no more accurate. The full tables and the time
budget (about 10 s of CPU per audio minute with `small` and about 20 s with `large-v3-turbo` on the machine measured) are in
[the calibration note](../research/recording-coverage-calibration.md).
faster-whisper's batched pipeline was measured on 2026-10-18 and not adopted: it is about twice as fast for `small`, but it drops
the first sentence after a preamble and turned 0 wrong chapters of 14 into 3
([the batched Whisper note](../research/recording-coverage-batched-whisper.md)).

## The model cascade

**Status: Implemented, opt-in and off by default.** `RecordingCoverage.cascade_enabled` (MC1). Until a real,
permissioned corpus confirms the first pass never gives a false "met" ([#425](https://github.com/countrymanprime/narration-studio/issues/425)),
this stays a narrator's own choice, not the shipped default.

Checking a chapter with the cascade off is unchanged: one pass, `TranscriptCompare.model_size`. With it on, the
check runs in up to three sidecar stages under one job, one cancel and one `job:ended`, exactly as a plain check
:

```mermaid
flowchart LR
  first["First pass: cascade_first_pass_model"] -->|regions?| plan{"planRecheck"}
  plan -->|nothing missing| done1["stored, no Recheck"]
  plan -->|windows| recheck["--recheck: cascade_recheck_model"]
  plan -->|over 60% of the chapter| whole["whole-chapter pass: cascade_recheck_model"]
  recheck --> realign["host realign: cascade_first_pass_model"]
  realign --> done2["stored, Recheck{model, windows, seconds}"]
  whole --> done2
```

- **The first pass** runs `cascade_first_pass_model` (default `tiny`) over the whole chapter, exactly like a plain
  check. A chapter it calls complete is stored as-is: no second pass ever runs over a chapter with nothing missing.
- **The window planner** (`internal/coverage/plan.go`, pure, no I/O) turns every reported region, and every passage the first pass was unsure of ([Long chapters](#long-chapters)), into a window
  bounded by `docs/utilities/recording-coverage.md`'s `before`/`after` points, padded past each bound and up to a minimum size, merged when two
  windows of the same item are close together, and replaced by one whole-chapter pass when the windows would cover
  most of the chapter's played audio (MC3's constants: pad 3 s, minimum 25 s, merge under 20 s apart, whole-chapter
  past 60%, chosen because Whisper's cost is per roughly-30-second block, so a shorter
  window costs about the same as a 25-second one).
- **The re-check** runs `cascade_recheck_model` (default `large-v3-turbo`) either as `compare.py --recheck` over
  the planned windows only, splicing the result into the same words files with per-span model provenance (`src/studio/sidecars/transcript-compare/core/coverage_mode.py`), or as one more whole-chapter pass. A windowed re-check is followed by the host's realign, re-reading the
  now-spliced words with no sidecar and no further transcription; either way the chapter is judged by the same rules and
  thresholds as a plain check, over merged words.
- **The stored result names both models.** `StoredResult.Model`/`ReportView.model` keep naming the first pass only,
  for compatibility (`docs/utilities/recording-coverage.md#the-model-cascade`'s "stays the first-pass model for compatibility", Q13); a `recheck` field
  (`{model, wholeChapter, windows, seconds}`) carries the rest, absent for a plain check or a cascade run
  that found nothing missing. The dialog names the models, never the engine: "Checked ... with the tiny model; 1 passage re-checked with
  the large-v3-turbo model", and every pickup still listed - windowed or whole-chapter, every one of them
  was seen by both models - reads "Confirmed missing by the large-v3-turbo model."
- **The missing-model choice (MC4).** The first-pass model keeps the existing first-use gate
  (`asset_required`, shared with Transcript Compare and the teleprompter): not installed, the check cannot run.
  A missing re-check model instead answers `recheck_asset_required`, and the dialog offers "Check with tiny only"
  beside the download - a one-run choice (`CoverageStart`'s `options.skipRecheck`), never a settings change.
- **Pipelined first stage.** With `cascade_pipeline` on and a score line above 0, the first stage is one process that also re-checks each item's doubtful passages as soon as the item is done; only the passages left missing still go to `--recheck` and the host's realign ([design](../design/recording-check-pipeline.md)). The process reports its re-checks in `COVERAGE_RECHECKED` lines, which the host adds to the stored `recheck` label.
- **Live progress** (`coverage:state`'s `pass`, `firstPassModel`, `recheckModel`, `recheckWindows`) names which of
  the up to four stages is running, ahead of the sidecar's own message: "First pass (tiny)", "First pass (tiny), re-checking as it goes (large-v3-turbo)" (`pipeline`), "Re-checking 3
  passages (large-v3-turbo)", "Re-checking the whole chapter (large-v3-turbo)" or "Combining the two passes".
- **Activity** (`coverage:state`'s `activity`) is what the check is doing, as counts the sidecar writes to `<progress>.activity.json` (`core/coverage_activity.py`, read by `internal/coverage/activity.go`): `firstPass` and `recheck` each hold `workers` (the transcriptions at once the sidecar planned, never more than there are units), `busy`, `total` and `done` units and `final` (false while the larger model's total can still grow); `recheck.reasons` is `low_confidence` (words under the score line), `missing_words` (the host's second stage) or `widespread` (whole items redone); `requested` is the narrator's worker count, 0 for Automatic. A unit is an item, or a chunk of an item longer than the chunk length. A first-stage file holds `firstPass`, and `recheck` when the larger model has been handed passages; the windows-only re-check stage's file holds `recheck` alone, with `reason` null, and the host adds its counts to what the first stage ended with, giving the passages the stage's own reason (`missing_words`, or `widespread` for a whole-chapter pass) unless the file names one. The file is listed in [Data files](../reference/data-files.md). The file is best-effort: a check without it shows the percent alone. The dialog's activity panel draws it; it gives no estimate of the time left.
- **Staleness and caching are unchanged in kind.** A cascade result is judged, evaluated for staleness and read
  back exactly like a plain one (Q13); the words cache key gains the re-check model (empty for a plain check), so
  a cascade's spliced words are never silently reused by, or reused from, a plain check of the same first-pass
  model.

## Long chapters

**Status: Implemented**. A chapter an hour long used to take about an hour to check: one Whisper decode of each item's whole
played range, on one model, in one process. The sidecar now cuts the range into chunks, transcribes them in several processes and, when asked,
lets a larger model look again at the passages the first pass was not sure of.

```mermaid
flowchart LR
  item["Item's played range"] --> cut["plan_chunks: chunk_seconds, overlapping by the crossover"]
  cut --> first["Chunk 1 alone: loads the model, settles the language"]
  first --> pool["Worker processes: the other chunks"]
  pool --> join["merge_chunks: cut at the middle of each overlap"]
  join --> words["Words file: [text, start, end, score]"]
  words --> pass["First pass: regions and COVERAGE_UNSURE lines"]
  pass --> windows["planRecheck: windows for both"]
  windows --> large["Larger model, spliced into the words"]
```

- **Chunks and crossover** (`core/coverage_chunks.py`). `plan_chunks` makes chunks of `chunk_seconds` that overlap by the crossover; an item no
  longer than one chunk, or `chunk_seconds` 0, is one chunk, and a tail too short to be worth its own joins the last chunk. A crossover of half
  the chunk or more is shrunk to a quarter of it. `merge_chunks` cuts at the middle of each overlap and keeps a word in the chunk its midpoint falls in,
  so no word is repeated or lost, and each chunk's edge (where Whisper is least reliable) is half the crossover from the cut.
- **The count.** The host plans how many transcriptions a stage runs at once (`coverage.PlanWorkers`, `internal/coverage/workers.go`) and always
  sends it as `--parallel-workers`. Automatic (`parallel_workers` 0) is half the processors, and no more copies of the stage's model than fit in three
  quarters of the free memory (`GlobalMemoryStatusEx`, `memory_windows.go`) less one copy for short items and, for a pipelined first pass, one of the
  larger model. One copy is estimated in `coverage.ModelMemoryMB` (`tiny` 300 MB to `large-v3` 2600 MB). A named number is kept up to the processors and
  that memory. When the memory cannot be read the model's fixed cap applies (`tiny` 8, `small` 4, `medium` and `large-v3-turbo` 2, `large-v3` 1). Chapters
  checked at once each plan with an equal share of the processors and the memory; a background check plans with its processors
  (`coverage.BackgroundCPUs`). `CoverageWorkerPlan` returns the same plan to the Settings page and the Check recordings dialog, which show it.
- **Item pool.** Items are transcribed up to that count at a time on threads sharing one loaded model per process (`num_workers`, `cpu_threads`)
  ([design](../design/recording-check-pipeline.md#processors)). With no chunk length, items are whole and only the pool runs.
- **Chunk processes.** A long item's chunks are handed to a pool of spawned processes, each loading its own copy of the model and given its share of
  the processors as `cpu_threads`. The item pool's workers split the count between them (`--parallel-workers` divided by the items at once), so the
  processes of every item together never pass it; an item whose share is one runs its chunks in the sidecar's process on a model the item workers
  share. A GPU runs one. The first chunk runs alone in the sidecar's process, so the model is read
  once before the workers race for the same files and, with no forced language, every other chunk uses the language the first one heard.
  Progress is the seconds of the item the finished chunks account for. A cancel, or one chunk failing, ends every worker at once, and each chunk also looks for
  the cancel file between its segments, so a cancel does not wait for a whole chunk. An item that is one chunk goes to the plain transcriber, which reports
  progress and sees a cancel segment by segment, exactly as before.
- **Word scores and doubt.** The words file keeps Whisper's probability for each word as a fourth element. With `--unsure-below` the first pass writes one
  `COVERAGE_UNSURE` line for each passage of words scored under it: a run of at least two such words, or one word under half the line, joined across up to two
  confident words. `planRecheck` adds a window for each, bounded to the item's played range, beside the windows of the missing regions, and merges and pads
  them by the same rules (MC3). A word with no score (a file written before scores) is never doubted. Scores never score a gap.
- **One decision about what runs.** `resolveCoverageChoices` (`src/studio/desktop/coverage_choices.go`) reads the settings and the run's options once. The
  Check recordings dialog, the only place a narrator starts a check, calls it, so the same chapter is checked the same way wherever the narrator starts it. The
  dialog shows the host's `defaults` (`CoverageEngines`) and sends every choice. A background check takes the chunking and the doubt line from it and
  its own model pair and processors from the background settings above, and never downloads a model.
- **Several chapters at once**.
  `coverage.Service` holds one job per run, each with its own sidecar, folder and state. A start is refused while `Request.Concurrent` runs are
  already in progress (1 when it names none, the old rule) and while the same chapter is being checked. A Check recordings run names
  its Chapters at once on every start, and the dialog keeps that many in progress, starting the next as each ends. `coverage:state` carries every run's
  state with its run id and chapter, so the dialog and Proof's card follow each run by its chapter. With workers left to the host, each chapter gets
  `cpus / chapters` processes. Cancel stops every run; a background check gives way to a narrator's start without touching the narrator's other runs.
- **One flow.** `CheckRecordingsDialog` is the one recording check: one container (a wide dialog), one host entry (`coverageStart` from its run
  reducer), one set of options (`RunOptions`: model, larger model and score line, chunk length, overlap, workers, chapters at once, starting from
  `CoverageEngines.defaults`) and one chapter result view (`CheckResult` with `RecordingCheckReport`, after a single chapter's run or from a
  row's Show result). A start the host holds for a missing model (`asset_required`, `recheck_asset_required`) is asked for in the dialog
  (`useAssetInstall` on the `whisper` port), with "Check with <model> only" for a missing larger model. A page's entry hands it the
  chapters to tick and nothing else. Proof's `CheckCard` is the findings triage on Proof (accept or ignore each).
- **What is measured.** [The benchmark](../research/recording-check-benchmark.md) timed the real sidecar on LibriVox narration: 60 s chunks run as threads on one model were 2.3 times faster than the whole file on a 10-minute item with no loss of accuracy, so 60 s is the shipped chunk length (it was 5 min). The 6 s crossover and the 0.5 score line are still provisional. The words files made before scores are made again once (cache version 3).

## Decisions

This table is the key to the labels that code comments, tests and the text above cite: D and Q for the recording check, MC1 to MC7 for the model cascade and LC1 to LC5 for long chapters. Where an ADR records one, the row links it.

| Label | Decision |
| --- | --- |
| D1 | Suggestions only. The check never changes a chapter's status, and the narrator confirms |
| D2 | Tri-state signal: `unknown` for never checked, stale, unmapped, partial or unavailable, and `unknown` is never `met` |
| D5 | One confirmed track per chapter. An unconfirmed name match is never used |
| D11 | `recordedFraction` is the share of the chapter's words present, from a current complete check only |
| D12 | No default ships before it has been scored on labelled chapters (amended by Q15) |
| Q1 | Word-level alignment reported per paragraph (`p-NNNNNN`), with each region's first and last words |
| Q2 | Reuse the take markers' `SequenceMatcher` alignment. The spike found no reason to move to a DP |
| Q3 | Four settings: two thresholds and two alignment parameters. Started at 0.95, 3, 8 and 3, and shipped at 0.8, 3, 8 and 3 |
| Q4 | Narration chapters only. Front Matter is not a target |
| Q5 | The active take of each item only |
| Q6 | The saved `.rpp` is the only basis. A live Transcript Compare run never feeds the signal |
| Q7 | The narrator's Transcript Compare model (`small` by default), recorded on each result |
| Q8 | The live teleprompter tracker is not reused: its "done" is a cursor position |
| Q10 | Muted items are skipped and listed |
| Q11 | A spoken title or subtitle is optional, and never counted as missing or extra; nor is anything said before the chapter's first word (#2251 item 7) |
| Q12 | *Superseded* by the Actual Recorded column: an unmeasured chapter kept the status estimate, labelled "estimated from status"; the column now reads a real recorded length or a plain dash, never a guess |
| Q13 | Another model or language keeps a result current (labelled). Another alignment setting makes it stale |
| Q14 | On demand only: the Production board reads stored results and never starts a check. Superseded in part by Recording Check (recording coverage): the host re-checks a changed chapter on its own, only on mains power with REAPER quiet and not recording (`RecordingCoverage.background_checks`, on by default); reading a status still never starts one |
| Q15 | Synthetic fixtures now, with `NARRATION_COVERAGE_CORPUS` for a real permissioned corpus later |
| MC1 | The cascade is opt-in, off by default, until a real corpus confirms the first pass never gives a false "met" |
| MC2 | Two independent settings: `cascade_first_pass_model` (default `tiny`) and `cascade_recheck_model` (default `large-v3-turbo`), from the approved catalog |
| MC3 | Window rules are constants, not settings: pad 3 s past each bound and up to a 25 s minimum, merge windows under 20 s apart, whole-chapter fallback past 60% of the chapter's played audio |
| MC4 | A missing re-check model offers the download or "Check with tiny only" (`recheck_asset_required`, `options.skipRecheck`), never blocking the check the way a missing first-pass model does |
| MC5 | The result names both models and how many windows were re-checked (`Recheck`); every pickup still listed on a cascade result was confirmed by the re-check model |
| MC6 | Spot-checking "met" paragraphs is not in this delivery; revisit with a real corpus |
| MC7 | The model cascade keeps Q13 (model and language outside the parameter hash): the label says which models made a result |
| LC1 | A long item is cut into overlapping chunks and transcribed by parallel processes; the join is at the middle of each overlap |
| LC2 | Word scores choose passages to re-check; they never score a gap, whose confidence stays null |
| LC3 | One resolver decides what a check runs; an option that is present and not valid is an error, never replaced |
| LC4 | Chunk length, workers and crossover are outside the parameter hash: they change speed, not which words count |
| LC5 | Chapters are checked at once by separate runs, up to the number each start names; the choices are drawn by one shared component |

## Tests and tooling

- `src/studio/desktop/internal/recordingcoverage`: `coverage_test.go` (the definitions), `inputs_test.go` (the manifest,
  words files, words report and manuscript, and the run), and `golden_test.go`, which holds the results for every fixture
  case to `fixtures/coverage/results.golden.json` from the words in `fixtures/coverage-words.golden.json`.
  `src/studio/desktop/internal/compare`'s `compare_test.go` holds the tokenizer, `SequenceMatcher` and Python's string and
  float rules to `tests/fixtures/compare-parity/cases.json`, and `internal/comparerun`'s `markers_golden_test.go` holds the
  take markers for every fixture case to `fixtures/coverage/markers.golden.json` (markers unchanged by coverage).
- `src/studio/sidecars/transcript-compare/tests/`: `test_coverage_mode.py` (the sidecar mode with a fake transcriber, each
  run's words aligned by the host's code), `test_coverage_alignment.py`,
  `coverage_harness.py` and [the fixture set](../../src/studio/sidecars/transcript-compare/tests/fixtures/coverage/README.md),
  `coverage_spike.py` and `coverage_calibration.py`, each pinned by its own test file. They reach the host's aligner through
  `go_coverage.py`, which builds and runs `src/studio/desktop/cmd/proof-align` (so they need Go).
- `src/studio/desktop/internal/coverage`: service tests with a fake sidecar (fresh, all-cached, one-item edit, cancel, every
  refusal and staleness cause), the signal table, settings and a provider test through `stages.Collect`. A test runs
  the real sidecar over cached words when the checkout has a Python environment. `corpus_test.go` stores the
  pinned results for every fixture case (`fixtures/coverage/results.golden.json`, written by
  `internal/recordingcoverage`'s `golden_test.go`) as a complete check and runs `stages.Service` over it: `editing` is suggested
  for exactly the cases labelled complete. `plan_test.go` (the window planner: bounds, merging, the whole-chapter
  fallback, muted items) and `recheck_test.go` (the cascade end to end with a fake sidecar: no second pass when
  nothing is missing, a windowed re-check and realign, the whole-chapter fallback, cancel and failure in each
  stage, the words-cache-key separation, `Recheck`'s own fields and `State`'s pass/model/window fields).
- Long chapters: `tests/test_coverage_chunks.py` (chunk planning, the join, the worker count, the transcriber with a thread pool and with real spawned
  processes), `tests/test_coverage_unsure.py` (scores in a words file, the splice, doubted passages, the transcriber chosen), `internal/coverage`'s
  `concurrent_test.go` (runs at once, the limit, the same chapter twice, cancel), `plan_test.go`, `recheck_test.go` and `settings_test.go`, and the host's `coverage_choices_test.go` (the resolver, the options sent, the defaults the
  engines answer reports, the background request).
- UI: `RecordingCheck.test.tsx` (including the re-check gate and "Check with tiny only"),
  `recordingCheckText.test.ts` (`passLabel`, `recheckLabel`), `RecordingCheckSummary.test.tsx`, the wire contracts
  for `coverage:state`, `CoverageStartResult` and `CoverageReport.recheck`
  ([wire contracts](../architecture/wire-contracts.md)), the visual states `home/recording-check-*` (including
  `recording-check-cascade` and `recording-check-recheck-model-required`) and `settings/*-recording-check`, and the
  aria snapshot of the dialog.

## Non-goals and review boundary

The check judges presence, not performance. It never edits the project, moves audio, activates a take or changes a
status. It does not use forced alignment or any PyTorch model ([Alignment and confidence](transcript-compare.md#alignment-and-confidence)),
send audio anywhere, or run in the background. It does not move a pickup back to its place. It does not use Lua or a running REAPER, and does not handle multi-track chapters. The trust boundary (the
manifest names the audio the sidecar reads and the words files it writes) is row 4e of the
[threat model](../architecture/threat-model.md).

## Not done yet

A cross-check against REAPER's own manifest, a real permissioned corpus (which would drop the "uncalibrated" label and turn the cascade on by default, MC1) and playing from a region were tracked in [#425](https://github.com/countrymanprime/narration-studio/issues/425), closed as not planned on 2026-10-11 in favour of the rebuilt work. Spot checks of "met" paragraphs are MC6.

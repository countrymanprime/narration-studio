package coverage

import (
	"cmp"
	"desktop/internal/creditsid"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"time"

	"desktop/internal/evidence"
	"desktop/internal/process"
)

// exitCancelled is the sidecar's cancel exit code.
const exitCancelled = 2

// stage is which sidecar invocation a job is running now. Only a first pass that reports
// regions, with a re-check model asked for, ever leaves stageFirstPass; every other run stays a
// single-stage job.
type stage int

const (
	// stageFirstPass is every run's own first sidecar launch: today's single-pass check.
	stageFirstPass stage = iota
	// stageRecheckWindows re-checks the planned windows and splices them into the same words
	// (coverage_mode.run_recheck); it writes no results file.
	stageRecheckWindows
	// stageRecheckWhole replaces the windows with one whole-chapter pass under the re-check model,
	// when the windows would have covered too much of the chapter (MC3) to be worth splicing.
	stageRecheckWhole
	// stageRealign re-aligns from the now-spliced words with the first pass's own model once
	// stageRecheckWindows has finished. The host aligns it: no sidecar runs and nothing is transcribed.
	stageRealign
)

// job is one run: what it was built from and where its files are.
type job struct {
	// asked is set once the run was asked to stop (cancelWhere), forTake once a take was why, and byNarrator once the
	// narrator cancelled it. All three are guarded by Service.mu.
	asked, forTake, byNarrator bool
	runID                      string
	request                    Request
	basis                      ChapterBasis
	plan                       plan
	projectFile                evidence.LedgerProjectFile
	inputs                     projectInputs
	// manuscriptPath is the --manuscript argument every sidecar launch of this run uses: the real project manuscript
	// for a manuscript chapter, or a credits row's synthetic stand-in (writeCreditsManuscript).
	manuscriptPath string
	words          wordsCache
	seeded         int
	startedAt      time.Time
	dir            string
	progressPath   string
	child          Child
	done           chan struct{}

	// state is the run's own reported state, read and written with the service's mu held.
	state State

	// activityBase is the activity the first stage ended with: a re-check stage's counts are added to it (activityOf).
	activityBase Activity

	// lastError is the message of an ERROR progress line, for the failure text.
	lastError string

	// stage, firstReport and recheck are the model cascade's own state: stage starts at
	// its zero value, stageFirstPass, for every job.
	stage       stage
	firstReport Report
	recheck     recheckPlan
	// stageErr is a Go-side failure between two stages (planning, or writing the windows file):
	// never a sidecar exit code, so finish reads it ahead of running.child's own exit code.
	stageErr error
}

func (j *job) manifestPath() string { return filepath.Join(j.dir, "manifest.json") }
func (j *job) wordsDir() string     { return filepath.Join(j.dir, "words") }
func (j *job) resultsPath() string  { return filepath.Join(j.dir, "coverage.txt") }

// wordsReportPath is where the sidecar says, per item, whether it reused or transcribed the words, and which passages it doubted.
func (j *job) wordsReportPath() string { return filepath.Join(j.dir, "words-report.txt") }
func (j *job) windowsPath() string     { return filepath.Join(j.dir, "windows.json") }

// label is the wire name of the stage (State.Pass): what the dialog shows without
// having to re-derive it from Stage's raw sidecar progress text.
func (st stage) label() string {
	switch st {
	case stageRecheckWindows:
		return "recheck_windows"
	case stageRecheckWhole:
		return "recheck_whole"
	case stageRealign:
		return "realign"
	default:
		return "first_pass"
	}
}

// passLabel is the wire name of the pass the run is in. A pipelined first stage is both models working on the chapter at once, so
// it has a name of its own rather than "first_pass".
func (j *job) passLabel() string {
	if j.stage == stageFirstPass && j.request.pipelined() {
		return "pipeline"
	}
	return j.stage.label()
}

func (j *job) initialState() State {
	started := j.startedAt
	state := State{RunID: j.runID, ChapterID: j.basis.ChapterID, Phase: PhaseRunning, Stage: "START", Message: "Starting the recording check…", StartedAt: &started, Background: j.request.Background}
	if j.request.Recheck.Model != "" {
		state.Pass, state.FirstPassModel, state.RecheckModel = j.passLabel(), j.request.Transcription.Model, j.request.Recheck.Model
	}
	return state
}

// watch follows a run's progress file until its sidecar process exits, then either advances the
// job to its next stage (the model cascade's second pass) and keeps watching, or
// finishes the run.
func (s *Service) watch(running *job) {
	defer close(running.done)
	ticker := time.NewTicker(s.pollInterval)
	defer ticker.Stop()
	for {
		s.readProgress(running)
		if !running.child.HasExited() {
			<-ticker.C
			continue
		}
		s.readProgress(running)
		if s.advance(running) {
			continue
		}
		s.finish(running)
		return
	}
}

// advance is called once the current stage's sidecar process has exited. Only a clean exit (code
// 0) can move the job into a next stage; a cancel or a failure ends it on this stage's own
// outcome, exactly as finish already reads it. A stage that transcribed is aligned here first. It
// returns whether a next stage was started.
func (s *Service) advance(running *job) bool {
	if code, _ := running.child.ExitCode(); code != 0 {
		return false
	}
	if transcription, transcribed := running.stageTranscription(); transcribed {
		if err := s.align(running, transcription, running.wordsReportPath()); err != nil {
			running.stageErr = err
			return false
		}
	}
	switch running.stage {
	case stageFirstPass:
		report, err := readReport(running.resultsPath(), running.basis.ChapterID)
		if err != nil {
			return false // finish re-reads the same results file and reports the same error
		}
		running.firstReport = report
		model := running.request.Recheck.Model
		running.recheck = planRecheckUnchecked(report, running.plan.items, model, readCheckedRanges(running.wordsDir(), running.plan.items, model))
		if !running.recheck.needed() {
			return false
		}
		if running.recheck.WholeChapter {
			return s.launchStage(running, stageRecheckWhole)
		}
		if err := writeWindowsFile(running.windowsPath(), running.recheck.Windows); err != nil {
			running.stageErr = err
			return false
		}
		return s.launchStage(running, stageRecheckWindows)
	case stageRecheckWindows:
		s.enterStage(running, stageRealign)
		if err := s.align(running, running.request.Transcription, ""); err != nil {
			running.stageErr = err
		}
		return false
	default: // stageRecheckWhole: this stage's own exit and results are final
		return false
	}
}

// stageTranscription is the transcription the current stage's sidecar ran, and whether it wrote a words report the host
// aligns: the first pass and the whole-chapter re-check do; the windowed re-check only splices words files.
func (j *job) stageTranscription() (Transcription, bool) {
	switch j.stage {
	case stageFirstPass:
		return j.request.Transcription, true
	case stageRecheckWhole:
		return j.request.Recheck, true
	default:
		return Transcription{}, false
	}
}

// launchStage starts the next stage's sidecar process, replacing running.child, and resets the
// reported state's own stage and percent: a new sidecar process starting its own progress from
// scratch is a new phase of the job, not a continuation of the one that just finished.
func (s *Service) launchStage(running *job, next stage) bool {
	_ = os.Remove(running.activityPath()) // the last stage's counts must not be read as this one's
	child, err := s.launch(running.request.launchContext(), s.config.Python, s.stageArgs(running, next)...)
	if err != nil {
		running.stageErr = fmt.Errorf("could not start the recording check's re-check pass: %w", err)
		return false
	}
	running.child = child
	s.enterStage(running, next)
	return true
}

// enterStage moves the job into its next stage and resets the reported state's own stage and percent.
func (s *Service) enterStage(running *job, next stage) {
	s.mu.Lock()
	if running.state.Activity != nil && running.stage == stageFirstPass {
		running.activityBase = *running.state.Activity
	}
	running.stage = next
	running.state.Stage, running.state.Percent = "", 0
	running.state.Pass = next.label()
	if next == stageRecheckWindows {
		running.state.RecheckWindows = len(running.recheck.Windows)
	}
	s.state = running.state
	state := s.state
	s.mu.Unlock()
	s.notify(state)
}

// readProgress applies the progress file's last line. Percent never moves
// backwards (a CANCELLED line reports 0), and a malformed line is ignored and
// logged, never read as 0.
func (s *Service) readProgress(running *job) {
	raw, err := os.ReadFile(running.progressPath)
	if err != nil {
		return
	}
	lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
	stage, percent, message, err := process.ParseProgress(lines[len(lines)-1])
	if err != nil {
		s.config.Reporter.Warn("progress_line_ignored", fmt.Sprintf("Recording coverage progress line ignored: %v", err))
		return
	}
	// The sidecar writes ASCII ("Transcribing item 2/3... 0:41 / 1:30"); the dialog's ellipsis is one character, as the host's own
	// messages are (alignment audit R3PR2-22).
	message = strings.ReplaceAll(message, "...", "…")
	activity, hasActivity := readActivityFile(running.activityPath())
	s.mu.Lock()
	if stage == "ERROR" {
		running.lastError = message
	}
	if running.state.Phase != PhaseRunning {
		s.mu.Unlock()
		return
	}
	changed := false
	if hasActivity {
		if next, ok := running.activityOf(activity); ok && (running.state.Activity == nil || !reflect.DeepEqual(*running.state.Activity, next)) {
			running.state.Activity, changed = &next, true
		}
	}
	changed = changed || running.state.Stage != stage || running.state.Percent < percent || (message != "" && running.state.Message != message && running.state.Message != "Cancelling…")
	running.state.Stage = stage
	if percent > running.state.Percent {
		running.state.Percent = percent
	}
	if message != "" && running.state.Message != "Cancelling…" {
		running.state.Message = message
	}
	if changed {
		s.state = running.state
	}
	state := running.state
	s.mu.Unlock()
	if changed {
		s.notify(state)
	}
}

// finish stores the words the run produced (on every outcome: the sidecar
// writes each words file atomically, so a file that exists is finished), writes
// the ledger record and, for a complete run, the stored result, and removes the
// run's folder.
func (s *Service) finish(running *job) {
	code, _ := running.child.ExitCode()
	stored, harvestErr := running.words.harvest(running.plan.items, running.wordsDir())
	if harvestErr != nil {
		s.config.Reporter.Warn("coverage_cache_write_failed", harvestErr.Error())
	}

	outcome, phase, message := evidence.LedgerFailed, PhaseFailed, ""
	var report Report
	switch {
	case running.stageErr != nil:
		message = running.stageErr.Error()
	case code == 0:
		parsed, err := readReport(running.resultsPath(), running.basis.ChapterID)
		if err == nil {
			err = s.inputsUnchanged(running)
		}
		if err != nil {
			message = err.Error()
		} else {
			report, outcome, phase = parsed, evidence.LedgerComplete, PhaseComplete
			message = finishedMessage(cmp.Or(running.basis.Heading, running.basis.Title), parsed.Summary)
		}
	case code == exitCancelled:
		outcome, phase, message = evidence.LedgerPartial, PhaseCancelled, "Cancelled. The items already transcribed are kept for the next check."
	default:
		s.mu.Lock()
		message = running.lastError
		s.mu.Unlock()
		if message == "" {
			message = fmt.Sprintf("The recording check stopped with exit code %d.", code)
		}
	}

	retakes := false
	record, err := s.ledger.Write(s.record(running, outcome, report, stored))
	if err != nil {
		phase, message = PhaseFailed, err.Error()
	} else if outcome == evidence.LedgerComplete {
		result := s.storedResult(running, record.ID, report)
		gaps, _ := ClassifyGaps(result.Report)
		retakes = slices.ContainsFunc(gaps, func(g GapLine) bool { return g.AfterLastAudio })
		if err := s.results.write(result); err != nil {
			phase, message = PhaseFailed, err.Error()
		} else if err := s.summaries.write(summarize(result)); err != nil {
			// The check stands: the summary is held in memory and the next start of the app rebuilds it from the result.
			s.config.Reporter.Warn("coverage_summary_not_stored", err.Error())
		}
	}
	if err := os.RemoveAll(running.dir); err != nil {
		s.config.Reporter.Warn("coverage_run_cleanup_failed", fmt.Sprintf("Recording coverage run folder was not removed: %v", err))
	}
	if _, isCredits := creditsid.Kind(running.basis.ChapterID); isCredits {
		// Best-effort, like the run folder above: the synthetic manuscript is transient, rewritten fresh by the
		// next credits check either way.
		_ = os.Remove(running.manuscriptPath)
	}

	completed := s.now().UTC()
	s.mu.Lock()
	running.state.Phase, running.state.Message, running.state.RecordID, running.state.CompletedAt = phase, message, record.ID, &completed
	running.state.HasRetakes = retakes && phase == PhaseComplete
	if phase == PhaseComplete {
		running.state.Percent = 100
	}
	// A run that finished anyway, or that the narrator then cancelled, did not give way to anything.
	if phase == PhaseCancelled && running.forTake && !running.byNarrator {
		running.state.ForTake = true
		if running.request.Background {
			s.gaveWay[running.basis.ChapterID] = true
		}
	}
	delete(s.jobs, running.runID)
	s.state = running.state
	state := running.state
	s.mu.Unlock()
	s.notify(state)
}

// inputsUnchanged checks that the manuscript chapter and the project inputs
// the sidecar read are still the ones the run was planned (and will be
// recorded) against. The sidecar reads them itself a moment after the host
// does, so an edit in between would store a report under a basis it was not
// measured against: that run is failed instead, never recorded as complete.
func (s *Service) inputsUnchanged(running *job) error {
	basis, err := s.chapter(running.basis.ChapterID)
	if err != nil || basis != running.basis {
		if _, isCredits := creditsid.Kind(running.basis.ChapterID); isCredits {
			return fmt.Errorf("the credits text changed during the recording check; check again")
		}
		return fmt.Errorf("the manuscript changed during the recording check; check again")
	}
	if readProjectInputs(s.config.Project) != running.inputs {
		return fmt.Errorf("the word equivalences or vocabulary hints changed during the recording check; check again")
	}
	return nil
}

// finishedNameShown is how much of a chapter's name the finished message takes.
const finishedNameShown = 40

// finishedMessage is what a completed run says, in its state and as the app's "finished" message, which shows wherever the
// narrator is: so it names the chapter and says the check is done (#4090). A chapter with no heading is not named.
func finishedMessage(title string, summary Summary) string {
	figures := fmt.Sprintf("%s of %s.", grouped(summary.PresentTokens), words(summary.BodyTokens))
	title = strings.TrimSuffix(strings.Join(strings.Fields(title), " "), ":")
	// Cut so that the figures always show after it in the message (as `finishedToast` cuts it).
	if runes := []rune(title); len(runes) > finishedNameShown {
		title = strings.TrimRight(string(runes[:finishedNameShown-1]), " ") + "…"
	}
	if title == "" {
		return "Text present: " + figures
	}
	// A dot between, not a colon: a heading may hold one, or end in its own full stop.
	return fmt.Sprintf("Checked %s · text present %s", title, figures)
}

// record is the run's ledger record: scope, the fingerprint the saved
// project had when the run started, the parameter hash with model and language
// left out (Q13), and counts only.
func (s *Service) record(running *job, outcome evidence.LedgerOutcome, report Report, stored int) evidence.LedgerRecord {
	counts := map[string]int{
		"itemsListed":      len(running.plan.items),
		"itemsSeeded":      running.seeded,
		"wordsStored":      stored,
		"overlappingItems": running.plan.overlapping,
		"mutedUnlisted":    running.plan.mutedLeft,
	}
	if outcome == evidence.LedgerComplete {
		summary := report.Summary
		counts["bodyTokens"] = summary.BodyTokens
		counts["presentTokens"] = summary.PresentTokens
		counts["missingTokens"] = summary.MissingTokens
		counts["extraTokens"] = summary.ExtraTokens
		counts["longestMissingRun"] = summary.LongestMissingRun
		counts["itemsAnalyzed"] = summary.Items.Analyzed
		counts["itemsMuted"] = summary.Items.Muted
		counts["itemsTranscribed"] = summary.Items.Transcribed
		counts["itemsReused"] = summary.Items.Reused
		counts["regions"] = len(report.Regions)
	}
	return evidence.LedgerRecord{
		AnalyzerID:      AnalyzerID,
		AnalyzerVersion: AnalyzerVersion,
		ParamHash:       paramHash(running.request.Alignment, running.inputs),
		Scope: evidence.LedgerScope{
			DocumentID: running.basis.DocumentID, ChapterID: running.basis.ChapterID,
			TrackGUID: running.plan.trackGUID, ItemGUIDs: running.plan.itemGUIDs(),
		},
		Fingerprint: running.plan.fingerprint,
		ProjectFile: running.projectFile,
		StartedAt:   running.startedAt,
		CompletedAt: s.now().UTC(),
		Outcome:     outcome,
		Counts:      counts,
	}
}

func (s *Service) storedResult(running *job, recordID string, report Report) StoredResult {
	return StoredResult{
		RecordID:         recordID,
		DocumentID:       running.basis.DocumentID,
		ChapterID:        running.basis.ChapterID,
		ManuscriptHash:   running.basis.Hash,
		Model:            running.request.Transcription.Model,
		Language:         running.request.Transcription.Language,
		HotwordsHash:     running.inputs.HotwordsHash,
		EquivalencesHash: running.inputs.EquivalencesHash,
		Alignment:        running.request.Alignment,
		Report:           report,
		Recheck:          recheckSummary(running, report),
	}
}

// recheckSummary is the model cascade's own label for storage (MC5): nil when no re-check was asked for or
// needed (the pipelined first pass's own re-checks count with the second stage's) ("no second pass when nothing is missing"), otherwise the re-check model, whether it ran windows or the
// whole chapter, and how many windows or how many seconds of audio it covered. The whole-chapter case reads its
// seconds from the final, realigned report - the sidecar's own count of what it played - rather than re-deriving it
// from the plan, which only ever measured the first pass's own items.
func recheckSummary(running *job, report Report) *Recheck {
	early := running.firstReport.rechecked()
	if !running.recheck.needed() && early.Windows == 0 {
		return nil
	}
	seconds := totalLength(running.recheck.Windows) + early.Seconds
	whole := running.recheck.WholeChapter || early.Whole
	if whole {
		seconds = report.Summary.Items.PlayedSeconds
	}
	return &Recheck{
		Model: running.request.Recheck.Model, WholeChapter: whole,
		Windows: len(running.recheck.Windows) + early.Windows, Seconds: seconds,
	}
}

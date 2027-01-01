package main

import (
	"fmt"
	"log"
	"sync"
	"time"

	"desktop/internal/coverage"
	"desktop/internal/evidence"
	"desktop/internal/settings"
	"desktop/internal/whisper"
)

// The recording coverage bindings (docs/utilities/recording-coverage.md). A check runs only when the narrator
// asks (Q14): nothing here starts one on its own, and the chapter payload's recordedFraction only reads stored
// results. A running check reports every state change as the "coverage:state" live event and ends with one job:ended
// event.

// coverageStateEvent is the live event every state change of a check is sent as.
const coverageStateEvent = "coverage:state"

// coverageSettings are the narrator's four recording check settings (Q3) from the layered store. Every check and every
// read takes its alignment from here, so a start and a read cannot disagree; a changed alignment makes older results
// stale (Q13 B), a changed threshold only changes how a result is judged.
func coverageSettings(store *settings.Store) coverage.Settings {
	store = store.Snapshot()
	return coverage.ResolveSettings(func(key string) string {
		value, _ := store.Effective(coverage.SettingsTool, key, "")
		return value
	})
}

// coverageIdle is the state reported when no project (so no coverage service) is open.
var coverageIdle = coverage.State{Phase: coverage.PhaseIdle, Message: "Open a project, save it in REAPER, then check a chapter's recording."}

// CoverageStart starts a recording check of one chapter. What it runs is decided by resolveCoverageChoices: the
// RecordingCoverage and Transcript Compare settings, over which the run's options win. With no options and the model
// cascade off (Q7 A, the default, MC1) it is one pass with the narrator's Transcript Compare model; with the cascade on, the
// two cascade models (MC2). options["model"] names an approved Whisper model (CoverageEngines lists them) to run alone
// options["recheck"] ("true" or "false") turns the second pass on or off whatever the cascade setting says,
// with options["recheckModel"] and options["recheckBelow"] naming its larger model and the word probability under which
// a passage is re-checked even when its text is all there; options["workers"], ["chunkSeconds"] and
// ["overlapSeconds"] say how a long item is cut up and how many processes transcribe the pieces. options["skipRecheck"] ==
// "true" starts the first pass alone - the narrator's "Check with tiny only" choice (MC4) when the re-check model is not
// installed. An unknown model id or an option that is not valid is an error and nothing starts. It answers
// {status: "started", state}; {status: "refused", reason, message} when the chapter cannot be measured as the saved
// project stands (nothing was run or written); {status: "asset_required", ...} when the first-pass model is not
// installed yet (the first-use gate TranscriptStart has); or {status: "recheck_asset_required", ...} when a second pass
// is wanted and its model is not installed (MC4). Anything else (a file that could not be written, a
// sidecar that did not start) is a rejected promise.
func (h *Host) CoverageStart(chapterID string, options map[string]string) (string, error) {
	return encodeBinding(h.coverageStart(chapterID, options))
}

func (h *Host) coverageStart(chapterID string, options map[string]string) (any, error) {
	svc := h.services()
	if svc.coverage == nil {
		return nil, fmt.Errorf("open a project before checking a recording")
	}
	models := h.registry().whisper
	if models == nil {
		return nil, h.registry().catalogUnavailable("transcription model")
	}
	choices, err := resolveCoverageChoices(svc.settings, options)
	if err != nil {
		return nil, err
	}
	model, knownModel := models.Model(choices.FirstPass)
	if !knownModel {
		return nil, fmt.Errorf("the selected transcription model is not in the approved catalog")
	}
	modelDir, err := models.Dir(choices.FirstPass)
	if err != nil {
		return modelAssetRequired(model, models.State(model), models.InstallDir(model.ID)), nil
	}
	request := coverage.Request{
		ChapterID:     chapterID,
		Transcription: coverage.Transcription{Model: choices.FirstPass, ModelDir: modelDir},
		Alignment:     coverageSettings(svc.settings).Alignment,
		Parallel:      choices.Parallel,
		Pipeline:      choices.Pipeline,
		Concurrent:    choices.Parallel.Chapters,
	}
	if choices.Recheck != "" {
		recheck, required, err := resolveCoverageRecheck(models, choices.Recheck)
		if err != nil {
			return nil, err
		}
		if required != nil {
			return required, nil
		}
		request.Recheck, request.UnsureBelow = recheck, choices.UnsureBelow
	}
	// A background check gives way to the narrator's own: it is cancelled, keeping the items it finished, and
	// this one starts once it has stopped.
	svc.coverage.CancelBackground()
	state, err := svc.coverage.Start(request)
	if reason, refused := coverage.ReasonOf(err); refused {
		return coverageRefusal(reason, err.Error()), nil
	}
	if err != nil {
		return nil, err
	}
	// The sidecar is already launched by the time Start returns its run id, so unlike the job kinds that build their
	// own context up front, this run cannot carry into coverage's own launch — recording coverage's stderr capture
	// waits on a context (or run) parameter threaded into internal/coverage.Service.Start itself.
	h.jobRuns.begin(h.runLog, state.RunID, jobKindCoverage, "chapter_id", chapterID)
	return map[string]any{"status": "started", "state": state}, nil
}

// resolveCoverageRecheck resolves the model cascade's re-check model (MC2) into a Transcription ready to run, or, when
// it is not installed, the recheck_asset_required answer (MC4) instead - the UI's "Download model" / "Check with
// tiny only" choice, kept apart from the first pass's own asset_required so the narrator is never blocked on it.
func resolveCoverageRecheck(models *whisper.Manager, modelID string) (transcription coverage.Transcription, required map[string]any, err error) {
	model, knownModel := models.Model(modelID)
	if !knownModel {
		return coverage.Transcription{}, nil, fmt.Errorf("the selected larger model is not in the approved catalog")
	}
	modelDir, err := models.Dir(modelID)
	if err != nil {
		return coverage.Transcription{}, recheckAssetRequired(model, models.State(model), models.InstallDir(model.ID)), nil
	}
	return coverage.Transcription{Model: modelID, ModelDir: modelDir}, nil, nil
}

// recheckAssetRequired is the answer to a cascade start whose re-check model (MC2) is not installed yet: the same
// shape as modelAssetRequired, under its own status so the UI can offer "Check with tiny only" (MC4) alongside the
// download, instead of blocking the whole check on it the way a missing first-pass model does.
func recheckAssetRequired(model whisper.Model, installState, installPath string) map[string]any {
	size := modelDownloadSize(model)
	return map[string]any{"status": "recheck_asset_required", "model": previewModel(model), "installState": installState, "downloadSize": size, "diskSize": size, "installPath": installPath}
}

// coverageRefusal is the answer to a start that was refused with a typed reason (coverage.RefusalReasons).
func coverageRefusal(reason coverage.Reason, message string) map[string]any {
	return map[string]any{"status": "refused", "reason": string(reason), "message": message}
}

// CoverageState is the current check, or the last one that ended.
func (h *Host) CoverageState() (string, error) {
	if service := h.services().coverage; service != nil {
		return encodeBinding(service.State(), nil)
	}
	return encodeBinding(coverageIdle, nil)
}

// CoverageCancel asks a running check to stop; the items it finished stay cached. With nothing running it does nothing.
func (h *Host) CoverageCancel() (string, error) {
	if service := h.services().coverage; service != nil {
		service.Cancel()
	}
	return encodeBinding(nil, nil)
}

// CoverageResult reads a chapter's newest complete check back and says whether it is current, stale or never, with
// reasons (coverage.ResultView). It never runs anything (Q14).
func (h *Host) CoverageResult(chapterID string) (string, error) {
	svc := h.services()
	service := svc.coverage
	if service == nil {
		return encodeBinding(coverage.ResultView{ChapterID: chapterID, State: evidence.StateNever, Reasons: []string{string(coverage.ReasonNoProject)}}, nil)
	}
	result, err := service.Result(chapterID, coverageSettings(svc.settings).Alignment)
	if err != nil {
		return "", err
	}
	return encodeBinding(result.View(chapterID, coverageSettings(svc.settings).Thresholds), nil)
}

// WorkspaceAlignment reads a chapter's stored word alignment joined
// with its current paragraphs and its items' current played ranges (coverage.AlignmentView). It never runs anything
// (Q14), exactly like CoverageResult, whose state, reasons and basis it shares. A stored report from before the
// sidecar wrote alignment lines answers needsAlignAgain: true (align-again re-aligns from cached words only).
func (h *Host) WorkspaceAlignment(chapterID string) (string, error) {
	svc := h.services()
	service := svc.coverage
	if service == nil {
		return encodeBinding(coverage.AlignmentView{ChapterID: chapterID, State: evidence.StateNever, Reasons: []string{string(coverage.ReasonNoProject)}}, nil)
	}
	view, err := service.Alignment(chapterID, coverageSettings(svc.settings).Alignment)
	if err != nil {
		return "", err
	}
	return encodeBinding(view, nil)
}

// coverageRecordedFractions is the manuscript service's recordedFraction provider: measured fractions of chapters
// with a current, complete check (D11). It is bound to one project's coverage service and settings in configureLocked.
func coverageRecordedFractions(service *coverage.Service, store *settings.Store) func() map[string]float64 {
	return func() map[string]float64 { return service.RecordedFractions(coverageSettings(store).Alignment) }
}

// emitCoverage is the coverage service's state callback: a check that just ended is reported once as a job end, then
// every state goes out as the live event.
func (h *Host) emitCoverage(state coverage.State) {
	if state.ForTake && !state.Background {
		h.backgroundChecks.mu.Lock()
		h.backgroundChecks.narratorWaits = true
		h.backgroundChecks.mu.Unlock()
	}
	if h.coverageHeard != nil {
		h.coverageHeard(state)
	}
	if event, ended := h.coverageRuns.observe(state); ended {
		// Listed before the end is sent, so a page that reads the findings on hearing it has them.
		if state.Phase == coverage.PhaseComplete {
			h.recordRetakes(state.ChapterID, state.HasRetakes)
		}
		h.publishJobEnded(event)
		h.kickRetention("check-ended")
		// The chapter's status on chaptersync:state changes with its check: the ledger record and
		// the stored result are written before this state is sent, so the status read now is the new one.
		h.chapterSyncEmits.Add(1)
		go func() {
			defer h.chapterSyncEmits.Done()
			h.emitChapterSyncState()
		}()
	}
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent(coverageStateEvent, state)
	}
}

// recordRetakes lists the chapter's retakes after the last audio as findings. A failure costs the listing, not the check,
// whose card still shows them.
func (h *Host) recordRetakes(chapterID string, heard bool) {
	review, err := h.gapReview()
	if err == nil {
		err = review.Record(chapterID, heard)
	}
	if err != nil {
		log.Printf("the retakes of a recording check were not listed: %v", err)
	}
}

// coverageWatch turns a check's states into one jobEnded per run: the first terminal state of a run id ends it. Runs of
// several chapters can overlap, so it remembers every run it has ended, not only the last.
type coverageWatch struct {
	mu sync.Mutex
	// +checklocks:mu
	ended map[string]bool
}

// coverageJobPhase maps a check's terminal phase to the job phase words endedJob knows.
func coverageJobPhase(phase coverage.Phase) (string, bool) {
	switch phase {
	case coverage.PhaseComplete:
		return "success", true
	case coverage.PhaseFailed:
		return "error", true
	case coverage.PhaseCancelled:
		return "cancelled", true
	}
	return "", false
}

func (w *coverageWatch) observe(state coverage.State) (jobEnded, bool) {
	phase, terminal := coverageJobPhase(state.Phase)
	if !terminal || state.RunID == "" {
		return jobEnded{}, false
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.ended[state.RunID] {
		return jobEnded{}, false
	}
	if w.ended == nil {
		w.ended = map[string]bool{}
	}
	w.ended[state.RunID] = true
	var started time.Time
	if state.StartedAt != nil {
		started = *state.StartedAt
	}
	return endedJob(state.RunID, jobKindCoverage, phase, state.Message, started)
}

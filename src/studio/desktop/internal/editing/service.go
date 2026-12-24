// This file runs the narrator-triggered scan. It resolves a chapter to its
// confirmed track and items, decodes only what the cache does not already
// answer (a cache lookup per item, then one pass over the misses writing the
// three ledger records), composes empty space over the result
// (empty_space.go), persists silence_cleanup findings, and reports real
// progress with a cancel button. Unlike the recording coverage
// service (src/studio/desktop/internal/coverage), there is no sidecar: every
// decode is this package's own Decode (decode.go), so the job is a plain Go
// goroutine over context cancellation rather than a supervised child
// process.

package editing

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"desktop/internal/dawport"
	"desktop/internal/evidence"
	"desktop/internal/findings"
	"desktop/internal/persist"
	"desktop/internal/proofing"
	"desktop/internal/tracks"
)

// AnalyzerVersion is the empty-space (silence) analyzer's version, stamped on
// its editing.silence ledger records and compared by CurrentItemRecord. The
// click and breath classes carry their own versions (ClickAnalyzerVersion,
// BreathAnalyzerVersion in validation.go), which the validated-detector gate
// reads.
const AnalyzerVersion = "editing-v1"

// Reason is a typed refusal this service can answer before it even starts a
// scan: the chapter cannot be resolved to exactly one confirmed track and
// its items, or a run is already busy. It mirrors
// src/studio/desktop/internal/coverage's own Reason/unknown/ReasonOf pattern.
type Reason string

const (
	ReasonUnmapped           Reason = "unmapped"
	ReasonMultipleTracks     Reason = "multiple_tracks"
	ReasonMappedTrackMissing Reason = "mapped_track_missing"
	ReasonNoProject          Reason = "no_project"
	ReasonNoProjectFile      Reason = "no_project_file"
	ReasonProjectUnreadable  Reason = "project_unreadable"
	ReasonBusy               Reason = "busy"
	// ReasonNoRender means the chapter's source choice is SourceRender
	// but no render is associated with it at all (proofing.RenderNone) - the
	// only render-choice case that refuses to start, mirroring "an unconfirmed
	// mapping refuses to start" for the item path (render_service.go's own
	// startRender doc comment explains why the other render states, missing,
	// stale and unsupported, are allowed to start instead).
	ReasonNoRender Reason = "no_render"
)

type refusalError struct {
	reason  Reason
	message string
}

func (e *refusalError) Error() string { return e.message }

func unknown(reason Reason, message string) error {
	return &refusalError{reason: reason, message: message}
}

func unknownf(reason Reason, format string, args ...any) error {
	return unknown(reason, fmt.Sprintf(format, args...))
}

// ReasonOf reports err's Reason, when it is one this package raised.
func ReasonOf(err error) (Reason, bool) {
	var refusal *refusalError
	if errors.As(err, &refusal) {
		return refusal.reason, true
	}
	return "", false
}

// Phase is where the service's one job is (mirrors coverage.Phase).
type Phase string

const (
	PhaseIdle      Phase = "idle"
	PhaseRunning   Phase = "running"
	PhaseComplete  Phase = "complete"
	PhaseCancelled Phase = "cancelled"
	PhaseFailed    Phase = "failed"
)

// State is the running job as the UI sees it (the EditingState binding
// returns it; the editing check panel reads it).
type State struct {
	RunID       string     `json:"runId,omitempty"`
	ChapterID   string     `json:"chapterId,omitempty"`
	Phase       Phase      `json:"phase"`
	Percent     float64    `json:"percent"`
	Message     string     `json:"message"`
	ItemsTotal  int        `json:"itemsTotal"`
	ItemsDone   int        `json:"itemsDone"`
	CacheHits   int        `json:"cacheHits"`
	Decoded     int        `json:"decoded"`
	Failed      int        `json:"failed"`
	StartedAt   *time.Time `json:"startedAt,omitempty"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

// Request is one editing check run.
type Request struct {
	DocumentID   string
	ChapterID    string
	ChapterTitle string
}

// Config is what the host gives the service when a project is attached.
// Unlike coverage.Config, there is no sidecar launcher: Policy and
// ScanOptions are read fresh at scan-end and per item respectively, so a
// setting change picked up between scans needs no other plumbing.
type Config struct {
	Project     string
	ProjectFile func() (string, error)
	Policy      func() Policy
	ScanOptions func() ScanOptions
	Reporter    *persist.Reporter
	// Ledger is the project's analysis ledger, shared with the project's other services (coverage.Config.Ledger); nil makes
	// a store of the service's own.
	Ledger *evidence.LedgerStore
	// Findings is the project's findings store, shared with the project's other services so the findings are decoded and held
	// once; nil makes a store of the service's own.
	Findings *findings.Store
	// ProjectReader reads the saved .rpp ProjectFile resolves (see readProject); nil falls back to tracks.Parse
	// directly.
	ProjectReader dawport.ProjectReader
	// Renders is proofing's chapter-to-render association store, reused as-is, never duplicated, for "which file is
	// the chapter's current render, and is it stale". A nil Renders (a Config literal that leaves it out, or a project
	// with no proofing service) makes a render-choice Start() refuse with ReasonNoRender rather than panicking.
	Renders *proofing.RenderStore
	// Choices is this package's own per-chapter source choice (choice.go): nil reads as the default, SourceItems
	// (sourceChoice, render_service.go) - "no choice made yet" is never an error or a panic.
	Choices *ChoiceStore
}

// Service runs one editing check at a time over one project.
type Service struct {
	config   Config
	ledger   *evidence.LedgerStore
	cache    *evidence.CacheStore
	mapping  *evidence.MappingStore
	findings *findings.Store
	changed  func(State)
	now      func() time.Time
	// identify is evidence.Identify; a test replaces it to count the reads.
	identify func(path, projectFolder string) (evidence.SourceIdentity, error)

	mu sync.Mutex
	// +checklocks:mu
	busy bool
	// +checklocks:mu
	state State
	// +checklocks:mu
	cancel context.CancelFunc
	// +checklocks:mu
	done chan struct{}
}

// New builds the service for one project. changed, when not nil, hears
// every state change.
func New(config Config, changed func(State)) *Service {
	ledger := config.Ledger
	if ledger == nil {
		ledger = evidence.NewLedgerStore(config.Project)
		ledger.Reporter = config.Reporter
	}
	cache := evidence.NewCacheStore(config.Project)
	cache.Reporter = config.Reporter
	mapping := evidence.NewMappingStore(config.Project)
	mapping.Reporter = config.Reporter
	store := config.Findings
	if store == nil {
		store = findings.NewStore(config.Project)
		store.SetPersist(config.Reporter)
	}
	return &Service{
		config: config, ledger: ledger, cache: cache, mapping: mapping, findings: store,
		changed: changed, now: func() time.Time { return time.Now().UTC() }, identify: evidence.Identify,
		state: State{Phase: PhaseIdle, Message: "Save the REAPER project, then check a chapter's editing."},
	}
}

// State returns the current job's state.
func (s *Service) State() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state
}

// Busy reports whether a run is in progress.
func (s *Service) Busy() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.busy
}

// Wait blocks until the run in progress, if any, has finished.
func (s *Service) Wait() {
	s.mu.Lock()
	done := s.done
	s.mu.Unlock()
	if done != nil {
		<-done
	}
}

// Cancel asks the running scan to stop after its current item. The items it
// already finished stay cached and ledgered; the run's own state becomes
// PhaseCancelled and the item it did not reach stay whatever they were
// before (never analyzed, or a previous, possibly stale, record).
func (s *Service) Cancel() {
	s.mu.Lock()
	cancel := s.cancel
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// Start resolves request's chapter to its confirmed track and items and, if
// that succeeds, starts scanning in the background. It refuses (an error
// ReasonOf can read) rather than starting anything when the chapter is
// unmapped, multiply mapped, or its mapped track is missing from the saved
// project; an unconfirmed mapping refuses to start and reports why.
func (s *Service) Start(ctx context.Context, request Request) (State, error) {
	s.mu.Lock()
	if s.busy {
		s.mu.Unlock()
		return State{}, unknown(ReasonBusy, "an editing check is already running")
	}
	s.busy = true
	s.mu.Unlock()

	choice, err := s.sourceChoice(request.DocumentID, request.ChapterID)
	if err != nil {
		s.mu.Lock()
		s.busy = false
		s.mu.Unlock()
		return State{}, err
	}

	if choice == SourceRender {
		status, projectFile, err := s.startRender(ctx, request)
		if err != nil {
			s.mu.Lock()
			s.busy = false
			s.mu.Unlock()
			return State{}, err
		}
		return s.startJob(request, 1, "Checking the rendered file...", func(runCtx context.Context) {
			s.runRender(runCtx, request, status, projectFile)
		}), nil
	}

	track, project, projectFile, err := s.resolveChapter(request)
	if err != nil {
		s.mu.Lock()
		s.busy = false
		s.mu.Unlock()
		return State{}, err
	}
	return s.startJob(request, len(track.Items), "Checking...", func(runCtx context.Context) {
		s.run(runCtx, request, track, project, projectFile)
	}), nil
}

// startJob is the goroutine-launching machinery Start shares between the
// item path (run, scan.go) and the render path (runRender,
// render_service.go): real-progress state, a cancellable context and the
// busy-flag bookkeeping every job needs, whatever it decodes. work does the
// actual scan; startJob only wraps it.
func (s *Service) startJob(request Request, itemsTotal int, message string, work func(context.Context)) State {
	runCtx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	started := s.now()
	state := State{
		RunID: fmt.Sprintf("%d", started.UnixNano()), ChapterID: request.ChapterID, Phase: PhaseRunning,
		ItemsTotal: itemsTotal, StartedAt: &started, Message: message,
	}
	s.mu.Lock()
	s.cancel, s.done, s.state = cancel, done, state
	s.mu.Unlock()
	s.notify(state)

	go func() {
		defer close(done)
		defer cancel()
		work(runCtx)
		s.mu.Lock()
		s.busy = false
		s.mu.Unlock()
	}()
	return state
}

// resolveChapter resolves request's chapter to its confirmed track and
// the saved project it lives in.
func (s *Service) resolveChapter(request Request) (tracks.Track, tracks.Project, evidence.LedgerProjectFile, error) {
	if s.config.Project == "" {
		return tracks.Track{}, tracks.Project{}, evidence.LedgerProjectFile{}, unknown(ReasonNoProject, "open a project before checking editing")
	}
	project, projectFile, err := s.savedProject()
	if err != nil {
		return tracks.Track{}, tracks.Project{}, evidence.LedgerProjectFile{}, err
	}
	trackGUID, err := s.confirmedTrackGUID(request.DocumentID, request.ChapterID)
	if err != nil {
		return tracks.Track{}, tracks.Project{}, evidence.LedgerProjectFile{}, err
	}
	for _, track := range project.Tracks {
		if track.GUID == trackGUID {
			return track, project, projectFile, nil
		}
	}
	return tracks.Track{}, tracks.Project{}, evidence.LedgerProjectFile{}, unknown(ReasonMappedTrackMissing, "the track this chapter is linked to is no longer in the saved project")
}

// confirmedTrackGUID applies one rule: exactly one confirmed track for the
// chapter, or the mapping is unknown to this analyzer (ReasonUnmapped for
// zero, ReasonMultipleTracks for more than one).
func (s *Service) confirmedTrackGUID(documentID, chapterID string) (string, error) {
	links, err := s.mapping.List(documentID)
	if err != nil {
		return "", err
	}
	match, count := "", 0
	for _, link := range links {
		if link.ChapterID == chapterID {
			match, count = link.TrackGUID, count+1
		}
	}
	switch count {
	case 0:
		return "", unknown(ReasonUnmapped, "link this chapter to the REAPER track it is edited on")
	case 1:
		return match, nil
	default:
		return "", unknown(ReasonMultipleTracks, "this chapter is linked to more than one REAPER track")
	}
}

func (s *Service) savedProject() (tracks.Project, evidence.LedgerProjectFile, error) {
	if s.config.ProjectFile == nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknown(ReasonNoProjectFile, "no REAPER project file is chosen for this project")
	}
	path, err := s.config.ProjectFile()
	if err != nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknownf(ReasonNoProjectFile, "choose the saved REAPER project file first (%v)", err)
	}
	project, err := s.readProject(path)
	if err != nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknownf(ReasonProjectUnreadable, "could not read the saved project: %v", err)
	}
	modTime, statErr := projectModTime(path)
	if statErr != nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknownf(ReasonProjectUnreadable, "could not read the saved project: %v", statErr)
	}
	return project, evidence.LedgerProjectFile{Path: path, ModTime: modTime}, nil
}

// readProject is the dawport.ProjectReader role over path (see Config.ProjectReader): nil falls back to
// tracks.Parse directly.
func (s *Service) readProject(path string) (tracks.Project, error) {
	if s.config.ProjectReader == nil {
		return tracks.Parse(path)
	}
	return s.config.ProjectReader.ReadProject(path)
}

func (s *Service) notify(state State) {
	if s.changed != nil {
		s.changed(state)
	}
}

func (s *Service) setState(mutate func(*State)) State {
	s.mu.Lock()
	mutate(&s.state)
	state := s.state
	s.mu.Unlock()
	s.notify(state)
	return state
}

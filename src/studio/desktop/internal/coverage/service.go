package coverage

import (
	"context"
	"desktop/internal/brand"
	"desktop/internal/creditsid"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"desktop/internal/dawport"
	"desktop/internal/evidence"
	"desktop/internal/persist"
	"desktop/internal/process"
	"desktop/internal/recordingcoverage"
	"desktop/internal/tracks"
)

// defaultPollInterval is how often a run's progress file and exit are checked.
const defaultPollInterval = 250 * time.Millisecond

// Config is what the host gives the service when a project is attached.
type Config struct {
	// Project is the project folder. Every path a run hands the sidecar is
	// built from it and from the saved project file (threat-model row 4e).
	Project string
	// Python and Backend start the Transcript Compare sidecar, as for
	// transcript.Service (Backend is the script, empty for a frozen sidecar).
	Python  string
	Backend string
	// ProjectFile resolves the saved .rpp the narrator chose for the project
	// (the audio engine panel's selection). It may be anywhere.
	ProjectFile func() (string, error)
	// LoadManuscript returns the canonical manuscript (manuscript.Service.Load).
	LoadManuscript func() (map[string]any, error)
	// LoadCredits returns a credits kind's ("opening" or "closing") rendered title and text - the same first-of-kind
	// template render the Home row and the teleprompter show - or an error when the
	// library has no template of that kind. nil refuses every credits check with ReasonCreditsNotSetUp.
	LoadCredits func(kind string) (title, text string, err error)
	// Reporter logs a stored file that cannot be read; may be nil.
	Reporter *persist.Reporter
	// Ledger is the project's analysis ledger, the one store every service of the project reads and writes, so each
	// record is decoded once for all of them (issue 3801). Nil makes a store of the service's own.
	Ledger *evidence.LedgerStore
	// ChapterAudio sets the rule for which tracks inside a chapter's folder are its audio (tracks.Project.WithAudioSkip): the host makes a
	// track marked as not a voice a non-chapter track (#3557). nil reads every track inside the folder, as a Config built before it did.
	ChapterAudio func(tracks.Project) tracks.Project
	// ProjectReader reads the saved .rpp ProjectFile resolves; nil falls back to tracks.Parse
	// directly, so a Config literal built before this field existed keeps reading exactly as it did before.
	ProjectReader dawport.ProjectReader
	// Align aligns the chapter to a run's words and writes its results file; nil is
	// recordingcoverage.Run. The sidecar only transcribes (docs/utilities/recording-coverage.md).
	Align func(recordingcoverage.Request) error
	// Machine reads this computer's processors and free memory each time a stage starts, for the plan of how many
	// transcriptions it runs at once (PlanWorkers); nil reads the processors and leaves the memory unknown.
	Machine func() Machine
	// TakeRunning says whether a take runs now: a check that starts under one is stopped at once, as one a take found
	// running is. nil means never.
	TakeRunning func() bool
}

// Child is a started sidecar: *process.Child satisfies it.
type Child interface {
	HasExited() bool
	ExitCode() (int, bool)
}

// Launcher starts the sidecar. Cancel is the sidecar's own .cancel file, never
// a kill, so it can leave its words files consistent.
type Launcher func(ctx context.Context, program string, args ...string) (Child, error)

// SupervisorLauncher launches through the host's process supervisor, which
// owns the Windows job object that kills the sidecar with the app.
func SupervisorLauncher(supervisor *process.Supervisor) Launcher {
	return func(ctx context.Context, program string, args ...string) (Child, error) {
		child, err := supervisor.Start(ctx, program, args...)
		if err != nil {
			return nil, err
		}
		return child, nil
	}
}

// Phase is where the service's one job is.
type Phase string

const (
	PhaseIdle      Phase = "idle"
	PhaseRunning   Phase = "running"
	PhaseComplete  Phase = "complete"
	PhaseCancelled Phase = "cancelled"
	PhaseFailed    Phase = "failed"
)

// State is the service's job as the UI sees it (the coverage bindings send it as the
// "coverage:state" event).
type State struct {
	RunID     string  `json:"runId,omitempty"`
	ChapterID string  `json:"chapterId,omitempty"`
	Phase     Phase   `json:"phase"`
	Percent   float64 `json:"percent"`
	Stage     string  `json:"stage,omitempty"`
	Message   string  `json:"message"`
	// RecordID is the ledger record the finished run wrote.
	RecordID    string     `json:"recordId,omitempty"`
	StartedAt   *time.Time `json:"startedAt,omitempty"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
	// Background is true for a run the host started on its own, not the
	// narrator: the UI labels it, and a narrator's own start pre-empts it.
	Background bool `json:"background"`
	// Pass, FirstPassModel, RecheckModel and RecheckWindows are the model cascade's own live progress:
	// set only for a run that asked for a re-check (Request.Recheck.Model non-empty), so the dialog can name which
	// pass is running and how many passages the plan found without waiting for the stored result. Pass is one of
	// "first_pass", "pipeline" (both models working at once), "recheck_windows", "recheck_whole" or "realign" (job.passLabel()).
	Pass           string `json:"pass,omitempty"`
	FirstPassModel string `json:"firstPassModel,omitempty"`
	RecheckModel   string `json:"recheckModel,omitempty"`
	RecheckWindows int    `json:"recheckWindows,omitempty"`
	// ForTake is set on a run that ended because a take started (#5062): the page waits and starts the chapter again.
	ForTake bool `json:"forTake,omitempty"`
	// Resume says the take is over, so the chapters that waited can be started again; it names no run.
	Resume bool `json:"resume,omitempty"`
	// Activity is what the check is doing now (activity.go): the transcriptions running at once, the chunks done, the passages the larger
	// model was asked to re-check. Nil until the sidecar has written its first count.
	Activity *Activity `json:"activity,omitempty"`
	// HasRetakes says a completed run heard text read again after the last audio (#5114): the host lists it. Not on the wire.
	HasRetakes bool `json:"-"`
}

// Request is one coverage run.
type Request struct {
	ChapterID     string
	Transcription Transcription
	Alignment     AlignmentParams
	// Background marks a run the host started on its own (NextBackground), not the narrator.
	Background bool
	// Recheck is the model cascade's second pass: when
	// its Model is set, a first pass with Transcription's model is followed, for every region the
	// first pass reports missing, by a re-check with Recheck's model, spliced into the same words
	// and re-aligned - or, when the windows would cover most of the chapter (MC3), one
	// whole-chapter pass with Recheck's model in its place. The zero value keeps today's
	// single-pass behaviour; the host resolves it from settings (MC1, MC2, off by default).
	Recheck Transcription
	// Parallel is how the first pass (and a whole-chapter re-check) cuts an item up and how many transcriptions run at
	// once (0: Automatic, planned for each stage's model by PlanWorkers). The zero value transcribes each item whole.
	Parallel Parallel
	// UnsureBelow, above 0, has the first pass report the passages whose words Whisper scored under it, so the
	// re-check can take them as well as what is missing. 0 reports none.
	UnsureBelow float64
	// Pipeline runs the first pass and the re-check of the passages it doubts in one sidecar process, the larger model starting on an
	// item as soon as the smaller one has finished it (docs/design/recording-check-pipeline.md). It needs Recheck and UnsureBelow; without
	// either, or false, the stages run one after the other as before, which is also the oracle the pipelined result is checked against.
	Pipeline bool
	// Concurrent is how many runs may be in progress when this one starts, itself included: the narrator's Check
	// recordings run of several chapters sets it above 1. 0 or 1 starts only when nothing else is running.
	Concurrent int
	// CPUs, above 0, is the most processors the sidecar plans its workers for (--cpus): a background check leaves the
	// rest to the Booth's live tracking. 0 plans for every processor.
	CPUs int
}

// WorkerPlan is how many transcriptions a check of request runs at once with its first-pass model now: what a start
// sends the sidecar.
func (s *Service) WorkerPlan(request Request) WorkerPlan {
	return PlanRequest(s.machine(), request)
}

func (s *Service) machine() Machine {
	if s.config.Machine != nil {
		return s.config.Machine()
	}
	return Machine{CPUs: runtime.NumCPU()}
}

// workerPlan plans one stage of request under model.
func (s *Service) workerPlan(request Request, model string, firstPass bool) WorkerPlan {
	return planStage(s.machine(), request, model, firstPass)
}

// PlanRequest is how many transcriptions the first pass of request runs at once on machine: the plan the Settings page
// and the Check recordings dialog show, and the one a start sends.
func PlanRequest(machine Machine, request Request) WorkerPlan {
	return planStage(machine, request, request.Transcription.Model, true)
}

// planStage plans one stage under model on machine, or on the background check's share of it (request.CPUs), shared
// with the other chapters checked at once. A pipelined first pass keeps room for the larger model working beside it.
func planStage(machine Machine, request Request, model string, firstPass bool) WorkerPlan {
	if request.CPUs > 0 {
		machine.CPUs = min(request.CPUs, max(1, machine.CPUs))
	}
	recheck := ""
	if firstPass && request.pipelined() {
		recheck = request.Recheck.Model
	}
	return PlanWorkers(SharePlan(machine, request.Concurrent), model, recheck, request.Parallel.Workers)
}

// launchContext is the context every stage of the run starts its sidecar with: a background run's sidecar runs below
// normal priority, so the narrator's own work and the Booth's live tracking come first.
func (r Request) launchContext() context.Context {
	if r.Background {
		return process.WithLowPriority(context.Background())
	}
	return context.Background()
}

// pipelined reports whether the first pass is the one-process cascade: a re-check model, a score line to find the doubtful passages
// by, and the narrator's (or the default) permission.
func (r Request) pipelined() bool {
	return r.Pipeline && r.Recheck.Model != "" && r.UnsureBelow > 0
}

// Service runs coverage analyses and reads results back. It runs one at a time unless a Start asks for more
// (Request.Concurrent): the narrator's Check recordings run may overlap several chapters, each with its own
// sidecar, folder and state.
type Service struct {
	config       Config
	launch       Launcher
	changed      func(State)
	now          func() time.Time
	pollInterval time.Duration

	ledger  *evidence.LedgerStore
	cache   *evidence.CacheStore
	mapping *evidence.MappingStore
	results resultStore
	// summaries holds the part of each stored result a read of every chapter needs (ResultSummary).
	summaries *summaryStore
	// identities remembers each take file's identity, so a lookup that asks again (the Booth's Start from here, on every press) stats the
	// takes and does not open and read each one (#3221).
	identities *evidence.IdentityCache
	// sweepListed, set by a test only, runs between SweepOrphanResults' listing of the stored files and its listing of the ledger.
	sweepListed func()

	mu sync.Mutex
	// jobs are the runs in progress by run id. A job's own state is read and written with mu held.
	// +checklocks:mu
	jobs map[string]*job
	// watchers counts the watch goroutines, which outlive their job's entry in jobs: finish removes the job, then reports its end.
	watchers sync.WaitGroup
	// preparing are the chapters whose run is being prepared, between the limit check and the sidecar launching.
	// +checklocks:mu
	preparing map[string]bool
	// gaveWay is the chapters whose last background run stopped for a take and has not been started again.
	// +checklocks:mu
	gaveWay map[string]bool
	// lastRun is the number of the newest run id (newRunID).
	// +checklocks:mu
	lastRun int64
	// state is the state last sent, what State answers.
	// +checklocks:mu
	state State
}

// New builds the service for one project. changed, when not nil, hears every
// state change.
func New(config Config, launch Launcher, changed func(State)) *Service {
	ledger := config.Ledger
	if ledger == nil {
		ledger = evidence.NewLedgerStore(config.Project)
		ledger.Reporter = config.Reporter
	}
	cache := evidence.NewCacheStore(config.Project)
	cache.Reporter = config.Reporter
	mapping := evidence.NewMappingStore(config.Project)
	mapping.Reporter = config.Reporter
	if config.Align == nil {
		config.Align = recordingcoverage.Run
	}
	return &Service{
		config: config, launch: launch, changed: changed, now: time.Now, pollInterval: defaultPollInterval,
		ledger: ledger, cache: cache, mapping: mapping, identities: &evidence.IdentityCache{},
		results:   resultStore{dir: resultsDir(config.Project), reporter: config.Reporter, cache: newResultCache()},
		summaries: &summaryStore{dir: summariesDir(config.Project), reporter: config.Reporter},
		state:     State{Phase: PhaseIdle, Message: "Save the REAPER project, then check a chapter's recording."},
		jobs:      map[string]*job{}, preparing: map[string]bool{}, gaveWay: map[string]bool{},
	}
}

// State returns the state last sent: the newest change of any run.
func (s *Service) State() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state
}

// States returns the state of every run in progress, oldest first.
func (s *Service) States() []State {
	s.mu.Lock()
	defer s.mu.Unlock()
	states := make([]State, 0, len(s.jobs))
	for _, running := range s.jobs {
		states = append(states, running.state)
	}
	sort.Slice(states, func(i, j int) bool { return states[i].RunID < states[j].RunID })
	return states
}

// Busy reports whether a run is being prepared or is running, so the host
// does not switch projects under it.
func (s *Service) Busy() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.jobs)+len(s.preparing) > 0
}

// Wait blocks until the runs in progress, if any, have finished, written their
// ledger records and reported their end to the state callback.
func (s *Service) Wait() { s.watchers.Wait() }

// Start prepares a run from the saved project and starts the sidecar. It
// returns an UnknownError, having run and written nothing, when the chapter
// cannot be measured as the saved project stands (unmapped, a missing source,
// ...), and a plain error when something could not be written or launched.
// A run starts only while fewer than request.Concurrent (at least 1) are in
// progress, and never while the same chapter is already being checked.
func (s *Service) Start(request Request) (State, error) {
	s.mu.Lock()
	if s.checkingLocked(request.ChapterID) {
		s.mu.Unlock()
		return State{}, unknown(ReasonBusy, "this chapter is already being checked")
	}
	if limit := max(1, request.Concurrent); len(s.jobs)+len(s.preparing) >= limit {
		s.mu.Unlock()
		if limit == 1 {
			return State{}, unknown(ReasonBusy, "a recording check is already running")
		}
		return State{}, unknown(ReasonBusy, fmt.Sprintf("%d recording checks are already running", limit))
	}
	s.preparing[request.ChapterID] = true
	// This attempt uses up a give-way, also when it cannot start, so a failing chapter is not tried at every look.
	delete(s.gaveWay, request.ChapterID)
	s.mu.Unlock()

	running, err := s.prepareAndLaunch(request)
	s.mu.Lock()
	delete(s.preparing, request.ChapterID)
	if err != nil {
		s.mu.Unlock()
		return State{}, err
	}
	running.state = running.initialState()
	s.jobs[running.runID] = running
	s.state = running.state
	state := s.state
	s.mu.Unlock()
	s.notify(state)
	s.watchers.Add(1)
	go func() {
		defer s.watchers.Done()
		s.watch(running)
	}()
	// A take that began while the run was being prepared found nothing to stop.
	if s.config.TakeRunning != nil && s.config.TakeRunning() {
		s.StopForTake()
	}
	return state, nil
}

// checkingLocked reports whether a run of chapterID is being prepared or is in progress.
// +checklocks:s.mu
func (s *Service) checkingLocked(chapterID string) bool {
	if s.preparing[chapterID] {
		return true
	}
	for _, running := range s.jobs {
		if running.basis.ChapterID == chapterID {
			return true
		}
	}
	return false
}

// Cancel asks every running sidecar to stop through its .cancel file. The items
// each finished stay cached and the run records a partial outcome.
func (s *Service) Cancel() {
	s.mu.Lock()
	for _, running := range s.jobs {
		running.byNarrator = true
	}
	clear(s.gaveWay)
	s.mu.Unlock()
	s.cancelWhere(func(*job) bool { return true })
}

// CancelBackground cancels the runs the host started on its own (a background check gives way to the narrator's) and waits until they have ended; the narrator's own runs are left alone.
func (s *Service) CancelBackground() {
	cancelled := s.cancelWhere(func(running *job) bool { return running.request.Background })
	for _, running := range cancelled {
		<-running.done
	}
}

// StopForTake asks every running check to stop because a take is starting (#5062), and does not wait for any of them:
// what each transcribed stays cached. A run already asked to stop is left as it was, so one the narrator cancelled stays
// cancelled.
func (s *Service) StopForTake() {
	s.cancelWhere(func(running *job) bool {
		if running.asked {
			return false
		}
		running.forTake = true
		return true
	})
}

// GaveWay reports whether the chapter's last background run stopped for a take, so it may be started again although
// nothing changed since.
func (s *Service) GaveWay(chapterID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.gaveWay[chapterID]
}

// cancelWhere cancels the running jobs that match, and returns them.
func (s *Service) cancelWhere(match func(*job) bool) []*job {
	s.mu.Lock()
	var cancelled []*job
	var states []State
	for _, running := range s.jobs {
		if running.state.Phase != PhaseRunning || !match(running) {
			continue
		}
		running.state.Message = "Cancelling…"
		running.asked = true
		s.state = running.state
		cancelled = append(cancelled, running)
		states = append(states, running.state)
	}
	s.mu.Unlock()
	for i, running := range cancelled {
		// The error is dropped on purpose: it fails only when the run has just
		// finished and removed its folder, and then there is nothing to cancel.
		_ = os.WriteFile(running.progressPath+".cancel", []byte("cancel"), 0o600)
		s.notify(states[i])
	}
	return cancelled
}

func (s *Service) notify(state State) {
	if s.changed != nil {
		s.changed(state)
	}
}

// savedProject resolves, checks and parses the saved .rpp: the only basis a
// coverage run or result has (Q6). The file is read wherever it is: in the project
// folder at any depth, or in a separate DAW folder, as the link allows.
func (s *Service) savedProject() (tracks.Project, evidence.LedgerProjectFile, error) {
	if s.config.ProjectFile == nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknown(ReasonNoProjectFile, "no REAPER project file is chosen for this project")
	}
	path, err := s.config.ProjectFile()
	if err != nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknownf(ReasonNoProjectFile, "choose the saved REAPER project file in the audio engine panel first (%v)", err)
	}
	if !strings.EqualFold(filepath.Ext(path), ".rpp") {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknown(ReasonNoProjectFile, "the chosen file is not a REAPER project file (.rpp)")
	}
	info, err := os.Stat(path)
	if err != nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknownf(ReasonProjectUnreadable, "could not read %s: %v", filepath.Base(path), err)
	}
	project, err := s.readProject(path)
	if err != nil {
		return tracks.Project{}, evidence.LedgerProjectFile{}, unknownf(ReasonProjectUnreadable, "could not read %s: %v", filepath.Base(path), err)
	}
	return project, projectFileFact(path, info.ModTime()), nil
}

// readProject is the dawport.ProjectReader role over path: nil falls back to tracks.Parse
// directly.
func (s *Service) readProject(path string) (tracks.Project, error) {
	if s.config.ProjectReader == nil {
		return tracks.Parse(path)
	}
	return s.config.ProjectReader.ReadProject(path)
}

func (s *Service) chapter(chapterID string) (ChapterBasis, error) {
	basis, _, err := s.basisAndText(s.config.LoadManuscript, chapterID)
	return basis, err
}

// basisAndText resolves chapterID's basis, and, for a credits row, the rendered text a run measures against (Phase
// 3): manuscriptPath (used only by a caller launching the sidecar) stays the real manuscript for a manuscript
// chapter, and text is empty - the sidecar already reads that file itself. A credits id (CreditsKind) never reaches
// the manuscript's chapters at all: credits are not manuscript chapters and must never be looked up as one. load is the
// manuscript the caller's read holds, or the store's own (Config.LoadManuscript).
func (s *Service) basisAndText(load func() (map[string]any, error), chapterID string) (basis ChapterBasis, text string, err error) {
	if load == nil {
		return ChapterBasis{}, "", unknown(ReasonNoManuscript, "import a manuscript before checking a recording")
	}
	data, loadErr := load()
	if loadErr != nil {
		return ChapterBasis{}, "", unknown(ReasonNoManuscript, loadErr.Error())
	}
	if kind, ok := creditsid.Kind(chapterID); ok {
		documentID, _ := data["documentId"].(string)
		if documentID == "" {
			return ChapterBasis{}, "", unknown(ReasonNoManuscript, "import a manuscript before checking a recording")
		}
		if s.config.LoadCredits == nil {
			return ChapterBasis{}, "", unknown(ReasonCreditsNotSetUp, "credits recording checks are not available")
		}
		title, renderedText, loadErr := s.config.LoadCredits(kind)
		if loadErr != nil {
			return ChapterBasis{}, "", unknown(ReasonCreditsNotSetUp, loadErr.Error())
		}
		return creditsBasis(documentID, kind, title, renderedText), renderedText, nil
	}
	basis, err = chapterBasis(data, chapterID)
	return basis, "", err
}

// manuscriptPath is the real project's canonical manuscript file: the sidecar's own --manuscript argument for a
// manuscript chapter's check, and the depth writeCreditsManuscript's stand-in file matches for a credits one.
func (s *Service) manuscriptPath() string {
	return filepath.Join(s.config.Project, brand.ProjectFolder, "manuscript", "manuscript.json")
}

// newRunID is the start time in nanoseconds, moved on by one when a run already has it: Windows' clock can give two
// starts the same reading, and the id names the run's folder and its place in jobs (issue 5227).
func (s *Service) newRunID(started time.Time) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastRun = max(started.UnixNano(), s.lastRun+1)
	return strconv.FormatInt(s.lastRun, 10)
}

func (s *Service) prepareAndLaunch(request Request) (*job, error) {
	if s.config.Project == "" {
		return nil, unknown(ReasonNoProject, "open a project before checking a recording")
	}
	if err := request.Alignment.validate(); err != nil {
		return nil, err
	}
	if request.Transcription.Model == "" {
		return nil, unknown(ReasonInvalidParams, "a transcription model is needed to check a recording")
	}
	if s.config.Python == "" {
		return nil, unknown(ReasonSidecarMissing, "configure the Transcript Compare executable before checking a recording")
	}
	basis, text, err := s.basisAndText(s.config.LoadManuscript, request.ChapterID)
	if err != nil {
		return nil, err
	}
	project, projectFile, err := s.savedProject()
	if err != nil {
		return nil, err
	}
	trackGUID, err := confirmedTrack(s.mapping, basis.DocumentID, basis.ChapterID)
	if err != nil {
		return nil, err
	}
	if s.config.ChapterAudio != nil {
		project = s.config.ChapterAudio(project)
	}
	// Refresh always reads, and what it reads is what the next lookup is answered with; once per run, so the fingerprint, the cache keys and
	// the manifest agree on one identity.
	planned, err := buildPlan(project, trackGUID, evidence.OncePerPass(s.config.Project, s.identities.Refresh))
	if err != nil {
		return nil, err
	}
	manuscriptPath := s.manuscriptPath()
	if _, isCredits := creditsid.Kind(basis.ChapterID); isCredits {
		manuscriptPath = creditsManuscriptPath(s.config.Project, basis.ChapterID)
		if err := writeCreditsManuscript(manuscriptPath, basis, text); err != nil {
			return nil, fmt.Errorf("could not prepare the credits recording check: %w", err)
		}
	}
	inputs := readProjectInputs(s.config.Project)
	started := s.now().UTC()
	running := &job{
		runID: s.newRunID(started), request: request, basis: basis, plan: planned,
		projectFile: projectFile, inputs: inputs, startedAt: started, done: make(chan struct{}),
		manuscriptPath: manuscriptPath,
		words:          wordsCache{store: s.cache, paramHash: wordsParamHash(request.Transcription, request.Recheck.Model, inputs)},
	}
	running.dir = filepath.Join(runsDir(s.config.Project), running.runID)
	running.progressPath = filepath.Join(running.dir, "progress.txt")
	if err := running.writeInputs(); err != nil {
		_ = os.RemoveAll(running.dir)
		return nil, err
	}
	child, err := s.launch(request.launchContext(), s.config.Python, s.sidecarArgs(running, request.Transcription)...)
	if err != nil {
		_ = os.RemoveAll(running.dir)
		return nil, fmt.Errorf("could not start the recording check: %w", err)
	}
	running.child = child
	return running, nil
}

// sidecarArgs builds one stage's --coverage arguments over the run's manifest and chapter, with
// the given transcription: the first pass's own model, the whole-chapter fallback's re-check model,
// or, for the align-only re-run after a windowed re-check, the first
// pass's model again (the words files still carry it, src/studio/sidecars/transcript-compare/core/coverage_mode.py's compatibility field). Every path
// is under the run's folder or is the project's own manuscript; the audio paths are in the
// manifest and come from the saved project (threat-model row 4e).
func (s *Service) sidecarArgs(running *job, transcription Transcription) []string {
	args := []string{
		"--coverage",
		"--manifest", running.manifestPath(),
		"--manuscript", running.manuscriptPath,
		"--chapter-id", running.basis.ChapterID,
		"--words-dir", running.wordsDir(),
		"--out", running.wordsReportPath(),
		"--progress", running.progressPath,
		"--model", transcription.Model,
	}
	if transcription.ModelDir != "" {
		args = append(args, "--model-dir", transcription.ModelDir)
	}
	if transcription.Language != "" {
		args = append(args, "--language", transcription.Language)
	}
	plan := s.workerPlan(running.request, transcription.Model, running.stage == stageFirstPass)
	args = append(args, running.request.Parallel.args(plan.Workers)...)
	if running.request.CPUs > 0 {
		args = append(args, "--cpus", strconv.Itoa(running.request.CPUs))
	}
	// A stage under the first pass's model keeps what the larger model has already checked: its whole-chapter words serve as they
	// are, and the passages it re-checked are not reported unsure again (the pipelined first pass names it with --recheck-model).
	if larger := running.checkedBy(transcription); larger != "" {
		args = append(args, "--checked-by", larger)
	}
	if running.stage == stageFirstPass && running.request.UnsureBelow > 0 {
		args = append(args, "--unsure-below", strconv.FormatFloat(running.request.UnsureBelow, 'f', -1, 64))
		if running.request.pipelined() {
			args = append(args, "--recheck-model", running.request.Recheck.Model)
			if running.request.Recheck.ModelDir != "" {
				args = append(args, "--recheck-model-dir", running.request.Recheck.ModelDir)
			}
		}
	}
	if s.config.Backend != "" {
		args = append([]string{s.config.Backend}, args...)
	}
	return args
}

// recheckArgs builds the windows-only --recheck stage's arguments:
// unlike sidecarArgs, no manifest, chapter or --out - coverage_mode.run_recheck touches none of
// them - but --manuscript is required by the sidecar's argument parser regardless of mode.
func (s *Service) recheckArgs(running *job) []string {
	transcription := running.request.Recheck
	args := []string{
		"--coverage",
		"--recheck", running.windowsPath(),
		"--manuscript", running.manuscriptPath,
		"--words-dir", running.wordsDir(),
		"--progress", running.progressPath,
		"--model", transcription.Model,
	}
	if transcription.ModelDir != "" {
		args = append(args, "--model-dir", transcription.ModelDir)
	}
	if transcription.Language != "" {
		args = append(args, "--language", transcription.Language)
	}
	if running.request.CPUs > 0 {
		args = append(args, "--cpus", strconv.Itoa(running.request.CPUs))
	}
	if s.config.Backend != "" {
		args = append([]string{s.config.Backend}, args...)
	}
	return args
}

// checkedBy is the larger model whose words a stage under transcription's model keeps, or "": the re-check model, unless this
// stage runs it, and not for the pipelined first pass, which runs both models itself.
func (j *job) checkedBy(transcription Transcription) string {
	larger := j.request.Recheck.Model
	if larger == "" || transcription.Model == larger || (j.stage == stageFirstPass && j.request.pipelined()) {
		return ""
	}
	return larger
}

// stageArgs builds the sidecar arguments for a stage advance is moving the job into: stageRealign has none, the host aligns it.
func (s *Service) stageArgs(running *job, next stage) []string {
	if next == stageRecheckWhole {
		return s.sidecarArgs(running, running.request.Recheck)
	}
	return s.recheckArgs(running) // stageRecheckWindows
}

// align writes the run's results file from its words: after a stage that transcribed (wordsReport is the sidecar's words
// report), or, with wordsReport empty, as an align-only pass over words every playing item already has.
func (s *Service) align(running *job, transcription Transcription, wordsReport string) error {
	var language *string
	if transcription.Language != "" {
		language = &transcription.Language
	}
	return s.config.Align(recordingcoverage.Request{
		ManifestPath: running.manifestPath(), WordsDir: running.wordsDir(), ManuscriptPath: running.manuscriptPath,
		ChapterID: running.basis.ChapterID, Out: running.resultsPath(), WordsReport: wordsReport,
		Model: transcription.Model, CheckedBy: running.checkedBy(transcription), Language: language,
		Params: recordingcoverage.AlignmentParams{MaxMisreadRun: running.request.Alignment.MaxMisreadRun, MinAnchorRun: running.request.Alignment.MinAnchorRun},
	})
}

// writeInputs creates the run's folder, writes the manifest and seeds the
// words directory from the cache.
func (j *job) writeInputs() error {
	if err := os.MkdirAll(j.wordsDir(), 0o755); err != nil {
		return fmt.Errorf("could not prepare the recording check: %w", err)
	}
	encoded, err := json.MarshalIndent(j.plan.manifest(), "", "  ")
	if err != nil {
		return err
	}
	if err := writeAtomically(j.manifestPath(), encoded); err != nil {
		return fmt.Errorf("could not write the coverage manifest: %w", err)
	}
	seeded, err := j.words.seed(j.plan.items, j.wordsDir())
	if err != nil {
		return fmt.Errorf("could not prepare the cached words: %w", err)
	}
	j.seeded = seeded
	return nil
}

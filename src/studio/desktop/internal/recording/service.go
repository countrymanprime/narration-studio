package recording

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// The recorder's phases on the wire.
const (
	PhaseIdle      = "idle"
	PhaseMetering  = "metering"
	PhaseRecording = "recording"
	PhaseStopping  = "stopping"
)

// Config is what one project's recorder needs.
type Config struct {
	// Project is the project folder; the takes live in its Recordings folder. "" is no project: nothing records.
	Project string
	// SaveWait is how long a start waits for the last take to be saved, or a meter to open, before it gives up (default Grace and 2 s more).
	SaveWait time.Duration
	// Grace is how long a stopped run may take to end before it is killed (default 10 s: a take flushes its file).
	Grace time.Duration
	// Now is the clock (default time.Now).
	Now func() time.Time
}

// LastTake is how the most recent take ended, for the Booth to say so once.
type LastTake struct {
	Name      string  `json:"name"`
	Seconds   float64 `json:"seconds"`
	Dropouts  int     `json:"dropouts"`
	Clipped   int64   `json:"clipped"`
	LatencyMs float64 `json:"latencyMs"`
	// Error says why it ended by itself, or why its file kept its partial name; nil for a clean take.
	Error *string `json:"error"`
	// Unfinished marks a take left under its partial name.
	Unfinished bool `json:"unfinished"`
}

// State is the recorder's snapshot, the "recording:state" payload's recorder half (the host adds the engine choice).
type State struct {
	Phase  string `json:"phase"`
	Device string `json:"device"`
	// Folder is the project's Recordings folder, "" without a project.
	Folder string `json:"folder"`
	// Take is the name of the take being recorded, nil otherwise.
	Take *string `json:"take"`
	// StartedAt is when it started, Unix milliseconds, nil otherwise.
	StartedAt *int64 `json:"startedAt"`
	// Message is the last problem, in a sentence ("" for none); cleared by the next start.
	Message string    `json:"message"`
	Last    *LastTake `json:"last"`
	Takes   []Take    `json:"takes"`
}

type runKind int

const (
	meterRun runKind = iota
	takeRun
)

type active struct {
	run      Run
	kind     runKind
	device   string
	number   int
	partial  string
	started  time.Time
	stopping bool
	result   *Result
	watched  chan struct{} // closed once watch has recorded the end
}

// Service is one project's recorder. At most one run (a meter or a take) is active.
type Service struct {
	mu        sync.Mutex
	config    Config
	engine    Engine
	emitState func(State)
	emitLevel func(Level)
	// +checklocks:mu
	current *active
	// claim is open while a Start or Meter call is between its initial check and adopt(): it holds the reservation
	// on the active slot across that window (folder listing, engine spawn) so two concurrent calls can never both
	// reach the engine and race over which one adopt() then keeps (a real bug a security review found: the loser's
	// run could be the one actually writing the take).
	// +checklocks:mu
	claim chan struct{}
	// claimIsTake says the call holding claim is a Start.
	// +checklocks:mu
	claimIsTake bool
	// pendingStarts counts the Start calls not yet answered, a waiting one included (Busy).
	// +checklocks:mu
	pendingStarts int
	// +checklocks:mu
	closed bool
	// +checklocks:mu
	message string
	// +checklocks:mu
	device string
	// +checklocks:mu
	last *LastTake
}

// New is a recorder for config over engine. emitState gets every change and emitLevel every level report; either may be
// nil. A nil engine makes a recorder that lists no takes' devices and refuses to start.
func New(config Config, engine Engine, emitState func(State), emitLevel func(Level)) *Service {
	if config.Grace <= 0 {
		config.Grace = 10 * time.Second
	}
	if config.SaveWait <= 0 {
		config.SaveWait = config.Grace + 2*time.Second
	}
	if config.Now == nil {
		config.Now = time.Now
	}
	return &Service{config: config, engine: engine, emitState: emitState, emitLevel: emitLevel}
}

// Engine is the engine it records through (nil when there is none).
func (s *Service) Engine() Engine { return s.engine }

// Folder is the project's Recordings folder, "" without a project.
func (s *Service) Folder() string {
	if s.config.Project == "" {
		return ""
	}
	return filepath.Join(s.config.Project, FolderName)
}

// Snapshot is the recorder's state now, with the folder's takes read fresh.
func (s *Service) Snapshot() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.snapshotLocked()
}

// +checklocks:s.mu
func (s *Service) snapshotLocked() State {
	state := State{Phase: PhaseIdle, Device: s.device, Folder: s.Folder(), Message: s.message, Last: s.last, Takes: []Take{}}
	except := ""
	if a := s.current; a != nil {
		state.Device = a.device
		switch {
		case a.kind == meterRun:
			state.Phase = PhaseMetering
		case a.stopping:
			state.Phase = PhaseStopping
		default:
			state.Phase = PhaseRecording
		}
		if a.kind == takeRun {
			name := takeName(a.number)
			started := a.started.UnixMilli()
			state.Take, state.StartedAt, except = &name, &started, a.partial
		}
	}
	if folder := state.Folder; folder != "" {
		if takes, _, err := listTakes(folder, except); err == nil {
			state.Takes = takes
		} else if state.Message == "" {
			state.Message = fmt.Sprintf("Could not read the takes in %s: %v", folder, err)
		}
	}
	return state
}

func (s *Service) publish() {
	if s.emitState == nil {
		return
	}
	s.emitState(s.Snapshot())
}

// Devices lists the engine's input devices; see Engine.Devices.
func (s *Service) Devices(ctx context.Context) ([]Device, string, error) {
	if s.engine == nil {
		return nil, "", errors.New("the built-in recorder is unavailable in this build")
	}
	devices, message, err := s.engine.Devices(ctx)
	if devices == nil {
		devices = []Device{}
	}
	return devices, message, err
}

func (s *Service) ready(device string) (string, error) {
	device = strings.TrimSpace(device)
	switch {
	case s.config.Project == "":
		return "", errors.New("open a project before recording: its takes are saved in the project folder")
	case s.engine == nil:
		return "", errors.New("the built-in recorder is unavailable in this build")
	case device == "":
		return "", errors.New("choose a microphone")
	}
	return device, nil
}

// Meter shows device's level before a take, replacing a meter already running. It is refused while a take records:
// the take reports its own level.
func (s *Service) Meter(device string) error {
	device, err := s.ready(device)
	if err != nil {
		return err
	}
	if _, err := s.reserve("a take is recording; its level shows in the Booth", false); err != nil {
		return err
	}
	defer s.release()
	s.stopAndWait()
	run, err := s.engine.Meter(device, Events{Level: s.level})
	if err != nil {
		return err
	}
	return s.adopt(&active{run: run, kind: meterRun, device: device, watched: make(chan struct{})})
}

// reserve claims the active slot for a Start or Meter call for the rest of that call (paired with a deferred
// release()): refused outright, with refuseMessage, while a take is recording, and refused while another call is already
// between its own reserve and adopt(), rather than let two calls both reach the engine and race over which one adopt()
// then keeps. A Start is never refused for what only has to finish (#5019): a take that is being saved is waited for by
// Start itself, and a meter that is opening is waited for here, both until the returned deadline.
func (s *Service) reserve(refuseMessage string, take bool) (deadline <-chan time.Time, err error) {
	deadline = time.After(s.config.SaveWait)
	for {
		s.mu.Lock()
		if s.closed {
			s.mu.Unlock()
			return nil, errors.New("the recorder is closing, so no take was started")
		}
		if a := s.current; a != nil && a.kind == takeRun {
			if !a.stopping {
				s.mu.Unlock()
				return nil, errors.New(refuseMessage)
			}
			if !take {
				s.mu.Unlock()
				return nil, errors.New("the last take is still being saved")
			}
		}
		held := s.claim
		if held == nil {
			s.claim, s.claimIsTake = make(chan struct{}), take
			s.mu.Unlock()
			return deadline, nil
		}
		refused := !take || s.claimIsTake
		s.mu.Unlock()
		if refused {
			return nil, errors.New("the recorder is already starting")
		}
		select {
		case <-held:
		case <-deadline:
			return nil, errors.New("the microphone did not finish opening in time, so no take was started")
		}
	}
}

func (s *Service) release() {
	s.mu.Lock()
	close(s.claim)
	s.claim = nil
	s.mu.Unlock()
}

// StopMeter ends a running meter; it does nothing while a take records or when nothing runs.
func (s *Service) StopMeter() {
	s.mu.Lock()
	a := s.current
	s.mu.Unlock()
	if a != nil && a.kind == meterRun {
		s.stop(a)
	}
}

// Start records a new take of device into the Recordings folder, stopping a meter first. The take is "Take NNN", one
// past the highest number in the folder (a partial counts), so no name is ever reused.
func (s *Service) Start(device string) error {
	device, err := s.ready(device)
	if err != nil {
		return err
	}
	s.countStart(1)
	defer s.countStart(-1)
	deadline, err := s.reserve("a take is already recording", true)
	if err != nil {
		return err
	}
	defer s.release()
	// A meter is stopped; a take that is being saved is waited for, so one press of Record is enough (#5019).
	if !s.stopAndWaitUntil(deadline) {
		return errors.New("the last take was not saved in time, so no take was started")
	}
	// The app may have begun closing while this waited: nothing starts behind Close.
	if s.isClosed() {
		return errors.New("the recorder is closing, so no take was started")
	}

	folder := s.Folder()
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return fmt.Errorf("could not create the Recordings folder: %w", err)
	}
	_, highest, err := listTakes(folder, "")
	if err != nil {
		return fmt.Errorf("could not read the Recordings folder: %w", err)
	}
	number := highest + 1
	partial := partialPath(folder, number)
	if _, err := os.Lstat(finishedPath(folder, number)); err == nil {
		return fmt.Errorf("%s already exists", filepath.Base(finishedPath(folder, number)))
	}
	a := &active{kind: takeRun, device: device, number: number, partial: partial, watched: make(chan struct{})}
	run, err := s.engine.Record(device, partial, Events{Level: s.level, Recorded: func(result Result) {
		s.mu.Lock()
		a.result = &result
		s.mu.Unlock()
	}})
	if err != nil {
		return err
	}
	a.run, a.started = run, s.config.Now()
	return s.adopt(a)
}

// adopt makes a the active run and watches it; a run that lost a race with another start is killed.
func (s *Service) adopt(a *active) error {
	s.mu.Lock()
	// Close may have run while the engine was opening: the run it could not see yet is ended here.
	if closed := s.closed; closed || s.current != nil {
		s.mu.Unlock()
		a.run.Kill()
		<-a.run.Done()
		if closed {
			return errors.New("the recorder is closing, so no take was started")
		}
		return errors.New("the microphone is already in use")
	}
	s.current, s.device, s.message = a, a.device, ""
	s.mu.Unlock()
	go s.watch(a)
	s.publish()
	return nil
}

// Stop asks the running take (or meter) to end and returns at once; the take's end arrives as a state change.
func (s *Service) Stop() {
	s.mu.Lock()
	a := s.current
	s.mu.Unlock()
	if a != nil {
		s.stop(a)
	}
}

func (s *Service) stop(a *active) {
	s.mu.Lock()
	if a.stopping {
		s.mu.Unlock()
		return
	}
	a.stopping = true
	grace := s.config.Grace
	s.mu.Unlock()
	a.run.Stop()
	if a.kind == takeRun {
		s.publish()
	}
	go func() {
		select {
		case <-a.run.Done():
		case <-time.After(grace):
			a.run.Kill()
		}
	}()
}

// stopAndWait stops the active run and waits until it has released the device and been recorded as gone.
func (s *Service) stopAndWait() {
	s.mu.Lock()
	a := s.current
	s.mu.Unlock()
	if a == nil {
		return
	}
	s.stop(a)
	<-a.watched
}

func (s *Service) countStart(by int) {
	s.mu.Lock()
	s.pendingStarts += by
	s.mu.Unlock()
}

// stopAndWaitUntil is stopAndWait that gives up, answering false, when deadline fires first.
func (s *Service) stopAndWaitUntil(deadline <-chan time.Time) bool {
	s.mu.Lock()
	a := s.current
	s.mu.Unlock()
	if a == nil {
		return true
	}
	s.stop(a)
	select {
	case <-a.watched:
		return true
	case <-deadline:
		return false
	}
}

func (s *Service) isClosed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.closed
}

// Close stops the active run, a take included, and waits for it (the app is quitting or the project changing).
func (s *Service) Close(ctx context.Context) error {
	s.mu.Lock()
	s.closed = true
	a := s.current
	s.mu.Unlock()
	if a == nil {
		return nil
	}
	s.stop(a)
	select {
	case <-a.watched:
		return nil
	case <-ctx.Done():
		a.run.Kill()
		<-a.watched
		return ctx.Err()
	}
}

// Busy reports whether a take is starting, recording or finishing (a meter is not work a project switch would lose). A
// start that is still waiting counts: a project or DAW switch let through then would leave its take with the old one.
func (s *Service) Busy() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.pendingStarts > 0 || s.current != nil && s.current.kind == takeRun
}

// Recording reports whether a take is recording and has not been asked to stop: the transport the Booth hears. A meter is not
// a take, and a take that is finishing its file has already stopped as far as the narrator is concerned.
func (s *Service) Recording() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.current != nil && s.current.kind == takeRun && !s.current.stopping
}

func (s *Service) level(level Level) {
	if s.emitLevel != nil {
		s.emitLevel(level)
	}
}

func (s *Service) watch(a *active) {
	<-a.run.Done()
	failure := a.run.Failure()
	s.mu.Lock()
	result, stopping := a.result, a.stopping
	s.mu.Unlock()
	var last *LastTake
	message := ""
	if a.kind == meterRun {
		if !stopping && failure != "" {
			message = failure
		}
	} else {
		last, message = s.settle(a, result, failure)
	}
	s.mu.Lock()
	if s.current == a {
		s.current = nil
	}
	if message != "" {
		s.message = message
	}
	if last != nil {
		s.last = last
	}
	s.mu.Unlock()
	close(a.watched)
	s.publish()
}

// settle gives a finished take its name and says how it went. A partial holding no audio (a device that never opened,
// or 0 frames) is removed: it is a header and nothing else. Anything with audio is kept, under its partial name when
// it could not be finished.
func (s *Service) settle(a *active, result *Result, failure string) (*LastTake, string) {
	name := takeName(a.number)
	if format, err := readWavFormat(a.partial); (result != nil && result.Frames == 0) || (result == nil && (err != nil || format.dataBytes == 0)) {
		_ = os.Remove(a.partial)
		if failure == "" && result != nil && result.Error != nil {
			failure = *result.Error
		}
		if failure == "" {
			failure = "Nothing was recorded."
		}
		return nil, failure
	}
	if result == nil {
		if failure == "" {
			failure = "The recorder ended without finishing the take."
		}
		text := failure + " The audio before it is kept as " + filepath.Base(a.partial) + "."
		return &LastTake{Name: name, Error: &text, Unfinished: true}, text
	}
	last := &LastTake{Name: name, Seconds: result.Seconds, Dropouts: result.Dropouts(), Clipped: result.Clipped, LatencyMs: result.LatencyMs, Error: result.Error}
	if err := finish(a.partial, finishedPath(filepath.Dir(a.partial), a.number)); err != nil {
		text := err.Error()
		last.Error, last.Unfinished = &text, true
		return last, text
	}
	if result.Error != nil {
		return last, *result.Error
	}
	return last, ""
}

// SetTakeLine assigns takeName the manuscript line entityID at the manuscript's current sourceSHA256 (identity.go's
// ComposeLineID), or clears its assignment when entityID is "". It publishes the updated state afterward, like
// every other change here; it never touches the take's audio file.
func (s *Service) SetTakeLine(takeName, entityID, sourceSHA256 string) error {
	folder := s.Folder()
	if folder == "" {
		return errors.New("open a project before assigning a take a manuscript line")
	}
	if err := setTakeLine(folder, takeName, entityID, sourceSHA256); err != nil {
		return err
	}
	s.publish()
	return nil
}

// SetTakeKeeper marks or unmarks takeName the keeper of its line (keeper.go): narrator-confirmed and always
// undoable by marking it again with keeper false or by marking a different take of the same line. It publishes the
// updated state afterward, like every other change here; it never touches the take's audio file.
func (s *Service) SetTakeKeeper(takeName string, keeper bool) error {
	folder := s.Folder()
	if folder == "" {
		return errors.New("open a project before marking a take the keeper")
	}
	if err := setTakeKeeper(folder, takeName, keeper, readIdentities(folder)); err != nil {
		return err
	}
	s.publish()
	return nil
}

// TakePath answers the take file at path when it is one of this project's listed takes (finished or unfinished, not the
// one recording now), as the service's own copy of the path, so the media route plays only a take this list vouches for.
func (s *Service) TakePath(path string) (string, bool) {
	state := s.Snapshot()
	clean := filepath.Clean(path)
	for _, take := range state.Takes {
		if strings.EqualFold(filepath.Clean(take.Path), clean) {
			return take.Path, true
		}
	}
	return "", false
}

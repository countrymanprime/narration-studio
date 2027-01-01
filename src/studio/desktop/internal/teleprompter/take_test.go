package teleprompter

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"desktop/internal/recordedthrough"
)

// A take's words stop counting as recorded once it is undone (#5080).

// listen is one listening session of c1 from word from to word read of 100, ending as recordReading ends it.
func listen(s *Service, from, read int) {
	s.mu.Lock()
	s.state = map[string]any{"phase": "starting", "chapter": "c1"}
	s.session = s.recording
	s.startWord = from
	s.mu.Unlock()
	s.script = json.RawMessage(`{"type":"script","tokens":100}`)
	s.position = json.RawMessage(`{"type":"position","read":` + itoa(read) + `,"status":"listening"}`)
	s.recordReading()
	s.state["phase"] = "stopped"
}

// take is one take with its listening session, ended with undoSteps points in the DAW.
func recordTake(s *Service, from, read, undoSteps int) {
	s.TakeStarted()
	listen(s, from, read)
	s.TakeEnded(undoSteps)
}

func takeService(t *testing.T) (*Service, string) {
	t.Helper()
	project := t.TempDir()
	writeManuscript(t, project, readingManuscript)
	return New(Config{Project: project}, nil, nil, nil), project
}

func followed(t *testing.T, project string) []recordedthrough.Range {
	t.Helper()
	got, err := LoadReading(project, "c1")
	if err != nil {
		t.Fatal(err)
	}
	if got == nil {
		return nil
	}
	return got.Followed()
}

func ranges(pairs ...int) []recordedthrough.Range {
	var out []recordedthrough.Range
	for i := 0; i < len(pairs); i += 2 {
		out = append(out, recordedthrough.Range{From: pairs[i], To: pairs[i+1]})
	}
	return out
}

func TestUndoingTheOnlyTakeLeavesNoReading(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1)
	s.UndoTake()
	if got, err := LoadReading(project, "c1"); err != nil || got != nil {
		t.Fatalf("LoadReading = %+v, %v; want none", got, err)
	}
}

func TestUndoingTakesGoesBackOneAtATimeNewestFirst(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1)
	first, err := LoadReading(project, "c1")
	if err != nil {
		t.Fatal(err)
	}
	recordTake(s, 20, 60, 2)
	s.UndoTake()
	got, err := LoadReading(project, "c1")
	if err != nil || !reflect.DeepEqual(got, first) {
		t.Fatalf("after one Undo = %+v, %v; want the first take's %+v", got, err, first)
	}
	s.UndoTake()
	if got := followed(t, project); got != nil {
		t.Fatalf("after two Undos = %v, want none", got)
	}
	s.UndoTake() // nothing left to take back
}

func TestATakeThatLeftNoUndoPointIsNotTheOneUndone(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1)
	recordTake(s, 30, 40, 0) // nothing in the DAW to undo
	s.UndoTake()
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(30, 40)) {
		t.Fatalf("followed = %v, want the empty take's own stretch only", got)
	}
}

func TestWordsHeardAgainAfterTheTakeKeepThePlaceAndGoWithIt(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1)
	recordTake(s, 40, 60, 1)
	listen(s, 5, 10) // a rehearsal: no take
	s.UndoTake()
	got, err := LoadReading(project, "c1")
	if err != nil || got == nil || got.Read != 10 || !reflect.DeepEqual(got.Ranges, ranges(0, 30)) {
		t.Fatalf("LoadReading = %+v, %v; want read 10 over 0-30", got, err)
	}
}

func TestASessionThatEndsAfterItsTakeWasUndoneWritesNothing(t *testing.T) {
	s, project := takeService(t)
	s.mu.Lock()
	s.state = map[string]any{"phase": "running", "chapter": "c1"}
	s.mu.Unlock()
	s.TakeStarted() // the session running as the take starts is its own
	s.TakeEnded(1)
	s.UndoTake()
	if err := s.writeTakeReading(s.session, project, "c1", 0, 30, 100, "listening", time.Now()); err != nil {
		t.Fatal(err)
	}
	if got := followed(t, project); got != nil {
		t.Fatalf("followed = %v, want none", got)
	}
}

// A take started in the DAW has no TakeStarted: it is the listening session running when it stops.
func TestATakeTheDawStartedIsTheRunningSessions(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1)
	s.mu.Lock()
	s.state, s.session = map[string]any{"phase": "running", "chapter": "c1"}, nil
	s.mu.Unlock()
	s.TakeEnded(1)
	if err := s.writeTakeReading(s.session, project, "c1", 30, 50, 100, "listening", time.Now()); err != nil {
		t.Fatal(err)
	}
	s.UndoTake()
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 30)) {
		t.Fatalf("followed = %v, want the earlier take's 0-30", got)
	}
}

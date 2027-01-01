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

// recordTake is one take with its listening session, ended with undoSteps points in the DAW. It made the file file on a
// track that held before.
func recordTake(s *Service, from, read, undoSteps int, file string, before ...string) {
	s.TakeStarted()
	listen(s, from, read)
	if ended := s.TakeEnded(undoSteps); ended != nil && file != "" {
		s.NameTake(ended, TakeAudio{ChapterID: "c1", Before: files(before...), Files: files(file)})
	}
}

func files(names ...string) map[string]bool {
	held := map[string]bool{}
	for _, name := range names {
		held[name] = true
	}
	return held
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

func TestATakeWhoseFileIsGoneLeavesNoReading(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1, "one.wav")
	s.CheckTakes("c1", files("one.wav"))
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 30)) {
		t.Fatalf("followed with the take still there = %v", got)
	}
	s.CheckTakes("c1", files())
	if got, err := LoadReading(project, "c1"); err != nil || got != nil {
		t.Fatalf("LoadReading = %+v, %v; want none", got, err)
	}
	// A Redo brings the file back, and the words with it; undone again, they go again.
	if !s.CheckTakes("c1", files("one.wav")) {
		t.Fatal("the returned take changed nothing")
	}
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 30)) {
		t.Fatalf("followed after the file came back = %v", got)
	}
	s.CheckTakes("c1", files())
	if got := followed(t, project); got != nil {
		t.Fatalf("followed after it went again = %v", got)
	}
}

func TestTakesGoOneAtATimeAsTheirFilesGo(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1, "one.wav")
	first, err := LoadReading(project, "c1")
	if err != nil {
		t.Fatal(err)
	}
	recordTake(s, 20, 60, 2, "two.wav", "one.wav")
	s.CheckTakes("c1", files("one.wav"))
	got, err := LoadReading(project, "c1")
	if err != nil || !reflect.DeepEqual(got, first) {
		t.Fatalf("with the second gone = %+v, %v; want the first take's %+v", got, err, first)
	}
	s.CheckTakes("c1", files())
	if got := followed(t, project); got != nil {
		t.Fatalf("with both gone = %v, want none", got)
	}
}

// The first of two takes deleted alone: words the second had read too stay with it (#5102).
func TestAnOlderTakeGoneLeavesTheWordsANewerOneRead(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1, "one.wav")
	recordTake(s, 20, 60, 1, "two.wav", "one.wav")
	s.CheckTakes("c1", files("two.wav"))
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(20, 60)) {
		t.Fatalf("followed = %v, want the second take's 20-60", got)
	}
}

// A glued or rendered item holds the take's audio under another name, and a take nobody could name cannot be told gone.
func TestNothingIsTakenBackWhenItCannotBeTold(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1, "one.wav", "room.wav")
	recordTake(s, 30, 40, 1, "") // the DAW did not say what it made
	s.CheckTakes("c1", files("room.wav", "glued.wav"))
	s.CheckTakes("c2", files())
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 40)) {
		t.Fatalf("followed = %v, want all kept", got)
	}
}

func TestATakeThatLeftNoUndoPointIsNotRemembered(t *testing.T) {
	s, _ := takeService(t)
	recordTake(s, 30, 40, 0, "none.wav")
	if got := s.TakeChapters(); len(got) != 0 {
		t.Fatalf("TakeChapters = %v", got)
	}
}

func TestWordsHeardAgainAfterTheTakeKeepThePlaceAndGoWithIt(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 30, 1, "one.wav")
	recordTake(s, 40, 60, 1, "two.wav", "one.wav")
	listen(s, 5, 10) // a rehearsal: no take
	s.CheckTakes("c1", files("one.wav"))
	got, err := LoadReading(project, "c1")
	if err != nil || got == nil || got.Read != 10 || !reflect.DeepEqual(got.Ranges, ranges(0, 30)) {
		t.Fatalf("LoadReading = %+v, %v; want read 10 over 0-30", got, err)
	}
}

func TestASessionThatEndsAfterItsTakeWasTakenBackWritesNothing(t *testing.T) {
	s, project := takeService(t)
	s.mu.Lock()
	s.state = map[string]any{"phase": "running", "chapter": "c1"}
	s.mu.Unlock()
	s.TakeStarted() // the session running as the take starts is its own
	s.NameTake(s.TakeEnded(1), TakeAudio{ChapterID: "c1", Files: files("one.wav")})
	s.CheckTakes("c1", files())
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
	recordTake(s, 0, 30, 1, "one.wav")
	s.mu.Lock()
	s.state, s.session = map[string]any{"phase": "running", "chapter": "c1"}, nil
	s.mu.Unlock()
	s.NameTake(s.TakeEnded(1), TakeAudio{ChapterID: "c1", Before: files("one.wav"), Files: files("daw.wav")})
	if err := s.writeTakeReading(s.session, project, "c1", 30, 50, 100, "listening", time.Now()); err != nil {
		t.Fatal(err)
	}
	s.CheckTakes("c1", files("one.wav"))
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 30)) {
		t.Fatalf("followed = %v, want the earlier take's 0-30", got)
	}
}

// A take recorded fully over an older one hides the older file: the older take counts again once the newer one is undone.
func TestATakeHiddenByANewerOneCountsAgainWhenThatOneGoes(t *testing.T) {
	s, project := takeService(t)
	recordTake(s, 0, 60, 1, "one.wav")
	recordTake(s, 0, 30, 1, "two.wav", "one.wav")
	s.CheckTakes("c1", files("two.wav"))
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 30)) {
		t.Fatalf("followed with the older file hidden = %v", got)
	}
	s.CheckTakes("c1", files("one.wav"))
	if got := followed(t, project); !reflect.DeepEqual(got, ranges(0, 60)) {
		t.Fatalf("followed = %v, want the older take's 0-60 again", got)
	}
}

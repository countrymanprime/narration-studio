package teleprompter

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"time"

	"desktop/internal/recordedthrough"
)

// A take the DAW records can be undone, in the app or in the DAW itself, and its words then no longer count as recorded
// (#5080, #5102). The reading file keeps joined stretches only, so the service remembers, for this run of the app, what each
// take's listening added to it and which audio files the take made. A take is gone once the track holds none of its files.

// maxTakes bounds the takes remembered.
const maxTakes = 100

// Take is one take the DAW recorded. Its fields are guarded by Service.mu (audio) and Service.readingMu (the rest).
type Take struct {
	// audio is what the take made on its chapter's track, nil while the DAW has not said (the take is then never taken back).
	audio *TakeAudio
	// added is what each listening session of the take wrote to a reading, in order.
	added []takeReading
	// undone is set once the take was taken back, so a session that ends late writes nothing.
	undone bool
}

// TakeAudio names the audio of a take of chapterID: the files its track held as the take began, and those the take made.
type TakeAudio struct {
	ChapterID     string
	Before, Files map[string]bool
}

// takeReading is one write of a reading during a take: the stretch the session followed, the reading before the write
// (nil: there was none) and after it.
type takeReading struct {
	project string
	stretch recordedthrough.Range
	before  *Reading
	after   Reading
}

// TakeStarted says the DAW started a take for the app: the listening session running now, or the next one, is its own.
func (s *Service) TakeStarted() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.recording = &Take{}
	if phase, _ := s.state["phase"].(string); active(phase) && !s.stopping {
		s.session = s.recording
	}
}

// TakeEnded says a take stopped and left undoSteps points in the DAW's history, and returns it so NameTake can say what it
// made. A take that left none is forgotten (nil): nothing of it can be undone. A take started in the DAW itself (no
// TakeStarted) is the running session's.
func (s *Service) TakeEnded(undoSteps int) *Take {
	s.mu.Lock()
	defer s.mu.Unlock()
	ended := s.recording
	s.recording = nil
	if undoSteps <= 0 {
		return nil
	}
	if ended == nil {
		ended = &Take{}
		if phase, _ := s.state["phase"].(string); active(phase) {
			s.session = ended
		}
	}
	s.takes = append(s.takes, ended)
	if len(s.takes) > maxTakes {
		s.takes = s.takes[len(s.takes)-maxTakes:]
	}
	return ended
}

// NameTake records the audio an ended take made.
func (s *Service) NameTake(ended *Take, audio TakeAudio) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ended.audio = &audio
}

// TakeChapters is the chapters with a take that can be told gone, each once.
func (s *Service) TakeChapters() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var chapters []string
	for _, t := range s.takes {
		if t.audio != nil && !slices.Contains(chapters, t.audio.ChapterID) {
			chapters = append(chapters, t.audio.ChapterID)
		}
	}
	return chapters
}

// writeTakeReading is WriteReadingFrom for a listening session, remembered on the take it followed (nil: none).
func (s *Service) writeTakeReading(of *Take, project, chapterID string, from, read, tokens int, status string, endedAt time.Time) error {
	s.readingMu.Lock()
	defer s.readingMu.Unlock()
	if of == nil {
		return WriteReadingFrom(project, chapterID, from, read, tokens, status, endedAt)
	}
	if of.undone {
		return nil
	}
	before, err := LoadReading(project, chapterID)
	if err != nil {
		before = nil
	}
	if err := WriteReadingFrom(project, chapterID, from, read, tokens, status, endedAt); err != nil {
		return err
	}
	after, err := LoadReading(project, chapterID)
	if err != nil || after == nil {
		return err
	}
	of.added = append(of.added, takeReading{project: project, stretch: recordedthrough.Range{From: max(from, 0), To: read}, before: before, after: *after})
	return nil
}

// DropGoneTakes is told the files chapterID's track holds now, and takes back the words of every remembered take that is
// gone from it, newest first: it holds none of the take's files, and every file on it was there before the take or is
// another remembered take's. A file that is neither (a glued or rendered item) may be the take's audio under a new name, so
// nothing is taken back for it. A stretch another take still there had read stays. A write that fails is logged.
func (s *Service) DropGoneTakes(chapterID string, present map[string]bool) {
	s.readingMu.Lock()
	defer s.readingMu.Unlock()
	s.mu.Lock()
	var gone []*Take
	for i := len(s.takes) - 1; i >= 0; i-- {
		if t := s.takes[i]; t.audio != nil && t.audio.ChapterID == chapterID && s.goneLocked(t, present) {
			gone = append(gone, t)
			s.takes = slices.Delete(s.takes, i, i+1)
		}
	}
	kept, report := slices.Clone(s.takes), s.report
	s.mu.Unlock()
	for _, t := range gone {
		t.undone = true
		for i := len(t.added) - 1; i >= 0; i-- {
			if err := takeBack(t.added[i], keptStretches(kept, t.added[i])); err != nil && report != nil {
				report("teleprompter_reading_not_saved", err.Error())
			}
		}
	}
}

// goneLocked reports whether present shows of's audio gone (DropGoneTakes). The caller holds s.mu.
//
// +checklocks:s.mu
func (s *Service) goneLocked(of *Take, present map[string]bool) bool {
	takes := s.takes
	for file := range present {
		if of.audio.Files[file] {
			return false
		}
		if !of.audio.Before[file] && !slices.ContainsFunc(takes, func(other *Take) bool { return other.audio != nil && other.audio.Files[file] }) {
			return false
		}
	}
	return true
}

// keptStretches is what the takes that stay had read of the chapter written wrote.
func keptStretches(kept []*Take, written takeReading) []recordedthrough.Range {
	var out []recordedthrough.Range
	for _, t := range kept {
		for _, other := range t.added {
			if other.project == written.project && other.after.ChapterID == written.after.ChapterID && other.after.Tokens == written.after.Tokens {
				out = recordedthrough.Merge(out, other.stretch)
			}
		}
	}
	return out
}

// takeBack removes from a chapter's reading what one write added to it, but for the stretches in keep. While nothing wrote
// the reading since, the place the prompter was goes back too; a reading left with no stretch is removed.
func takeBack(written takeReading, keep []recordedthrough.Range) error {
	chapterID := written.after.ChapterID
	now, err := LoadReading(written.project, chapterID)
	if err != nil || now == nil {
		return err
	}
	var before []recordedthrough.Range
	if written.before != nil && written.before.Tokens == written.after.Tokens {
		before = written.before.Followed()
	}
	added := recordedthrough.Subtract(recordedthrough.Subtract(written.after.Followed(), before), keep)
	left := recordedthrough.Subtract(now.Followed(), added)
	next := *now
	if now.EndedAt.Equal(written.after.EndedAt) && written.before != nil {
		next = *written.before
	}
	next.Ranges = left
	// A reading with no stretch says "the top to Read" (Followed), so it cannot be kept with none.
	if len(left) == 0 {
		err := os.Remove(filepath.Join(ReadingDir(written.project), readingFileName(chapterID)))
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("could not remove the last reading position: %w", err)
		}
		return nil
	}
	return saveReading(written.project, next)
}

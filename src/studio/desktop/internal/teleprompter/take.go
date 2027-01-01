package teleprompter

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"desktop/internal/recordedthrough"
)

// A take the DAW records can be undone, and its words then no longer count as recorded (#5080). The reading file keeps
// joined stretches only, so the service remembers, for this run of the app (as long as the history that can undo a take),
// what each take's listening added to it.

// maxTakes bounds the takes remembered; the history holds fewer entries than this.
const maxTakes = 100

// take is one take the DAW recorded. Its fields are guarded by Service.readingMu.
type take struct {
	// added is what each listening session of the take wrote to a reading, in order.
	added []takeReading
	// undone is set once Undo took the take back, so a session that ends late writes nothing.
	undone bool
}

// takeReading is one write of a reading during a take: the reading before it (nil: there was none) and after it.
type takeReading struct {
	project string
	before  *Reading
	after   Reading
}

// TakeStarted says the DAW started a take for the app: the listening session running now, or the next one, is its own.
func (s *Service) TakeStarted() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.recording = &take{}
	if phase, _ := s.state["phase"].(string); active(phase) && !s.stopping {
		s.session = s.recording
	}
}

// TakeEnded says a take stopped and left undoSteps points in the DAW's history. A take that left none is forgotten:
// nothing of it can be undone. A take started in the DAW itself (no TakeStarted) is the running session's.
func (s *Service) TakeEnded(undoSteps int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ended := s.recording
	s.recording = nil
	if undoSteps <= 0 {
		return
	}
	if ended == nil {
		ended = &take{}
		if phase, _ := s.state["phase"].(string); active(phase) {
			s.session = ended
		}
	}
	s.takes = append(s.takes, ended)
	if len(s.takes) > maxTakes {
		s.takes = s.takes[len(s.takes)-maxTakes:]
	}
}

// writeTakeReading is WriteReadingFrom for a listening session, remembered on the take it followed (nil: none).
func (s *Service) writeTakeReading(of *take, project, chapterID string, from, read, tokens int, status string, endedAt time.Time) error {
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
	of.added = append(of.added, takeReading{project: project, before: before, after: *after})
	return nil
}

// UndoTake takes the newest ended take's words back from the readings it wrote: Undo of a take is always of the newest
// one. A stretch an earlier take had already read stays. A write that fails is logged, as recordReading's is.
func (s *Service) UndoTake() {
	s.mu.Lock()
	if len(s.takes) == 0 {
		s.mu.Unlock()
		return
	}
	last := s.takes[len(s.takes)-1]
	s.takes = s.takes[:len(s.takes)-1]
	report := s.report
	s.mu.Unlock()
	s.readingMu.Lock()
	defer s.readingMu.Unlock()
	last.undone = true
	for i := len(last.added) - 1; i >= 0; i-- {
		if err := takeBack(last.added[i]); err != nil && report != nil {
			report("teleprompter_reading_not_saved", err.Error())
		}
	}
}

// takeBack removes from a chapter's reading what one write added to it. While nothing wrote the reading since, the place
// the prompter was goes back too; a reading left with no stretch is the one before, or none.
func takeBack(written takeReading) error {
	chapterID := written.after.ChapterID
	now, err := LoadReading(written.project, chapterID)
	if err != nil || now == nil {
		return err
	}
	var before []recordedthrough.Range
	if written.before != nil && written.before.Tokens == written.after.Tokens {
		before = written.before.Followed()
	}
	left := recordedthrough.Subtract(now.Followed(), recordedthrough.Subtract(written.after.Followed(), before))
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

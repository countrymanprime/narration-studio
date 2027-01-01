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
// take's listening added to it and which audio files the take made. A take is gone once the track holds none of its files,
// and counts again once it holds one (a Redo, or a newer take over it undone).

// maxTakes bounds the takes remembered.
const maxTakes = 100

// Take is one take the DAW recorded. Its fields are guarded by Service.mu (audio) and Service.readingMu (the rest).
type Take struct {
	// audio is what the take made on its chapter's track, nil while the DAW has not said (the take is then never taken back).
	audio *TakeAudio
	// added is what each listening session of the take wrote to a reading, in order.
	added []takeReading
	// gone is set while the take is taken back, so a session that ends late writes nothing.
	gone bool
}

// TakeAudio names the audio of a take of chapterID: the files its track held as the take began, and those the take made.
type TakeAudio struct {
	ChapterID     string
	Before, Files map[string]bool
}

// takeReading is one write of a reading during a take: the stretch the session followed, the reading before the write
// (nil: there was none) and after it, and the words taking the take back removed.
type takeReading struct {
	project string
	stretch recordedthrough.Range
	before  *Reading
	after   Reading
	removed []recordedthrough.Range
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
		// A take whose end nobody answered may still be the one the DAW's Undo removes next.
		s.unsure = s.unsure || ended != nil
		return nil
	}
	s.unsure = false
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

// NewestTake is the take the DAW's history would undo next, nil when the service cannot say. Ask before the Undo, and
// give the answer to UndoUnnamed after it.
func (s *Service) NewestTake() *Take {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.unsure {
		return nil
	}
	for i := len(s.takes) - 1; i >= 0; i-- {
		// gone is read under mu here: CheckTakes sets it with both locks held.
		if !s.takes[i].gone {
			return s.takes[i]
		}
	}
	return nil
}

// UndoUnnamed takes back the words of undone, the take the DAW has just confirmed it undid, when no files name its audio
// (one started in the DAW, or one whose files could not be read): CheckTakes cannot tell it is gone. A named take, or nil,
// is left to CheckTakes.
func (s *Service) UndoUnnamed(undone *Take) {
	s.readingMu.Lock()
	defer s.readingMu.Unlock()
	s.mu.Lock()
	i := slices.Index(s.takes, undone)
	if undone == nil || i < 0 || undone.audio != nil {
		s.mu.Unlock()
		return
	}
	s.takes = slices.Delete(s.takes, i, i+1)
	undone.gone = true
	kept, report := s.keptLocked(), s.report
	s.mu.Unlock()
	takeAway(undone, kept, report)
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
	if of.gone {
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

// CheckTakes is told the files chapterID's track holds now. It takes back the words of every remembered take that is gone
// from the track, and gives back those of one that is there again; true when it did either. A take is gone when the track
// holds none of its files, and every file on it was there before the take or is another remembered take's: a file that is
// neither (a glued or rendered item) may be the take's audio under a new name, so nothing is taken back for it. A stretch a
// take still there had read stays. A write that fails is logged.
func (s *Service) CheckTakes(chapterID string, present map[string]bool) bool {
	s.readingMu.Lock()
	defer s.readingMu.Unlock()
	s.mu.Lock()
	var gone, back []*Take
	for _, t := range s.takes {
		switch {
		case t.audio == nil || t.audio.ChapterID != chapterID:
		case t.gone && holdsAny(present, t.audio.Files):
			t.gone = false
			back = append(back, t)
		case !t.gone && s.goneLocked(t, present):
			t.gone = true
			gone = append(gone, t)
		}
	}
	kept, report := s.keptLocked(), s.report
	s.mu.Unlock()
	for _, t := range back {
		for i := range t.added {
			if err := giveBack(&t.added[i]); err != nil && report != nil {
				report("teleprompter_reading_not_saved", err.Error())
			}
		}
	}
	for i := len(gone) - 1; i >= 0; i-- {
		takeAway(gone[i], kept, report)
	}
	return len(gone)+len(back) > 0
}

// keptLocked is the remembered takes still there. The caller holds s.mu.
//
// +checklocks:s.mu
func (s *Service) keptLocked() []*Take {
	var kept []*Take
	for _, t := range s.takes {
		if !t.gone {
			kept = append(kept, t)
		}
	}
	return kept
}

// takeAway takes back what every session of the take wrote, newest first. The caller holds readingMu.
func takeAway(of *Take, kept []*Take, report func(kind, message string)) {
	for i := len(of.added) - 1; i >= 0; i-- {
		if err := takeBack(&of.added[i], keptStretches(kept, of.added[i])); err != nil && report != nil {
			report("teleprompter_reading_not_saved", err.Error())
		}
	}
}

func holdsAny(present, files map[string]bool) bool {
	for file := range present {
		if files[file] {
			return true
		}
	}
	return false
}

// goneLocked reports whether present shows of's audio gone (CheckTakes). The caller holds s.mu.
//
// +checklocks:s.mu
func (s *Service) goneLocked(of *Take, present map[string]bool) bool {
	takes := s.takes
	if holdsAny(present, of.audio.Files) {
		return false
	}
	for file := range present {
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
func takeBack(written *takeReading, keep []recordedthrough.Range) error {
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
	written.removed = recordedthrough.Subtract(now.Followed(), left)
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

// giveBack puts the words takeBack removed into the chapter's reading again, the file too when none was left. A chapter
// whose text changed since, or a reading for another script, is left alone.
func giveBack(written *takeReading) error {
	chapterID := written.after.ChapterID
	now, err := LoadReading(written.project, chapterID)
	if err != nil {
		return err
	}
	if now == nil {
		if hash, ok := chapterScriptHash(written.project, chapterID); !ok || hash != written.after.ScriptHash {
			return nil
		}
		next := written.after
		next.Ranges = written.removed
		if len(next.Ranges) == 0 {
			return nil
		}
		return saveReading(written.project, next)
	}
	if now.Tokens != written.after.Tokens {
		return nil
	}
	next := *now
	next.Ranges = now.Followed()
	for _, stretch := range written.removed {
		next.Ranges = recordedthrough.Merge(next.Ranges, stretch)
	}
	return saveReading(written.project, next)
}

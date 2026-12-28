package manuscript

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"desktop/internal/bookmarks"
	"desktop/internal/brand"
	"desktop/internal/chaptersync"
	"desktop/internal/character"
	"desktop/internal/coverage"
	"desktop/internal/editing"
	"desktop/internal/editlog"
	"desktop/internal/evidence"
	"desktop/internal/findings"
	"desktop/internal/gapreview"
	"desktop/internal/importer"
	"desktop/internal/marks"
	"desktop/internal/passagemap"
	"desktop/internal/persist"
	"desktop/internal/pickuplist"
	"desktop/internal/preview"
	"desktop/internal/proofing"
	"desktop/internal/recordedthrough"
	"desktop/internal/scriptprep"
	"desktop/internal/stages"
	"desktop/internal/userdictionary"
	"desktop/internal/voicesample"
)

type ImportJob struct {
	ID            string          `json:"id"`
	Kind          string          `json:"kind"`
	Phase         string          `json:"phase"`
	Message       string          `json:"message"`
	Percent       int             `json:"percent"`
	Logs          []string        `json:"logs"`
	Elapsed       float64         `json:"elapsed"`
	Preview       map[string]any  `json:"preview,omitempty"`
	RequiresReset bool            `json:"requiresReset,omitempty"`
	Result        map[string]any  `json:"result,omitempty"`
	Error         string          `json:"error,omitempty"`
	Source        string          `json:"-"`
	Draft         *importer.Draft `json:"-"`
	started       time.Time
	ended         time.Time
	busy          bool
	// Replaced is a commit over a manuscript the project already had; Changed, one that has cleared or written something.
	Replaced bool `json:"-"`
	Changed  bool `json:"-"`
	// Failure is what a failed commit said in the system's own words, path and all, for the host log. The window and the message
	// show Error and Message, the sentence FailedSentence makes (#4958).
	Failure string `json:"-"`
	// writing is a commit in progress, from its start until its end has been reported, whatever Phase says: Cancel does not stop it.
	writing bool
}

type Service struct {
	mu      sync.Mutex
	notesMu sync.Mutex
	// +checklocks:mu
	project string
	// +checklocks:mu
	jobs          map[string]*ImportJob
	persist       atomic.Pointer[persist.Reporter]
	onEnd         atomic.Pointer[func(ImportJob)]
	book          atomic.Pointer[Book]
	recorded      atomic.Pointer[RecordedFractions]
	lengths       atomic.Pointer[RecordedLengths]
	through       atomic.Pointer[RecordedThroughs]
	credits       atomic.Pointer[CreditsProvider]
	creditsStatus atomic.Pointer[CreditsStatusWriter]
}

// RecordedFractions supplies the measured share of each chapter's words present, by chapter id: what fills a chapter
// payload's recordedFraction (docs/utilities/recording-coverage.md). A chapter it leaves out has no measurement and
// its payload carries no recordedFraction. The host wires the recording coverage service in, so this package
// never imports it.
type RecordedFractions func() map[string]float64

// SetRecordedFractions says where measured recorded fractions come from; nil means none are measured.
func (s *Service) SetRecordedFractions(fn RecordedFractions) { s.recorded.Store(&fn) }

// recordedFractions asks the provider once for a whole payload. Without one it is empty.
func (s *Service) recordedFractions() map[string]float64 {
	if fn := s.recorded.Load(); fn != nil && *fn != nil {
		if fractions := (*fn)(); fractions != nil {
			return fractions
		}
	}
	return map[string]float64{}
}

// RecordedUnavailable says why a chapter has no recorded length.
type RecordedUnavailable string

const (
	// RecordedUnlinked: no REAPER track is linked to the chapter.
	RecordedUnlinked RecordedUnavailable = "unlinked"
	// RecordedMultipleTracks: the chapter is linked to more than one track (the recording check's multiple_tracks).
	RecordedMultipleTracks RecordedUnavailable = "multiple_tracks"
	// RecordedTrackMissing: the linked track is not in the saved project.
	RecordedTrackMissing RecordedUnavailable = "track_missing"
	// RecordedNoProject: no saved REAPER project could be read.
	RecordedNoProject RecordedUnavailable = "no_project"
)

// RecordedLength is one chapter's recorded audio: Seconds, or why there is none (Unavailable set).
type RecordedLength struct {
	Seconds     float64
	Unavailable RecordedUnavailable
	// HasItems is true when the track, or one inside it, holds any item, audible or not: Seconds 0 alone does not mean empty.
	HasItems bool
}

// RecordedLengths supplies each chapter's recorded length from its confirmed track in the saved project, by chapter
// id: what fills a chapter payload's recordedSeconds, or recordedUnavailable. A
// chapter it leaves out carries neither. The host wires it in, so this package never reads a REAPER project.
type RecordedLengths func() map[string]RecordedLength

// SetRecordedLengths says where recorded lengths come from; nil means none are known.
func (s *Service) SetRecordedLengths(fn RecordedLengths) { s.lengths.Store(&fn) }

// RecordedLengths is each chapter's recorded length as the chapter list carries it (recordedSeconds or the reason there
// is none), for a reader that needs the lengths without the rest of the measured list.
func (s *Service) RecordedLengths() map[string]RecordedLength { return s.recordedLengths() }

// recordedLengths asks the provider once for a whole payload. Without one it is empty.
func (s *Service) recordedLengths() map[string]RecordedLength {
	if fn := s.lengths.Load(); fn != nil && *fn != nil {
		if lengths := (*fn)(); lengths != nil {
			return lengths
		}
	}
	return map[string]RecordedLength{}
}

// Recorded is what the recorded-through provider answers for a payload's chapters: Through by chapter id (a chapter left out
// carries none), Nothing the chapters it is sure have no recording (absent means "cannot say"), and Fractions the recorded
// fractions, which the same coverage results hold, so the chapter list reads them once (issue 3749); nil Fractions mean the
// RecordedFractions provider is asked.
type Recorded struct {
	Through   map[string]recordedthrough.Through
	Nothing   map[string]bool
	Fractions map[string]float64
}

// RecordedThroughs supplies how far each chapter is recorded (recordedthrough.Resolve): what fills a chapter payload's
// recordedThrough and nothingRecorded. It is given the payload's chapter ids and the recorded lengths it carries, so the
// track is read once. The host wires it in, since it reads the coverage results and the Booth's readings.
type RecordedThroughs func(chapterIDs []string, lengths map[string]RecordedLength) Recorded

// SetRecordedThrough says where recorded-through places come from; nil means none are known.
func (s *Service) SetRecordedThrough(fn RecordedThroughs) { s.through.Store(&fn) }

// measured asks the recorded-through provider once for a whole payload, and the recorded-fractions provider only when the
// first did not answer for it. Without providers it is empty.
func (s *Service) measured(chapterIDs []string, lengths map[string]RecordedLength) Recorded {
	var result Recorded
	if fn := s.through.Load(); fn != nil && *fn != nil {
		result = (*fn)(chapterIDs, lengths)
	}
	if result.Fractions == nil {
		result.Fractions = s.recordedFractions()
	}
	return result
}

func New(project string) *Service            { return &Service{project: project, jobs: map[string]*ImportJob{}} }
func (s *Service) SetProject(project string) { s.mu.Lock(); defer s.mu.Unlock(); s.project = project }

// SetOnJobEnd says who to tell when a commit finishes, well or badly (a preview that is ready is not an end: the narrator still has to
// choose). It is called from the commit's own goroutine after the job is settled and no lock is held, so it may take other locks.
func (s *Service) SetOnJobEnd(fn func(ImportJob)) { s.onEnd.Store(&fn) }

func (s *Service) jobEnded(job ImportJob) {
	if fn := s.onEnd.Load(); fn != nil && *fn != nil {
		(*fn)(job)
	}
}

// SetPersist says where to report a notes file that cannot be read. Without it a corrupt file is still kept aside.
func (s *Service) SetPersist(reporter *persist.Reporter) { s.persist.Store(reporter) }

// CanSwitchProject is deliberately conservative. A prepared preview is
// meaningful user work even though it has no child process, so a second
// REAPER launch must not replace it underneath the current window.
func (s *Service) CanSwitchProject() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, job := range s.jobs {
		if job.writing {
			return false
		}
		switch job.Phase {
		case "success", "error", "cancelled":
			continue
		default:
			return false
		}
	}
	return true
}

// previewPayload is what the review shows of a draft. The importer's repairs (notices) travel in it only when there are some, so the review can
// say what was guessed at without the narrator reading the preview log for it.
func previewPayload(draft importer.Draft) map[string]any {
	preview := map[string]any{"format": draft.Format, "sourceName": draft.SourceName, "paragraphCount": len(draft.Paragraphs), "chapterTitles": draft.ChapterTitles, "sections": draft.Sections, "characterCandidates": candidatesWithAppearances(draft)}
	if len(draft.Notices) > 0 {
		preview["notices"] = draft.Notices
	}
	return preview
}

func newID() string {
	bytes := make([]byte, 16)
	if _, err := rand.Read(bytes); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(bytes)
}
func copyJob(job *ImportJob) ImportJob {
	clone := *job
	clone.Logs = append([]string{}, job.Logs...)
	switch {
	case job.started.IsZero():
	case job.ended.IsZero():
		clone.Elapsed = time.Since(job.started).Seconds()
	default:
		clone.Elapsed = job.ended.Sub(job.started).Seconds()
	}
	return clone
}

// report records a real stage of an import: it moves the progress bar and adds
// a line to the activity log in one step, so the two can never disagree
// Progress never moves backwards within a job.
func (s *Service) report(job *ImportJob, percent int, message string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if percent > job.Percent {
		job.Percent = percent
	}
	job.Message = message
	job.Logs = append(job.Logs, message)
}

// changing records that the commit has touched the project: a failure from here on stopped part way.
func (s *Service) changing(job *ImportJob) {
	s.mu.Lock()
	defer s.mu.Unlock()
	job.Changed = true
}

func (s *Service) fail(job *ImportJob, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if job.Phase == "cancelled" { // a preview cancelled while it was read; a commit cannot be cancelled
		return
	}
	sentence, reason := err.Error(), err.Error()
	if job.writing { // a commit: say what it did to the project. A preview asked for no import and keeps its own reason.
		job.Failure = err.Error()
		if errors.Is(err, errSourceGone) {
			reason = errSourceGone.Error()
		}
		sentence = FailedSentence(job.Replaced, job.Changed, reason)
	}
	job.Phase, job.Error, job.Message = "error", sentence, sentence
	job.Logs = append(job.Logs, "Failed: "+reason)
	job.ended = time.Now()
}

// errSourceGone is a chosen file that has been moved or removed since the review, in the narrator's words.
var errSourceGone = errors.New("the file is not there any more. It may have been moved, renamed or deleted.") //nolint:staticcheck // two whole sentences the narrator reads

// sourceError is a failure to open the chosen manuscript. It reads as the system said it; one that says the file is not there also
// is errSourceGone.
func sourceError(err error) error {
	wrapped := fmt.Errorf("could not open the selected manuscript: %w", err)
	if errors.Is(err, fs.ErrNotExist) {
		return &goneError{wrapped}
	}
	return wrapped
}

type goneError struct{ error }

func (g *goneError) Is(target error) bool { return target == errSourceGone }
func (g *goneError) Unwrap() error        { return g.error }

// FailedSentence says why an import failed and what it did to the project, the one set of words for the open window and for the
// message after the narrator has left it (#4958). replaced: the project already had a manuscript; changed: something of the
// project had been cleared or written.
func FailedSentence(replaced, changed bool, reason string) string {
	switch {
	case changed:
		return "The import stopped part way: " + reason
	case replaced:
		return "The manuscript was not replaced, and nothing was changed: " + reason
	default:
		return "The manuscript was not imported: " + reason
	}
}

func (s *Service) Begin(source string) ImportJob {
	s.mu.Lock()
	defer s.mu.Unlock()
	job := &ImportJob{ID: newID(), Kind: "manuscript_import", Phase: "preparing", Message: "Manuscript selected. Choose import options to continue.", Percent: 0, Logs: []string{}, Source: source, started: time.Now()}
	s.jobs[job.ID] = job
	return copyJob(job)
}

func (s *Service) State(id string) (ImportJob, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	job := s.jobs[id]
	if job == nil {
		return ImportJob{}, fmt.Errorf("unknown manuscript import")
	}
	return copyJob(job), nil
}

// beginPreview claims the job for a preview run. A second request while one is
// running (for example a heading-level change) is refused rather than racing.
func (s *Service) beginPreview(id string) (*ImportJob, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	job := s.jobs[id]
	if job == nil {
		return nil, fmt.Errorf("unknown manuscript import")
	}
	if job.busy {
		return nil, fmt.Errorf("this manuscript import is still working")
	}
	job.busy, job.Phase, job.Error, job.RequiresReset = true, "preparing", "", false
	job.Draft, job.Preview, job.Percent = nil, nil, 0
	job.ended = time.Time{}
	return job, nil
}

// Preview parses the source and blocks until the preview is ready. The desktop
// host uses StartPreview so the UI can show progress while this runs.
func (s *Service) Preview(id string, heading int) (ImportJob, error) {
	job, err := s.beginPreview(id)
	if err != nil {
		return ImportJob{}, err
	}
	s.runPreview(job, heading)
	return s.State(id)
}

// StartPreview runs the preview in the background and returns at once; callers
// poll State for the staged progress and log.
func (s *Service) StartPreview(id string, heading int) (ImportJob, error) {
	job, err := s.beginPreview(id)
	if err != nil {
		return ImportJob{}, err
	}
	go s.runPreview(job, heading)
	return s.State(id)
}

func (s *Service) runPreview(job *ImportJob, heading int) {
	defer func() {
		s.mu.Lock()
		job.busy = false
		s.mu.Unlock()
	}()
	s.report(job, 2, fmt.Sprintf("Selected %s", filepath.Base(job.Source)))
	draft, err := importer.BuildDraftProgress(job.Source, heading, func(percent int, message string) { s.report(job, percent, message) })
	if err != nil {
		s.fail(job, err)
		return
	}
	preview := previewPayload(draft)
	s.report(job, 99, fmt.Sprintf("Preview ready: %d paragraphs, %d chapters, %d character suggestions", len(draft.Paragraphs), len(draft.ChapterTitles), len(draft.CharacterCandidates)))
	s.mu.Lock()
	if job.Phase == "cancelled" {
		s.mu.Unlock()
		return
	}
	job.Draft = &draft
	job.Preview = preview
	job.Phase = "ready"
	job.Message = "Review the import preview before activating it."
	job.Percent = 100
	s.mu.Unlock()
}

// PostCommit runs after the canonical manuscript is written and before the job
// reports success (the host seeds the checked character suggestions here). It
// reports its own 0-100 progress and log lines through report.
type PostCommit func(report func(percent int, message string)) error

// Choices are the narrator's corrections from the import review, applied when the manuscript is written. Both maps are keyed by
// the preview's section ids, and a section that is not in one keeps what the importer proposed.
type Choices struct {
	// SectionKinds is the kind each section is written as (narration, opening or reference).
	SectionKinds map[string]string
	// SubtitleOverrides says, for a section with a subtitle, whether it is one; false joins it to the title or returns it to the body
	// (importer.ApplySubtitleOverrides).
	SubtitleOverrides map[string]bool
}

// Commit activates the previewed manuscript and blocks until it finishes.
func (s *Service) Commit(id string, confirmedReset bool, choices Choices) (ImportJob, error) {
	job, err := s.beginCommit(id, confirmedReset)
	if err != nil || job == nil {
		return s.settled(id, err)
	}
	s.runCommit(job, confirmedReset, choices, nil)
	return s.State(id)
}

// StartCommit validates synchronously, then activates the manuscript in the
// background so the UI can poll real progress instead of guessing.
func (s *Service) StartCommit(id string, confirmedReset bool, choices Choices, post PostCommit) (ImportJob, error) {
	job, err := s.beginCommit(id, confirmedReset)
	if err != nil || job == nil {
		return s.settled(id, err)
	}
	go s.runCommit(job, confirmedReset, choices, post)
	return s.State(id)
}

// settled is the return path when there is nothing to run: a validation error,
// or a job that needs the user to confirm a reset first.
func (s *Service) settled(id string, err error) (ImportJob, error) {
	if err != nil {
		return ImportJob{}, err
	}
	return s.State(id)
}

// refusedCommit is a commit refused before it changed anything, in the words a failed one uses. A function rather than a closure:
// checklocks reads a closure called under the lock as returning with it held.
func refusedCommit(project, target, reason string) (*ImportJob, error) {
	_, statErr := os.Stat(target)
	return nil, errors.New(FailedSentence(project != "" && statErr == nil, false, reason))
}

func (s *Service) beginCommit(id string, confirmedReset bool) (*ImportJob, error) {
	s.mu.Lock()
	job := s.jobs[id]
	project := s.project
	s.mu.Unlock()
	if job == nil {
		return nil, fmt.Errorf("unknown manuscript import")
	}
	target := filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json")
	if job.Draft == nil {
		return refusedCommit(project, target, "preview the manuscript before committing it")
	}
	if project == "" {
		return refusedCommit(project, target, "save the REAPER project before importing a manuscript")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if job.busy {
		// It does not say what became of the project: this same import may have changed it already (#4958).
		return nil, errors.New("This manuscript import is still working.") //nolint:staticcheck // a whole sentence the narrator reads
	}
	if job.Phase == "cancelled" {
		return refusedCommit(project, target, "this manuscript import was cancelled")
	}
	// One commit at a time: two would share the staged manuscript, and one could clear what the other had just written.
	for _, other := range s.jobs {
		if other.writing && other.busy {
			return refusedCommit(project, target, "another manuscript import is still writing.")
		}
	}
	_, statErr := os.Stat(target)
	if statErr == nil && !confirmedReset {
		job.RequiresReset = true
		job.Message = "Replacing a manuscript clears its derived review data. Confirm to continue."
		return nil, nil
	}
	job.busy, job.writing, job.Phase, job.Percent, job.Error = true, true, "committing", 0, ""
	job.Replaced, job.Changed, job.Failure = statErr == nil, false, ""
	job.started, job.ended = time.Now(), time.Time{}
	return job, nil
}

func (s *Service) runCommit(job *ImportJob, confirmedReset bool, choices Choices, post PostCommit) {
	defer func() {
		s.mu.Lock()
		job.busy = false
		ended := copyJob(job)
		s.mu.Unlock()
		s.jobEnded(ended)
		s.mu.Lock()
		job.writing = false
		s.mu.Unlock()
	}()
	s.mu.Lock()
	project := s.project
	s.mu.Unlock()
	s.report(job, 3, "Preparing the project's manuscript folder")
	// The subtitle choices go first: a choice made against another preview is refused before anything is cleared, copied or written.
	draft, err := importer.ApplySubtitleOverrides(*job.Draft, choices.SubtitleOverrides)
	if err != nil {
		s.fail(job, err)
		return
	}
	// Everything that can fail is done first: a file that has gone, a full disk or a refused write leaves the project as it was (#4952).
	report := func(percent int, message string) { s.report(job, percent, message) }
	next, err := stage(project, job.Source, draft, choices.SectionKinds, report)
	if err != nil {
		s.fail(job, err)
		return
	}
	defer next.discard()
	var carry evidence.CarryOver
	if confirmedReset {
		// The old links name chapter ids the re-import renumbers, so they are
		// cleared, but read first: the new document's mapping file carries them
		// (and the auto-links the narrator undid) for chapter sync to re-link by
		// title.
		carry = evidence.ReadCarryOver(project)
		s.report(job, 75, "Clearing everything made from the old manuscript")
		s.changing(job)
		if err := resetDerived(project); err != nil {
			s.fail(job, err)
			return
		}
	}
	if err := next.activate(); err != nil {
		s.fail(job, err)
		return
	}
	canonical := next.canonical
	s.changing(job)
	s.put(next.encoded)
	if documentID, _ := canonical["documentId"].(string); documentID != "" {
		// Losing the carry only means linking again by hand, so it never fails the import.
		_ = evidence.NewMappingStore(project).Carry(documentID, carry)
	}
	if post != nil {
		if err := post(func(percent int, message string) { s.report(job, 85+percent*14/100, message) }); err != nil {
			s.fail(job, err)
			return
		}
	}
	s.report(job, 100, "Manuscript imported")
	s.mu.Lock()
	job.Phase = "success"
	job.Message = "Manuscript imported."
	job.Result = map[string]any{"id": canonical["documentId"], "format": job.Draft.Format, "sourceName": job.Draft.SourceName, "importedAt": canonical["importedAt"]}
	job.ended = time.Now()
	s.mu.Unlock()
}

// Cancel drops an import that has not begun to write; a cancelled job is never committed. While a commit runs, and after one
// that succeeded, it is refused, so that no page can claim to have stopped it (#4940).
func (s *Service) Cancel(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	job := s.jobs[id]
	if job == nil {
		return fmt.Errorf("unknown manuscript import")
	}
	if job.writing || job.Phase == "success" {
		//nolint:staticcheck // a whole sentence the narrator reads, as the designer wrote it
		return errors.New("This import is already writing to the project, so it cannot be stopped.")
	}
	job.Phase = "cancelled"
	job.Message = "Manuscript import cancelled."
	return nil
}

// stagedSuffix names a manuscript that is built and on disk beside manuscript.json, not yet in its place.
const stagedSuffix = ".next"

// stagedImport is an import that is ready to replace the manuscript: the copy of its source in the project and the new
// manuscript.json beside the old one. activate puts it in place; discard, after it or instead of it, removes what was not used.
type stagedImport struct {
	canonical       map[string]any
	encoded         []byte
	target, sources string
	activated       bool
}

func (s *stagedImport) activate() error {
	if err := persist.Rename(s.target+stagedSuffix, s.target); err != nil {
		return fmt.Errorf("could not put the new manuscript in place: %w", err)
	}
	s.activated = true
	return nil
}

func (s *stagedImport) discard() {
	if s.activated {
		return
	}
	// Best effort: the import has already failed with its own reason, and the next one writes over the staged file.
	_ = os.Remove(s.target + stagedSuffix)
	_ = os.RemoveAll(s.sources)
}

// stage copies the source into the project and writes the draft as the narrator corrected it (runCommit has applied the subtitle
// choices), each section as the kind chosen, beside manuscript.json. A failure leaves the project as it was.
func stage(project, source string, draft importer.Draft, kinds map[string]string, report func(percent int, message string)) (_ *stagedImport, err error) {
	if report == nil {
		report = func(int, string) {}
	}
	if project == "" {
		return nil, fmt.Errorf("no project folder to store the manuscript in")
	}
	name := filepath.Base(source)
	info, err := os.Stat(source)
	if err != nil {
		return nil, sourceError(err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("the selected manuscript %s is a folder, not a file", name)
	}
	input, err := os.Open(source)
	if err != nil {
		return nil, sourceError(err)
	}
	defer func() { _ = input.Close() }() // read-only source
	report(15, fmt.Sprintf("Copying %s (%d KB) into the project and computing its checksum", name, info.Size()/1024))
	sourceDir := filepath.Join(project, brand.ProjectFolder, "manuscript", "sources", newID())
	defer func() {
		if err != nil {
			_ = os.RemoveAll(sourceDir) // nothing uses the copy of an import that failed
		}
	}()
	if err := os.MkdirAll(sourceDir, 0o755); err != nil {
		return nil, fmt.Errorf("could not create manuscript storage: %w", err)
	}
	stored := filepath.Join(sourceDir, name)
	output, err := os.OpenFile(stored, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, fmt.Errorf("could not store the selected manuscript: %w", err)
	}
	digest := sha256.New()
	if _, err = io.Copy(io.MultiWriter(output, digest), input); err != nil {
		_ = output.Close() // the copy already failed; report that error
		return nil, fmt.Errorf("could not store the selected manuscript: %w", err)
	}
	if err = output.Close(); err != nil {
		return nil, fmt.Errorf("could not store the selected manuscript: %w", err)
	}
	relative, err := filepath.Rel(project, stored)
	if err != nil {
		return nil, fmt.Errorf("could not locate project-owned manuscript storage: %w", err)
	}
	checksum := hex.EncodeToString(digest.Sum(nil))
	report(40, fmt.Sprintf("Stored the original file (sha256 %s…)", checksum[:12]))
	report(50, fmt.Sprintf("Building the canonical manuscript: %d paragraphs", len(draft.Paragraphs)))
	canonical, err := canonicalize(draft, name, filepath.ToSlash(relative), checksum, kinds)
	if err != nil {
		return nil, err
	}
	report(70, "Writing manuscript.json")
	target := filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json")
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return nil, err
	}
	encoded, err := json.MarshalIndent(canonical, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := persist.WriteFile(target+stagedSuffix, encoded, 0o600); err != nil {
		return nil, fmt.Errorf("could not write the new manuscript: %w", err)
	}
	return &stagedImport{canonical: canonical, encoded: encoded, target: target, sources: sourceDir}, nil
}

func canonicalize(draft importer.Draft, name, storedPath, sha string, kinds map[string]string) (map[string]any, error) {
	kindByTitle := map[string]string{}
	for _, section := range draft.Sections {
		kind := section.ContentKind
		if value, ok := kinds[section.ID]; ok {
			kind = value
		}
		if kind != "narration" && kind != "opening" && kind != "reference" {
			return nil, fmt.Errorf("the selected manuscript section classification is invalid")
		}
		kindByTitle[section.Title] = kind
	}
	// Front matter is never a chapter: its lines are set aside (frontMatter) for the credits to read, and the book is written without it. A
	// book that is nothing but front matter would be an empty manuscript, so then its sections are written as the chapters they are.
	if !hasBookSection(kindByTitle) {
		for title, kind := range kindByTitle {
			if kind == "opening" {
				kindByTitle[title] = "narration"
			}
		}
	}
	chapters := []map[string]any{}
	chapterIndexes := map[string]int{}
	paragraphs := []map[string]any{}
	frontMatter := []string{}
	for _, source := range draft.Paragraphs {
		if kindByTitle[source.Chapter] == "opening" {
			if line := strings.TrimSpace(source.Text); line != "" && len(frontMatter) < maxFrontMatterLines {
				frontMatter = append(frontMatter, line)
			}
			continue
		}
		index, ok := chapterIndexes[source.Chapter]
		if !ok {
			index = len(chapters)
			chapterIndexes[source.Chapter] = index
			chapters = append(chapters, map[string]any{"id": fmt.Sprintf("c-%04d", index+1), "title": source.Chapter, "subtitle": source.ChapterSubtitle, "index": index, "wordCount": 0, "contentKind": kindByTitle[source.Chapter], "sections": []any{}})
		}
		chapter := chapters[index]
		chapter["wordCount"] = chapter["wordCount"].(int) + len(strings.Fields(source.Text))
		chapterID := chapter["id"].(string)
		var sectionID any = nil
		if source.Section != nil && *source.Section != "" {
			sections := chapter["sections"].([]any)
			found := ""
			for _, raw := range sections {
				item := raw.(map[string]any)
				if item["title"] == *source.Section {
					found = item["id"].(string)
				}
			}
			if found == "" {
				found = fmt.Sprintf("%s-s-%03d", chapterID, len(sections)+1)
				sections = append(sections, map[string]any{"id": found, "title": *source.Section})
				chapter["sections"] = sections
			}
			sectionID = found
		}
		paragraph := map[string]any{"id": fmt.Sprintf("p-%06d", len(paragraphs)+1), "index": len(paragraphs), "chapterId": chapterID, "chapterTitle": source.Chapter, "sectionId": sectionID, "text": source.Text, "sourceIndex": source.SourceIndex}
		if len(source.Spans) > 0 {
			paragraph["spans"] = source.Spans
		}
		paragraphs = append(paragraphs, paragraph)
	}
	canonical := map[string]any{"schemaVersion": 1, "documentId": newID(), "importedAt": time.Now().UTC().Format(time.RFC3339Nano), "importer": map[string]any{"format": draft.Format, "version": 1}, "source": map[string]any{"fileName": name, "sha256": sha, "storedPath": storedPath}, "chapters": chapters, "paragraphs": paragraphs}
	if metadata := sourceMetadataFields(draft.SourceMetadata); metadata != nil {
		canonical["sourceMetadata"] = metadata
	}
	if len(frontMatter) > 0 {
		canonical["frontMatter"] = frontMatter
	}
	return canonical, nil
}

// maxFrontMatterLines bounds the front matter kept for the credits: a title page, a copyright page and a dedication are a few dozen lines.
const maxFrontMatterLines = 120

// hasBookSection is whether any section is something other than front matter.
func hasBookSection(kinds map[string]string) bool {
	for _, kind := range kinds {
		if kind != "opening" {
			return true
		}
	}
	return false
}

// sourceMetadataFields renders draft.SourceMetadata
// as a map holding only its non-empty fields, so manuscript.json stays additive: an import with nothing detected, or
// one written before source metadata existed, carries no "sourceMetadata" key at all rather than one full of empty strings.
func sourceMetadataFields(metadata *importer.SourceMetadata) map[string]any {
	if metadata == nil {
		return nil
	}
	fields := map[string]any{}
	set := func(key, value string) {
		if value != "" {
			fields[key] = value
		}
	}
	set("title", metadata.Title)
	set("subtitle", metadata.Subtitle)
	set("author", metadata.Author)
	set("series", metadata.Series)
	if len(fields) == 0 {
		return nil
	}
	return fields
}

// derivedPaths is what a replace or a Clear removes: everything made from the manuscript. The narrator is told of it in one
// sentence (the UI's REPLACE_CLEARS), so a path added here is set against those words first (TestDerivedPathsAreAllAnnounced).
func derivedPaths(project string) []string {
	return []string{filepath.Join(project, "ManuscriptGuide"), filepath.Join(project, "TranscriptCompare"), filepath.Join(project, brand.ProjectFolder, "manuscript-notes.json"), filepath.Join(project, ".narration-last-comparison.json"), filepath.Join(project, filepath.FromSlash(findings.Dir)), evidence.LedgerDir(project), evidence.CacheDir(project), evidence.MappingFile(project), chaptersync.File(project), coverage.Dir(project), stages.DecisionsFile(project), character.Dir(project), proofing.Dir(project), preview.PinFile(project), editing.ChoiceDir(project), editlog.AcceptedFile(project), editlog.CutsFile(project), editlog.WordFxFile(project), editlog.StacksFile(project), editlog.ReplacementsFile(project), bookmarks.File(project), gapreview.File(project), pickuplist.File(project), passagemap.File(project), marks.File(project), scriptprep.File(project), scriptprep.BackupFile(project)}
}

// removeAll is os.RemoveAll, a variable so that a test can make a clear fail half way on every platform (#4952).
var removeAll = os.RemoveAll

func resetDerived(project string) error {
	defer persist.Advance()
	// Findings are anchored to manuscript chapter and paragraph ids, so a
	// replace or Clear that invalidates those ids clears findings too.
	paths := derivedPaths(project)
	backups, err := scriptprep.BackupFiles(project)
	if err != nil {
		return fmt.Errorf("could not clear project data: %w", err)
	}
	for _, path := range append(paths, backups...) {
		if err := errors.Join(removeAll(path), removeAll(path+persist.PreviousSuffix)); err != nil {
			return fmt.Errorf("could not clear project data: %w", err)
		}
	}
	return nil
}

// clearOnlyGroups is what Clear project data removes beyond derivedPaths; the narrator is told of it too (the UI's CLEAR_DATA_SAYS,
// TestClearOnlyPathsAreAllAnnounced). Voice samples are the narrator's own audio and survive a replace, so only Clear removes them
// (docs/reference/data-files.md, Retention terms: Cleared on Clear). The user dictionary is how the narrator decided to say words, which
// a new manuscript does not undo. The old script markup file (prep/markup.json) is no longer read since marks replaced it; an explicit
// clear still removes it. The manuscript goes last, so a clear that failed part way can be run again.
func clearOnlyGroups(project string) [][]string {
	return [][]string{
		{voicesample.Dir(project)},
		{userdictionary.File(project), userdictionary.File(project) + persist.PreviousSuffix},
		{filepath.Join(project, brand.ProjectFolder, "prep", "markup.json")},
		{filepath.Join(project, brand.ProjectFolder, "manuscript")},
	}
}

func (s *Service) Clear() error {
	s.mu.Lock()
	project := s.project
	s.mu.Unlock()
	if project == "" {
		return fmt.Errorf("save the REAPER project first")
	}
	if err := resetDerived(project); err != nil {
		return err
	}
	defer persist.Advance()
	// A group's paths are all attempted before its failure ends the clear (the dictionary and its previous copy).
	for _, group := range clearOnlyGroups(project) {
		var failed error
		for _, path := range group {
			failed = errors.Join(failed, os.RemoveAll(path))
		}
		if failed != nil {
			return fmt.Errorf("could not clear project data: %w", failed)
		}
	}
	return nil
}

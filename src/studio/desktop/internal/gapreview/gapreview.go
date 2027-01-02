// Package gapreview is the narrator's call on a recording-check gap. A check's gaps (coverage.GapLine,
// src/studio/desktop/internal/coverage/gaps.go) are not findings, so there is nothing to accept or ignore until the narrator says so: accepting a gap
// writes one finding through the findings store's public API (analyzer "recording-check", category pickup) and
// records it accepted, so the note is an ordinary Proof note; ignoring writes only a review entry, so the gap reads
// as ignored and stays out of the card's to-review count. Running a check never does either.
//
// Reviews are kept in <app>/coverage/gap-reviews.json, keyed by the chapter, the result's evidence key (the
// ledger record id) and the gap id. A new check run has a new evidence key, so earlier entries stop matching any gap
// and drop out of what is read, but they stay in the file. A check made again because the check itself was updated moves
// them to the same gaps of the new result (carry.go).
package gapreview

import (
	"crypto/sha256"
	"desktop/internal/brand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"desktop/internal/coverage"
	"desktop/internal/findings"
	"desktop/internal/persist"
)

// SchemaVersion is the only gap-reviews.json version this package reads or writes.
const SchemaVersion = 1

// AnalyzerName is Finding.Analyzer of an accepted gap and the folder its findings are saved under.
const AnalyzerName = "recording-check"

// RetakeAnalyzer is Finding.Analyzer of a retake after the last audio (#5114), which the check itself lists: the paragraph
// is heard twice until the narrator settles it, so it is a finding before anyone accepts anything.
const RetakeAnalyzer = "recording-retake"

// UsedKey marks a retake's evidence as standing in the old read's place; UsedOnceKey that it was put there and has not been
// put back, whatever a later check hears.
const (
	UsedKey     = "used"
	UsedOnceKey = "used_once"
)

// what names the file for the narrator in a persist notice or an error.
const what = "recording check review"

// Decision is the narrator's call on one gap.
type Decision string

const (
	// Accepted means the gap became a note.
	Accepted Decision = "accepted"
	// Ignored means the gap is remembered as not worth a note.
	Ignored Decision = "ignored"
)

// ErrNotCurrent is wrapped by the Current function of a chapter whose result is stale or was never made.
var ErrNotCurrent = errors.New("this chapter's recording check is out of date or was never run, so there is nothing to accept or ignore; check the recording again")

// errUnknownGap is the refusal for a gap id the current result does not hold.
var errUnknownGap = errors.New("that gap is not in this chapter's latest recording check")

// idPattern bounds a chapter id before it becomes a findings scope.
var idPattern = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

// File is where a project's gap reviews are kept.
func File(project string) string {
	return filepath.Join(project, brand.ProjectFolder, "coverage", "gap-reviews.json")
}

// Current is a chapter's current check result as this package needs it.
type Current struct {
	// EvidenceKey names the run: it changes with every new check.
	EvidenceKey  string
	ChapterTitle string
	Gaps         []coverage.GapLine
	// Paragraphs are the chapter's paragraph ids in order, so a retake can name its paragraph by number ("¶ 12").
	Paragraphs []string
	// Place answers where a point of an item's audio is on the saved project's timeline and that item's file; nil or
	// false when it is not there.
	Place func(coverage.RegionPosition) (Placed, bool)
}

// Placed is a point of an item's audio on the saved project's timeline.
type Placed struct {
	Seconds float64
	File    string
	// TakeGUID is the item's active take.
	TakeGUID string
	// ItemEnd is the source time the item's played audio ends at.
	ItemEnd float64
}

// Config is what a Service needs.
type Config struct {
	// Project is the project folder; empty means no project is open.
	Project string
	// Current answers the chapter's current result, or an error wrapping ErrNotCurrent when it is stale or absent.
	Current func(chapterID string) (Current, error)
	// Previous answers the gaps of a superseded check an earlier version of the recording check made, false for any
	// other; nil carries nothing over.
	Previous func(recordID string) ([]coverage.GapLine, bool)
	// Findings is the project's findings store.
	Findings *findings.Store
	// Reporter tells the narrator about a file that cannot be read.
	Reporter *persist.Reporter
}

// Service reads and writes a project's gap reviews. It keeps no state: the host builds one per call.
type Service struct {
	config Config
	now    func() time.Time
}

// New returns the service for config.
func New(config Config) *Service { return &Service{config: config, now: time.Now} }

type entry struct {
	ChapterID   string   `json:"chapterId"`
	EvidenceKey string   `json:"evidenceKey"`
	GapID       string   `json:"gapId"`
	Decision    Decision `json:"decision"`
	At          string   `json:"at"`
}

type reviewFile struct {
	SchemaVersion int     `json:"schemaVersion"`
	Reviews       []entry `json:"reviews"`
}

var fileLocks sync.Map

// lockFile serialises every change to one project's file across services built for the same project.
// +checklocksignore
func lockFile(path string) func() {
	lock, _ := fileLocks.LoadOrStore(filepath.Clean(path), &sync.Mutex{})
	mutex, _ := lock.(*sync.Mutex)
	mutex.Lock()
	return mutex.Unlock
}

// Reviews answers the chapter's current gaps that have a review. A stale or absent result has none.
func (s *Service) Reviews(chapterID string) (map[string]Decision, error) {
	reviews := map[string]Decision{}
	if s.config.Project == "" || !idPattern.MatchString(chapterID) {
		return reviews, nil
	}
	current, err := s.config.Current(chapterID)
	if errors.Is(err, ErrNotCurrent) {
		return reviews, nil
	}
	if err != nil {
		return nil, err
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	file, err := s.read()
	if err != nil {
		return nil, err
	}
	for _, review := range file.Reviews {
		if review.ChapterID == chapterID && review.EvidenceKey == current.EvidenceKey && hasGap(current, review.GapID) {
			reviews[review.GapID] = review.Decision
		}
	}
	// A retake is a finding already: what is decided on the finding, here or on Proof, is the only answer.
	for _, gap := range current.Gaps {
		if !gap.AfterLastAudio {
			continue
		}
		retake, err := s.finding(chapterID, current, gap)
		if err != nil {
			return nil, err
		}
		stored, found, err := s.config.Findings.Get(retake.ID)
		if err != nil {
			return nil, err
		}
		delete(reviews, gap.ID)
		switch {
		case found && stored.Review.Status == findings.StatusAccepted:
			reviews[gap.ID] = Accepted
		case found && stored.Review.Status == findings.StatusDismissed:
			reviews[gap.ID] = Ignored
		}
	}
	return reviews, nil
}

// Record lists each retake after the last audio of the chapter's current result as a finding of its own, and marks one an
// earlier check listed and this one did not. A check that finds the same retake again keeps what the narrator decided. heard says
// the check just finished has a retake: without one, and with none listed before, the stored result is not read at all.
func (s *Service) Record(chapterID string, heard bool) (err error) {
	if s.config.Project == "" || !idPattern.MatchString(chapterID) {
		return nil
	}
	// Answers that cannot be carried over are reported, and the retakes are listed all the same.
	carried := s.carry(chapterID)
	defer func() { err = errors.Join(err, carried) }()
	if !heard {
		// A chapter that never had a retake gets no file.
		before, err := s.config.Findings.List(findings.Query{Analyzer: RetakeAnalyzer, ChapterID: chapterID})
		if err != nil || len(before) == 0 {
			return err
		}
	}
	current, err := s.config.Current(chapterID)
	if errors.Is(err, ErrNotCurrent) {
		return nil
	}
	if err != nil {
		return err
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	fresh := []findings.Finding{}
	for _, gap := range current.Gaps {
		if gap.AfterLastAudio {
			finding, err := s.finding(chapterID, current, gap)
			if err != nil {
				return err
			}
			fresh = append(fresh, finding)
		}
	}
	// A check reads the saved project, so what it hears after a retake was used is not the last word: heard after the last
	// audio again, the project may not be saved yet, or the move was undone in the DAW. Either way the note opens, since the
	// paragraph may be said twice. A lasting mark keeps it, so a later check that no longer hears it there settles it again and
	// the old read can still be put back.
	before, err := s.config.Findings.List(findings.Query{Analyzer: RetakeAnalyzer, ChapterID: chapterID, IncludeNotInLatestRun: true})
	if err != nil {
		return err
	}
	decide := map[string]findings.Status{}
	for _, finding := range before {
		used, _ := finding.Evidence[UsedKey].(bool)
		once, _ := finding.Evidence[UsedOnceKey].(bool)
		if !used && !once {
			continue
		}
		heard := slices.IndexFunc(fresh, func(f findings.Finding) bool { return f.ID == finding.ID })
		if heard >= 0 {
			fresh[heard].Evidence[UsedOnceKey] = true
			if used {
				decide[finding.ID] = findings.StatusUnreviewed
			}
			continue
		}
		finding.NotInLatestRun = false
		finding.Evidence = maps.Clone(finding.Evidence)
		finding.Evidence[UsedKey], finding.Evidence[UsedOnceKey] = true, true
		if !used {
			decide[finding.ID] = findings.StatusAccepted
		}
		fresh = append(fresh, finding)
	}
	if _, err := s.config.Findings.SaveAnalyzerFindings(RetakeAnalyzer, chapterID, fresh); err != nil {
		return err
	}
	for _, finding := range fresh {
		status, changed := decide[finding.ID]
		if !changed {
			continue
		}
		var fix []findings.Fix
		if status == findings.StatusAccepted {
			fix = []findings.Fix{findings.FixEdit}
		}
		if _, _, err := s.config.Findings.RecordDecision(finding.ID, finding.EvidenceVersion, status, "", s.now().UTC().Format(time.RFC3339), fix...); err != nil {
			return err
		}
	}
	return nil
}

// Accept turns a gap of the chapter's current result into one note, with the accepted decision, and answers it.
// Accepting the same gap again answers the same finding and writes nothing.
func (s *Service) Accept(chapterID, gapID string) (findings.Finding, error) {
	gap, current, err := s.target(chapterID, gapID)
	if err != nil {
		return findings.Finding{}, err
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	if gap.AfterLastAudio {
		return s.decide(chapterID, current, gap, findings.StatusAccepted)
	}
	file, err := s.read()
	if err != nil {
		return findings.Finding{}, err
	}
	existing := file.find(chapterID, current.EvidenceKey, gapID)
	if existing != nil && existing.Decision == Ignored {
		return findings.Finding{}, errors.New("that gap was ignored; it stays ignored until the recording is checked again")
	}
	finding := gapFinding(chapterID, current, gap)
	if stored, found, err := s.config.Findings.Get(finding.ID); err != nil {
		return findings.Finding{}, err
	} else if found && existing != nil {
		return stored, nil
	}
	if _, err := s.config.Findings.MergeAnalyzerFindings(finding.Analyzer, chapterID, []findings.Finding{finding}); err != nil {
		return findings.Finding{}, err
	}
	stamp := s.now().UTC().Format(time.RFC3339)
	decided, found, err := s.config.Findings.RecordDecision(finding.ID, finding.EvidenceVersion, findings.StatusAccepted, "", stamp)
	if err != nil {
		return findings.Finding{}, err
	}
	if !found {
		return findings.Finding{}, errors.New("the note could not be saved; try again")
	}
	if existing == nil {
		file.Reviews = append(file.Reviews, entry{ChapterID: chapterID, EvidenceKey: current.EvidenceKey, GapID: gapID, Decision: Accepted, At: stamp})
		if err := s.write(file); err != nil {
			return findings.Finding{}, err
		}
	}
	return decided, nil
}

// Ignore remembers that the narrator passed on a gap of the chapter's current result. It makes no note. Ignoring an
// ignored gap again changes nothing.
func (s *Service) Ignore(chapterID, gapID string) error {
	gap, current, err := s.target(chapterID, gapID)
	if err != nil {
		return err
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	if gap.AfterLastAudio {
		_, err := s.decide(chapterID, current, gap, findings.StatusDismissed)
		return err
	}
	file, err := s.read()
	if err != nil {
		return err
	}
	if existing := file.find(chapterID, current.EvidenceKey, gapID); existing != nil {
		if existing.Decision == Accepted {
			return errors.New("that gap is already a note; decide it there")
		}
		return nil
	}
	stamp := s.now().UTC().Format(time.RFC3339)
	file.Reviews = append(file.Reviews, entry{ChapterID: chapterID, EvidenceKey: current.EvidenceKey, GapID: gapID, Decision: Ignored, At: stamp})
	return s.write(file)
}

// decide answers a retake on its finding, which holds the answer alone (no gap-reviews.json entry), so a decision taken back
// on Proof is taken back here too. The other answer is refused, as for any gap: Accept after Ignore, and Ignore after a note.
// The caller holds the file's lock.
func (s *Service) decide(chapterID string, current Current, gap coverage.GapLine, status findings.Status) (findings.Finding, error) {
	finding, err := s.finding(chapterID, current, gap)
	if err != nil {
		return findings.Finding{}, err
	}
	stored, found, err := s.config.Findings.Get(finding.ID)
	if err != nil {
		return findings.Finding{}, err
	}
	if found {
		switch stored.Review.Status {
		case status:
			return stored, nil
		case findings.StatusDismissed:
			return findings.Finding{}, errors.New("this retake was ignored; Reopen its note on Proof to decide again")
		case findings.StatusAccepted:
			return findings.Finding{}, errors.New("this retake is already a note; decide it there")
		}
	}
	if _, err := s.config.Findings.MergeAnalyzerFindings(finding.Analyzer, chapterID, []findings.Finding{finding}); err != nil {
		return findings.Finding{}, err
	}
	decided, found, err := s.config.Findings.RecordDecision(finding.ID, finding.EvidenceVersion, status, "", s.now().UTC().Format(time.RFC3339))
	if err != nil {
		return findings.Finding{}, err
	}
	if !found {
		return findings.Finding{}, errors.New("the note could not be saved; try again")
	}
	return decided, nil
}

// target finds the gap in the chapter's current result, or refuses with a sentence.
func (s *Service) target(chapterID, gapID string) (coverage.GapLine, Current, error) {
	if s.config.Project == "" {
		return coverage.GapLine{}, Current{}, errors.New("open a project first")
	}
	if !idPattern.MatchString(chapterID) {
		return coverage.GapLine{}, Current{}, errUnknownGap
	}
	current, err := s.config.Current(chapterID)
	if err != nil {
		return coverage.GapLine{}, Current{}, err
	}
	for _, gap := range current.Gaps {
		if gap.ID == gapID {
			return gap, current, nil
		}
	}
	return coverage.GapLine{}, Current{}, errUnknownGap
}

func hasGap(current Current, id string) bool {
	for _, gap := range current.Gaps {
		if gap.ID == id {
			return true
		}
	}
	return false
}

func (f reviewFile) find(chapterID, evidenceKey, gapID string) *entry {
	for i := range f.Reviews {
		if r := &f.Reviews[i]; r.ChapterID == chapterID && r.EvidenceKey == evidenceKey && r.GapID == gapID {
			return r
		}
	}
	return nil
}

// sameAudio is how far apart, in seconds of the item's source, two checks may place the ends of one recording.
const sameAudio = 0.5

// finding is gapFinding, and for a retake the id of the one already listed for the same recorded audio, so an answer stays with
// the audio it was given about and never moves to another reading of the same words.
func (s *Service) finding(chapterID string, current Current, gap coverage.GapLine) (findings.Finding, error) {
	finding := gapFinding(chapterID, current, gap)
	if gap.AfterLastAudio {
		describeRetake(&finding, current, gap)
	}
	if !gap.AfterLastAudio || gap.Position == nil || gap.After == nil {
		return finding, nil
	}
	listed, err := s.config.Findings.List(findings.Query{Analyzer: RetakeAnalyzer, ChapterID: chapterID, IncludeNotInLatestRun: true})
	if err != nil {
		return findings.Finding{}, err
	}
	near := func(stored any, now float64) bool {
		at, ok := stored.(float64)
		return ok && math.Abs(at-now) <= sameAudio
	}
	for _, prior := range listed {
		if prior.Manuscript != nil && prior.Manuscript.Expected == finding.Manuscript.Expected && prior.Source.ItemGUID == gap.Position.ItemGUID &&
			prior.Evidence["end_item_guid"] == gap.After.ItemGUID && near(prior.Evidence["source_time"], gap.Position.SourceTime) &&
			near(prior.Evidence["end_source_time"], gap.After.SourceTime) {
			finding.ID = prior.ID
			break
		}
	}
	return finding, nil
}

// describeRetake adds what a retake is listed with: the paragraphs it reads again by number, the word it stops at when it
// stops half way, and where it is on the timeline, so the note can be heard and gone to.
func describeRetake(finding *findings.Finding, current Current, gap coverage.GapLine) {
	first, last := 0, 0
	for number, id := range current.Paragraphs {
		if slices.Contains(gap.ParagraphIDs, id) {
			if first == 0 {
				first = number + 1
			}
			last = number + 1
		}
	}
	if first > 0 {
		finding.Evidence["paragraph"], finding.Evidence["last_paragraph"] = first, last
	}
	if gap.RepeatEnd > gap.RepeatFirst {
		finding.Evidence["first_token"], finding.Evidence["end_token"] = gap.RepeatFirst, gap.RepeatEnd
	}
	if gap.StopsAt != "" {
		finding.Evidence["stops_at"] = gap.StopsAt
	}
	if current.Place == nil || gap.Position == nil || gap.After == nil {
		return
	}
	from, ok := current.Place(*gap.Position)
	if !ok {
		return
	}
	to, ok := current.Place(*gap.After)
	if !ok || to.Seconds < from.Seconds {
		return
	}
	sourceStart, sourceEnd := gap.Position.SourceTime, gap.After.SourceTime
	if gap.After.ItemGUID != gap.Position.ItemGUID {
		sourceEnd = from.ItemEnd
	}
	finding.Source.File, finding.Source.TakeGUID = from.File, from.TakeGUID
	finding.TimeRange = &findings.TimeRange{Start: from.Seconds, End: to.Seconds, SourceStart: &sourceStart, SourceEnd: &sourceEnd}
}

// retakeID names a retake by its recorded audio. Without a place in the audio it cannot be told from another, so it is named by
// the check too and asked about again.
func retakeID(chapterID string, current Current, gap coverage.GapLine) string {
	if gap.Position == nil || gap.After == nil {
		return findings.StableID(RetakeAnalyzer, chapterID, gap.ID, current.EvidenceKey)
	}
	return findings.StableID(RetakeAnalyzer, chapterID, fmt.Sprintf("%s\x00%.2f\x00%s\x00%.2f", gap.Position.ItemGUID, gap.Position.SourceTime, gap.After.ItemGUID, gap.After.SourceTime))
}

// gapFinding builds the finding an accepted gap becomes: a pickup, or a duplicate_read for an extra gap that says the
// chapter text again. Its id is stable over the chapter, the gap and the result's
// evidence key, so accepting twice is one finding and a new check run makes a new one. A retake after the last audio is named
// by its audio instead (retakeID).
func gapFinding(chapterID string, current Current, gap coverage.GapLine) findings.Finding {
	expected := gap.FirstWord
	if gap.LastWord != "" && gap.LastWord != gap.FirstWord {
		expected += " … " + gap.LastWord
	}
	manuscript := findings.Manuscript{ChapterID: chapterID, ChapterTitle: current.ChapterTitle}
	category := findings.CategoryPickup
	if gap.Kind == coverage.GapExtra {
		expected = ""
		if gap.Text != nil {
			manuscript.Recorded = *gap.Text
		}
		// Chapter text said twice is a second take, fixed in the edit (issue #2251 item 30).
		if gap.RepeatOf != nil {
			expected, category = *gap.RepeatOf, findings.CategoryDuplicateRead
		}
	}
	manuscript.Expected = expected
	if len(gap.ParagraphIDs) > 0 {
		manuscript.Span = &findings.Span{ParagraphID: gap.ParagraphIDs[0]}
	}
	evidence := map[string]any{
		"kind": string(gap.Kind), "gap_id": gap.ID, "evidence_key": current.EvidenceKey,
		"token_count": gap.TokenCount, "first_word": gap.FirstWord, "last_word": gap.LastWord,
	}
	if gap.RepeatOf != nil {
		evidence["repeat_of"] = *gap.RepeatOf
	}
	if gap.AfterLastAudio {
		evidence["after_last_audio"] = true
	}
	analyzer, id := AnalyzerName, findings.StableID(AnalyzerName, chapterID, gap.ID, current.EvidenceKey)
	if gap.AfterLastAudio {
		analyzer, id = RetakeAnalyzer, retakeID(chapterID, current, gap)
	}
	source := findings.Source{}
	if gap.Position != nil {
		evidence["item_index"] = gap.Position.ItemIndex
		evidence["source_time"] = gap.Position.SourceTime
		source.ItemGUID = gap.Position.ItemGUID
	}
	if gap.AfterLastAudio && gap.After != nil {
		evidence["end_item_guid"], evidence["end_source_time"] = gap.After.ItemGUID, gap.After.SourceTime
	}
	return findings.Finding{
		SchemaVersion:    findings.SchemaVersion,
		ID:               id,
		Analyzer:         analyzer,
		Source:           source,
		Manuscript:       &manuscript,
		Category:         category,
		Severity:         findings.SeverityInfo,
		Confidence:       gap.Confidence,
		ConfidenceReason: gap.ConfReason,
		EvidenceVersion:  evidenceVersion(gap),
		Evidence:         evidence,
		Review:           findings.ReviewState{Status: findings.StatusUnreviewed},
	}
}

// evidenceVersion hashes what a decision on the gap rests on: its kind, size and words.
func evidenceVersion(gap coverage.GapLine) string {
	text := ""
	if gap.Text != nil {
		text = *gap.Text
	}
	sum := sha256.Sum256([]byte(strings.Join([]string{string(gap.Kind), fmt.Sprint(gap.TokenCount), gap.FirstWord, gap.LastWord, text}, "\x00")))
	return hex.EncodeToString(sum[:8])
}

// read reads gap-reviews.json; the caller holds the file's lock. A corrupt file is kept aside and an empty set
// started; one written by a newer app is refused and never overwritten.
func (s *Service) read() (reviewFile, error) {
	file := reviewFile{SchemaVersion: SchemaVersion, Reviews: []entry{}}
	newer := 0
	var decoded reviewFile
	outcome := s.config.Reporter.ReadJSON(File(s.config.Project), what, persist.NarratorData, func(raw []byte) error {
		var candidate reviewFile
		if err := json.Unmarshal(raw, &candidate); err != nil {
			return err
		}
		if candidate.SchemaVersion > SchemaVersion {
			newer = candidate.SchemaVersion
			return nil
		}
		decoded = candidate
		return nil
	})
	switch outcome {
	case persist.Missing, persist.Quarantined, persist.Healed:
		return file, nil
	case persist.Unreadable:
		return reviewFile{}, fmt.Errorf("your %s file could not be read, so nothing was changed", what)
	}
	if err := persist.CheckVersion(newer, SchemaVersion, what); err != nil {
		return reviewFile{}, err
	}
	if decoded.Reviews != nil {
		file.Reviews = decoded.Reviews
	}
	return file, nil
}

// write replaces gap-reviews.json through a temporary file and a rename; the caller holds the file's lock.
func (s *Service) write(file reviewFile) error {
	file.SchemaVersion = SchemaVersion
	path := File(s.config.Project)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("could not create the project's coverage folder: %w", err)
	}
	encoded, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		return err
	}
	s.config.Reporter.KeepPrevious(path)
	if err := persist.WriteFile(path, encoded, 0o600); err != nil {
		return fmt.Errorf("could not write the %s file: %w", what, err)
	}
	return nil
}

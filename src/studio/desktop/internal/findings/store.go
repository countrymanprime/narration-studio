// Store persistence follows the layout in docs/architecture/findings-contract.md:
// one regenerated JSON file per analyzer and scope (for example a chapter),
// plus a single append-only decision
// history shared by every analyzer. Only the Go host writes here; Lua and the
// Python sidecars never touch this folder. Every write is
// temp-file-then-rename, mirroring transcript.Service.SaveHints.
package findings

import (
	"desktop/internal/brand"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"sync"
	"sync/atomic"

	"desktop/internal/persist"
)

// Dir is the sidecar folder holding every analyzer's findings and the review
// history, relative to the project folder. resetDerived clears it whenever
// the manuscript it is anchored to is replaced or cleared.
const Dir = brand.ProjectFolder + "/findings"

const reviewFileName = "review.json"

// scopeNamePattern keeps analyzer and scope names safe path components: no
// separators, no "..", nothing that could escape Dir.
var scopeNamePattern = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

// Decision is one entry in the append-only review history: a narrator's call
// on a finding, made against a specific EvidenceVersion. The history is
// never edited or pruned; RecordDecision only appends. The latest entry for
// an id is that finding's current decision.
type Decision struct {
	FindingID       string `json:"finding_id"`
	EvidenceVersion string `json:"evidence_version,omitempty"`
	Status          Status `json:"status"`
	Fix             Fix    `json:"fix,omitempty"`
	Note            string `json:"note,omitempty"`
	Timestamp       string `json:"timestamp"`
}

// TypeChoice is one entry in the append-only type history: the narrator's chosen kind for a finding, made
// against a specific EvidenceVersion. An empty Type returns the finding to the analyzer's own word.
// The latest entry for an id wins; a retype is not a Decision and never touches status, note or the counts.
type TypeChoice struct {
	FindingID       string   `json:"finding_id"`
	EvidenceVersion string   `json:"evidence_version,omitempty"`
	Type            NoteType `json:"type"`
	Timestamp       string   `json:"timestamp"`
}

type reviewHistory struct {
	SchemaVersion int           `json:"schema_version"`
	Decisions     []Decision    `json:"decisions"`
	Types         []TypeChoice  `json:"types,omitempty"`
	Thread        []ThreadEntry `json:"thread,omitempty"`
	// Carried names each stored set of findings whose reviews CarryReviews has moved (carry.go).
	Carried []string `json:"carried,omitempty"`
}

// Store persists analyzer findings and narrator decisions for one project.
type Store struct {
	mu       sync.Mutex
	project  string
	reporter atomic.Pointer[persist.Reporter]
	// held is each scope file's decoded findings by path, valid while the file holds the bytes they were decoded from
	// (persist.ReadHeld): a read lists the folders, reads and hashes every file and decodes only the changed ones, whoever changed
	// them. A file that is gone is dropped by the next read of the whole store, and the whole map goes with the Store when the
	// project closes. A held slice is only ever read: a caller that changes an entry clones it first.
	// +checklocks:mu
	held map[string]persist.Held[[]Finding]
}

// NewStore returns a Store rooted at project, the folder holding the .rpp
// and the app's folder in the project.
func NewStore(project string) *Store { return &Store{project: project} }

// SetPersist says where to report a findings file that cannot be read. A nil
// reporter (the default) still refuses to overwrite what it cannot see; it
// just has nowhere to log or notify.
func (s *Store) SetPersist(reporter *persist.Reporter) { s.reporter.Store(reporter) }

func (s *Store) report() *persist.Reporter { return s.reporter.Load() }

func (s *Store) dir() string { return filepath.Join(s.project, filepath.FromSlash(Dir)) }

func (s *Store) reviewPath() string { return filepath.Join(s.dir(), reviewFileName) }

func (s *Store) scopePath(analyzer, scope string) (string, error) {
	if !scopeNamePattern.MatchString(analyzer) {
		return "", fmt.Errorf("analyzer name %q is not a valid folder name", analyzer)
	}
	if !scopeNamePattern.MatchString(scope) {
		return "", fmt.Errorf("scope %q is not a valid file name", scope)
	}
	return filepath.Join(s.dir(), analyzer, scope+".json"), nil
}

// SaveAnalyzerFindings replaces analyzer's findings for scope (for example a
// chapter id) with fresh, merging in the narrator's decision history and
// carrying forward findings the latest run did not reproduce, marked
// NotInLatestRun rather than deleted. A finding whose id and EvidenceVersion
// match an earlier decision keeps that decision; a changed EvidenceVersion
// returns it to unreviewed but keeps the earlier note. It returns the merged
// set as written. Callers validate each fresh Finding themselves; this only
// merges and persists.
func (s *Store) SaveAnalyzerFindings(analyzer, scope string, fresh []Finding) ([]Finding, error) {
	return s.mergeScope(analyzer, scope, fresh, true)
}

// RemoveAnalyzer deletes every finding analyzer saved, in every scope, so the queue no longer lists them: Delete Story Bible data
// uses it for the Story Bible's findings. The review history is append-only and keeps its entries; a later run that makes a finding
// with the same id and evidence version picks its decision up again, as it does after any rebuild.
func (s *Store) RemoveAnalyzer(analyzer string) error {
	if !scopeNamePattern.MatchString(analyzer) || analyzer == "." || analyzer == ".." {
		return fmt.Errorf("analyzer name %q is not a valid folder name", analyzer)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	defer persist.Advance()
	if err := os.RemoveAll(filepath.Join(s.dir(), analyzer)); err != nil {
		return fmt.Errorf("could not remove the %s findings: %w", analyzer, err)
	}
	return nil
}

// MergeAnalyzerFindings adds fresh to analyzer's findings for scope without
// treating the run as a full one: a stored finding the run did not reproduce
// is kept exactly as it was (never marked NotInLatestRun), because an analyzer
// whose runs each cover only part of a scope says nothing about the rest. A
// live read-aloud session is one: the narrator reads some of a
// chapter, so a later session that did not flag a word is no evidence the
// earlier flag went away. Otherwise it merges exactly as SaveAnalyzerFindings
// does: the same id is one finding (the last copy in fresh wins), and a
// decision is kept only while id and EvidenceVersion both match. It returns
// the scope's merged set as written.
func (s *Store) MergeAnalyzerFindings(analyzer, scope string, fresh []Finding) ([]Finding, error) {
	return s.mergeScope(analyzer, scope, fresh, false)
}

// mergeScope writes fresh over scope's stored findings. markAbsent says the
// run was a full one, so a stored finding it did not reproduce is carried
// forward marked NotInLatestRun; otherwise that finding is kept unchanged.
func (s *Store) mergeScope(analyzer, scope string, fresh []Finding, markAbsent bool) ([]Finding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	path, err := s.scopePath(analyzer, scope)
	if err != nil {
		return nil, err
	}
	previous, err := s.readScope(path)
	if err != nil {
		return nil, err
	}
	history, err := s.readHistory()
	if err != nil {
		return nil, err
	}
	latest := latestDecisions(history.Decisions)
	chosen := latestTypes(history.Types)
	threads := foldThreads(history.Thread)

	merged := make([]Finding, 0, len(fresh)+len(previous))
	position := make(map[string]int, len(fresh))
	for _, f := range fresh {
		f = applyThread(applyType(applyDecision(f, latest[f.ID]), chosen[f.ID]), threads[f.ID])
		f.NotInLatestRun = false
		if at, repeated := position[f.ID]; repeated {
			merged[at] = f
			continue
		}
		position[f.ID] = len(merged)
		merged = append(merged, f)
	}
	for _, prior := range previous {
		if _, seen := position[prior.ID]; seen {
			continue
		}
		carried := applyThread(applyType(applyDecision(prior, latest[prior.ID]), chosen[prior.ID]), threads[prior.ID])
		if markAbsent {
			carried.NotInLatestRun = true
		}
		merged = append(merged, carried)
	}
	sortByID(merged)

	if err := writeJSONFile(path, merged); err != nil {
		return nil, err
	}
	return merged, nil
}

// applyDecision folds the narrator's latest call into a finding. Unchanged
// evidence keeps the decision; a materially changed EvidenceVersion returns
// the finding to unreviewed but keeps the earlier note.
func applyDecision(f Finding, decision *Decision) Finding {
	if decision == nil {
		return f
	}
	if decision.EvidenceVersion == f.EvidenceVersion {
		f.Review = ReviewState{Status: decision.Status, Fix: decision.Fix, Note: decision.Note, Timestamp: decision.Timestamp}
		return f
	}
	f.Review = ReviewState{Status: StatusUnreviewed, Note: decision.Note}
	return f
}

// applyType folds the narrator's latest type choice into a finding: kept while the evidence version still
// matches, dropped (the analyzer's word applies) once it changed. Call it after applyDecision, which rebuilds
// the review state.
func applyType(f Finding, choice *TypeChoice) Finding {
	f.Review.Type = ""
	if choice != nil && choice.EvidenceVersion == f.EvidenceVersion {
		f.Review.Type = choice.Type
	}
	return f
}

func latestTypes(history []TypeChoice) map[string]*TypeChoice {
	latest := make(map[string]*TypeChoice, len(history))
	for i := range history {
		choice := history[i]
		latest[choice.FindingID] = &choice
	}
	return latest
}

func latestDecisions(history []Decision) map[string]*Decision {
	latest := make(map[string]*Decision, len(history))
	for i := range history {
		decision := history[i]
		latest[decision.FindingID] = &decision
	}
	return latest
}

// RecordDecision appends the narrator's call to the append-only review
// history and, when a finding with id currently exists in the store,
// applies it immediately so the change is visible without waiting for the
// analyzer to run again. found is false when no stored finding has id yet;
// the decision is still recorded so a later SaveAnalyzerFindings picks it up. chosen is at most one Fix, the one the
// narrator pressed; a caller that asked no such question passes none.
func (s *Store) RecordDecision(id, evidenceVersion string, status Status, note, timestamp string, chosen ...Fix) (finding Finding, found bool, err error) {
	if !validStatus(status) {
		return Finding{}, false, fmt.Errorf("review status %q is not recognised", status)
	}
	var fix Fix
	if len(chosen) > 0 {
		fix = chosen[0]
	}
	if !validFix(status, fix) {
		return Finding{}, false, fmt.Errorf("review fix %q does not go with status %q", fix, status)
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	decision := Decision{FindingID: id, EvidenceVersion: evidenceVersion, Status: status, Fix: fix, Note: note, Timestamp: timestamp}
	history, err := s.readHistory()
	if err != nil {
		return Finding{}, false, err
	}
	// Deciding what is already decided, against the same evidence and with the same note, is not a new line (Q2 of the
	// Proof parity note): the history records changes of mind, and the first decision keeps its time.
	if last := latestDecisions(history.Decisions)[id]; last != nil && last.EvidenceVersion == evidenceVersion && last.Status == status && last.Fix == fix && last.Note == note {
		decision = *last
	} else if history, err = s.appendHistory(func(h *reviewHistory) { h.Decisions = append(h.Decisions, decision) }); err != nil {
		return Finding{}, false, err
	}

	path, findingsInFile, index, err := s.locate(id)
	if err != nil {
		return Finding{}, false, err
	}
	if path == "" {
		return Finding{}, false, nil
	}
	findingsInFile = slices.Clone(findingsInFile) // the held one is never written
	findingsInFile[index] = applyThread(applyType(applyDecision(findingsInFile[index], &decision), latestTypes(history.Types)[id]), foldThreads(history.Thread)[id])
	if err := writeJSONFile(path, findingsInFile); err != nil {
		return Finding{}, false, err
	}
	return findingsInFile[index], true, nil
}

// RecordType appends the narrator's chosen kind for a finding to the review history and, when a
// finding with id exists, applies it so the change shows at once. noteType is one of NoteTypes, or empty to
// return the finding to the analyzer's own word. It never changes status, note or timestamp. found is false
// when no stored finding has id; the entry is still recorded.
func (s *Store) RecordType(id, evidenceVersion string, noteType NoteType, timestamp string) (finding Finding, found bool, err error) {
	if id == "" {
		return Finding{}, false, fmt.Errorf("a finding id is required")
	}
	if noteType != "" && !validNoteType(noteType) {
		return Finding{}, false, fmt.Errorf("finding type %q is not one of the ten types", noteType)
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	choice := TypeChoice{FindingID: id, EvidenceVersion: evidenceVersion, Type: noteType, Timestamp: timestamp}
	if _, err := s.appendHistory(func(h *reviewHistory) { h.Types = append(h.Types, choice) }); err != nil {
		return Finding{}, false, err
	}
	path, findingsInFile, index, err := s.locate(id)
	if err != nil || path == "" {
		return Finding{}, false, err
	}
	findingsInFile = slices.Clone(findingsInFile)
	findingsInFile[index] = applyType(findingsInFile[index], &choice)
	if err := writeJSONFile(path, findingsInFile); err != nil {
		return Finding{}, false, err
	}
	return findingsInFile[index], true, nil
}

// List returns the findings across every analyzer and scope that match
// query, in query's sort order and page (see Page).
func (s *Store) List(query Query) ([]Finding, error) {
	page, err := s.Page(query)
	return page.Findings, err
}

// ListScope is List over one analyzer's file for one scope, so a caller that asks once per line reads that file alone, not
// every findings file of the project (issue 3749).
func (s *Store) ListScope(analyzer, scope string, query Query) ([]Finding, error) {
	if err := query.Validate(); err != nil {
		return nil, err
	}
	path, err := s.scopePath(analyzer, scope)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	group, err := s.readScope(path)
	s.mu.Unlock()
	if err != nil {
		return nil, err
	}
	return pageFrom([][]Finding{group}, query).Findings, nil
}

// Page returns one page of the findings that match query, sorted by its sort
// key with ties broken by chapter id then finding id so paging is stable,
// and the number of matches before paging. It refuses a query Validate
// refuses.
func (s *Store) Page(query Query) (Page, error) {
	if err := query.Validate(); err != nil {
		return Page{}, err
	}
	s.mu.Lock()
	groups, err := s.readAll()
	s.mu.Unlock()
	if err != nil {
		return Page{}, err
	}
	return pageFrom(groups, query), nil
}

// SnapshotWhenAsked is List over one reading of the store, taken at the first ask and kept: for a pass that asks once per
// chapter, which would otherwise read and hash every findings file each time (issue 3749). Take a new one for the next pass.
// The reading is not under the store's lock once taken, and a query is filtered and sorted without it.
func (s *Store) SnapshotWhenAsked() func(Query) ([]Finding, error) {
	read := sync.OnceValues(func() ([][]Finding, error) {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.readAll()
	})
	return func(query Query) ([]Finding, error) {
		if err := query.Validate(); err != nil {
			return nil, err
		}
		groups, err := read()
		if err != nil {
			return nil, err
		}
		return pageFrom(groups, query).Findings, nil
	}
}

// pageFrom is Page over findings already read.
func pageFrom(groups [][]Finding, query Query) Page {
	matched := []Finding{}
	for _, group := range groups {
		for _, f := range group {
			if matches(f, query) {
				matched = append(matched, f)
			}
		}
	}
	sortFindings(matched, query.Sort, query.Descending)
	return Page{Findings: pageOf(matched, query.Offset, query.Limit), Total: len(matched)}
}

// Summary counts the findings the latest run produced by review status (the
// Review page's badge is Unreviewed) and lists the analyzers, categories and
// chapters present, including findings not in the latest run, so the page
// can offer only filters that match something.
func (s *Store) Summary() (Summary, error) {
	s.mu.Lock()
	groups, err := s.readAll()
	s.mu.Unlock()
	if err != nil {
		return Summary{}, err
	}
	return summarize(groups), nil
}

// Get returns the finding with id, across every analyzer and scope.
func (s *Store) Get(id string) (Finding, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	path, findingsInFile, index, err := s.locate(id)
	if err != nil || path == "" {
		return Finding{}, false, err
	}
	return findingsInFile[index], true, nil
}

func matches(f Finding, q Query) bool {
	switch {
	case q.Analyzer != "" && f.Analyzer != q.Analyzer:
		return false
	case q.Category != "" && f.Category != q.Category:
		return false
	case q.Severity != "" && f.Severity != q.Severity:
		return false
	case q.Status != "" && f.Review.Status != q.Status:
		return false
	case q.ChapterID != "" && chapterOf(f) != q.ChapterID:
		return false
	case q.MinConfidence != nil && (f.Confidence == nil || *f.Confidence < *q.MinConfidence):
		return false
	case !q.IncludeNotInLatestRun && f.NotInLatestRun:
		return false
	}
	return true
}

func chapterOf(f Finding) string {
	if f.Manuscript == nil {
		return ""
	}
	return f.Manuscript.ChapterID
}

func sortByID(findings []Finding) {
	sort.Slice(findings, func(i, j int) bool { return findings[i].ID < findings[j].ID })
}

// scopeFiles returns every analyzer/scope JSON path under Dir. A directory
// that does not exist yet (no findings saved for this project) is not an
// error: it means an empty store.
func (s *Store) scopeFiles() ([]string, error) {
	entries, err := persist.ReadDir(s.dir())
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("could not read the findings directory: %w", err)
	}
	var paths []string
	for _, entry := range entries {
		if !entry.IsDir() {
			continue // review.json and anything else at the top level is not a scope file
		}
		analyzerDir := filepath.Join(s.dir(), entry.Name())
		files, err := persist.ReadDir(analyzerDir)
		if err != nil {
			return nil, fmt.Errorf("could not read findings for %s: %w", entry.Name(), err)
		}
		for _, file := range files {
			if !file.IsDir() && filepath.Ext(file.Name()) == ".json" {
				paths = append(paths, filepath.Join(analyzerDir, file.Name()))
			}
		}
	}
	return paths, nil
}

// readAll is every scope file's findings, one held slice a file, in the folders' order. The slices are read-only. The caller
// holds mu.
//
// +checklocks:s.mu
func (s *Store) readAll() ([][]Finding, error) {
	paths, err := s.scopeFiles()
	if err != nil {
		return nil, err
	}
	groups := make([][]Finding, 0, len(paths))
	for _, path := range paths {
		findingsInFile, err := s.readScope(path)
		if err != nil {
			return nil, err
		}
		groups = append(groups, findingsInFile)
	}
	maps.DeleteFunc(s.held, func(path string, _ persist.Held[[]Finding]) bool { return !slices.Contains(paths, path) })
	return groups, nil
}

// locate finds the finding with id across every analyzer and scope file. It
// returns the scope file's full contents and the finding's index in it, so a
// caller can update just that entry and write the whole file back. An empty
// path means id was not found anywhere.
//
// +checklocks:s.mu
func (s *Store) locate(id string) (path string, findingsInFile []Finding, index int, err error) {
	paths, err := s.scopeFiles()
	if err != nil {
		return "", nil, 0, err
	}
	for _, candidate := range paths {
		inFile, err := s.readScope(candidate)
		if err != nil {
			return "", nil, 0, err
		}
		for i, f := range inFile {
			if f.ID == id {
				return candidate, inFile, i, nil
			}
		}
	}
	return "", nil, 0, nil
}

// readScope reads one analyzer/scope file, answering the held findings while its bytes are the ones they were decoded from. It is
// regenerated analyzer output (persist.Disposable): a corrupt file is logged and treated as empty rather than blocking the next
// save, since re-running the analyzer replaces it. The slice is the held one, so a caller that changes it clones it. The caller
// holds mu.
//
// +checklocks:s.mu
func (s *Store) readScope(path string) ([]Finding, error) {
	held := s.held[path]
	result, outcome := persist.ReadHeld(s.report(), path, "findings", persist.Disposable, &held, func(bytes []byte) ([]Finding, error) {
		var decoded []Finding
		if err := json.Unmarshal(bytes, &decoded); err != nil {
			return nil, err
		}
		return decoded, nil
	})
	if s.held == nil {
		s.held = map[string]persist.Held[[]Finding]{}
	}
	s.held[path] = held
	switch outcome {
	case persist.Unreadable:
		return nil, fmt.Errorf("could not read findings file %s", filepath.Base(path))
	case persist.Loaded:
		return result, nil
	}
	return nil, nil
}

// readHistory reads the review history. It is the narrator's own decisions
// (persist.NarratorData): a corrupt file is kept aside and the narrator is
// told, never silently replaced.
func (s *Store) readHistory() (reviewHistory, error) {
	var result reviewHistory
	outcome := s.report().ReadJSON(s.reviewPath(), "findings review history", persist.NarratorData, func(bytes []byte) error {
		var decoded reviewHistory
		if err := json.Unmarshal(bytes, &decoded); err != nil {
			return err
		}
		result = decoded
		return nil
	})
	if outcome == persist.Unreadable {
		return reviewHistory{}, fmt.Errorf("could not read the findings review history")
	}
	return result, nil
}

// appendHistory reads the history, lets add append one entry, and writes it back; it returns what was written.
func (s *Store) appendHistory(add func(*reviewHistory)) (reviewHistory, error) {
	path := s.reviewPath()
	if err := persist.CanOverwrite(path, "findings review history"); err != nil {
		return reviewHistory{}, err
	}
	history, err := s.readHistory()
	if err != nil {
		return reviewHistory{}, err
	}
	add(&history)
	history.SchemaVersion = SchemaVersion
	s.report().KeepPrevious(path)
	if err := writeJSONFile(path, history); err != nil {
		return reviewHistory{}, err
	}
	return history, nil
}

// writeFile is persist.WriteFile; tests replace it to make a save fail.
var writeFile = persist.WriteFile

func writeJSONFile(path string, value any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("could not create the findings directory: %w", err)
	}
	encoded, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	if err := writeFile(path, encoded, 0o600); err != nil {
		return fmt.Errorf("could not write findings: %w", err)
	}
	return nil
}

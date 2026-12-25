package stages

import (
	"desktop/internal/brand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"desktop/internal/persist"
)

// decisionsSchemaVersion is the version every decisions file this package
// writes carries. A file with a higher version was written by a newer app: it
// is refused with a message and never overwritten (persist.CheckVersion).
const decisionsSchemaVersion = 1

// decisionsWhat names the file for the narrator in a notice or an error.
const decisionsWhat = "stage decisions"

// DecisionKind is what the narrator did about a chapter's suggestion.
type DecisionKind string

const (
	// DecisionConfirmed: the narrator confirmed a recommendation, and the
	// chapter's status was set to Target.
	DecisionConfirmed DecisionKind = "confirmed"
	// DecisionDismissed: the narrator dismissed a recommendation; it stays
	// hidden while its basis key is unchanged.
	DecisionDismissed DecisionKind = "dismissed"
	// DecisionReverted: the narrator undid a live confirmation, and the
	// chapter's status was set back from From to Target.
	DecisionReverted DecisionKind = "reverted"
)

// SignalBasis is one signal as it stood when the narrator decided: what the
// basis key covers, plus the signal's reason as a short evidence summary, so
// the record says what was seen without the full evidence list.
type SignalBasis struct {
	ID              string      `json:"id"`
	State           SignalState `json:"state"`
	LedgerRecordIDs []string    `json:"ledgerRecordIds"`
	Fingerprint     string      `json:"fingerprint"`
	Summary         string      `json:"summary"`
}

// Decision is one entry of the append-only decisions list. For a confirmation
// or a dismissal From is the chapter's stage and Target the suggested one; for
// a revert From is the confirmed stage the chapter leaves and Target the stage
// it returns to. BasisKey is the assessment's key (for a revert, the key of the
// confirmation it undoes).
type Decision struct {
	ChapterID string        `json:"chapterId"`
	Kind      DecisionKind  `json:"kind"`
	From      Stage         `json:"from"`
	Target    Stage         `json:"target"`
	BasisKey  string        `json:"basisKey"`
	Basis     []SignalBasis `json:"basis"`
	At        time.Time     `json:"at"`
}

// decisionsFile is stage-decisions.json on disk: every decision for one
// manuscript document. Chapter ids are positional and reset on re-import, so a
// file whose DocumentID is not the current manuscript's is read as empty.
type decisionsFile struct {
	SchemaVersion int        `json:"schemaVersion"`
	DocumentID    string     `json:"documentId"`
	Decisions     []Decision `json:"decisions"`
}

// DecisionsFile is the decisions sidecar's path under a project. It is
// exported so manuscript.resetDerived can clear it on a re-import or Clear.
func DecisionsFile(project string) string {
	return filepath.Join(project, brand.ProjectFolder, "stage-decisions.json")
}

// DecisionStore keeps the narrator's confirmations, dismissals and reverts
// beside the chapter status, never inside it (D4). Writes are a temporary
// file then a rename, under a mutex. The file is the narrator's own work: one
// that cannot be decoded is kept aside and the narrator told, and
// the read that met it returns an error rather than an empty list.
type DecisionStore struct {
	path     string
	mu       sync.Mutex
	reporter *persist.Reporter
	// rename activates a written file; nil is persist.Rename (tests replace it).
	rename func(oldPath, newPath string) error
}

// NewDecisionStore returns the store for project. reporter may be nil.
func NewDecisionStore(project string, reporter *persist.Reporter) *DecisionStore {
	return &DecisionStore{path: DecisionsFile(project), reporter: reporter}
}

// List returns documentID's decisions in the order they were made. A missing
// file, or one kept for another document, is an empty list; a file that cannot
// be read, is corrupt, or was written by a newer app is an error.
func (s *DecisionStore) List(documentID string) ([]Decision, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.readLocked(documentID)
	if err != nil {
		return nil, err
	}
	return slices.Clone(file.Decisions), nil
}

// Append adds decision for documentID. A file kept for another document is
// replaced, since its chapter ids name other chapters.
func (s *DecisionStore) Append(documentID string, decision Decision) error {
	if documentID == "" || decision.ChapterID == "" {
		return errors.New("a stage decision needs a document and a chapter")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.readLocked(documentID)
	if err != nil {
		return err
	}
	file.Decisions = append(slices.Clone(file.Decisions), decision)
	return s.writeLocked(file)
}

// Remove takes back the most recent decision equal to decision: the
// compensating step when the status write that should follow it fails. It
// matches on every identifying field including At (not on Basis), so it relies
// on the caller serializing Append and Remove for a chapter: Service holds its
// mutex across both, so no equal decision can be appended in between.
func (s *DecisionStore) Remove(documentID string, decision Decision) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.readLocked(documentID)
	if err != nil {
		return err
	}
	index := -1
	for i, existing := range slices.Backward(file.Decisions) {
		if sameDecision(existing, decision) {
			index = i
			break
		}
	}
	if index < 0 {
		return nil
	}
	file.Decisions = slices.Delete(slices.Clone(file.Decisions), index, index+1)
	return s.writeLocked(file)
}

func sameDecision(a, b Decision) bool {
	return a.ChapterID == b.ChapterID && a.Kind == b.Kind && a.From == b.From && a.Target == b.Target &&
		a.BasisKey == b.BasisKey && a.At.Equal(b.At)
}

// readLocked reads the file scoped to documentID; s.mu must be held.
func (s *DecisionStore) readLocked(documentID string) (decisionsFile, error) {
	empty := decisionsFile{SchemaVersion: decisionsSchemaVersion, DocumentID: documentID, Decisions: []Decision{}}
	var decoded decisionsFile
	newer := 0
	outcome := s.reporter.ReadJSON(s.path, decisionsWhat, persist.NarratorData, func(raw []byte) error {
		var candidate decisionsFile
		if err := json.Unmarshal(raw, &candidate); err != nil {
			return err
		}
		if candidate.SchemaVersion > decisionsSchemaVersion {
			// Decoded but not ours to read: refused below, never quarantined.
			newer = candidate.SchemaVersion
			return nil
		}
		decoded = candidate
		return nil
	})
	switch outcome {
	case persist.Missing:
		return empty, nil
	case persist.Quarantined, persist.Healed:
		return decisionsFile{}, fmt.Errorf("your %s file could not be read; it was kept aside and a fresh one is started", decisionsWhat)
	case persist.Unreadable:
		return decisionsFile{}, fmt.Errorf("your %s file could not be read", decisionsWhat)
	}
	if err := persist.CheckVersion(newer, decisionsSchemaVersion, decisionsWhat); err != nil {
		return decisionsFile{}, err
	}
	if decoded.DocumentID != documentID {
		return empty, nil
	}
	if decoded.Decisions == nil {
		decoded.Decisions = []Decision{}
	}
	return decoded, nil
}

// writeLocked replaces the file through a temporary file and a rename; s.mu
// must be held, and the caller must have read the file with readLocked, which
// refuses one that exists but cannot be read (persist.CanOverwrite's rule).
func (s *DecisionStore) writeLocked(file decisionsFile) error {
	file.SchemaVersion = decisionsSchemaVersion
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("could not create the app's folder in the project: %w", err)
	}
	bytes, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		return err
	}
	temporary := s.path + ".tmp"
	if err := os.WriteFile(temporary, bytes, 0o600); err != nil {
		return fmt.Errorf("could not write the %s file: %w", decisionsWhat, err)
	}
	rename := persist.Rename
	if s.rename != nil {
		rename = s.rename
	}
	s.reporter.KeepPrevious(s.path)
	if err := rename(temporary, s.path); err != nil {
		return fmt.Errorf("could not activate the %s file: %w", decisionsWhat, err)
	}
	return nil
}

// ReferencedRecordIDs is every ledger record id any decision's basis names, whichever document the file was kept for: a record a
// confirmation or a dismissal stands on is kept by the ledger's retention. A missing file names none. A file that cannot be read, is
// corrupt or was written by a newer app is an error on every call, never an empty set: a caller that deletes by it must stop. It reads
// the file as it is and never moves a corrupt one aside, so a background pass cannot turn the error of one pass into the empty set of
// the next, and does not touch the narrator's file.
func (s *DecisionStore) ReferencedRecordIDs() (map[string]bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, readErr := persist.ReadFile(s.path)
	// A decisions file the stages service moved aside as corrupt (its reads do) leaves a missing file, and the decisions it held are in a
	// kept-aside copy the narrator may restore: the records they name must not go while one is there. The copy is looked for after the read,
	// so a file moved aside between the two is found by this look, and one moved before the read by the same look; the folder is listed,
	// never matched as a pattern, because a project folder's name may hold pattern characters.
	if aside, err := keptAside(s.path); err != nil {
		return nil, fmt.Errorf("your %s file's folder could not be listed: %w", decisionsWhat, err)
	} else if aside != "" {
		return nil, fmt.Errorf("your %s file was kept aside as unreadable (%s); restore or remove it before records are cleaned up", decisionsWhat, aside)
	}
	if errors.Is(readErr, os.ErrNotExist) {
		return map[string]bool{}, nil
	}
	if readErr != nil {
		return nil, fmt.Errorf("your %s file could not be read: %w", decisionsWhat, readErr)
	}
	var decoded decisionsFile
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return nil, fmt.Errorf("your %s file could not be read: %w", decisionsWhat, err)
	}
	if err := persist.CheckVersion(decoded.SchemaVersion, decisionsSchemaVersion, decisionsWhat); err != nil {
		return nil, err
	}
	ids := map[string]bool{}
	for _, decision := range decoded.Decisions {
		for _, signal := range decision.Basis {
			for _, id := range signal.LedgerRecordIDs {
				ids[id] = true
			}
		}
	}
	return ids, nil
}

// listFolder lists a folder; a variable so a test can make the listing fail on every platform.
var listFolder = os.ReadDir

// keptAside is the name of a copy of the decisions file that was moved aside as unreadable ("<name>.corrupt-<stamp>"), or "" when
// there is none. A folder that is not there holds none.
func keptAside(path string) (string, error) {
	entries, err := listFolder(filepath.Dir(path))
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	prefix := filepath.Base(path) + ".corrupt-"
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), prefix) {
			return entry.Name(), nil
		}
	}
	return "", nil
}

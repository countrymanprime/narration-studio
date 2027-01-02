// Package transcript owns the asynchronous Transcript Compare state machine.
// It reaches the DAW only through dawport.ReviewSession (today the versioned
// file bridge; docs/architecture/daw-integration.md#the-daw-port's dawadapter.Review, which it
// replaced); browser polling and SSE are deliberately absent.
package transcript

import (
	"context"
	"desktop/internal/brand"
	"desktop/internal/compare"
	"desktop/internal/comparerun"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"

	"desktop/internal/dawport"
	"desktop/internal/findings"
	"desktop/internal/persist"
	"desktop/internal/process"
	"desktop/internal/settings"
)

type Config struct{ Project, SessionDir, Python, Backend string }
type Service struct {
	mu       sync.RWMutex
	config   Config
	bridge   dawport.ReviewSession // the DAW, the REAPER bridge today (nil with no DAW session); see NewWithReview
	settings *settings.Store
	sidecars *process.Supervisor
	changed  func(map[string]any)
	// +checklocks:mu
	state map[string]any
	// +checklocks:mu
	child *process.Child
	// +checklocks:mu
	progress string
	// +checklocks:mu
	logPath string
	// +checklocks:mu
	logAt int64
	// words is where the sidecar writes the words it heard, and manuscript the canonical manuscript the host builds the
	// markers against (internal/comparerun).
	// +checklocks:mu
	words string
	// +checklocks:mu
	manuscript string
	// chapterID and score are the chapter the run was matched to before it started and the match's score
	// (comparerun.Choose).
	// +checklocks:mu
	chapterID string
	// +checklocks:mu
	score float64
	files atomic.Pointer[persist.Reporter]
	// findingsStore and manuscriptLookup are nil until app.go opts in with
	// SetFindings;
	// every existing caller, including every test in this package, leaves
	// them nil and saveFindings is then a no-op.
	// +checklocks:mu
	findingsStore *findings.Store
	// +checklocks:mu
	manuscriptLookup func() ManuscriptLookup
	// runRecorder is told how each comparison ended (runrecord.go); nil until
	// app.go opts in with SetRunRecorder.
	// +checklocks:mu
	runRecorder func(CompletedRun)
	// equivalences makes AddEquivalencePair's read, check and append one step, so two presses write one group.
	equivalences sync.Mutex
}

// NewWithReview builds the service over any DAW adapter. When there is one it subscribes to the events Transcript Compare
// owns: the COMPARE_* family, and ERROR events for its own run (or with no run, a session-level problem). Other consumers
// of the same bridge subscribe for their own events; nobody reads the log directly.
func NewWithReview(config Config, review dawport.ReviewSession, store *settings.Store, sidecars *process.Supervisor, changed func(map[string]any)) *Service {
	s := &Service{config: config, bridge: review, settings: store, sidecars: sidecars, changed: changed, state: empty()}
	if review != nil {
		review.Subscribe(dawport.Subscription{
			Tags:   []string{"COMPARE_*", "ERROR"},
			Owns:   s.ownsRun,
			Handle: func(event dawport.Event) { s.Handle(event.Fields) },
			// An event of this run that fails its table (bridge/wire.go) is REAPER's script and this app disagreeing about the protocol:
			// the run says so instead of carrying on with a row of zeros.
			Invalid: s.handleInvalid,
		})
	}
	return s
}

// SetPersist says where to log a last-comparison file that cannot be read. It is derived data and heals.
func (s *Service) SetPersist(reporter *persist.Reporter) { s.files.Store(reporter) }

// SetFindings opts this service into producing findings.Finding records on
// every completed comparison. store persists them; lookup is asked once for each
// completed comparison for the manuscript that resolves its chapter and paragraph
// ids, so a lookup that reads the manuscript reads it once for a run and not for
// each finding. lookup, or what it returns, may be nil (every finding then falls
// back to its raw chapter title, flagged unresolved). Called once at service construction,
// the same way SetPersist is; never called means findings are never built.
func (s *Service) SetFindings(store *findings.Store, lookup func() ManuscriptLookup) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.findingsStore, s.manuscriptLookup = store, lookup
}

// handleInvalid ends the run in progress with a message that names the event and the field that could not be read (never a value).
// The advice is the fix for the usual cause: the REAPER script the narrator imported is older or newer than this app.
func (s *Service) handleInvalid(event dawport.Event, reason error) {
	message := fmt.Sprintf("The app's script in REAPER sent a message this app could not read (%v). Import the script from this app's REAPER folder again, then start a new comparison.", reason)
	s.mu.Lock()
	if !runInProgress(s.state) {
		s.mu.Unlock()
		return
	}
	if exportPhase(s.state) == "exporting" {
		s.state["markerExport"] = map[string]any{"phase": "error", "message": message, "added": 0, "skipped": 0}
	} else {
		s.state["phase"], s.state["message"] = "error", message
	}
	snapshot := s.snapshotLocked()
	s.mu.Unlock()
	if s.changed != nil {
		s.changed(snapshot)
	}
}

// ownsRun reports whether runID is the run this service is tracking.
func (s *Service) ownsRun(runID string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	current, _ := s.state["runId"].(string)
	return runID != "" && runID == current
}
func empty() map[string]any {
	return map[string]any{
		"runId": nil, "phase": "idle", "percent": 0, "message": "Select a track in REAPER, then start a comparison.",
		"logs": []string{}, "chapters": []string{}, "rows": []map[string]any{}, "diff": "", "summary": "", "trackName": nil, "audioItemCount": nil, "completedAt": nil, "projectChangeCount": nil,
		"markerExport": map[string]any{"phase": "idle", "message": "", "added": 0, "skipped": 0}, "elapsed": 0,
	}
}
func clone(value map[string]any) map[string]any {
	bytes, _ := json.Marshal(value)
	var result map[string]any
	_ = json.Unmarshal(bytes, &result)
	return result
}

// +checklocksread:s.mu
func (s *Service) snapshotLocked() map[string]any {
	result := clone(s.state)
	if start, ok := s.state["startedAt"].(time.Time); ok {
		result["elapsed"] = time.Since(start).Seconds()
	}
	delete(result, "startedAt")
	delete(result, "options")
	delete(result, "manifest")
	delete(result, "output")
	delete(result, "diffPath")
	if rows, ok := result["rows"].([]any); ok {
		for _, row := range rows {
			if fields, ok := row.(map[string]any); ok {
				delete(fields, rowItemGUID)
				delete(fields, rowTakeGUID)
				delete(fields, rowTrackGUID)
			}
		}
	}
	return result
}
func (s *Service) Snapshot() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.snapshotLocked()
}
func (s *Service) notify() {
	if s.changed != nil {
		s.changed(s.Snapshot())
	}
}

func (s *Service) Start(options map[string]string) error {
	if s.config.Project == "" || !exists(filepath.Join(s.config.Project, brand.ProjectFolder, "manuscript", "manuscript.json")) {
		return fmt.Errorf("save the REAPER project and import a manuscript first")
	}
	hintsPath := filepath.Join(s.config.Project, "TranscriptCompare", "vocabulary_hints.txt")
	if err := os.MkdirAll(filepath.Dir(hintsPath), 0o755); err != nil {
		return fmt.Errorf("could not prepare Transcript Compare storage: %w", err)
	}
	if err := os.WriteFile(hintsPath, []byte(strings.TrimSpace(options["hints"])), 0o600); err != nil {
		return fmt.Errorf("could not write vocabulary hints: %w", err)
	}
	s.mu.Lock()
	phase, _ := s.state["phase"].(string)
	if phase == "preparing" || phase == "running" {
		s.mu.Unlock()
		return fmt.Errorf("a comparison is already running")
	}
	runID := fmt.Sprintf("%d000", time.Now().UnixMilli())
	s.state = empty()
	s.state["runId"], s.state["phase"], s.state["message"], s.state["startedAt"], s.state["options"] = runID, "preparing", "Preparing the selected REAPER audio…", time.Now(), options
	s.mu.Unlock()
	if s.bridge == nil {
		return fmt.Errorf("the REAPER bridge is unavailable")
	}
	// The app's project folder, which need not hold the .rpp: Start has just checked its
	// manuscript in, so REAPER reads that one and writes the diffs beside it.
	if err := s.bridge.PrepareReview(runID, s.config.Project); err != nil {
		s.fail(err.Error())
		return err
	}
	s.notify()
	return nil
}
func (s *Service) Cancel() {
	s.mu.Lock()
	phase, _ := s.state["phase"].(string)
	if phase == "preparing" || phase == "need_chapter" {
		s.state["phase"] = "cancelled"
	}
	s.state["message"] = "Cancellation requested…"
	progress := s.progress
	s.mu.Unlock()
	if progress != "" {
		_ = os.WriteFile(progress+".cancel", []byte("cancel"), 0o600)
	}
	s.notify()
}
func (s *Service) Reset() error {
	s.mu.Lock()
	phase, _ := s.state["phase"].(string)
	if phase == "preparing" || phase == "running" {
		s.mu.Unlock()
		return fmt.Errorf("cancel the active comparison before starting a new one")
	}
	s.state, s.child, s.progress, s.logPath, s.logAt = empty(), nil, "", "", 0
	s.mu.Unlock()
	s.notify()
	return nil
}
func (s *Service) LastCompleted() map[string]any {
	var result map[string]any
	s.files.Load().ReadJSON(filepath.Join(s.config.Project, ".narration-last-comparison.json"), "last comparison", persist.Disposable, func(bytes []byte) error {
		if len(bytes) == 0 {
			return nil
		}
		return json.Unmarshal(bytes, &result)
	})
	return result
}

// LoadHints reads the accepted vocabulary hints. No file yet is an empty list;
// a file that cannot be read or is not a JSON list of strings is an error, so
// the Proofing page can say the saved hints were not loaded instead of showing
// an empty box as if none had ever been saved.
func (s *Service) LoadHints() ([]string, error) {
	if s.config.Project == "" {
		return []string{}, nil
	}
	bytes, err := os.ReadFile(filepath.Join(s.config.Project, "TranscriptCompare", "vocab_hints.json"))
	if errors.Is(err, fs.ErrNotExist) {
		return []string{}, nil
	}
	if err != nil {
		return []string{}, fmt.Errorf("could not read the saved vocabulary hints: %w", err)
	}
	var result []string
	if err := json.Unmarshal(bytes, &result); err != nil {
		return []string{}, fmt.Errorf("the saved vocabulary hints file is not a valid list: %w", err)
	}
	if result == nil {
		result = []string{}
	}
	return result, nil
}

// Hints is LoadHints for callers that can carry on without the saved list.
func (s *Service) Hints() []string {
	hints, _ := s.LoadHints()
	return hints
}
func (s *Service) SaveHints(values []string) error {
	if s.config.Project == "" {
		return fmt.Errorf("select a manuscript first")
	}
	seen := map[string]string{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" {
			if _, ok := seen[strings.ToLower(value)]; !ok {
				seen[strings.ToLower(value)] = value
			}
		}
	}
	result := make([]string, 0, len(seen))
	for _, value := range seen {
		result = append(result, value)
	}
	sort.Slice(result, func(i, j int) bool { return strings.ToLower(result[i]) < strings.ToLower(result[j]) })
	path := filepath.Join(s.config.Project, "TranscriptCompare", "vocab_hints.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	bytes, _ := json.Marshal(result)
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, bytes, 0o600); err != nil {
		return err
	}
	// The page tells the narrator that saving replaces a list that could not be loaded, so keep that file beside the new one rather
	// than destroying it: only once the new list is written, and with no copy nothing is replaced.
	if _, loadErr := s.LoadHints(); loadErr != nil {
		if err := persist.Rename(path, path+".corrupt"); err != nil && !errors.Is(err, fs.ErrNotExist) {
			_ = os.Remove(tmp)
			return fmt.Errorf("the old hints file could not be set aside: %w", err)
		}
	}
	return persist.Rename(tmp, path)
}

// sentence makes an error whose text is a sentence for the narrator, shown as written in Proof's toast, so it starts with a capital and
// ends with a full stop: ST1005's rule is for errors wrapped into other messages.
func sentence(format string, args ...any) error { return fmt.Errorf(format, args...) }

// errNotOneWordMisread is the refusal for anything but one word read as one other word.
var errNotOneWordMisread = sentence("Only a note where one word was read as one or two other words can be treated as the same word in later checks.")

// errNoProject is the refusal with no project open: there is no folder for the equivalences file.
var errNoProject = sentence("Open a project before treating two words as the same.")

// AddEquivalence makes later comparisons count a one-word misread as a match: id is a Transcript Compare note's finding id
// (Proof, #2736), which outlives the session, or a row id of this session's run. The note's decision is not changed.
func (s *Service) AddEquivalence(id string) (string, error) {
	s.mu.RLock()
	rows, _ := s.state["rows"].([]map[string]any)
	var wanted map[string]any
	for _, row := range rows {
		if row["id"] == id {
			wanted = row
			break
		}
	}
	store := s.findingsStore
	s.mu.RUnlock()
	if wanted != nil {
		doc, _ := wanted["docText"].(string)
		audio, _ := wanted["audioText"].(string)
		if wanted["kind"] != "MISREAD" || !oneWord(doc) || !oneWord(audio) {
			return "", errNotOneWordMisread
		}
		return s.AddEquivalencePair(doc, audio)
	}
	if store == nil {
		return "", errNotOneWordMisread
	}
	finding, found, err := store.Get(id)
	if err != nil {
		return "", err
	}
	doc, audio, ok := OneWordMisread(finding)
	if !found || !ok {
		return "", errNotOneWordMisread
	}
	return s.AddEquivalencePair(doc, audio)
}

// OneWordMisread is the script word and the heard word of a Transcript Compare note that read one word as one other word; ok is
// false for any other note. Proof offers the equivalence button on the same notes (src/studio/ui/src/components/proof/inspector/equivalence.ts).
func OneWordMisread(finding findings.Finding) (doc, audio string, ok bool) {
	if finding.Analyzer != AnalyzerName || finding.Category != findings.CategoryTranscriptDiscrepancy || finding.Manuscript == nil {
		return "", "", false
	}
	if kind, _ := finding.Evidence["kind"].(string); kind != "MISREAD" {
		return "", "", false
	}
	doc, audio = finding.Manuscript.Expected, finding.Manuscript.Recorded
	return doc, audio, oneWord(doc) && oneOrTwoWords(audio) && !strings.ContainsAny(doc+audio, ",#") && compare.PyLower(doc) != compare.PyLower(audio)
}

// oneWord is a word the equivalences file can hold as one member of a group: something is left after the parser's own stripping,
// and there is no Unicode space, control character or byte-order mark inside it (qa B4 on #2807), so what is written is what the
// comparison reads.
func oneWord(word string) bool {
	if compare.PyStrip(word) == "" {
		return false
	}
	for _, r := range word {
		if unicode.IsSpace(r) || unicode.IsControl(r) || compare.IsPySpace(r) || r == '\ufeff' {
			return false
		}
	}
	return true
}

// oneOrTwoWords is a heard word the file can hold: one word, or one heard as two with a single space between (#3780).
func oneOrTwoWords(heard string) bool {
	first, second, two := strings.Cut(heard, " ")
	return oneWord(first) && (!two || oneWord(second))
}

// AddEquivalencePair appends doc and audio as one group to TranscriptCompare/equivalences.csv. A pair a group of the file already
// holds (either order, any case, as compare.LoadEquivalenceGroups reads it) is not written again, so a second press is harmless.
func (s *Service) AddEquivalencePair(doc, audio string) (string, error) {
	if !oneWord(doc) || !oneOrTwoWords(audio) {
		return "", errNotOneWordMisread
	}
	// A comma would start another word of the group and # a comment, so either would write a group the narrator did not mean.
	if strings.ContainsAny(doc+audio, ",#") {
		return "", sentence("%s = %s cannot be written to the equivalences file: a word there cannot hold a comma or #.", doc, audio)
	}
	// The same word in another case is already one word to the comparison, so a group of the two would change nothing.
	if compare.PyLower(doc) == compare.PyLower(audio) {
		return "", sentence("%s and %s differ only in case, which later checks already ignore.", doc, audio)
	}
	if s.config.Project == "" {
		return "", errNoProject
	}
	s.equivalences.Lock()
	defer s.equivalences.Unlock()
	path := filepath.Join(s.config.Project, "TranscriptCompare", "equivalences.csv")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", err
	}
	raw, err := os.ReadFile(path)
	// A file saved without a final line break (Notepad, many editors) would have the pair glued onto its last line, or swallowed by a
	// comment there (qa B1 on #2807), so the pair then starts a line of its own.
	lead := ""
	if len(raw) > 0 && raw[len(raw)-1] != '\n' && raw[len(raw)-1] != '\r' {
		lead = "\n"
	}
	switch {
	case os.IsNotExist(err):
		if err = os.WriteFile(path, []byte("# Transcript Compare - custom word equivalences\n# One comma-separated group per line.\n"), 0o600); err != nil {
			return "", err
		}
	case err != nil:
		return "", err
	default:
		canon := compare.BuildCanon(compare.LoadEquivalenceGroups(string(raw)))
		// The canon is keyed without a word's edge apostrophes or spaces (compare.BuildCanon).
		a, aOK := canon[compare.CanonKey(compare.PyLower(doc))]
		b, bOK := canon[compare.CanonKey(compare.PyLower(audio))]
		if aOK && bOK && a == b {
			return fmt.Sprintf("Already treated as the same: %s = %s", doc, audio), nil
		}
	}
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return "", err
	}
	if _, err = fmt.Fprintf(file, "%s%s, %s\n", lead, doc, audio); err != nil {
		_ = file.Close() // the write already failed; report that error
		return "", err
	}
	// A failed close can be a deferred write failure (full disk, a synced folder), so report it.
	if err = file.Close(); err != nil {
		return "", err
	}
	return fmt.Sprintf("Added equivalence: %s = %s", doc, audio), nil
}
func (s *Service) Export() error {
	s.mu.Lock()
	phase, _ := s.state["phase"].(string)
	runID, _ := s.state["runId"].(string)
	output, _ := s.state["output"].(string)
	export, _ := s.state["markerExport"].(map[string]any)
	pending := 0
	if rows, ok := s.state["rows"].([]map[string]any); ok {
		for _, row := range rows {
			if row["markerState"] == "pending" {
				pending++
			}
		}
	}
	if phase != "success" || runID == "" || output == "" {
		s.mu.Unlock()
		return fmt.Errorf("run a comparison in this session before exporting its markers")
	}
	if export["phase"] == "exporting" {
		s.mu.Unlock()
		return fmt.Errorf("marker export is already in progress")
	}
	if pending == 0 {
		s.mu.Unlock()
		return fmt.Errorf("there are no new markers ready to export")
	}
	s.state["markerExport"] = map[string]any{"phase": "exporting", "message": fmt.Sprintf("Exporting %d marker%s to REAPER…", pending, plural(pending)), "added": 0, "skipped": 0}
	s.mu.Unlock()
	if s.bridge == nil {
		s.fail("The REAPER bridge is unavailable.")
		return fmt.Errorf("the REAPER bridge is unavailable")
	}
	misread, _ := s.settings.Effective("TranscriptCompare", "color_misread", "FF4040")
	skipped, _ := s.settings.Effective("TranscriptCompare", "color_skipped", "FFC000")
	extra, _ := s.settings.Effective("TranscriptCompare", "color_extra", "40A0FF")
	if err := s.bridge.ExportFindings(runID, output, dawport.MarkerColors{Misread: misread, Skipped: skipped, Extra: extra}); err != nil {
		s.fail(err.Error())
		return err
	}
	s.notify()
	return nil
}

// Drain delivers the events REAPER has appended since the last call, to this service and to every other consumer
// subscribed to the same bridge.
func (s *Service) Drain() error {
	if s.bridge == nil {
		return nil
	}
	return s.bridge.Dispatch()
}
func (s *Service) Handle(fields []string) {
	if len(fields) == 0 {
		return
	}
	if fields[0] == "COMPARE_PREPARED" {
		s.handlePrepared(fields)
		return
	}
	s.mu.Lock()
	if !s.acceptsLocked(fields) {
		s.mu.Unlock()
		return
	}
	changed := false
	var ended CompletedRun
	switch fields[0] {
	case "COMPARE_MARKER":
		if len(fields) >= 9 && s.state["phase"] == "inspecting" {
			rows := s.state["rows"].([]map[string]any)
			doc, audio := fields[5], fields[6]
			row := map[string]any{"id": fields[2], "kind": fields[3], "name": fields[4], "docText": doc, "audioText": audio, "projectTime": floatAt(fields, 7), "itemIndex": intAt(fields, 8), "srcpos": floatAt(fields, 15), "chapter": textAt(fields, 9), "paragraph": intAt(fields, 10), "scriptContext": fallback(textAt(fields, 11), doc), "audioContext": fallback(textAt(fields, 12), audio), "markerState": fallback(textAt(fields, 13), "pending"), "existingMarkerName": textAt(fields, 14)}
			// The REAPER identity a current script appends (empty from an older one). It feeds the
			// findings adapter and stays out of the snapshot (snapshotLocked), so the Transcript page's rows are unchanged.
			row[rowItemGUID], row[rowTakeGUID], row[rowTrackGUID] = textAt(fields, 16), textAt(fields, 17), textAt(fields, 18)
			s.state["rows"] = append(rows, row)
			changed = true
		}
	case "COMPARE_INSPECTED":
		if len(fields) >= 5 && s.state["phase"] == "inspecting" {
			summary := fields[2]
			if existing := intAt(fields, 4); existing > 0 {
				summary += fmt.Sprintf(" %d already marked.", existing)
			}
			s.state["phase"], s.state["percent"], s.state["summary"], s.state["message"], s.state["completedAt"] = "success", 100, summary, "Comparison complete — review discrepancies before exporting markers.", time.Now().UTC().Format(time.RFC3339Nano)
			changed = true
		}
	case "COMPARE_EXPORT_MARKER":
		if len(fields) >= 4 && exportPhase(s.state) == "exporting" {
			if rows, ok := s.state["rows"].([]map[string]any); ok {
				for _, row := range rows {
					if row["id"] == fields[2] {
						row["markerState"], row["existingMarkerName"] = textAt(fields, 3), textAt(fields, 4)
						changed = true
					}
				}
			}
		}
	case "COMPARE_EXPORTED":
		if len(fields) >= 4 && exportPhase(s.state) == "exporting" {
			added, skipped := intAt(fields, 2), intAt(fields, 3)
			s.state["markerExport"] = map[string]any{"phase": "complete", "added": added, "skipped": skipped, "message": fmt.Sprintf("Exported %d marker%s; skipped %d existing.", added, plural(added), skipped)}
			changed = true
		}
	case "ERROR":
		message := "REAPER integration failed."
		if len(fields) > 2 {
			message = fields[2]
		}
		if exportPhase(s.state) == "exporting" {
			s.state["markerExport"] = map[string]any{"phase": "error", "message": message, "added": 0, "skipped": 0}
		} else {
			if phase, _ := s.state["phase"].(string); runPhases[phase] {
				ended = s.completedRunLocked(RunFailed)
			}
			s.state["phase"], s.state["message"] = "error", message
		}
		changed = true
	}
	if changed && fields[0] == "COMPARE_INSPECTED" {
		ended = s.completedRunLocked(RunComplete)
	}
	snapshot := s.snapshotLocked()
	s.mu.Unlock()
	if changed {
		if fields[0] == "COMPARE_INSPECTED" || fields[0] == "COMPARE_EXPORTED" {
			s.persist(snapshot)
		}
		if fields[0] == "COMPARE_INSPECTED" {
			s.saveFindings()
		}
		if ended.Outcome != "" {
			s.recordRun(ended)
		}
		if s.changed != nil {
			s.changed(snapshot)
		}
	}
}

// saveFindings converts this run's rows into shared findings and persists
// them. It is
// best-effort: a problem here is reported through the same channel as any
// other derived-data failure (SetPersist's reporter) but never fails the
// comparison the narrator is looking at, and it is a no-op until app.go
// opts in with SetFindings.
func (s *Service) saveFindings() {
	s.mu.RLock()
	store, takeLookup := s.findingsStore, s.manuscriptLookup
	rows, _ := s.state["rows"].([]map[string]any)
	output, _ := s.state["output"].(string)
	runID, _ := s.state["runId"].(string)
	summary, _ := s.state["summary"].(string)
	options, _ := s.state["options"].(map[string]string)
	project := s.config.Project
	sessionDir := s.config.SessionDir
	s.mu.RUnlock()
	if store == nil || output == "" {
		return
	}
	var lookup ManuscriptLookup
	if takeLookup != nil {
		lookup = takeLookup()
	}
	if len(rows) == 0 {
		s.saveCleanRun(store, lookup, runChapterTitle(nil, summary, options))
		return
	}
	manifestPath := filepath.Join(sessionDir, "manifest_"+runID+".txt")
	grouped, err := BuildFindings(rows, output, manifestPath, findings.Project{Path: project, OutputPath: output}, lookup)
	if err != nil {
		s.files.Load().Warn("findings_build_failed", fmt.Sprintf("Transcript Compare findings were not built: %v", err))
		return
	}
	for scope, fresh := range grouped {
		valid := make([]findings.Finding, 0, len(fresh))
		for _, f := range fresh {
			if verr := f.Validate(); verr != nil {
				s.files.Load().Warn("findings_invalid", fmt.Sprintf("Transcript Compare produced an invalid finding, skipped: %v", verr))
				continue
			}
			valid = append(valid, f)
		}
		if len(valid) == 0 {
			continue
		}
		// A review made on a flag an earlier version wrote with its quote marks moves to the flag as written now.
		if err := store.CarryReviews(analyzerName, scope, valid, quoteMarks); err != nil {
			s.files.Load().Warn("findings_save_failed", fmt.Sprintf("Transcript Compare findings were not saved: %v", err))
			continue
		}
		if _, err := store.SaveAnalyzerFindings(analyzerName, scope, valid); err != nil {
			s.files.Load().Warn("findings_save_failed", fmt.Sprintf("Transcript Compare findings were not saved: %v", err))
		}
	}
}

// saveCleanRun records a complete comparison that found nothing as a full run
// of its chapter (the proofing readiness signals read it): the chapter's
// earlier findings are kept, marked not_in_latest_run, exactly as a run with
// rows does to the rows it did not reproduce. Readers that roll findings up
// resolve such a finding only when the run covered its audio. A run whose
// chapter title is unknown, or is shared by several chapters, saves nothing.
func (s *Service) saveCleanRun(store *findings.Store, lookup ManuscriptLookup, title string) {
	if lookup == nil || title == "" {
		return
	}
	chapterID, ambiguous, ok := lookup.ChapterIDByTitle(title)
	if !ok || ambiguous {
		return
	}
	if _, err := store.SaveAnalyzerFindings(analyzerName, scopeFor(chapterID), nil); err != nil {
		s.files.Load().Warn("findings_save_failed", fmt.Sprintf("Transcript Compare findings were not saved: %v", err))
	}
}

// acceptsLocked says whether an event belongs to the run in progress. Every event carries its run ID as its first
// argument and is ignored when that is not this run's. An ERROR is ERROR|run|message; with an empty run (a
// session-level problem, such as an unsupported protocol) it belongs to whatever run is in progress, and an ERROR
// without a message is the older, unattributed shape and is ignored.
// +checklocksread:s.mu
func (s *Service) acceptsLocked(fields []string) bool {
	runID, _ := s.state["runId"].(string)
	if fields[0] == "ERROR" {
		if len(fields) < 3 {
			return false
		}
		if fields[1] == "" {
			return runInProgress(s.state)
		}
		return fields[1] == runID
	}
	return len(fields) <= 1 || fields[1] == runID
}

func runInProgress(state map[string]any) bool {
	switch state["phase"] {
	case "preparing", "running", "need_chapter", "inspecting":
		return true
	}
	return exportPhase(state) == "exporting"
}

func (s *Service) handlePrepared(fields []string) {
	if len(fields) < 6 {
		return
	}
	s.mu.Lock()
	if fields[1] != s.state["runId"] || s.state["phase"] != "preparing" {
		s.mu.Unlock()
		return
	}
	s.state["manifest"], s.state["diffPath"], s.state["trackName"] = fields[2], fields[5], fields[4]
	s.state["audioItemCount"] = intAt(fields, 6)
	// REAPER's edit counter as the audio was listed: the baseline the "changed since comparison" label compares a later
	// project_state count against. An older script, or a REAPER without the call, sends none.
	if len(fields) > 7 && fields[7] != "" {
		s.state["projectChangeCount"] = intAt(fields, 7)
	}
	options, _ := s.state["options"].(map[string]string)
	runID, _ := s.state["runId"].(string)
	s.mu.Unlock()
	output := filepath.Join(s.config.SessionDir, "results_"+runID+".txt")
	words := filepath.Join(s.config.SessionDir, "words_"+runID+".txt")
	progress := filepath.Join(s.config.SessionDir, "progress_"+runID+".txt")
	logPath := filepath.Join(s.config.SessionDir, "log_"+runID+".txt")
	// The chapter is chosen here, before any audio is decoded, as the sidecar chose it before it transcribed: a name that
	// matches no chapter asks for one without starting a process.
	tokenizer, chapters, err := comparerun.LoadChapters(fields[3])
	if err != nil {
		s.fail(err.Error())
		return
	}
	chapter, score, err := comparerun.Choose(tokenizer, chapters, fields[4], option(options, "chapterTitle", ""))
	var need comparerun.NeedChapter
	if errors.As(err, &need) {
		appendRunLog(logPath, "No confident chapter match - asking for an explicit selection.")
		s.mu.Lock()
		s.state["phase"], s.state["chapters"], s.state["message"] = "need_chapter", need.Candidates, need.Error()
		s.mu.Unlock()
		s.notify()
		return
	}
	if err != nil {
		s.fail(err.Error())
		return
	}
	if option(options, "chapterTitle", "") != "" {
		appendRunLog(logPath, fmt.Sprintf("Using explicitly-selected chapter '%s'", comparerun.ChapterName(chapter)))
	} else {
		appendRunLog(logPath, fmt.Sprintf("Matched track '%s' to chapter '%s' (score=%s)", fields[4], comparerun.ChapterName(chapter), strconv.FormatFloat(score, 'f', 3, 64)))
	}
	args := []string{"--manifest", fields[2], "--manuscript", fields[3], "--out", words, "--model", option(options, "model", "small"), "--progress", progress, "--log", logPath}
	if s.config.Backend != "" {
		args = append([]string{s.config.Backend}, args...)
	}
	if modelDir := option(options, "modelDir", ""); modelDir != "" {
		args = append(args, "--model-dir", modelDir)
	}
	if chunk := option(options, "chunk", ""); validNumber(chunk) {
		workers := option(options, "workers", "0")
		if workers == "" || workers == "Auto" {
			workers = "0"
		}
		args = append(args, "--chunk-seconds", chunk, "--parallel-workers", workers)
	}
	if s.config.Python == "" || s.sidecars == nil {
		s.fail("Configure the Transcript Compare executable before continuing.")
		return
	}
	child, err := s.sidecars.Start(context.Background(), s.config.Python, args...)
	if err != nil {
		s.fail(err.Error())
		return
	}
	s.mu.Lock()
	s.child, s.progress, s.logPath, s.logAt, s.words, s.manuscript = child, progress, logPath, 0, words, fields[3]
	s.chapterID, s.score = chapter.ID, score
	s.state["phase"], s.state["message"], s.state["output"] = "running", "Launching transcript backend…", output
	s.mu.Unlock()
	s.notify()
}
func (s *Service) Poll() {
	s.mu.RLock()
	phase, _ := s.state["phase"].(string)
	progress, logPath, child := s.progress, s.logPath, s.child
	s.mu.RUnlock()
	if phase != "running" {
		return
	}
	changed := false
	if bytes, err := os.ReadFile(progress); err == nil {
		lines := strings.Split(strings.TrimSpace(string(bytes)), "\n")
		stage, pct, message, parseErr := process.ParseProgress(lines[len(lines)-1])
		if parseErr != nil {
			// Keep the last good progress: the old code read a bad percent as 0 and moved the bar back.
			s.files.Load().Warn("progress_line_ignored", fmt.Sprintf("Transcript Compare progress line ignored: %v", parseErr))
		} else {
			s.mu.Lock()
			s.state["percent"] = pct
			if message != "" {
				s.state["message"] = message
			} else {
				s.state["message"] = stage
			}
			switch stage {
			case "CANCELLED":
				s.state["phase"] = "cancelled"
			case "ERROR":
				s.state["phase"] = "error"
			}
			s.mu.Unlock()
			changed = true
		}
	}
	if bytes, err := os.ReadFile(logPath); err == nil {
		s.mu.Lock()
		if s.logAt < int64(len(bytes)) {
			logs := s.state["logs"].([]string)
			for _, line := range strings.Split(string(bytes[s.logAt:]), "\n") {
				if line != "" {
					logs = append(logs, line)
				}
			}
			if len(logs) > 500 {
				logs = logs[len(logs)-500:]
			}
			s.state["logs"], s.logAt = logs, int64(len(bytes))
			changed = true
		}
		s.mu.Unlock()
	}
	if changed {
		s.notify()
	}
	if child == nil || !child.HasExited() {
		return
	}
	s.finishBackend(child)
}
func (s *Service) finishBackend(child *process.Child) {
	s.mu.RLock()
	output, diffPath := textValue(s.state, "output"), textValue(s.state, "diffPath")
	words, manuscript, logPath, chapterID, score := s.words, s.manuscript, s.logPath, s.chapterID, s.score
	s.mu.RUnlock()
	// A sidecar that exited without writing --out (a crash, or a failure it reported only in its progress) is judged by
	// its exit code below, so the run never stays "running".
	code, exited := child.ExitCode()
	if !exited {
		return
	}
	if code == 2 {
		s.mu.Lock()
		s.state["phase"], s.state["message"] = "cancelled", "Cancelled — no markers were added."
		s.mu.Unlock()
		s.notify()
		return
	}
	if code != 0 {
		s.fail("Transcript backend failed.")
		return
	}
	markers, err := comparerun.Run(comparerun.Request{ManuscriptPath: manuscript, ChapterID: chapterID, Score: score, WordsReport: words, Out: output, DiffOut: diffPath})
	if err != nil {
		s.fail(err.Error())
		return
	}
	appendRunLog(logPath, fmt.Sprintf("Wrote %d marker row(s) to %s", markers, output))
	s.mu.Lock()
	runID, _ := s.state["runId"].(string)
	s.state["phase"], s.state["message"], s.child = "inspecting", "Checking existing take markers in REAPER…", nil
	if bytes, err := os.ReadFile(diffPath); err == nil {
		s.state["diff"] = string(bytes)
	}
	s.mu.Unlock()
	if s.bridge == nil {
		s.fail("The REAPER bridge is unavailable.")
		return
	}
	if err := s.bridge.InspectFindings(runID, output); err != nil {
		s.fail(err.Error())
		return
	}
	s.notify()
}

// appendRunLog adds one line to the run's log, in the sidecar's own shape ({"level", "msg", "ts"}, sorted keys), so the
// log the page shows still ends with what the run wrote.
func appendRunLog(path, message string) {
	if path == "" {
		return
	}
	line := []byte(compare.DumpPy(compare.PyObject{"level": "info", "msg": message, "ts": time.Now().UTC().Format("2006-01-02T15:04:05.000Z")}, false))
	file, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer func() { _ = file.Close() }()
	_, _ = file.Write(append(line, '\n'))
}

func (s *Service) fail(message string) {
	s.mu.Lock()
	var ended CompletedRun
	if phase, _ := s.state["phase"].(string); runPhases[phase] {
		ended = s.completedRunLocked(RunFailed)
	}
	s.state["phase"], s.state["message"] = "error", message
	s.mu.Unlock()
	if ended.Outcome != "" {
		s.recordRun(ended)
	}
	s.notify()
}
func (s *Service) persist(snapshot map[string]any) {
	if s.config.Project != "" {
		if bytes, err := json.Marshal(snapshot); err == nil {
			_ = os.WriteFile(filepath.Join(s.config.Project, ".narration-last-comparison.json"), bytes, 0o600)
		}
	}
}
func exists(path string) bool { _, err := os.Stat(path); return err == nil }
func option(values map[string]string, key, fallback string) string {
	if value := values[key]; value != "" {
		return value
	}
	return fallback
}
func validNumber(value string) bool { _, err := strconv.Atoi(value); return err == nil && value != "" }
func plural(value int) string {
	if value == 1 {
		return ""
	}
	return "s"
}
func textAt(values []string, index int) string {
	if index < len(values) {
		return values[index]
	}
	return ""
}

// intAt and floatAt read a number field of an event. bridge.CheckEvent has already refused an event whose number is not a number, so
// a value that is empty here is an optional field an older script does not send, and 0 is its documented default.
func intAt(values []string, index int) int {
	result, _ := strconv.Atoi(textAt(values, index))
	return result
}
func floatAt(values []string, index int) float64 {
	result, _ := strconv.ParseFloat(textAt(values, index), 64)
	return result
}
func fallback(value, defaultValue string) string {
	if value == "" {
		return defaultValue
	}
	return value
}
func textValue(values map[string]any, key string) string {
	value, _ := values[key].(string)
	return value
}
func exportPhase(state map[string]any) string {
	value, _ := state["markerExport"].(map[string]any)
	phase, _ := value["phase"].(string)
	return phase
}

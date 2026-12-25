// Package settings preserves the app's three-layer JSON settings
// contract: project overrides, then per-user global settings, then repository
// defaults. It intentionally reads existing files without rewriting schemas.
package settings

import (
	"desktop/internal/brand"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"

	"desktop/internal/layout"
	"desktop/internal/persist"
)

type Values map[string]string

type Store struct {
	// saving is held across each Save's read and write. A store and its snapshots share it: they write the same files.
	saving *sync.Mutex
	mu     sync.Mutex
	// +checklocks:mu
	repo string
	// +checklocks:mu
	project string
	persist atomic.Pointer[persist.Reporter]
	// held is shared by a store and its snapshots.
	held heldFiles
	// seen is set on a Snapshot only: the document each path read as, so the snapshot reads each file once.
	seenMu sync.Mutex
	// +checklocks:seenMu
	seen map[string]map[string]any
}

// heldFiles is each settings file's decoded document by path, valid while the file holds the bytes it came from
// (persist.ReadHeld), so a lookup of an unchanged file reads and hashes it and decodes nothing. A held document is only ever read.
type heldFiles struct{ byPath *sync.Map }

// New is a store over the defaults in repo and the settings of the project in folder project ("" for none).
func New(repo, project string) *Store {
	return &Store{repo: repo, project: project, held: heldFiles{byPath: &sync.Map{}}, saving: &sync.Mutex{}}
}
func (s *Store) SetProject(project string) { s.mu.Lock(); defer s.mu.Unlock(); s.project = project }

// SetPersist says where to report a settings file that cannot be read. Without it a corrupt file is still kept aside.
func (s *Store) SetPersist(reporter *persist.Reporter) { s.persist.Store(reporter) }

// Reporter is the reporter SetPersist gave, or nil: a caller that reads another narrator-data file of the same project reports it
// the same way.
func (s *Store) Reporter() *persist.Reporter { return s.reporter() }

// reporter is read without s.mu: Save holds it while it reads the file it is about to change.
func (s *Store) reporter() *persist.Reporter { return s.persist.Load() }

// Snapshot is s as one call sees it: each settings file is read the first time a lookup needs it and not again. Use one for a
// binding or a helper that looks up more than one setting, and drop it when the call ends; it does not see a later write by anyone.
// A Snapshot of a snapshot is that snapshot, so a helper may take one of the store it was handed.
func (s *Store) Snapshot() *Store {
	s.seenMu.Lock()
	already := s.seen != nil
	s.seenMu.Unlock()
	if already {
		return s
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	view := &Store{repo: s.repo, project: s.project, held: s.held, saving: s.saving, seen: map[string]map[string]any{}}
	view.persist.Store(s.reporter())
	return view
}

func (s *Store) Effective(tool, key, fallback string) (string, string) {
	if value, ok := s.Project(tool)[key]; ok && known(tool, key, value) {
		return value, "project"
	}
	if value, ok := s.Global(tool)[key]; ok && known(tool, key, value) {
		return value, "global"
	}
	if value, ok := s.Defaults(tool)[key]; ok {
		return value, "repo_default"
	}
	return fallback, "hardcoded"
}

// EffectiveGlobal is Effective without the project's layer: this computer's value, else the default. For a setting that belongs to
// the computer and must not be turned on by a project folder that came from someone else.
func (s *Store) EffectiveGlobal(tool, key, fallback string) (string, string) {
	if value, ok := s.Global(tool)[key]; ok && known(tool, key, value) {
		return value, "global"
	}
	if value, ok := s.Defaults(tool)[key]; ok {
		return value, "repo_default"
	}
	return fallback, "hardcoded"
}

// closedChoices are the settings whose stored value must be one of a fixed set: a value outside it (a hand-edited file, a
// choice a later build dropped) is skipped, so the layer below answers and the setting reads as its default.
// Script.definition_source is where the Words tab's definitions come from (wordsHost.ts's DEFINITION_SOURCES).
var closedChoices = map[string]map[string][]string{
	"Script": {"definition_source": {"web", "local", "api"}},
	// VoiceSamples.storage is where a voice sample is kept: the clip in the project folder (project), a label in the DAW (daw) or both
	// (docs/prds/character-voice-samples.prd.md, Where a sample is kept). A stored value outside the three reads as project.
	"VoiceSamples": {"storage": {"project", "daw", "both"}},
	// Teleprompter.input_source is whose microphone the Booth listens to while a DAW records (app.go's settings schema).
	"Teleprompter": {"input_source": {"daw", "chosen"}},
	// ManuscriptGuide.speaker_fallback_model is the local model that suggests a speaker for the lines the rules leave unknown (#3743).
	"ManuscriptGuide": {"speaker_fallback_model": {"qwen3-4b"}},
}

// DefinitionSources is Script.definition_source's choices, in the order Settings lists them.
func DefinitionSources() []string {
	return append([]string(nil), closedChoices["Script"]["definition_source"]...)
}

// wholeNumbers are the settings whose stored value must be a whole number in an inclusive range: one outside it, or not a
// whole number, is skipped like an unknown choice, so the setting reads as the layer below. Editing.fx_cap_pct is the share of a
// chapter, in percent, effects may cover before the Effects tab warns (effectsMath.ts's FX_CAP_PCT is its default). Booth.words_per_page
// is how many words the Booth counts to a page. Editing.replace_target_lufs is the loudness Replace audio sets another narrator's
// stretch to. ManuscriptGuide.speaker_fallback_max_quotes is how many unknown lines one run may put to the local model.
var wholeNumbers = map[string]map[string][2]int{
	"ManuscriptGuide": {"speaker_fallback_max_quotes": {1, 200}},
	"Booth":           {"words_per_page": {50, 1000}},
	"Editing":         {"fx_cap_pct": {1, 100}, "replace_target_lufs": {-40, -10}},
}

func known(tool, key, value string) bool {
	if bounds, ranged := wholeNumbers[tool][key]; ranged {
		number, err := strconv.Atoi(value)
		return err == nil && number >= bounds[0] && number <= bounds[1]
	}
	choices, closed := closedChoices[tool][key]
	if !closed {
		return true
	}
	for _, choice := range choices {
		if choice == value {
			return true
		}
	}
	return false
}

// builtinDefaults mirrors config/defaults.json. That file only exists in
// a source checkout; an installed build has no repo root, so without this every
// effective default read back empty - most visibly the Settings color pickers,
// which rendered #000000 for every color. store_test.go keeps the two in sync.
var builtinDefaults = map[string]Values{
	// notifications defaults on (OS notifications are on by default and opt-out in Settings,
	// docs/architecture/native-notifications.md). debug_logging defaults
	// off: decision records are opt-in, on the Settings page or with
	// NARRATION_DEBUG=1.
	"General": {"log_verbosity": "normal", "notifications": "true", "close_import_when_done": "true", "credits_room_tone_seconds": "0", "debug_logging": "false", "activity_trace": "false"},
	// build_after_import defaults on: the Story Bible is built after import unless the narrator opts out.
	// analysis_prompt defaults to ask: the optional analysis tools are offered until the narrator chooses "Don't ask again" (basic).
	"ManuscriptGuide": {"spacy_model": "en_core_web_sm", "build_after_import": "true", "analysis_prompt": "ask",
		"speaker_fallback": "false", "speaker_fallback_model": "qwen3-4b", "speaker_fallback_max_quotes": "20"},
	// definition_source defaults to web: the Words tab opens the dictionary site and shows nothing inline until the narrator picks
	// the local dictionary or the online service.
	"Script": {"definition_source": "web"},
	// storage defaults to project: a voice sample's clip is copied into the project folder (VoiceSamples, closedChoices above).
	"VoiceSamples":      {"storage": "project"},
	"Piper":             {"tts_provider": "piper", "tts_voice_id": "en_US-ljspeech-high"},
	"Updates":           {"check_on_startup": "true", "channel": "candidates"},
	"Manuscript":        {"color_note": "B85C1E"},
	"TranscriptCompare": {"chunk_seconds": "60", "model_size": "small", "color_misread": "FF4040", "color_skipped": "FFC000", "color_extra": "40A0FF"},
	"Teleprompter":      {"input_source": "daw", "engine": "whisper", "model": "tiny", "punch_preroll_seconds": "3"},
	// auto_start_launcher defaults on: the app runs the launcher in REAPER itself (REAPER runs a script it is started with),
	// so the narrator never has to add the action by hand.
	// backups.window_seconds and backups.retention_days are the Audacity backups' window either side of an edit and how long a
	// backup is kept: the process defaults, two minutes and seven days.
	"DAW": {"auto_start_launcher": "true", "backups.window_seconds": "120", "backups.retention_days": "7"},
	// RecordingCoverage mirrors coverage.DefaultSettings: the recording check's shipped values, chosen on synthetic fixtures
	// and still Proposed and uncalibrated on real narration (docs/utilities/recording-coverage.md).
	// background_checks defaults on: it only ever runs with the model installed, on mains power and while
	// REAPER is idle (coverage.NextBackground).
	// cascade_enabled defaults off (MC1 in docs/utilities/recording-coverage.md); the two model settings default
	// to tiny (first pass) and large-v3-turbo (re-check), MC2. A background check has its own pair, tiny with small as the
	// double-check, and starts nothing until the narrator answers its first-time notice (background_checks_confirmed, #2251).
	"RecordingCoverage": {
		"min_paragraph_present": "0.8", "max_missing_run": "3", "max_misread_run": "8", "min_anchor_run": "3", "background_checks": "true",
		"cascade_enabled": "false", "cascade_first_pass_model": "tiny", "cascade_recheck_model": "large-v3-turbo",
		"cascade_unsure_below": "0.5", "cascade_pipeline": "true", "parallel_workers": "0", "chunk_seconds": "60", "chunk_overlap_seconds": "6", "parallel_chapters": "1",
		"background_checks_confirmed": "false", "background_first_pass_model": "tiny", "background_recheck_model": "small", "background_processors": "0",
	},
	// StageRecommendations defaults every signal to required and suggestions on
	// (docs/architecture/stage-recommendations.md): a narrator who never opens this settings page gets the engine's
	// own behaviour, where every declared signal id is required. editing.empty_space, editing.clicks and
	// editing.breaths default to required because all three belong to an edited chapter; the narrator can set
	// editing.clicks or editing.breaths to "ignored" here to leave one out of the recommendation.
	"StageRecommendations": {
		"suggestions_enabled": "true", "recording.text_present": "required",
		"editing.empty_space": "required", "editing.clicks": "required", "editing.breaths": "required",
		// proofing.pickups is the always-required proofing signal.
		"proofing.pickups": "required",
		// The proofing delivery checks default to required; each is required only while the project's delivery profile
		// has a required rule for it (and the length check only while a tolerance is set), so this default blocks nothing
		// the narrator has not limited.
		"proofing.delivery.integrated_lufs": "required", "proofing.delivery.rms_dbfs": "required",
		"proofing.delivery.sample_peak_dbfs": "required", "proofing.delivery.true_peak_dbtp": "required",
		"proofing.delivery.noise_floor_dbfs": "required", "proofing.delivery.sample_rate": "required",
		"proofing.delivery.duration_seconds": "required", "proofing.delivery.head_room_tone_seconds": "required",
		"proofing.delivery.tail_room_tone_seconds": "required", "proofing.delivery.render_length": "required",
	},
	// Preview mirrors preview.DefaultSettings (docs/architecture/preview-suggestion.md):
	// 5:00 target, 10% tolerance, the Sample preset, ending exclusion off.
	"Preview": {
		"target_seconds":          "300",
		"tolerance_fraction":      "0.1",
		"preset":                  "sample",
		"exclude_ending_fraction": "0",
	},
	// Keymap.overrides: the narrator's remap changes from the input registry's default keymap, as a versioned JSON
	// document of only the gestures that differ from the defaults. Empty bindings is the fresh-install default: every
	// command keeps its shipped gesture until the narrator remaps it. Global scope only (a narrator's pedal belongs
	// to the booth, not the book), enforced in src/studio/desktop/app.go's saveSettings.
	"Keymap": {"overrides": `{"version":1,"bindings":{}}`},
	// Cleanup mirrors measure.DefaultCleanupOptions (src/studio/desktop/internal/measure/cleanup.go): the silence cleanup analyzer's own starting thresholds, read by cleanupSettings
	// (src/studio/desktop/cleanup_settings.go). They are not a delivery specification, and every one can be changed here.
	"Cleanup": {
		"pad_seconds":            "0.15",
		"min_breath_seconds":     "0.12",
		"max_breath_seconds":     "0.9",
		"breath_below_speech_db": "12",
		"click_above_silence_db": "30",
	},
	// Editing.fx_cap_pct defaults to 10: effects may cover a tenth of a chapter before the Effects tab warns. The tool's other three
	// values stay unset by default (app.go's fieldSchemas says why). Editing.replace_target_lufs defaults to -20 LUFS, the middle of
	// ACX's -23 to -18 dB RMS window for speech; the narrator sets their own.
	"Editing": {"fx_cap_pct": "10", "replace_target_lufs": "-20"},
	// Booth.words_per_page defaults to 250, the manuscript page most narrators and publishers quote.
	// Booth.follow_chapter_in_daw defaults on: going to a chapter in the Booth also selects that chapter and its tracks in the DAW (#3427).
	"Booth": {"words_per_page": "250", "follow_chapter_in_daw": "true"},
}

// Defaults returns the repo file's values for tool, with any key the file does
// not provide filled from builtinDefaults.
func (s *Store) Defaults(tool string) Values {
	values := s.readTool(layout.Path(s.repoPath(), layout.DefaultsFile), tool, persist.Disposable)
	for key, value := range builtinDefaults[tool] {
		if _, ok := values[key]; !ok {
			values[key] = value
		}
	}
	return values
}
func (s *Store) Global(tool string) Values {
	return s.readTool(globalPath(), tool, persist.NarratorData)
}
func (s *Store) Project(tool string) Values {
	project := s.projectPath()
	if project == "" {
		return Values{}
	}
	return s.readTool(project, tool, persist.NarratorData)
}

func (s *Store) Fields(scope string) map[string]map[string]any {
	s = s.Snapshot()
	result := map[string]map[string]any{}
	for _, tool := range []string{"General", "ManuscriptGuide", "Piper", "Manuscript", "TranscriptCompare", "Updates"} {
		defaults := s.Defaults(tool)
		global := s.Global(tool)
		project := s.Project(tool)
		keys := map[string]bool{}
		for key := range defaults {
			keys[key] = true
		}
		for key := range global {
			keys[key] = true
		}
		for key := range project {
			keys[key] = true
		}
		for key := range keys {
			value, source := s.Effective(tool, key, "")
			if scope == "" || scope == source || scope == "effective" {
				result[tool+"."+key] = map[string]any{"value": value, "source": source}
			}
		}
	}
	return result
}

// Save changes exactly one requested tier. A nil value removes a project
// override; global nil is retained as JSON null for compatibility with the
// previous host's explicit global reset representation.
func (s *Store) Save(tool, scope string, changes map[string]*string) error {
	s.saving.Lock()
	defer s.saving.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	path := globalPath()
	if scope == "project" {
		path = projectPath(s.project)
		if path == "" {
			return fmt.Errorf("open a project before changing project settings")
		}
	} else if scope != "global" {
		return fmt.Errorf("unsupported settings scope")
	}
	// Read afresh, never the held document: what follows changes it.
	document := s.readFresh(path)
	if err := persist.CanOverwrite(path, "settings"); err != nil {
		return err
	}
	section, _ := document[tool].(map[string]any)
	if section == nil {
		section = map[string]any{}
	}
	for key, value := range changes {
		if value == nil && scope == "project" {
			delete(section, key)
		} else if value == nil {
			section[key] = nil
		} else {
			section[key] = *value
		}
	}
	document[tool] = section
	s.reporter().KeepPrevious(path)
	return writeDocument(path, document)
}

func (s *Store) repoPath() string { s.mu.Lock(); defer s.mu.Unlock(); return s.repo }
func (s *Store) projectPath() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return projectPath(s.project)
}
func projectPath(project string) string {
	if project == "" {
		return ""
	}
	return filepath.Join(project, brand.ProjectFolder, "settings.json")
}
func globalPath() string {
	if value := os.Getenv("APPDATA"); value != "" {
		return filepath.Join(value, brand.DataFolder, "global-settings.json")
	}
	if value := os.Getenv("USERPROFILE"); value != "" {
		return filepath.Join(value, "AppData", "Roaming", brand.DataFolder, "global-settings.json")
	}
	return filepath.Join("AppData", "Roaming", brand.DataFolder, "global-settings.json")
}

// readTool reads one tool's section of a settings file as text. Every setting is stored as a string, but a hand-edited file may hold
// a boolean or a number (a bool setting written as true, for one): those are read as their text. An object or a list is not a
// setting value: it is ignored, and the log names the key (never the value). A null is the explicit global reset that Save writes,
// so it is ignored without a log line.
func (s *Store) readTool(path, tool string, class persist.Class) Values {
	raw := s.readDocument(path, class)
	section, _ := raw[tool].(map[string]any)
	result := Values{}
	var ignored []string
	for key, value := range section {
		switch typed := value.(type) {
		case string:
			result[key] = typed
		case bool:
			result[key] = strconv.FormatBool(typed)
		case float64:
			result[key] = strconv.FormatFloat(typed, 'f', -1, 64)
		case nil:
		default:
			ignored = append(ignored, key)
		}
	}
	if len(ignored) > 0 {
		sort.Strings(ignored)
		s.reporter().Warn("settings_value_ignored", fmt.Sprintf("%s section %s has values that are not text, numbers or booleans and were ignored: %s", filepath.Base(path), tool, strings.Join(ignored, ", ")))
	}
	return result
}

// readDocument is a settings file's document as its bytes read now, or as a Snapshot first read it. The map is the held one: a
// caller only reads it. A file that cannot be decoded is handled by class (kept aside and reported for the narrator's own
// settings), so the Save that follows never replaces it without a trace.
func (s *Store) readDocument(path string, class persist.Class) map[string]any {
	s.seenMu.Lock()
	document, read := s.seen[path]
	s.seenMu.Unlock()
	if read {
		return document
	}
	// A copy of the entry, and no lock while reading: a corrupt file tells the narrator, and telling reads a setting.
	var held persist.Held[map[string]any]
	if stored, ok := s.held.byPath.Load(path); ok {
		held, _ = stored.(persist.Held[map[string]any])
	}
	document, _ = persist.ReadHeld(s.reporter(), path, "settings", class, &held, decodeDocument)
	if document == nil {
		document = map[string]any{}
	}
	s.held.byPath.Store(path, held)
	s.seenMu.Lock()
	defer s.seenMu.Unlock()
	if s.seen != nil {
		s.seen[path] = document
	}
	return document
}

// readFresh is readDocument for Save: a document nobody else holds.
func (s *Store) readFresh(path string) map[string]any {
	var document map[string]any
	s.reporter().ReadJSON(path, "settings", persist.NarratorData, func(bytes []byte) (err error) {
		document, err = decodeDocument(bytes)
		return err
	})
	if document == nil {
		return map[string]any{}
	}
	return document
}

func decodeDocument(bytes []byte) (map[string]any, error) {
	var decoded map[string]any
	if err := json.Unmarshal(bytes, &decoded); err != nil {
		return nil, err
	}
	if decoded == nil {
		return nil, fmt.Errorf("not a JSON object")
	}
	return decoded, nil
}
func writeDocument(path string, document map[string]any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("could not create settings directory: %w", err)
	}
	bytes, err := json.MarshalIndent(document, "", "  ")
	if err != nil {
		return err
	}
	if err := persist.WriteFile(path, bytes, 0o600); err != nil {
		return fmt.Errorf("could not write settings: %w", err)
	}
	return nil
}

// ProjectFile is the settings document of the project in folder ("" for no folder), for a caller that only stats it.
func ProjectFile(folder string) string { return projectPath(folder) }

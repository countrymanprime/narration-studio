package main

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
)

// numberSpec is the range of a "number" setting: an inclusive minimum and maximum, a step the value must sit on
// (counted from the minimum, or from zero when there is none), and the unit the page shows beside the box. A nil bound
// or step is unbounded. It is kept beside fieldSchemas, keyed by tool and key, rather than in fieldSchema itself, so
// adding the kind did not rewrite every existing field literal;
// TestEveryNumberFieldHasARangeAndEveryRangeAField keeps the two in step.
type numberSpec struct {
	min, max, step *float64
	unit           string
}

func bound(value float64) *float64 { return &value }

var numberSpecs = map[string]map[string]numberSpec{
	// The room tone the credits estimate adds to each credits file: whole seconds, 0 (the default: count the words
	// only) to 10. The stored text is what the UI's roomToneSeconds parses as a whole number.
	"General": {
		"credits_room_tone_seconds": {min: bound(0), max: bound(10), step: bound(1), unit: "s"},
	},
	// The recording check's settings (docs/utilities/recording-coverage.md Q3). The ranges keep a typo out: a share is a
	// fraction of the paragraph's words, the runs are whole words, and an anchor is at least one word.
	"RecordingCoverage": {
		"min_paragraph_present": {min: bound(0), max: bound(1), step: bound(0.01)},
		"max_missing_run":       {min: bound(0), max: bound(200), step: bound(1), unit: "words"},
		"max_misread_run":       {min: bound(0), max: bound(200), step: bound(1), unit: "words"},
		"min_anchor_run":        {min: bound(1), max: bound(50), step: bound(1), unit: "words"},
		// The cascade's doubt line and the parallel run: a word score is a share from 0 (off) to 1; a worker is
		// a whole process, up to the 32 CoverageStart accepts; the crossover is whole seconds, under the 60 it accepts.
		"cascade_unsure_below":  {min: bound(0), max: bound(1), step: bound(0.05)},
		"parallel_workers":      {min: bound(0), max: bound(maxCoverageWorkers), step: bound(1), unit: "transcriptions"},
		"chunk_overlap_seconds": {min: bound(0), max: bound(maxCoverageOverlap), step: bound(1), unit: "s"},
		"parallel_chapters":     {min: bound(1), max: bound(maxCoverageChapters), step: bound(1), unit: "chapters"},
		// A background check's processors: 0 is the host's own share (coverage.BackgroundCPUs), up to the worker cap.
		"background_processors": {min: bound(0), max: bound(maxCoverageWorkers), step: bound(1), unit: "processors"},
	},
	// Editing's three policy values are seconds, at least 0 (a negative gap makes no sense) with no declared maximum
	// (a narrator's own tolerance for a long dramatic pause is not this range's business to cap) and a 0.1 s step,
	// fine enough for a hold that is itself in the tens or hundreds of milliseconds. Leaving the field blank (no builtinDefaults
	// entry for "Editing") is what keeps it unset (Store.Effective's own fallback), never validated as a number until the narrator actually sets one.
	"Editing": {
		"max_gap_seconds":  {min: bound(0), step: bound(0.1), unit: "s"},
		"head_max_seconds": {min: bound(0), step: bound(0.1), unit: "s"},
		"tail_max_seconds": {min: bound(0), step: bound(0.1), unit: "s"},
		// The Effects tab's coverage cap: a whole percent of the chapter, 1 to 100 (settings.wholeNumbers reads one outside as 10).
		"fx_cap_pct": {min: bound(1), max: bound(100), step: bound(1), unit: "%"},
		// Replace audio's loudness target: a whole LUFS, -40 to -10 (settings.wholeNumbers reads one outside as -20).
		"replace_target_lufs": {min: bound(-40), max: bound(-10), step: bound(1), unit: "LUFS"},
	},
	// The Booth's page size: a whole number of words, 50 to 1000 (settings.wholeNumbers reads one outside as 250).
	"Booth": {
		"words_per_page": {min: bound(50), max: bound(1000), step: bound(1), unit: "words"},
	},
	// How many unknown lines one run may put to the local model: a whole number, 1 to 200 (settings.wholeNumbers reads one
	// outside as 20).
	"ManuscriptGuide": {
		"speaker_fallback_max_quotes": {min: bound(1), max: bound(200), step: bound(1), unit: "lines"},
	},
	// The proofing render length tolerance is seconds, at least 0, with no
	// declared maximum and a 0.1 s step; blank (no default) keeps the length check not required.
	"Proofing": {
		"render_length_tolerance_seconds": {min: bound(0), step: bound(0.1), unit: "s"},
	},
	// The preview suggestion's three numeric settings. target_seconds
	// is bounded at 60 (below a minute is not a meaningful audition excerpt - the engine's own window is whole
	// paragraphs, and a target that short would leave almost every chapter "Shorter") and 3600 (an hour: past a
	// "sample" or "spot check" excerpt this is no longer a preview, and it is already longer than most chapters), on
	// a 1 s step (finer control buys nothing at this scale). tolerance_fraction and exclude_ending_fraction are
	// fractions, at least 1% (a 0% tolerance would demand an exact word count, unreachable in whole paragraphs) and
	// at most 50% (past half the target or half the book, the setting is no longer doing the job its name says), on
	// a 1% step.
	"Preview": {
		"target_seconds":          {min: bound(60), max: bound(3600), step: bound(1), unit: "s"},
		"tolerance_fraction":      {min: bound(0.01), max: bound(0.5), step: bound(0.01)},
		"exclude_ending_fraction": {min: bound(0), max: bound(0.5), step: bound(0.01)},
	},
	// Punch and roll's pre-roll is 0-10 s (default 3 s), on a 0.5 s step (fine enough for a pre-roll,
	// which is a few seconds of runway before the punched word, not a precision edit point).
	"Teleprompter": {
		"punch_preroll_seconds": {min: bound(0), max: bound(10), step: bound(0.5), unit: "s"},
	},
	// The Audacity backups: the research mock's ranges (BackupsTab.tsx), a window of 10 to 300 s either side of the
	// edit on a 10 s step and a retention of 1 to 365 whole days.
	"DAW": {
		"backups.window_seconds": {min: bound(10), max: bound(300), step: bound(10), unit: "s"},
		"backups.retention_days": {min: bound(1), max: bound(365), step: bound(1), unit: "days"},
	},
	// The silence cleanup analyzer's five thresholds: the ranges mirror measure.CleanupOptions.resolve's own per-field bounds (cleanup.go), so a value this
	// page accepts is one cleanupSettings (cleanup_settings.go) never has to fall back from. pad_seconds keeps
	// resolve's 0-2 s; min/max_breath_seconds start just above 0 (resolve requires min strictly positive) up to
	// resolve's ceiling of 5 s; the two dB thresholds start just above 0 (resolve requires them strictly positive)
	// with no declared maximum, like Editing's unbounded seconds fields, on a 0.1 dB step: steps count from the
	// minimum, so a 0.1 step keeps every tenth of a dB above 0 valid, the defaults 12 and 30 among them (#4010).
	"Cleanup": {
		"pad_seconds":            {min: bound(0), max: bound(2), step: bound(0.01), unit: "s"},
		"min_breath_seconds":     {min: bound(0.01), max: bound(5), step: bound(0.01), unit: "s"},
		"max_breath_seconds":     {min: bound(0.01), max: bound(5), step: bound(0.01), unit: "s"},
		"breath_below_speech_db": {min: bound(0.1), step: bound(0.1), unit: "dB"},
		"click_above_silence_db": {min: bound(0.1), step: bound(0.1), unit: "dB"},
	},
}

// wire is the range as the Settings page receives it (the `number` object of a ScopedSettingField).
func (spec numberSpec) wire() map[string]any {
	optional := func(value *float64) any {
		if value == nil {
			return nil
		}
		return *value
	}
	return map[string]any{"min": optional(spec.min), "max": optional(spec.max), "step": optional(spec.step), "unit": spec.unit}
}

// plainNumber is a decimal written the way a person types one: an optional minus, digits, an optional fraction. No
// exponent, hex float, NaN, Inf, plus sign, spaces or unit, all of which strconv.ParseFloat would otherwise accept or
// the page could not show back as typed.
var plainNumber = regexp.MustCompile(`^-?(\d+(\.\d*)?|\.\d+)$`)

// stepTolerance absorbs the binary error of a decimal step (0.1 is not exact), relative to the number of steps.
const stepTolerance = 1e-9

func validateNumberSetting(key string, spec numberSpec, value string) error {
	if !plainNumber.MatchString(value) {
		return fmt.Errorf("setting %s must be a number, like -3 or 0.5", key)
	}
	number, err := strconv.ParseFloat(value, 64)
	if err != nil || math.IsInf(number, 0) {
		return fmt.Errorf("setting %s must be a number, like -3 or 0.5", key)
	}
	if (spec.min != nil && number < *spec.min) || (spec.max != nil && number > *spec.max) {
		return fmt.Errorf("setting %s must be %s", key, describeRange(spec))
	}
	if spec.step != nil && *spec.step > 0 {
		origin := 0.0
		if spec.min != nil {
			origin = *spec.min
		}
		steps := (number - origin) / *spec.step
		if math.Abs(steps-math.Round(steps)) > stepTolerance*math.Max(1, math.Abs(steps)) {
			return fmt.Errorf("setting %s must go in steps of %s", key, formatNumber(*spec.step))
		}
	}
	return nil
}

func describeRange(spec numberSpec) string {
	unit := ""
	if spec.unit != "" {
		unit = " " + spec.unit
	}
	switch {
	case spec.min != nil && spec.max != nil:
		return fmt.Sprintf("between %s and %s%s", formatNumber(*spec.min), formatNumber(*spec.max), unit)
	case spec.min != nil:
		return fmt.Sprintf("at least %s%s", formatNumber(*spec.min), unit)
	default:
		return fmt.Sprintf("at most %s%s", formatNumber(*spec.max), unit)
	}
}

func formatNumber(value float64) string { return strconv.FormatFloat(value, 'f', -1, 64) }

func schemaFor(tool, key string) (fieldSchema, bool) {
	for _, schema := range fieldSchemas[tool] {
		if schema.key == key {
			return schema, true
		}
	}
	return fieldSchema{}, false
}

package main

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"desktop/internal/bridge"
)

// #3752: a command the DAW took and had not confirmed when the wait ended (bridge.ErrAnswerLate, alone or wrapping the binding's own
// deadline) is worded as that by every binding that sends a command that changes the DAW. "Not answering" would be wrong (the DAW
// answered by taking it) and so would "nothing changed" or "within N seconds": the change may land.
func TestEveryWriteBindingSaysTheDawTookACommandItHasNotConfirmed(t *testing.T) {
	mappers := map[string]func(err error) string{
		"cut":             func(err error) string { return cutRefusal("REAPER", err).Refused },
		"stack":           func(err error) string { return stackRefusal("REAPER", err).Refused },
		"split":           func(err error) string { return splitRefusal("REAPER", err).Refused },
		"roll":            func(err error) string { return rollRefusal("REAPER", err).Refused },
		"undo":            func(err error) string { return undoLastRefusal("REAPER", err).Refused },
		"save":            func(err error) string { return saveProjectRefusal("REAPER", err).Refused },
		"fx range":        func(err error) string { return fxRangeRefusal("REAPER", err).Refused },
		"replace":         func(err error) string { return replaceRefusal("REAPER", err).Refused },
		"file":            func(err error) string { return fileRefusal("REAPER", err).Refused },
		"move to chapter": func(err error) string { return placeRefusal("REAPER", true, err) },
		"solo":            func(err error) string { return soloRefusal("REAPER", err).Refused },
		"monitor level":   func(err error) string { return monitorLevelRefusal("REAPER", true, err) },
		"navigation":      func(err error) string { return refusal(err).Message },
		"chapter folders": func(err error) string { return chapterFoldersError("REAPER", err).Message },
		"select track":    func(err error) string { return trackSelectRefusal(err).Message },
		"record stop":     func(err error) string { return readAloudRecordRefusal("REAPER", err).Message },
		"an error handed to the page (gain change, regions)": func(err error) string { return lateAnswerError("REAPER", err).Error() },
	}
	want := lateAnswerSentence("REAPER")
	for name, words := range mappers {
		for kind, err := range map[string]error{
			"late":                  bridge.ErrAnswerLate,
			"late, deadline ended":  fmt.Errorf("%w: %w", bridge.ErrAnswerLate, context.DeadlineExceeded),
			"late, caller gave up":  fmt.Errorf("%w: %w", bridge.ErrAnswerLate, context.Canceled),
			"late, through a layer": fmt.Errorf("could not do it: %w", bridge.ErrAnswerLate),
		} {
			expected := want
			// An undo says to look first: pressing it again could take back the change before (#4417).
			if name == "undo" {
				expected = fmt.Sprintf(undoLastLateSentence, "REAPER")
			}
			if got := words(err); got != expected {
				t.Errorf("%s, %s: %q; want %q", name, kind, got, expected)
			}
		}
		// A DAW that never read the command is still the DAW not answering.
		if got := words(bridge.ErrNoAnswer); strings.Contains(got, "took the command") {
			t.Errorf("%s: a command the DAW never read is worded as taken: %q", name, got)
		}
	}
}

// Leaving the Booth: a release the DAW took says so, and still that the monitoring may be on.
func TestAReleaseTheDawTookIsNotWordedAsNotAnswering(t *testing.T) {
	got := boothReleaseRefusal("REAPER", fmt.Errorf("%w: %w", bridge.ErrAnswerLate, context.DeadlineExceeded))
	if !strings.Contains(got, "took the command") || !strings.Contains(got, "may still be on") {
		t.Fatalf("got %q", got)
	}
}

// A binding that sends a write bounds it past the bridge's late wait, or its own deadline ends that wait and reports a change that is
// about to land as not confirmed.
func TestEveryWriteBindingsDeadlineCoversTheLateWait(t *testing.T) {
	covers := bridge.DefaultAnswerTimeout + bridge.LateAnswerWait
	for name, timeout := range map[string]interface{ Seconds() float64 }{
		"writeCommandTimeout": writeCommandTimeout, "takeRequestTimeout": takeRequestTimeout, "deleteRangeTimeout": deleteRangeTimeout,
		"stackTakesTimeout": stackTakesTimeout, "splitTakeTimeout": splitTakeTimeout, "undoLastTimeout": undoLastTimeout,
		"fxRangeTimeout": fxRangeTimeout, "reduceRangeGainTimeout": reduceRangeGainTimeout, "repairClickTimeout": repairClickTimeout,
		"hideTakesTimeout": hideTakesTimeout, "fileActionTimeout": fileActionTimeout,
		"saveProjectTimeout": saveProjectTimeout, "chapterFoldersTimeout": chapterFoldersTimeout, "boothArmTimeout": boothArmTimeout,
		"replaceTimeout": replaceTimeout, "laneCommandTimeout": laneCommandTimeout,
	} {
		if timeout.Seconds() < covers.Seconds() {
			t.Errorf("%s is %v s, shorter than the usual wait and the late wait (%v)", name, timeout.Seconds(), covers)
		}
	}
}

// #3752: a patient read and then a command share one deadline, so it must cover both waits, or the command's wait is cut short and a
// change that lands is reported as not confirmed.
func TestEveryReadThenWriteDeadlineCoversBothWaits(t *testing.T) {
	covers := 2 * (bridge.DefaultAnswerTimeout + bridge.LateAnswerWait)
	for name, timeout := range map[string]interface{ Seconds() float64 }{
		"fxRangeTimeout": fxRangeTimeout, "stackTakesTimeout": stackTakesTimeout, "splitTakeTimeout": splitTakeTimeout,
		"reduceRangeGainTimeout": reduceRangeGainTimeout, "repairClickTimeout": repairClickTimeout, "trimRangeTimeout": trimRangeTimeout,
		"deleteRangeTimeout": deleteRangeTimeout, "replaceTimeout": replaceTimeout,
	} {
		if timeout.Seconds() < covers.Seconds() {
			t.Errorf("%s is %v s, shorter than a patient read and the command's wait (%v)", name, timeout.Seconds(), covers)
		}
	}
}

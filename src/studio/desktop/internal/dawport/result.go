package dawport

import (
	"errors"

	"desktop/internal/port"
)

// MaxUndoSteps is the most undo points one result reports, the wire schema's bound (src/studio/ui/src/api/schemas/daw.ts).
const MaxUndoSteps = 12

// CodeStale is the refusal code for a call that named an id the DAW no longer has where the app read it, so the
// page reads the project again rather than matching the sentence.
const CodeStale = "stale"

// CodeRecording is the refusal code for a call the DAW turned away because it is recording: a play is final, so the app does not play over
// the recording either (a page that cannot read the DAW's project state must not guess).
const CodeRecording = "recording"

// CodeUnconfirmed is the refusal code for a change the DAW took and did not confirm: it may still land, so the page does not offer it again.
const CodeUnconfirmed = "unconfirmed"

// CodeFileMissing and CodeNoAnswer are what an open_project refusal carries where the page has its own next step: the linked project
// file is gone (pick it again), or the DAW did not answer (try again).
const (
	CodeFileMissing = "file_missing"
	CodeNoAnswer    = "no_answer"
)

// CodeDawOff is the refusal code for a call that was not made because the DAW is off: not connected to the app, or not answering. A page
// opens its DAW dialog, with Start, on a press refused with it instead of saying the sentence (#5053).
const CodeDawOff = "daw_off"

// Result is what one call to the DAW answered, the shape every role that changes the project returns on the wire.
// A refused call changed nothing, except one with CodeUnconfirmed, which may still land. Refused holds the reason and Message repeats
// it, so the UI shows Message either way.
type Result struct {
	OK      bool   `json:"ok"`
	Changed bool   `json:"changed"`
	Message string `json:"message"`
	// UndoSteps is how many undo points the DAW added: 0 for a cursor move, 1 for one command. 0 to MaxUndoSteps.
	UndoSteps int    `json:"undoSteps"`
	Refused   string `json:"refused,omitempty"`
	// Code is set only on a refusal the page branches on (the Code constants above), or empty. Refused stays the narrator's sentence.
	Code string `json:"code,omitempty"`
	// Steps are the edits a multi-step change performed, in order (a DAW with no native way to make it, ModeSteps).
	Steps []string `json:"steps,omitempty"`
}

// OK is a call that succeeded. A change adds one undo step and anything else none; WithUndoSteps sets another count.
func OK(message string, changed bool) Result {
	undo := 0
	if changed {
		undo = 1
	}
	return Result{OK: true, Changed: changed, Message: message, UndoSteps: undo}
}

// WithUndoSteps is r with n undo steps, held to 0..MaxUndoSteps so the payload always passes the wire schema.
func (r Result) WithUndoSteps(n int) Result {
	r.UndoSteps = min(max(n, 0), MaxUndoSteps)
	return r
}

// WithSteps is r listing the edits it performed, in order; none leaves the key off the wire.
func (r Result) WithSteps(steps []string) Result {
	if len(steps) == 0 {
		r.Steps = nil
		return r
	}
	r.Steps = append([]string(nil), steps...)
	return r
}

// Refused is a call that was not made: not ok, nothing changed, no undo step, and reason as both Refused and Message.
func Refused(reason string) Result {
	return Result{Message: reason, Refused: reason}
}

// RefusedStale is Refused with CodeStale: the call named an item, track or finding the DAW has moved or lost since the app read it.
func RefusedStale(sentence string) Result {
	r := Refused(sentence)
	r.Code = CodeStale
	return r
}

// RefusedRecording is Refused with CodeRecording: the DAW is recording, so nothing plays in it and the app stays quiet.
func RefusedRecording(sentence string) Result {
	r := Refused(sentence)
	r.Code = CodeRecording
	return r
}

// RefusedOff is Refused with CodeDawOff.
func RefusedOff(sentence string) Result {
	r := Refused(sentence)
	r.Code = CodeDawOff
	return r
}

// RefusedSupport is a capability's own refusal, with CodeDawOff when its reason is that the DAW is not connected or not answering.
func RefusedSupport(support port.Support) Result {
	if support.Reason == port.ReasonStandalone || support.Reason == port.ReasonNotRunning {
		return RefusedOff(support.Message)
	}
	return Refused(support.Message)
}

// RefusedFrom maps a capability refusal (a *port.NotSupportedError, or a *NotSupportedError, which unwraps to one) to Refused
// with the refusal's own whole sentence, so no caller words a refusal. ok is false for any other error, and for nil.
// Its Code is CodeDawOff for a DAW that is off and empty otherwise: a stale answer is not a capability refusal, and its caller maps it with RefusedStale.
func RefusedFrom(err error) (Result, bool) {
	var refusal *port.NotSupportedError
	if !errors.As(err, &refusal) {
		return Result{}, false
	}
	return RefusedSupport(refusal.Support), true
}

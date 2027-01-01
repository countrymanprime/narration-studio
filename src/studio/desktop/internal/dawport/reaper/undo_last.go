package reaper

import (
	"context"
	"errors"
	"fmt"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
)

// lastActionUndoer is the undo_last role over bridge's last_action and undo_last (narration_undo.lua), answering a LastAction and a
// dawport.Result. The script maps a kind to the undo label its command writes; this role sends only the kind.
type lastActionUndoer struct {
	actions *bridge.Actions
	allowed func(dawport.Capability) error
}

var _ dawport.LastActionUndoer = lastActionUndoer{}

const (
	// messageNotLast is the refusal when REAPER's next undo point is not the app's action of that kind.
	messageNotLast             = "REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER."
	messageUndoSteps           = "The number of steps to undo must be 1 to 12, so nothing was undone."
	messageUndoScriptOutdated  = "The app's script in REAPER is older than this app and cannot undo the app's actions, so nothing was undone. Import the script again from this app's REAPER folder."
	messageUndoRecordingInDAW  = "REAPER is recording. Stop recording first."
	messageUndoPartialTemplate = "Undid %d of the %d %s in REAPER. The rest are no longer REAPER's last actions, so they were left alone. Use Edit > Undo in REAPER for them."
	messageUndoneTake          = "Undid the take in REAPER."
)

// actionNouns words each kind for the sentences: one, and several. A take is one take however many points it left (a roll
// adds one), so all of them undone is messageUndoneTake, and the plural names its passes.
var actionNouns = map[dawport.ActionKind][2]string{
	dawport.ActionCutRange:   {"cut", "cuts"},
	dawport.ActionRecordTake: {"take", "recorded passes of the take"},
	// A replacement or a put-back is one undo point, so the plural only reaches a run of them.
	dawport.ActionReplaceRange:       {"replacement", "replacements"},
	dawport.ActionRestoreReplacement: {"put-back", "put-backs"},
	dawport.ActionUseRetake:          {"new read", "new reads"},
	dawport.ActionRestoreRetake:      {"put-back", "put-backs"},
	// A used take is a choice of which take plays; the plural only reaches a run of them.
	dawport.ActionUseTake: {"choice of take", "choices of take"},
	// A hide is one undo point, so the plural only reaches a run of them.
	dawport.ActionHideTakes: {"hiding of takes", "hidings of takes"},
	// Each is one undo point, so the plural only reaches a run of them.
	dawport.ActionStackTakes:   {"stacking of takes", "stackings of takes"},
	dawport.ActionUnstackTakes: {"un-stacking of takes", "un-stackings of takes"},
	dawport.ActionSplitTake:    {"split", "splits"},
	// Each is one undo point, so the plural only reaches a run of them.
	dawport.ActionLevelMatch:  {"level change", "level changes"},
	dawport.ActionRangeGain:   {"lowering of stretches", "lowerings of stretches"},
	dawport.ActionClickRepair: {"click repair", "click repairs"},
	// A chain edit is one undo point, so the plural only reaches a run of them.
	dawport.ActionAddRangeFX:    {"effect added", "effects added"},
	dawport.ActionRemoveRangeFX: {"effect taken off", "effects taken off"},
	dawport.ActionSetFXParam:    {"change of an effect setting", "changes of an effect setting"},
	dawport.ActionBypassFX:      {"bypass", "bypasses"},
	dawport.ActionEnableFX:      {"turning an effect back on", "times an effect was turned back on"},
}

// LastAction reads whether REAPER's next undo point is kind's. Anything that keeps it from telling (the capability refused, REAPER
// not answering, an older script, a refusal) is LastActionUnknown, not an error; a kind this build does not know is ErrActionKind.
func (u lastActionUndoer) LastAction(ctx context.Context, kind dawport.ActionKind) (dawport.LastAction, error) {
	if !kind.Valid() {
		return dawport.LastActionUnknown, dawport.ErrActionKind
	}
	if u.allowed != nil && u.allowed(dawport.CapUndoLast) != nil {
		return dawport.LastActionUnknown, nil
	}
	got, err := u.actions.LastAction(ctx, string(kind))
	switch {
	case errors.Is(err, bridge.ErrUndoKind):
		return dawport.LastActionUnknown, dawport.ErrActionKind
	case err != nil:
		return dawport.LastActionUnknown, nil
	case got.This:
		return dawport.LastActionThis, nil
	default:
		return dawport.LastActionOther, nil
	}
}

// UndoLast undoes up to steps of kind's undo points from the top of REAPER's history. The top point not being kind's is refused
// with messageNotLast and nothing undone; stopping at another point part way is ok, changed, and says how many were undone. It
// asks allowed itself first, so a refusal is the capability's own sentence. An undo adds no undo point, so UndoSteps is 0.
func (u lastActionUndoer) UndoLast(ctx context.Context, kind dawport.ActionKind, steps int) (dawport.Result, error) {
	if !kind.Valid() {
		return dawport.Result{}, dawport.ErrActionKind
	}
	if u.allowed != nil {
		if refused, ok := dawport.RefusedFrom(u.allowed(dawport.CapUndoLast)); ok {
			return refused, nil
		}
	}
	if steps < 1 || steps > dawport.MaxUndoLastSteps {
		return dawport.Refused(messageUndoSteps), nil
	}
	got, err := u.actions.UndoLast(ctx, string(kind), steps)
	var refusal *bridge.RefusalError
	switch {
	case errors.Is(err, bridge.ErrUndoKind):
		return dawport.Result{}, dawport.ErrActionKind
	case errors.Is(err, bridge.ErrRecording):
		return dawport.Refused(messageUndoRecordingInDAW), nil
	case errors.Is(err, bridge.ErrScriptOutdated):
		return dawport.Refused(messageUndoScriptOutdated), nil
	case errors.As(err, &refusal):
		return dawport.Refused(refusal.Sentence), nil
	case err != nil:
		return dawport.Result{}, err
	}
	if got.Undone == 0 {
		return dawport.Refused(messageNotLast), nil
	}
	return dawport.OK(undoneMessage(kind, got.Undone, steps), true).WithUndoSteps(0), nil
}

// undoneMessage words undone of steps points of kind undone.
func undoneMessage(kind dawport.ActionKind, undone, steps int) string {
	noun := actionNouns[kind]
	switch {
	case undone < steps:
		return fmt.Sprintf(messageUndoPartialTemplate, undone, steps, noun[1])
	case kind == dawport.ActionRecordTake:
		return messageUndoneTake
	case undone == 1:
		return "Undid the " + noun[0] + " in REAPER."
	default:
		return fmt.Sprintf("Undid the last %d %s in REAPER.", undone, noun[1])
	}
}

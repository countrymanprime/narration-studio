package bridge

import (
	"context"
	"fmt"
)

// A retake recorded after the chapter's last audio, put in the old read's place, and both reads moved back (#5114;
// use_retake and restore_retake in narration_replace.lua). Experimental (actions.go) until the owner's pass has run them.

// UseRetakeRequest names the old read (project seconds Start..End of ItemGUID) and the retake (project seconds RetakeStart,
// in RetakeGUID's item, to RetakeEnd, in RetakeEndGUID's), all on the narrator's track. FadeMs (0 to MaxCutFadeMs) is the fade
// at each seam and ID names the change, stamped on the moved items so it can be moved back.
type UseRetakeRequest struct {
	ItemGUID      string
	Start, End    float64
	RetakeGUID    string
	RetakeStart   float64
	RetakeEndGUID string
	RetakeEnd     float64
	FadeMs        int
	ID            string
}

// RetakeMoved is what use_retake and restore_retake did: the first item now in the old read's place (the old read itself for
// a put-back), the old read's piece on the Cuts track (empty for a put-back), the seconds the audio between the two reads
// moved, and the undo points the command added (1).
type RetakeMoved struct {
	ItemGUID    string
	CutItemGUID string
	Shift       float64
	UndoPoints  int
	// At is the project second the new read starts at after a put-back; 0 for a use.
	At float64
}

func (r UseRetakeRequest) check() error {
	switch {
	case normalizeGUID(r.ItemGUID) == "" || normalizeGUID(r.RetakeGUID) == "" || normalizeGUID(r.RetakeEndGUID) == "":
		return fmt.Errorf("%w: no item", ErrBadReplacement)
	case !finite(r.Start) || !finite(r.End) || r.End <= r.Start:
		return fmt.Errorf("%w: words %v to %v", ErrBadReplacement, r.Start, r.End)
	case !finite(r.RetakeStart) || !finite(r.RetakeEnd) || r.RetakeEnd <= r.RetakeStart || r.RetakeStart < r.End:
		return fmt.Errorf("%w: retake %v to %v", ErrBadReplacement, r.RetakeStart, r.RetakeEnd)
	case r.FadeMs < 0 || r.FadeMs > MaxCutFadeMs:
		return fmt.Errorf("%w: fade %d ms", ErrBadReplacement, r.FadeMs)
	case !replacementID.MatchString(r.ID):
		return fmt.Errorf("%w: id %q", ErrBadReplacement, r.ID)
	}
	return nil
}

// UseRetake moves the retake into the old read's place in one undo block; the old read goes to the muted Cuts track and nothing
// is deleted. A GUID that is gone is a *StaleError (Reason "item", "source" or "end"); nothing changes while REAPER records
// (ErrRecording); what only the script can check is a *RefusalError in its words.
func (a *Actions) UseRetake(ctx context.Context, request UseRetakeRequest) (RetakeMoved, error) {
	if err := request.check(); err != nil {
		return RetakeMoved{}, err
	}
	tail := fmt.Sprintf("%s|%s|%s|%d|%s", formatSeconds(request.RetakeStart), request.RetakeEndGUID, formatSeconds(request.RetakeEnd),
		request.FadeMs, request.ID)
	events, err := a.request(ctx, "use_retake", []string{"RETAKE_USED", "ITEM_STALE"}, request.ItemGUID, formatSeconds(request.Start),
		formatSeconds(request.End), request.RetakeGUID, tail)
	if err != nil {
		return RetakeMoved{}, err
	}
	event := events[len(events)-1]
	if event.Tag == "ITEM_STALE" {
		return RetakeMoved{}, &StaleError{GUID: event.Fields[2], Reason: event.Fields[3]}
	}
	return RetakeMoved{ItemGUID: event.Fields[2], CutItemGUID: event.Fields[3], Shift: numberAt(event.Fields, 4), UndoPoints: int(numberAt(event.Fields, 5))}, nil
}

// RestoreRetake moves both reads of the change id back where they were, in one undo block, after a save and reopen too. A read
// that is no longer as it was left is a *StaleError (GUID id; Reason "cut" for the old read, "item" for the new one) and
// nothing changes.
func (a *Actions) RestoreRetake(ctx context.Context, id string) (RetakeMoved, error) {
	if !replacementID.MatchString(id) {
		return RetakeMoved{}, fmt.Errorf("%w: id %q", ErrBadReplacement, id)
	}
	events, err := a.request(ctx, "restore_retake", []string{"RETAKE_RESTORED", "ITEM_STALE"}, id)
	if err != nil {
		return RetakeMoved{}, err
	}
	event := events[len(events)-1]
	if event.Tag == "ITEM_STALE" {
		return RetakeMoved{}, &StaleError{GUID: event.Fields[2], Reason: event.Fields[3]}
	}
	return RetakeMoved{ItemGUID: event.Fields[2], Shift: numberAt(event.Fields, 3), UndoPoints: int(numberAt(event.Fields, 4)), At: numberAt(event.Fields, 5)}, nil
}

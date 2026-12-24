package bridge

import (
	"context"
	"errors"
	"testing"
	"time"
)

// #3647: on a slow link the Booth's read of a track's state gave up at the usual wait and called a slow REAPER not answering.
func TestAPatientReadIsAnsweredAfterTheUsualWait(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, trackStateAnswer)
	actions.SetTimeout(100 * time.Millisecond)
	actions.SetLateWait(fakeAnswersWithin)
	client.SetSlowLink(SlowLink{Delay: 400 * time.Millisecond})

	if _, err := actions.ChapterTrackStateNoItems(context.Background(), testTrack); !errors.Is(err, ErrNoAnswer) {
		t.Fatalf("an unmarked read: err = %v, want ErrNoAnswer at the usual wait", err)
	}
	state, err := actions.ChapterTrackStateNoItems(PatientRead(context.Background()), testTrack)
	if err != nil || state.TrackGUID != testTrack {
		t.Fatalf("a patient read: state %+v, err %v; want REAPER's answer", state, err)
	}
}

func TestAPatientReadStillEndsWhenREAPERNeverAnswers(t *testing.T) {
	actions, _, _ := newActionsSession(t, true)
	actions.SetTimeout(20 * time.Millisecond)
	actions.SetLateWait(20 * time.Millisecond)

	if _, err := actions.ChapterTrackState(PatientRead(context.Background()), testTrack); !errors.Is(err, ErrNoAnswer) {
		t.Fatalf("err = %v, want ErrNoAnswer", err)
	}
}

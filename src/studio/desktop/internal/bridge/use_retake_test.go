package bridge

import (
	"context"
	"errors"
	"slices"
	"testing"
)

// use_retake and restore_retake (narration_replace.lua): the answers as tests/use_retake_test.lua's command sends them (#5114).

func retakeRequest() UseRetakeRequest {
	return UseRetakeRequest{ItemGUID: replaceItem, Start: 5, End: 8, RetakeGUID: replaceSource, RetakeStart: 31,
		RetakeEndGUID: replaceNew, RetakeEnd: 35, FadeMs: 10, ID: "t-0001"}
}

func TestUseRetakeSendsBothRangesAndReadsRETAKE_USED(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"RETAKE_USED", run(command), replaceNew, replaceCut, "1.000000", "1"}}
	})
	got, err := actions.UseRetake(context.Background(), retakeRequest())
	if err != nil {
		t.Fatal(err)
	}
	if want := (RetakeMoved{ItemGUID: replaceNew, CutItemGUID: replaceCut, Shift: 1, UndoPoints: 1}); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	command := fake.commands()[0]
	want := []string{"use_retake", command[2], replaceItem, "5.000000", "8.000000", replaceSource, "31.000000|" + replaceNew + "|35.000000|10|t-0001"}
	if !slices.Equal(command[1:], want) {
		t.Fatalf("command = %v", command)
	}
}

func TestRestoreRetakeSendsTheIDAndAnswersWhichReadIsStale(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"ITEM_STALE", run(command), "t-0001", "cut"}}
	})
	var stale *StaleError
	if _, err := actions.RestoreRetake(context.Background(), "t-0001"); !errors.As(err, &stale) || stale.Reason != "cut" {
		t.Fatalf("got %v", err)
	}
}

func TestUseRetakeRefusesABadRequestAndTheOffSettingWithoutSendingIt(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func([]string) [][]string { return nil })
	before := retakeRequest()
	before.RetakeStart = 6 // inside the words it replaces
	noID := retakeRequest()
	noID.ID = "a|b"
	for _, request := range []UseRetakeRequest{before, noID, {}} {
		if _, err := actions.UseRetake(context.Background(), request); !errors.Is(err, ErrBadReplacement) {
			t.Errorf("%+v: got %v", request, err)
		}
	}
	off, _, _ := newActionsSession(t, false)
	if _, err := off.UseRetake(context.Background(), retakeRequest()); !errors.Is(err, errGateRefused) {
		t.Errorf("setting off: %v", err)
	}
	if len(fake.commands()) != 0 {
		t.Fatalf("commands were written: %v", fake.commands())
	}
}

func TestUseRetakeAnswersStaleItemsAndRefusals(t *testing.T) {
	for name, c := range map[string]struct {
		answer []string
		check  func(error) bool
	}{
		"a gone retake": {[]string{"ITEM_STALE", "", replaceSource, "source"}, func(err error) bool {
			var stale *StaleError
			return errors.As(err, &stale) && stale.Reason == "source"
		}},
		"recording": {[]string{"ERROR", "", "REAPER is recording. Stop recording first."}, func(err error) bool { return errors.Is(err, ErrRecording) }},
	} {
		actions, client, dir := newActionsSession(t, true)
		startFakeReaper(t, client, dir, func(command []string) [][]string {
			answer := slices.Clone(c.answer)
			answer[1] = run(command)
			return [][]string{answer}
		})
		if _, err := actions.UseRetake(context.Background(), retakeRequest()); !c.check(err) {
			t.Errorf("%s: got %v", name, err)
		}
	}
}

func TestRestoreRetakeReadsRETAKE_RESTOREDAndRefusesABadID(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"RETAKE_RESTORED", run(command), replaceItem, "-1.000000", "1", "30.000000"}}
	})
	if _, err := actions.RestoreRetake(context.Background(), "a|b"); !errors.Is(err, ErrBadReplacement) {
		t.Fatalf("a bad id: %v", err)
	}
	got, err := actions.RestoreRetake(context.Background(), "t-0001")
	if want := (RetakeMoved{ItemGUID: replaceItem, Shift: -1, UndoPoints: 1, At: 30}); err != nil || got != want {
		t.Fatalf("got %+v, %v", got, err)
	}
	off, _, _ := newActionsSession(t, false)
	if _, err := off.RestoreRetake(context.Background(), "t-0001"); !errors.Is(err, errGateRefused) {
		t.Fatalf("setting off: %v", err)
	}
}

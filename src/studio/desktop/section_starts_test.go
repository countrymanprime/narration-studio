package main

import (
	"context"
	"testing"

	"desktop/internal/dawport"
	"desktop/internal/editlog"
)

// A take that plays a section from 30 s of its file: a finding's times count the section's start, the DAW's start offset does
// not (#4553). A time 40 s into the file is 10 s into the item.
func TestASectionTakeIsSentTimesFromItsSectionStart(t *testing.T) {
	section := sectionStarts(func(string, string) float64 { return 30 })
	items := []dawport.TrackItem{{ItemGUID: "{I}", TakeGUID: "{T}", Position: 0, Length: 60, PlayRate: 1, SourceFile: "their.wav"}}
	live := splitTrack(&items, nil, nil)

	click := &fakeClickRepairer{answer: dawport.OK("ok", true)}
	got, err := dawRepairClickIn(t.Context(), "REAPER", available(), click, live, section, "c-0001", "{T}", []DawClick{{Start: 80, End: 80.005}})
	if err != nil || !got.OK || len(click.sent) != 1 || click.sent[0].Clicks[0].Start != 50 {
		t.Errorf("click: %+v, %v, sent %+v; want 50 s", got, err, click.sent)
	}
	gain := &fakeGainReducer{answer: dawport.OK("ok", true)}
	got, err = dawReduceRangeGainIn(t.Context(), "REAPER", available(), gain, live, section, "c-0001", "{T}", []DawGainStretch{{Start: 40, End: 41}}, 6)
	if err != nil || !got.OK || len(gain.sent) != 1 || gain.sent[0].Stretches[0] != (dawport.GainStretch{Start: 10, End: 11}) {
		t.Errorf("gain: %+v, %v, sent %+v; want 10 to 11 s", got, err, gain.sent)
	}
	// Before the section there is nothing of the take.
	got, err = dawReduceRangeGainIn(t.Context(), "REAPER", available(), gain, live, section, "c-0001", "{T}", []DawGainStretch{{Start: 10, End: 11}}, 6)
	if err != nil || got.OK || len(gain.sent) != 1 {
		t.Errorf("gain before the section: %+v, %v; want a refusal", got, err)
	}

	deps := replaceDeps{daw: "REAPER", section: section, theirs: func(context.Context, string) (dawport.TrackState, error) {
		return dawport.TrackState{Items: items}, nil
	}}
	// Replace places their stretch by the same sum, and hands the bridge the section start to add to the new take (#4558).
	from, to, start, refused, err := theirProjectSeconds(t.Context(), deps, editlog.NarratorFile{Item: "{I}", Path: "their.wav"}, 40, 43)
	if err != nil || refused != nil || from != 10 || to != 13 || start != 30 {
		t.Errorf("replace: %v to %v, section %v, %+v, %v; want 10 to 13, section 30", from, to, start, refused, err)
	}
	// A time within the tolerance before the section is not sent below 0.
	odd := sectionStarts(func(string, string) float64 { return 30.1234567 })
	click = &fakeClickRepairer{answer: dawport.OK("ok", true)}
	got, err = dawRepairClickIn(t.Context(), "REAPER", available(), click, live, odd, "c-0001", "{T}", []DawClick{{Start: 30.123456, End: 30.128}})
	if err != nil || !got.OK || len(click.sent) != 1 || click.sent[0].Clicks[0].Start != 0 {
		t.Errorf("click at the section's edge: %+v, %v, sent %+v; want a start of 0", got, err, click.sent)
	}
}

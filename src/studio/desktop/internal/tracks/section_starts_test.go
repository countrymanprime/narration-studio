package tracks

import "testing"

// REAPER's live start offset counts from the start of a take's source section; SectionStarts answers what to add (#4553).
func TestSectionStartsAnswersByTakeThenByFile(t *testing.T) {
	section := func(start float64) *SectionOffsets { return &SectionOffsets{StartPos: start, Length: 60} }
	project := Project{Tracks: []Track{{Items: []Item{{Takes: []Take{
		{GUID: "{a}", SourceFile: `C:\Book\One.wav`, Section: section(30)},
		{GUID: "{B}", SourceFile: "two.wav", Section: section(10)},
		{GUID: "{C}", SourceFile: "two.wav"},
		{SourceFile: "three.wav", Section: section(5)},
	}}}}}}
	of := project.SectionStarts()
	for _, c := range []struct {
		take, file string
		want       float64
	}{
		{"{A}", "anything.wav", 30},           // the take, braces and case aside
		{"{C}", "two.wav", 0},                 // a whole-file take of a file another take plays a section of
		{"{NEW}", "D:/elsewhere/one.wav", 30}, // a split's new piece: the start its file's takes share
		{"{NEW}", "two.wav", 0},               // they differ
		{"{NEW}", "three.wav", 5},             // a saved take with no GUID still says its file's start
		{"{NEW}", "unknown.wav", 0},
	} {
		if got := of(c.take, c.file); got != c.want {
			t.Errorf("SectionStarts()(%q, %q) = %v, want %v", c.take, c.file, got, c.want)
		}
	}
}

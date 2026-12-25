package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"desktop/internal/brand"
	"desktop/internal/coverage"
	"desktop/internal/evidence"
	"desktop/internal/manuscript"
	"desktop/internal/passagemap"
	"desktop/internal/recordedthrough"
	"desktop/internal/teleprompter"
	"desktop/internal/tracks"
)

// Two chapters of two ten-word paragraphs each, after a one-word title: 21 script words a chapter.
const throughManuscript = `{"documentId":"doc-1","chapters":[{"id":"c1","title":"One"},{"id":"c2","title":"Two"},{"id":"c3","title":"Three"}],
"paragraphs":[{"id":"p1","chapterId":"c1","text":"a b c d e f g h i j"},{"id":"p2","chapterId":"c1","text":"k l m n o p q r s t"},
{"id":"p3","chapterId":"c2","text":"a b c d e f g h i j"},{"id":"p4","chapterId":"c2","text":"k l m n o p q r s t"},
{"id":"p5","chapterId":"c3","text":"a b c d e f g h i j"},{"id":"p6","chapterId":"c3","text":"k l m n o p q r s t"}]}`

func throughProject(t *testing.T, body string) string {
	t.Helper()
	project := t.TempDir()
	dir := filepath.Join(project, brand.ProjectFolder, "manuscript")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "manuscript.json"), []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return project
}

func TestEachChapterIsRecordedThroughWhatItsOwnSourcesSay(t *testing.T) {
	project := throughProject(t, throughManuscript)
	// c1: the Booth followed a take from the top to word 15 (p2's fifth word, index 4).
	if err := teleprompter.WriteReadingFrom(project, "c1", 0, 15, 21, "listening", time.Now()); err != nil {
		t.Fatal(err)
	}
	// c2: Proof heard all of p3 and none of p4; c3: only its track length is known, the whole chapter and more.
	proof := map[string][]coverage.ParagraphLine{"c2": {{ID: "p3", Tokens: 10, Present: 10}, {ID: "p4", Tokens: 10, Present: 0}}}
	lengths := map[string]manuscript.RecordedLength{"c1": {Unavailable: manuscript.RecordedUnlinked}, "c3": {Seconds: 600}}

	got := recordedThroughsFor(project, []string{"c1", "c2", "c3", "gone"}, proof, lengths).Through

	want := map[string]recordedthrough.Through{
		"c1": {ParagraphID: "p2", Paragraph: 2, Word: 3, Percent: 71, Source: recordedthrough.SourceBooth, Confident: true},
		"c2": {ParagraphID: "p3", Paragraph: 1, Word: 9, Percent: 52, Source: recordedthrough.SourceProof, Confident: true},
		"c3": {ParagraphID: "p6", Paragraph: 2, Word: 9, Percent: 100, Complete: true, Source: recordedthrough.SourceDAW},
	}
	if len(got) != len(want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	for id, place := range want {
		if got[id] != place {
			t.Fatalf("%s = %+v, want %+v", id, got[id], place)
		}
	}
}

func TestAChapterEditedSinceItsTakesFallsBackToTheTrackLength(t *testing.T) {
	project := throughProject(t, throughManuscript)
	if err := teleprompter.WriteReadingFrom(project, "c1", 0, 20, 21, "listening", time.Now()); err != nil {
		t.Fatal(err)
	}
	edited := throughProject(t, strings.Replace(throughManuscript, "k l m n o p q r s t", "k l m n o p q r s t u v", 1))
	if err := os.Rename(filepath.Join(edited, brand.ProjectFolder, "manuscript", "manuscript.json"), filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json")); err != nil {
		t.Fatal(err)
	}
	half := 12.0 * 3600 / 9300 // 12 of the 23 words at the planning pace
	got := recordedThroughsFor(project, []string{"c1"}, nil, map[string]manuscript.RecordedLength{"c1": {Seconds: half}}).Through
	if place := got["c1"]; place.Source != recordedthrough.SourceDAW || place.Confident || place.Complete || place.Percent != 52 {
		t.Fatalf("c1 = %+v, want an estimate of about half", place)
	}
	if got := recordedThroughsFor(project, []string{"c1"}, nil, nil).Through; len(got) != 0 {
		t.Fatalf("with no track length the edited chapter says %+v, want nothing", got)
	}
}

// "Nothing recorded" is said only when the host is sure (#3858): every doubt leaves the chapter unnamed, so a page keeps what it did before.
func TestAChapterHasNothingRecordedOnlyWhenTheHostIsSure(t *testing.T) {
	project := throughProject(t, throughManuscript)
	// c2 was followed by a take while the DAW's project was not saved, so its track still reads empty.
	if err := teleprompter.WriteReadingFrom(project, "c2", 0, 9, 20, "listening", time.Now()); err != nil {
		t.Fatal(err)
	}
	// c3 has a take the Booth marked but could not follow.
	mark := `{"schemaVersion":1,"marks":[{"id":"m1","run":"r1","chapterId":"c3","pid":"p5","word":0,"sec":0,"kind":"start","itemGuid":"","takeGuid":""}]}`
	if err := os.WriteFile(passagemap.File(project), []byte(mark), 0o600); err != nil {
		t.Fatal(err)
	}
	empty := manuscript.RecordedLength{}
	for _, c := range []struct {
		name    string
		chapter string
		proof   []coverage.ParagraphLine
		lengths map[string]manuscript.RecordedLength
		want    bool
	}{
		{"an empty track nobody was heard on", "c1", nil, map[string]manuscript.RecordedLength{"c1": empty}, true},
		{"a check that heard nothing", "c1", []coverage.ParagraphLine{{ID: "p1", Tokens: 10}}, map[string]manuscript.RecordedLength{"c1": empty}, true},
		{"a take followed, the project not saved", "c2", nil, map[string]manuscript.RecordedLength{"c2": empty}, false},
		{"a check that heard words", "c1", []coverage.ParagraphLine{{ID: "p1", Tokens: 10, Present: 4}}, map[string]manuscript.RecordedLength{"c1": empty}, false},
		{"a take marked but not followed", "c3", nil, map[string]manuscript.RecordedLength{"c3": empty}, false},
		{"items that are muted or on a lane not playing", "c1", nil, map[string]manuscript.RecordedLength{"c1": {HasItems: true}}, false},
		{"audio on the track", "c1", nil, map[string]manuscript.RecordedLength{"c1": {Seconds: 5}}, false},
		{"a length that cannot be read", "c1", nil, map[string]manuscript.RecordedLength{"c1": {Unavailable: manuscript.RecordedMultipleTracks}}, false},
		{"no length at all", "c1", nil, nil, false},
	} {
		got := recordedThroughsFor(project, []string{c.chapter}, map[string][]coverage.ParagraphLine{c.chapter: c.proof}, c.lengths)
		if got.Nothing[c.chapter] != c.want {
			t.Errorf("%s: nothing = %v, want %v (%+v)", c.name, got.Nothing[c.chapter], c.want, got.Through)
		}
	}
}

func TestNoManuscriptGivesNoPlaces(t *testing.T) {
	if got := recordedThroughsFor(t.TempDir(), []string{"c1"}, nil, nil).Through; len(got) != 0 {
		t.Fatalf("got %+v, want none", got)
	}
	if got := recordedThroughs("", nil, nil, nil)([]string{"c1"}, nil); got.Through != nil || got.Nothing != nil || got.Fractions != nil {
		t.Fatalf("with no project got %+v, want nothing", got)
	}
}

// The provider reads the manuscript the manuscript service already holds: placing the chapters decodes nothing more
// (issue 3802). The service still reads and hashes the file, which is how it knows its parse is the file's.
func TestTheProviderReadsTheManuscriptTheServiceHolds(t *testing.T) {
	project := throughProject(t, strings.Replace(throughManuscript, `{"documentId"`, `{"schemaVersion":1,"documentId"`, 1))
	service := manuscript.New(project)
	if _, err := service.Load(); err != nil {
		t.Fatal(err)
	}
	parsed := manuscript.Parses()
	lengths := map[string]manuscript.RecordedLength{"c3": {Seconds: 600}}
	if got := recordedThroughs(project, nil, nil, service)([]string{"c3"}, lengths).Through; len(got) != 1 {
		t.Fatalf("through the service's manuscript = %v, want c3 placed", got)
	}
	if got := manuscript.Parses() - parsed; got != 0 {
		t.Fatalf("placing the chapters decoded the manuscript %d more times, want the service's one parse", got)
	}
}

// A recorded length of 0 is not an empty track: muted takes, takes on a lane that does not play and a track marked as not a voice
// still hold items (#3858).
func TestATrackWithItemsNobodyHearsIsNotEmpty(t *testing.T) {
	const guid = "{A}"
	for name, track := range map[string]tracks.Track{
		"muted":            {GUID: guid, Items: []tracks.Item{{Length: 600, Muted: true}}},
		"lane not playing": {GUID: guid, FixedLanes: true, Items: []tracks.Item{{Length: 600, Lane: 3}}},
	} {
		project := tracks.Project{Tracks: []tracks.Track{track}}
		got := recordedLengthsFor([]string{"c1"}, []evidence.TrackMapping{{ChapterID: "c1", TrackGUID: guid}}, project, true)["c1"]
		if got.Seconds != 0 || !got.HasItems {
			t.Errorf("%s: %+v, want 0 seconds and items", name, got)
		}
	}
	folder := tracks.Project{Tracks: []tracks.Track{{GUID: guid, IsFolder: true}, {GUID: "{B}", Depth: 1, Items: []tracks.Item{{Length: 5}}}}}
	if !folder.WithAudioSkip(func(id string) bool { return id == "{B}" }).ChapterHasItems(guid) {
		t.Error("a track marked as not a voice still holds its items")
	}
}

// A passage map that cannot be read leaves no chapter called unrecorded, and the look never moves the narrator's file (#3858).
func TestADamagedPassageMapSaysNothingAndStaysPut(t *testing.T) {
	for name, body := range map[string]string{"cut short": `{"schemaVersion":1,"marks":[{"chapterId":"c1"`, "newer": `{"schemaVersion":99,"marks":[]}`} {
		project := throughProject(t, throughManuscript)
		if err := os.WriteFile(passagemap.File(project), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		got := recordedThroughsFor(project, []string{"c1"}, nil, map[string]manuscript.RecordedLength{"c1": {}})
		if len(got.Nothing) != 0 {
			t.Errorf("%s: nothing = %v, want no chapter named", name, got.Nothing)
		}
		if kept, err := os.ReadFile(passagemap.File(project)); err != nil || string(kept) != body {
			t.Errorf("%s: the file was touched: %v %q", name, err, kept)
		}
	}
}

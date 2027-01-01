package main

import (
	"encoding/json"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/passagemap"
	"desktop/internal/recording/recordingtest"
)

func decodePassageMarks(t *testing.T) func(string, error) []passagemap.Resolved {
	return func(payload string, err error) []passagemap.Resolved {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		var marks []passagemap.Resolved
		if err := json.Unmarshal([]byte(payload), &marks); err != nil {
			t.Fatalf("%v: %s", err, payload)
		}
		return marks
	}
}

// passageMapRun is a take of previewManuscriptOK's first chapter: begun at its first word, rolled at the second
// paragraph's start after reading "Alice walked through the forest", and stopped at the end of the second paragraph.
func passageMapRun() []PassageMapMarkInput {
	return []PassageMapMarkInput{
		{PID: "p-000001", Word: 0, Sec: 0, Kind: "start"},
		{PID: "p-000002", Word: 0, Sec: 6.5, Kind: "roll", Prev: &PassageMapMarkPlace{PID: "p-000001", Word: 5}},
		{PID: "p-000002", Word: 9, Sec: 11.25, Kind: "stop", Prev: &PassageMapMarkPlace{PID: "p-000002", Word: 9}},
	}
}

func TestPassageMapBindingsRecordARunAndListIt(t *testing.T) {
	host := recorderHost(t, &recordingtest.Fake{})
	if list := decodePassageMarks(t)(host.PassageMapList("c-0001")); len(list) != 0 {
		t.Fatalf("list of a new project = %+v", list)
	}
	marks := decodePassageMarks(t)(host.PassageMapRecordRun("c-0001", passageMapRun()))
	if len(marks) != 3 || marks[0].Run != "c-0001.1" || marks[1].Prev == nil || marks[1].Prev.Word != 5 || marks[2].Kind != "stop" {
		t.Fatalf("recorded = %+v", marks)
	}
	if list := decodePassageMarks(t)(host.PassageMapList("c-0001")); len(list) != 3 || list[2].ID != marks[2].ID {
		t.Fatalf("list = %+v", list)
	}
	// "called Bob, running to catch up." has nine words: a tenth is refused, with a sentence, and nothing is saved.
	run := passageMapRun()
	run[2].Prev.Word = 10
	if _, err := host.PassageMapRecordRun("c-0001", run); err == nil {
		t.Fatal("a word past the paragraph was saved")
	}
	if _, err := host.PassageMapRecordRun("c-0002", passageMapRun()); err == nil {
		t.Fatal("a run on another chapter's paragraphs was saved")
	}
	if list := decodePassageMarks(t)(host.PassageMapList("c-0001")); len(list) != 3 {
		t.Fatalf("list after refusals = %+v", list)
	}
}

// With the built-in recorder there is no DAW item: the stamp is the take's name, read from the recorder, never the UI.
func TestPassageMapStampIsTheBuiltinRecordersTakeName(t *testing.T) {
	host := recorderHost(t, &recordingtest.Fake{})
	chooseEngine(t, host, engineBuiltin)
	recordTake(t, host, "Mic")
	stopTake(t, host)
	waitRecorderIdle(t, host)
	marks := decodePassageMarks(t)(host.PassageMapRecordRun("c-0001", passageMapRun()))
	for _, mark := range marks {
		if mark.ItemGUID != "Take 001" || mark.TakeGUID != "Take 001" {
			t.Fatalf("mark = %+v", mark)
		}
	}
}

// With the DAW, the host reads the chapter's linked track when a take begins and again when the run ends, and stamps the item
// the take recorded and its active take, here one recorded over an earlier place with a later item after it (#5051).
func TestPassageMapStampIsTheItemTheTakeRecorded(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	book, err := passageMapBook(host.manuscript)()
	if err != nil {
		t.Fatal(err)
	}
	var first passagemap.Line
	for _, line := range book.Lines {
		if line.ChapterID == ids[0] && line.Words > 0 {
			first = line
			break
		}
	}
	run := []passagemap.MarkInput{
		{PID: first.ID, Kind: passagemap.KindStart},
		{PID: first.ID, Word: first.Words, Sec: 3, Kind: passagemap.KindStop, Prev: &passagemap.Place{PID: first.ID, Word: first.Words}},
	}
	item := func(n, file string, at float64) bridge.TrackItem {
		return bridge.TrackItem{ItemGUID: "{AAAAAAAA-0000-4000-8000-00000000000" + n + "}", TakeGUID: "{BBBBBBBB-0000-4000-8000-00000000000" + n + "}", SourceFile: file, Position: at}
	}
	first2 := []bridge.TrackItem{item("1", "one.wav", 0), item("2", "two.wav", 60)}
	reader := &fakeTrackStates{state: bridge.TrackState{Items: first2}}
	host.noteTakeSources(host.services(), reader, ids[0])
	<-host.takeSources.read
	reader.asked = nil
	reader.state = bridge.TrackState{Items: []bridge.TrackItem{first2[0], item("3", "three.wav", 0), first2[1]}}
	marks, err := host.passageMapIn(host.services(), reader).RecordRun(ids[0], run)
	if err != nil {
		t.Fatal(err)
	}
	if len(reader.asked) != 1 || reader.asked[0] != readAloudTrack {
		t.Fatalf("asked REAPER about %v", reader.asked)
	}
	for _, mark := range marks {
		if mark.ItemGUID != "{AAAAAAAA-0000-4000-8000-000000000003}" || mark.TakeGUID != "{BBBBBBBB-0000-4000-8000-000000000003}" {
			t.Fatalf("mark = %+v", mark)
		}
	}
	// A run with no take of the app's behind it (one started in the DAW) cannot be told, and is left unstamped.
	marks, err = host.passageMapIn(host.services(), reader).RecordRun(ids[0], run)
	if err != nil || marks[0].ItemGUID != "" {
		t.Fatalf("with no take of the app's: %+v, %v", marks, err)
	}
	// A chapter with no linked track never asks the DAW, and its run is kept unstamped.
	reader.asked = nil
	var other passagemap.Line
	for _, line := range book.Lines {
		if line.ChapterID == ids[1] {
			other = line
			break
		}
	}
	run = []passagemap.MarkInput{
		{PID: other.ID, Kind: passagemap.KindStart},
		{PID: other.ID, Sec: 1, Kind: passagemap.KindStop, Prev: &passagemap.Place{PID: other.ID}},
	}
	marks, err = host.passageMapIn(host.services(), reader).RecordRun(ids[1], run)
	if err != nil {
		t.Fatal(err)
	}
	if len(reader.asked) != 0 || marks[0].ItemGUID != "" || marks[0].TakeGUID != "" {
		t.Fatalf("unlinked chapter: asked %v, marks %+v", reader.asked, marks)
	}
}

func TestPassageMapWithNoProjectSavesNothing(t *testing.T) {
	host := newTestHost(t)
	if _, err := host.PassageMapRecordRun("c-0001", passageMapRun()); err == nil {
		t.Fatal("a run with no project was saved")
	}
	if list := decodePassageMarks(t)(host.PassageMapList("c-0001")); len(list) != 0 {
		t.Fatalf("list with no project = %+v", list)
	}
}

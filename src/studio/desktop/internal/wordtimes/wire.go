package wordtimes

import (
	"path/filepath"
	"strings"

	"desktop/internal/bridge"
	"desktop/internal/coverage"
	"desktop/internal/tracks"
)

// The wire half of the word-times table: WorkspaceWordTimes (src/studio/desktop/bindings_workspace_wordtimes.go) reads the stored alignment,
// the saved project and the live track, and this file turns them into Compute's input and Compute's table into the answer the UI parses.

// WireRow is one word on the wire. Item indexes the answer's items list (-1 when no item plays the word).
type WireRow struct {
	Index   int     `json:"i"`
	State   string  `json:"state"`
	Start   float64 `json:"start"`
	End     float64 `json:"end"`
	Item    int     `json:"item"`
	Clipped bool    `json:"clipped"`
	Misread bool    `json:"misread"`
}

// WireView is WorkspaceWordTimes' answer.
type WireView struct {
	Available   bool      `json:"available"`
	Version     string    `json:"version"`
	ChangeCount int       `json:"changeCount"`
	Items       []string  `json:"items"`
	Words       []WireRow `json:"words"`
}

// Unavailable is the answer when the table cannot be made now.
func Unavailable() WireView {
	return WireView{Items: []string{}, Words: []WireRow{}}
}

// Wire makes the table from the stored alignment, the saved project (where an alignment item's source file is read) and the live track.
func Wire(view coverage.AlignmentView, saved tracks.Project, state bridge.TrackState) WireView {
	return wireOf(TableOf(view, saved, state))
}

// TableOf places every word of the stored alignment in the project now: Wire's table before it is put on the wire.
func TableOf(view coverage.AlignmentView, saved tracks.Project, state bridge.TrackState) Table {
	items := make([]Item, 0, len(view.Items))
	for _, it := range view.Items {
		item := Item{Index: it.Index, GUID: it.ItemGUID}
		if _, found, ok := saved.ItemByGUID(it.ItemGUID); ok {
			item.SourceFile = found.SourceFile
		}
		items = append(items, item)
	}
	words := make([]Word, 0, len(view.Tokens))
	for _, t := range view.Tokens {
		w := Word{Index: t.Index, ItemIndex: -1, Misread: t.Status == "misread"}
		if t.Item != nil && t.Start != nil && t.End != nil {
			w.ItemIndex, w.Start, w.End = *t.Item, *t.Start, *t.End
		}
		words = append(words, w)
	}
	section := sectionStarts(saved)
	live := make([]Live, 0, len(state.Items))
	for _, it := range state.Items {
		live = append(live, Live{
			GUID: it.ItemGUID, SourceFile: it.SourceFile, Position: it.Position, Length: it.Length,
			SourceStart: section(it.TakeGUID, it.SourceFile) + it.SourceOffset, PlayRate: it.PlayRate, Muted: it.Muted != nil && *it.Muted,
		})
	}
	return Compute(Input{Words: words, Items: items, Live: live, ChangeCount: state.ChangeCount, RecordID: view.RecordID})
}

// sectionStarts answers where a live take's source SECTION starts in its file, as the saved project has it: REAPER's start
// offset counts from there, a word's times from the start of the file (#4521). The take is looked up by its GUID; one the saved
// project does not have (the new piece of a split) takes the start every saved take of its file shares, or 0 when they differ.
func sectionStarts(saved tracks.Project) func(takeGUID, sourceFile string) float64 {
	name := func(file string) string { return strings.ToLower(filepath.Base(strings.ReplaceAll(file, `\`, "/"))) }
	guid := func(id string) string { return strings.ToUpper(strings.Trim(id, "{}")) }
	byTake, byFile, mixed := map[string]float64{}, map[string]float64{}, map[string]bool{}
	for _, track := range saved.Tracks {
		for _, item := range track.Items {
			for _, take := range item.Takes {
				start := 0.0
				if take.Section != nil {
					start = take.Section.StartPos
				}
				if take.GUID != "" {
					byTake[guid(take.GUID)] = start
				}
				file := name(take.SourceFile)
				if seen, ok := byFile[file]; ok && seen != start {
					mixed[file] = true
				}
				byFile[file] = start
			}
		}
	}
	return func(takeGUID, sourceFile string) float64 {
		if start, ok := byTake[guid(takeGUID)]; ok {
			return start
		}
		if file := name(sourceFile); !mixed[file] {
			return byFile[file]
		}
		return 0
	}
}

func wireOf(table Table) WireView {
	out := WireView{Available: true, Version: table.Version, ChangeCount: table.ChangeCount, Items: []string{}, Words: make([]WireRow, 0, len(table.Rows))}
	index := map[string]int{}
	for _, r := range table.Rows {
		row := WireRow{Index: r.Index, State: string(r.State), Start: r.Start, End: r.End, Item: -1, Clipped: r.Clipped, Misread: r.Misread}
		if r.ItemGUID != "" {
			at, seen := index[r.ItemGUID]
			if !seen {
				at = len(out.Items)
				index[r.ItemGUID] = at
				out.Items = append(out.Items, r.ItemGUID)
			}
			row.Item = at
		}
		out.Words = append(out.Words, row)
	}
	return out
}

package main

import (
	"context"
	"testing"

	"desktop/internal/dawport"
)

// readAsSaved is Host.rangeRead for a test: the DAW holds chapterID's items where the saved project has them, each then
// changed by edit (nil changes nothing). An edit answering false takes the item off the track.
func readAsSaved(t *testing.T, host *Host, chapterID string, edit func(*dawport.TrackItem) bool) {
	t.Helper()
	svc := host.services()
	view, err := svc.coverage.Alignment(chapterID, coverageSettings(svc.settings).Alignment)
	if err != nil {
		t.Fatal(err)
	}
	host.rangeRead = func(context.Context, string) ([]dawport.TrackItem, *dawport.Result, error) {
		var items []dawport.TrackItem
		for _, saved := range view.Items {
			item := dawport.TrackItem{ItemGUID: saved.ItemGUID, TakeGUID: saved.TakeGUID, Position: saved.Position,
				Length: saved.Length, SourceOffset: saved.SourceStart - saved.SectionStart, PlayRate: saved.PlayRate}
			if edit == nil || edit(&item) {
				items = append(items, item)
			}
		}
		return items, nil, nil
	}
}

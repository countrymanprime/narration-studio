package main

import (
	"context"
	"fmt"

	"desktop/internal/coverage"
	"desktop/internal/dawport"
)

const rangeMovedSentence = "That audio has changed in the %s project since it was saved, so nothing was changed. Save the project and try again."

// rangeItems is the live read a range of words follows before it is sent (#4516): nil for an engine whose items the saved
// project does not name (Audacity), where the range goes as the saved project places it.
func (h *Host) rangeItems(svc hostServices, resolver *dawport.Resolver) splitLive {
	if !resolver.NamesSavedItems() {
		return nil
	}
	if h.rangeRead != nil {
		return h.rangeRead
	}
	return h.stackSourcesIn(svc, resolver.Support(dawport.CapTrackState)).live
}

// followItem moves request, placed with its item as the saved project has it, to where the DAW has that audio now. The stored
// alignment reads item positions from the saved .rpp, and a cut that closes its gap, or a move by hand, changes them without
// saving, so the saved seconds can lie over other audio (#4516). The words are the same seconds of the same take wherever the
// item is, so those are what is looked for; an item or take that is gone, or that no longer holds them, is refused as stale.
func followItem(ctx context.Context, name string, live splitLive, view coverage.AlignmentView, request dawport.RangeRequest) (dawport.RangeRequest, *dawport.Result, error) {
	if live == nil {
		return request, nil, nil
	}
	items, refused, err := live(ctx, request.ChapterID)
	if err != nil {
		result := splitRefusal(name, err)
		return request, &result, nil
	}
	if refused != nil {
		return request, refused, nil
	}
	wanted := splitGUID(request.ItemGUID)
	for _, saved := range view.Items {
		if splitGUID(saved.ItemGUID) != wanted {
			continue
		}
		for _, item := range items {
			if splitGUID(item.ItemGUID) != wanted || splitGUID(item.TakeGUID) != splitGUID(saved.TakeGUID) {
				continue
			}
			at := func(seconds float64) float64 {
				source := saved.SourceStart + (seconds-saved.Position)*playRate(saved.PlayRate)
				// The live offset counts from the start of the take's source section, the saved source start from the start of its file.
				return item.Position + (source-saved.SectionStart-item.SourceOffset)/playRate(item.PlayRate)
			}
			from, to := at(request.Start), at(request.End)
			if from >= item.Position-gainTolerance && to <= item.Position+item.Length+gainTolerance {
				request.Start, request.End = max(from, item.Position), min(to, item.Position+item.Length)
				return request, nil, nil
			}
		}
	}
	stale := dawport.RefusedStale(fmt.Sprintf(rangeMovedSentence, name))
	return request, &stale, nil
}

// playRate is rate, or 1 for one that was not read.
func playRate(rate float64) float64 {
	if rate <= 0 {
		return 1
	}
	return rate
}

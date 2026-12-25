package main

import (
	"fmt"
	"math"

	"desktop/internal/dawport"
	"desktop/internal/findings"
)

const trimMovedSentence = "The audio of that gap has changed in the %s project since it was found, so nothing was shortened. Run the check again."

// gapMover answers where the gap the page listed at start..end project seconds of itemID is now, on the item as items reads it,
// or a refusal; nil leaves the times as the page sent them.
type gapMover func(items []dawport.TrackItem, itemID string, start, end float64) (float64, float64, *dawport.Result)

// gapMoverOf follows a listed gap through its finding (#4585). The page's times are where the gap was when the chapter was
// checked: an earlier cut or a move since then puts other audio there, and saving the project does not renew them. The finding
// also holds the gap's place in the item's source file, which does not change, so that is found on the live item. No finding
// that says so, or audio no longer in the item, is refused: the old times are never sent.
func gapMoverOf(name, chapterID string, stored []findings.Finding, section sectionStarts) gapMover {
	return func(items []dawport.TrackItem, itemID string, start, end float64) (float64, float64, *dawport.Result) {
		wanted := splitGUID(itemID)
		var from, to float64
		found := 0
		for _, finding := range stored {
			source, ok := gapInSource(finding, chapterID, wanted, start, end)
			if !ok {
				continue
			}
			for _, item := range items {
				if splitGUID(item.ItemGUID) != wanted {
					continue
				}
				if finding.Source.TakeGUID != "" && splitGUID(finding.Source.ItemGUID) == wanted && splitGUID(finding.Source.TakeGUID) != splitGUID(item.TakeGUID) {
					continue
				}
				base := section.of(item.TakeGUID, item.SourceFile) + item.SourceOffset
				a := item.Position + (source-base)/playRate(item.PlayRate)
				b := a + (end-start)/playRate(item.PlayRate)
				if a < item.Position-gainTolerance || b > item.Position+item.Length+gainTolerance {
					continue
				}
				// Two places that both hold that stretch of the file (a copy, or two checks that disagree): nothing says which was meant.
				if found > 0 && (math.Abs(a-from) > gainTolerance || math.Abs(b-to) > gainTolerance) {
					return refuseMovedGap(name)
				}
				from, to = a, b
				found++
			}
		}
		if found == 0 {
			return refuseMovedGap(name)
		}
		return from, to, nil
	}
}

func refuseMovedGap(name string) (float64, float64, *dawport.Result) {
	refused := dawport.RefusedStale(fmt.Sprintf(trimMovedSentence, name))
	return 0, 0, &refused
}

// gapMover is gapMoverOf over the project's findings, for an engine whose items the saved project names (nil otherwise, as
// its items are not the ones the findings name).
func (h *Host) gapMover(svc hostServices, resolver *dawport.Resolver, chapterID string) gapMover {
	if !resolver.NamesSavedItems() {
		return nil
	}
	var stored []findings.Finding
	if svc.findings != nil {
		// A table that cannot be read holds nothing to follow, so the gap is refused.
		stored, _ = svc.findings.List(findings.Query{ChapterID: chapterID})
	}
	return gapMoverOf(readAloudAdapterName(svc), chapterID, stored, sectionStartsOf(svc))
}

// gapInSource is the second of itemID's source file that was at project second start when finding was made, for a finding of
// chapterID whose silence in that item holds all of start..end. A finding's parts lie end to end from its start
// (editing.EmptySpaceFinding), which places each one in the project of that time.
func gapInSource(finding findings.Finding, chapterID, itemID string, start, end float64) (float64, bool) {
	if finding.Manuscript == nil || finding.Manuscript.ChapterID != chapterID || finding.TimeRange == nil {
		return 0, false
	}
	parts, _ := finding.Evidence["parts"].([]any)
	at := finding.TimeRange.Start
	for _, raw := range parts {
		part, _ := raw.(map[string]any)
		length, _ := part["length_seconds"].(float64)
		guid, _ := part["item_guid"].(string)
		sourceStart, ok := part["source_start_seconds"].(float64)
		sourceEnd, ok2 := part["source_end_seconds"].(float64)
		// A part whose source and project lengths differ is not one this can place.
		if ok && ok2 && splitGUID(guid) == itemID && math.Abs((sourceEnd-sourceStart)-length) <= gainTolerance &&
			start >= at-gainTolerance && end <= at+length+gainTolerance {
			return sourceStart + (start - at), true
		}
		at += length
	}
	return 0, false
}

package main

import (
	"fmt"
	"math"

	"desktop/internal/dawport"
	"desktop/internal/findings"
)

const trimMovedSentence = "The audio of that gap has moved or changed in the %[1]s project since it was found, so nothing was shortened. Save the project in %[1]s, then run the check again."

// gapCheck refuses a trim when the audio of the gap the page listed at start..end project seconds of itemID is no longer there,
// on the item as items reads it; a nil check trusts the times.
type gapCheck func(items []dawport.TrackItem, itemID string, start, end float64) *dawport.Result

// gapCheckOf follows a listed gap through its finding (#4585). The page's times are where the gap was when the chapter was
// checked: an earlier cut or a move since then puts other audio there, and saving the project does not renew them. The finding
// also holds the gap's place in the item's source file, which does not change, so that is found on the live item. No finding
// that says so, or audio not at those times any more, is refused. Moved audio is not followed: the page records the cut at the
// times it sent, so the DAW must be cut at those.
func gapCheckOf(name, chapterID string, stored []findings.Finding, section sectionStarts) gapCheck {
	return func(items []dawport.TrackItem, itemID string, start, end float64) *dawport.Result {
		wanted := splitGUID(itemID)
		found := false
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
				inItem := a >= item.Position-gainTolerance && b <= item.Position+item.Length+gainTolerance
				if !inItem {
					continue
				}
				// Audio somewhere else, on any item or check that holds that stretch, leaves nothing to say the listed times are it.
				if math.Abs(a-start) > gainTolerance || math.Abs(b-end) > gainTolerance {
					return refuseMovedGap(name)
				}
				found = true
			}
		}
		if !found {
			return refuseMovedGap(name)
		}
		return nil
	}
}

func refuseMovedGap(name string) *dawport.Result {
	refused := dawport.RefusedStale(fmt.Sprintf(trimMovedSentence, name))
	return &refused
}

// gapCheck is gapCheckOf over the project's findings, for an engine whose items the saved project names (nil otherwise, as
// its items are not the ones the findings name).
func (h *Host) gapCheck(svc hostServices, resolver *dawport.Resolver, chapterID string) gapCheck {
	if !resolver.NamesSavedItems() {
		return nil
	}
	var stored []findings.Finding
	if svc.findings != nil {
		// A table that cannot be read holds nothing to follow, so the gap is refused.
		stored, _ = svc.findings.List(findings.Query{ChapterID: chapterID})
	}
	return gapCheckOf(readAloudAdapterName(svc), chapterID, stored, sectionStartsOf(svc))
}

// gapInSource is the second of itemID's source file that was at project second start when finding was made, for a finding of
// chapterID whose silence in that item holds all of start..end. The finding stores each part's length but not its place
// (editing.EmptySpaceFinding), so a part is placed after the ones before it: only when the lengths add up to the finding's
// range. Parts of overlapping items (a crossfade) overlap, and such a finding places nothing.
func gapInSource(finding findings.Finding, chapterID, itemID string, start, end float64) (float64, bool) {
	if finding.Manuscript == nil || finding.Manuscript.ChapterID != chapterID || finding.TimeRange == nil {
		return 0, false
	}
	parts, _ := finding.Evidence["parts"].([]any)
	if len(parts) == 0 {
		return breathInSource(finding, itemID, start, end)
	}
	total := 0.0
	for _, raw := range parts {
		part, _ := raw.(map[string]any)
		length, _ := part["length_seconds"].(float64)
		total += length
	}
	if math.Abs(total-(finding.TimeRange.End-finding.TimeRange.Start)) > gainTolerance {
		return 0, false
	}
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

// breathInSource is gapInSource for a breath finding, which is one stretch of one item and holds its place in the source
// file on its time range (editing.ClassCandidateFinding) rather than in parts.
func breathInSource(finding findings.Finding, itemID string, start, end float64) (float64, bool) {
	r := finding.TimeRange
	if finding.Evidence["class"] != "breath" || splitGUID(finding.Source.ItemGUID) != itemID || r.SourceStart == nil || r.SourceEnd == nil ||
		math.Abs((*r.SourceEnd-*r.SourceStart)-(r.End-r.Start)) > gainTolerance || start < r.Start-gainTolerance || end > r.End+gainTolerance {
		return 0, false
	}
	return *r.SourceStart + (start - r.Start), true
}

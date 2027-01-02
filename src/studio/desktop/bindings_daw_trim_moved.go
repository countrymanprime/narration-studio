package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"

	"desktop/internal/dawport"
	"desktop/internal/findings"
)

const trimMovedSentence = "The audio of that gap has moved or changed in the %[1]s project since it was found, so nothing was shortened. Save the project in %[1]s, then run the check again."

// gapCheck refuses a trim when the audio of the gap the page listed at start..end project seconds of itemID is no longer there,
// on the item as items reads it; a nil check trusts the times.
type gapCheck func(items []dawport.TrackItem, itemID string, start, end float64) *dawport.Result

// listedStretch is one stretch of one item's source file that a check found quiet or a breath: from..to seconds of the file,
// at at..at+(to-from) project seconds when the chapter was checked. file is empty where the finding names no file for the
// item.
type listedStretch struct {
	item, take, file string
	at, from, to     float64
}

// onItem says item plays the audio s is in: the item the finding named, with the take it named, or, once that item was split,
// a piece that plays the same file (a piece has an id and a take of its own).
func (s listedStretch) onItem(item dawport.TrackItem) bool {
	if splitGUID(item.ItemGUID) == s.item {
		return s.take == "" || s.take == splitGUID(item.TakeGUID)
	}
	return s.file != "" && sameFile(item.SourceFile, s.file)
}

// playedFrom is the second of item's source file it starts playing at, or false when that is not known: a piece split since
// the save has a take the project does not hold, and where its file's takes start their sections apart, nothing says which is
// its own, so nothing is placed or cut by a guess.
func playedFrom(item dawport.TrackItem, section knownSections) (float64, bool) {
	if section == nil {
		return item.SourceOffset, true
	}
	start, ok := section(item.TakeGUID, item.SourceFile)
	return start + item.SourceOffset, ok
}

// gapCheckOf refuses a trim whose audio is not a listed one (#4585): the item's id and times can be right for other audio
// after an earlier cut or a move. A trim ends where its listed stretch ends (Clean up leaves a gap's start, a breath goes
// whole), so the source second at the trim's end must be the stretch's end, which places it wherever the audio now is. Every
// item of that id that holds the times is asked, as one of them is the one cut.
func gapCheckOf(name, chapterID string, stored []findings.Finding, section knownSections) gapCheck {
	return func(items []dawport.TrackItem, itemID string, start, end float64) *dawport.Result {
		stretches := listedStretches(stored, chapterID)
		listed := false
		for _, item := range items {
			if splitGUID(item.ItemGUID) != splitGUID(itemID) ||
				start < item.Position-gainTolerance || end > item.Position+item.Length+gainTolerance {
				continue
			}
			base, known := playedFrom(item, section)
			if !known {
				return refuseMovedGap(name)
			}
			from := base + (start-item.Position)*playRate(item.PlayRate)
			to := from + (end-start)*playRate(item.PlayRate)
			if !slices.ContainsFunc(stretches, func(s listedStretch) bool {
				return s.onItem(item) && from >= s.from-gainTolerance && math.Abs(to-s.to) <= gainTolerance
			}) {
				return refuseMovedGap(name)
			}
			listed = true
		}
		if !listed {
			return refuseMovedGap(name)
		}
		return nil
	}
}

// locateGap answers where the audio listed at gap is now on the chapter's track, or false when no one place holds all of it:
// it was cut, the finding does not say what it is, or two items play it (then the listed item, still at the listed time, is
// the one).
func locateGap(items []dawport.TrackItem, stretches []listedStretch, section knownSections, gap DawGap) (DawGap, bool) {
	var places []DawGap
	for _, s := range stretches {
		if s.item != splitGUID(gap.ItemID) || gap.Start < s.at-gainTolerance || gap.End > s.at+(s.to-s.from)+gainTolerance {
			continue
		}
		from := s.from + (gap.Start - s.at)
		for _, item := range items {
			if !s.onItem(item) {
				continue
			}
			base, known := playedFrom(item, section)
			if !known {
				// It may be the piece that plays this audio, so no other place can be taken for the only one.
				return DawGap{}, false
			}
			rate := playRate(item.PlayRate)
			start := item.Position + (from-base)/rate
			end := start + (gap.End-gap.Start)/rate
			if start < item.Position-gainTolerance || end > item.Position+item.Length+gainTolerance {
				continue
			}
			place := DawGap{ItemID: item.ItemGUID, Start: start, End: end}
			if splitGUID(item.ItemGUID) == s.item && math.Abs(start-gap.Start) <= gainTolerance {
				// Still where it was listed.
				return gap, true
			}
			if !slices.Contains(places, place) {
				places = append(places, place)
			}
		}
	}
	if len(places) != 1 {
		return DawGap{}, false
	}
	return places[0], true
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
	return gapCheckOf(readAloudAdapterName(svc), chapterID, stored, knownSectionsOf(svc))
}

// listedStretches are the stretches chapterID's findings list.
func listedStretches(stored []findings.Finding, chapterID string) []listedStretch {
	var out []listedStretch
	for _, finding := range stored {
		if finding.Manuscript == nil || finding.Manuscript.ChapterID != chapterID || finding.TimeRange == nil {
			continue
		}
		if parts, _ := finding.Evidence["parts"].([]any); len(parts) > 0 {
			out = append(out, silenceStretches(finding, parts)...)
		} else if stretch, ok := breathStretch(finding); ok {
			out = append(out, stretch)
		}
	}
	return out
}

// silenceStretches are a silence finding's parts. The finding stores each part's length but not its place
// (editing.EmptySpaceFinding), so a part is placed after the ones before it: only when the lengths add up to the finding's
// range. Parts of overlapping items (a crossfade) overlap, and such a finding places nothing. The finding's take and file are
// its first silent item's.
func silenceStretches(finding findings.Finding, parts []any) []listedStretch {
	total := 0.0
	for _, raw := range parts {
		part, _ := raw.(map[string]any)
		length, _ := part["length_seconds"].(float64)
		total += length
	}
	if math.Abs(total-(finding.TimeRange.End-finding.TimeRange.Start)) > gainTolerance {
		return nil
	}
	var out []listedStretch
	at := finding.TimeRange.Start
	for _, raw := range parts {
		part, _ := raw.(map[string]any)
		length, _ := part["length_seconds"].(float64)
		guid, _ := part["item_guid"].(string)
		sourceStart, ok := part["source_start_seconds"].(float64)
		sourceEnd, ok2 := part["source_end_seconds"].(float64)
		// A part whose source and project lengths differ is not one this can place.
		if ok && ok2 && guid != "" && math.Abs((sourceEnd-sourceStart)-length) <= gainTolerance {
			stretch := listedStretch{item: splitGUID(guid), at: at, from: sourceStart, to: sourceEnd}
			if stretch.item == splitGUID(finding.Source.ItemGUID) {
				stretch.take, stretch.file = splitGUID(finding.Source.TakeGUID), finding.Source.File
			}
			out = append(out, stretch)
		}
		at += length
	}
	return out
}

// breathStretch is a breath finding's one stretch, which holds its place in the source file on its time range
// (editing.ClassCandidateFinding) rather than in parts.
func breathStretch(finding findings.Finding) (listedStretch, bool) {
	r := finding.TimeRange
	if finding.Evidence["class"] != "breath" || r.SourceStart == nil || r.SourceEnd == nil ||
		math.Abs((*r.SourceEnd-*r.SourceStart)-(r.End-r.Start)) > gainTolerance {
		return listedStretch{}, false
	}
	return listedStretch{
		item: splitGUID(finding.Source.ItemGUID), take: splitGUID(finding.Source.TakeGUID), file: finding.Source.File,
		at: r.Start, from: *r.SourceStart, to: *r.SourceEnd,
	}, true
}

// DawGap is a stretch to shorten: an item's id and project seconds, as a finding listed it or as it is now.
type DawGap struct {
	ItemID string  `json:"itemId"`
	Start  float64 `json:"start"`
	End    float64 `json:"end"`
}

// DawGapPlaces is DawLocateGaps's answer: for each gap asked about, where its audio is now, or null.
type DawGapPlaces struct {
	Places []*DawGap `json:"places"`
	// Unread says the track should have been read and was not, so the places are only the ones asked about.
	Unread bool `json:"unread,omitempty"`
}

// DawLocateGaps answers where the audio of listed gaps and breaths is now on chapterID's linked track as the DAW reports it,
// so that a trim after an earlier one cuts the right piece at the right time without a new check (#5176). It reads only. A
// place is null when no one item holds all of that audio (it was cut, or nothing says what it was). Where there is nothing to
// follow (no live track read, an engine whose items the saved project does not name, a failed read) each gap is answered as
// asked, and DawTrimRange refuses in its own words; a failed read also says so (Unread), as those places may be old. The ids it is sent are only compared, never sent to the DAW (threat model
// row 5f).
func (h *Host) DawLocateGaps(chapterID string, gaps []DawGap) (string, error) {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), trimRangeTimeout)
	defer cancel()
	var stored []findings.Finding
	if svc.findings != nil {
		stored, _ = svc.findings.List(findings.Query{ChapterID: chapterID})
	}
	live := h.stackSourcesIn(svc, resolver.Support(dawport.CapTrackState)).live
	if !resolver.NamesSavedItems() {
		live = nil
	}
	return encodeBinding(dawLocateGapsIn(ctx, live, stored, knownSectionsOf(svc), chapterID, gaps), nil)
}

func dawLocateGapsIn(ctx context.Context, live splitLive, stored []findings.Finding, section knownSections, chapterID string, gaps []DawGap) DawGapPlaces {
	places := make([]*DawGap, len(gaps))
	var items []dawport.TrackItem
	var refused *dawport.Result
	err := errors.New("no live track")
	if live != nil {
		items, refused, err = live(ctx, chapterID)
	}
	unread := live != nil && (err != nil || refused != nil)
	stretches := listedStretches(stored, chapterID)
	for i, gap := range gaps {
		if err != nil || refused != nil {
			places[i] = &gap
		} else if place, ok := locateGap(items, stretches, section, gap); ok {
			places[i] = &place
		}
	}
	return DawGapPlaces{Places: places, Unread: unread}
}

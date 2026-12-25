package tracks

import (
	"slices"
	"sort"
)

// RecordedSeconds is how much audio the track holds as of the .rpp's last
// save: the union of the project-time intervals of its unmuted items, on playing lanes only for a track in
// fixed-lane mode, with overlapping and touching items merged so a retake
// stacked over another is counted once. It is project time, so an item's
// PLAYRATE and SOFFS do not change it. A track with nothing audible is 0.
func (track Track) RecordedSeconds() float64 {
	return unionSeconds(audibleSpans(nil, track))
}

// ChapterRecordedSeconds is RecordedSeconds for the chapter linked to guid: for a folder of voices the union over the folder and every
// track inside it, so voices recorded over each other count once. A track WithAudioSkip names is not counted. A plain track answers its own; a guid the project lacks answers 0.
func (p Project) ChapterRecordedSeconds(guid string) float64 {
	members, _ := p.ChapterMembers(guid)
	var spans []Span
	for _, member := range members {
		spans = audibleSpans(spans, member)
	}
	return unionSeconds(spans)
}

// ChapterHasItems says whether the track guid names, or any track inside it, holds an item at all: muted, on a lane that does not
// play or on a track WithAudioSkip names included. A length of 0 does not say that; this does.
func (p Project) ChapterHasItems(guid string) bool {
	members, _ := p.WithDescendants(guid)
	return slices.ContainsFunc(members, func(track Track) bool { return len(track.Items) > 0 })
}

func audibleSpans(spans []Span, track Track) []Span {
	for _, item := range track.Items {
		if item.Muted || item.Length <= 0 || (track.FixedLanes && !track.LanePlays(item.Lane)) {
			continue
		}
		spans = append(spans, Span{Start: item.Position, End: item.Position + item.Length})
	}
	return spans
}

func unionSeconds(spans []Span) float64 {
	sort.Slice(spans, func(i, j int) bool { return spans[i].Start < spans[j].Start })
	total := 0.0
	for i := 0; i < len(spans); {
		current := spans[i]
		for i++; i < len(spans) && spans[i].Start <= current.End; i++ {
			current.End = max(current.End, spans[i].End)
		}
		total += current.End - current.Start
	}
	return total
}

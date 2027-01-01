package main

import (
	"context"
	"slices"
	"strings"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/chaptermatch"
	"desktop/internal/coverage"
	"desktop/internal/dawport"
	"desktop/internal/tracks"
	"desktop/internal/wordtimes"
)

// The Booth's punch target (docs/prds/booth-voice-tracks.prd.md, "Continue-from and punch-and-roll across voices"): where a passage the
// narrator is about to re-read was recorded before, so the take can record over exactly that. It is read from the stored alignment pushed
// through the items the DAW has now (the word-times table), never from a text-length estimate.

const (
	boothPunchNoAlignment = "no_alignment" // the chapter has no recording check to read the passage from
	boothPunchStale       = "stale"        // the check no longer matches the recording or the text
	boothPunchNoDAW       = "no_daw"       // the DAW's items cannot be read now

	// boothPunchChapterStart is a found answer's Reason when it is the start of the chapter's first audio, not the passage's recorded place.
	boothPunchChapterStart = "chapter_start"

	// boothHeadingTitleID is the paragraph id the Booth gives the chapter title it draws as its first line (readingSource.ts, HEADING_TITLE_ID).
	// The heading is no manuscript paragraph and no recording check places it, and it is read at the start of the chapter's audio.
	boothHeadingTitleID = "chapter-heading-title"

	boothPunchTimeout = 5 * time.Second
)

// BoothPunch is BoothPunchTarget's answer. Outcome is "found" (the passage plays from Start to End, project seconds, on TrackGUID, the track
// named TrackName), "never_recorded" (nothing of it was heard: record on, do not punch) or "refused" (Reason and Message say why; nothing is guessed).
type BoothPunch struct {
	Outcome   string   `json:"outcome"`
	Reason    string   `json:"reason,omitempty"`
	Message   string   `json:"message,omitempty"`
	TrackGUID string   `json:"trackGuid,omitempty"`
	TrackName string   `json:"trackName,omitempty"`
	Start     *float64 `json:"start,omitempty"`
	End       *float64 `json:"end,omitempty"`
	// NotKept: REAPER would not keep the old audio on that track under a new take, so the press records after the last audio (#5060).
	NotKept bool `json:"notKept,omitempty"`
}

var boothPunchSentences = map[string]string{
	boothPunchNoAlignment:        "Not found: the chapter has not been checked yet.",
	boothPunchStale:              "Not found: the chapter changed since its last check.",
	boothPunchNoDAW:              "The audio engine is not answering. Check that it is open, then press Record again.",
	wordtimes.PunchNoWords:       "This word is not in the last check of the chapter.",
	wordtimes.PunchNotInProject:  "No single spot to record over: part of it was cut.",
	wordtimes.PunchSeveralVoices: "No one track to record over: two voices read it.",
}

func boothPunchRefused(reason string) BoothPunch {
	return BoothPunch{Outcome: wordtimes.PunchRefused, Reason: reason, Message: boothPunchSentences[reason]}
}

// boothPunchFor is the rule over already-read inputs: the words of paragraphID from fromWord to toWord (inclusive, 0-based in the paragraph),
// placed in the project by state (the items of the chapter's link, and of every voice inside it for a folder), found on the track whose item plays
// them. link is the chapter's linked track, the track of an item the DAW listed without one.
func boothPunchFor(view coverage.AlignmentView, saved tracks.Project, state bridge.TrackState, link, paragraphID string, fromWord, toWord int) BoothPunch {
	if len(view.Tokens) == 0 {
		return boothPunchRefused(boothPunchNoAlignment)
	}
	if view.NeedsAlignAgain {
		return boothPunchRefused(boothPunchStale)
	}
	first, last := -1, -1
	for _, token := range view.Tokens {
		if token.ParagraphID != nil && *token.ParagraphID == paragraphID && token.Word >= fromWord && token.Word <= toWord {
			if first < 0 {
				first = token.Index
			}
			last = token.Index
		}
	}
	if first < 0 {
		return boothPunchRefused(wordtimes.PunchNoWords)
	}
	itemTrack := make(map[string]string, len(state.Items))
	for _, item := range state.Items {
		track := item.TrackGUID
		if track == "" {
			track = link
		}
		itemTrack[item.ItemGUID] = track
	}
	punch := wordtimes.PunchTarget(wordtimes.TableOf(view, saved, state), itemTrack, first, last)
	switch punch.Outcome {
	case wordtimes.PunchFound:
		out := BoothPunch{Outcome: punch.Outcome, TrackGUID: punch.Track, Start: &punch.Start, End: &punch.End}
		for _, track := range saved.Tracks {
			if strings.EqualFold(track.GUID, punch.Track) {
				out.TrackName = track.Name
			}
		}
		return out
	case wordtimes.PunchRefused:
		return boothPunchRefused(punch.Reason)
	}
	return BoothPunch{Outcome: punch.Outcome}
}

// BoothPunchTarget answers where the words of paragraphID from fromWord to toWord (inclusive, 0-based in the paragraph) of chapterID were
// recorded before: the project seconds the passage plays from and to, and the track holding it (the voice that read it, in a chapter folder).
// "never_recorded" says nothing of it was heard, so the take should continue, not punch; "refused" carries a sentence and nothing is guessed (no
// recording check, a stale one, the DAW not answering, part of the passage cut, or several voices). One place needs no check to be known: the
// chapter's first word, of a chapter on one track, is "found" at the start of the chapter's first audio on it (inside its region, when the track
// holds several chapters) with Reason "chapter_start": the heading's
// first word always (no check places a heading), the first paragraph's when there is no check or a stale one, so a chapter can always be
// recorded again from the top (#5039). Read-only.
func (h *Host) BoothPunchTarget(chapterID, paragraphID string, fromWord, toWord int) (string, error) {
	// A press that starts from a chosen phrase asks this first: its line on the record-press timeline starts here.
	h.timeline.Begin("punch_lookup")
	defer h.timeline.Mark("punch_looked_up")
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), boothPunchTimeout)
	defer cancel()
	punch, err := boothPunchIn(svc, func() (bridge.TrackState, bool) {
		return h.liveTrackState(ctx, svc, resolver.Support(dawport.CapTrackState), chapterID)
	}, chapterID, paragraphID, fromWord, toWord)
	if err != nil {
		return "", err
	}
	return encodeBinding(punch, nil)
}

// boothPunchIn is BoothPunchTarget over svc, with live reading the chapter's items from the DAW (false: it cannot).
func boothPunchIn(svc hostServices, live func() (bridge.TrackState, bool), chapterID, paragraphID string, fromWord, toWord int) (BoothPunch, error) {
	view, unchecked := coverage.AlignmentView{}, true
	if svc.coverage != nil {
		if read, err := svc.coverage.Alignment(chapterID, coverageSettings(svc.settings).Alignment); err == nil {
			view, unchecked = read, len(read.Tokens) == 0 || read.NeedsAlignAgain
		}
	}
	heading := fromWord == 0 && paragraphID == boothHeadingTitleID
	top := heading || (unchecked && fromWord == 0 && paragraphID == firstParagraphID(svc, chapterID))
	// With no usable check there is nothing to read a passage from, so nothing else is asked of the DAW, except for the chapter's first word.
	if unchecked && !top {
		return boothPunchUnchecked(view), nil
	}
	link, refused, err := readAloudTrackGUID(svc, chapterID)
	if err != nil {
		return BoothPunch{}, err
	}
	if refused != nil {
		if unchecked && !heading {
			return boothPunchUnchecked(view), nil
		}
		return BoothPunch{Outcome: wordtimes.PunchRefused, Reason: refused.Reason, Message: refused.Message}, nil
	}
	state, ok := live()
	if !ok {
		return boothPunchRefused(boothPunchNoDAW), nil
	}
	saved, _ := selectedProject(svc)
	if top {
		// A folder of voices has no one first audio: it keeps the refusal.
		if _, folder, err := chapterVoicesIn(svc, link, nil); err != nil || folder {
			first := ""
			if heading {
				first = firstParagraphID(svc, chapterID)
			}
			return boothPunchKept(boothPunchInFolder(view, unchecked, saved, state, link, first), state), nil
		}
		chapters, project, _, err := matchInputs(svc)
		if err != nil {
			return BoothPunch{}, err
		}
		own, others := chaptermatch.NewResolver(chapters, project).ChapterRegions(chapterID)
		return boothPunchKept(boothPunchTop(saved, state, link, own, others), state), nil
	}
	return boothPunchKept(boothPunchFor(view, saved, state, link, paragraphID, fromWord, toWord), state), nil
}

// boothPunchKept marks a found place on a track where REAPER would not keep the old audio.
func boothPunchKept(punch BoothPunch, state bridge.TrackState) BoothPunch {
	punch.NotKept = punch.Outcome == wordtimes.PunchFound &&
		slices.ContainsFunc(state.NotKeptGUIDs, func(guid string) bool { return strings.EqualFold(guid, punch.TrackGUID) })
	return punch
}

// boothPunchUnchecked says why a chapter whose check cannot be used has no place to record over.
func boothPunchUnchecked(view coverage.AlignmentView) BoothPunch {
	if len(view.Tokens) > 0 && view.NeedsAlignAgain {
		return boothPunchRefused(boothPunchStale)
	}
	return boothPunchRefused(boothPunchNoAlignment)
}

// boothPunchInFolder answers a chapter's first word on a chapter with several voices, where there is no one first audio. first is the chapter's
// first paragraph when the press was on the heading, which no check places: it is looked up instead, so the check can place it on the voice
// that read it, and a refusal is that word's own. With no usable check it is the check's refusal.
func boothPunchInFolder(view coverage.AlignmentView, unchecked bool, saved tracks.Project, state bridge.TrackState, link, first string) BoothPunch {
	if unchecked {
		return boothPunchUnchecked(view)
	}
	if first == "" {
		return boothPunchRefused(wordtimes.PunchNoWords)
	}
	return boothPunchFor(view, saved, state, link, first, 0, 0)
}

// firstParagraphID is the id of the manuscript chapter's first paragraph, or "". Credits have none here, so they keep the refusal.
func firstParagraphID(svc hostServices, chapterID string) string {
	if svc.manuscript == nil {
		return ""
	}
	paragraphs, err := svc.manuscript.Paragraphs(chapterID)
	if err != nil || len(paragraphs) == 0 {
		return ""
	}
	id, _ := paragraphs[0]["id"].(string)
	return id
}

// boothPunchTop is the start of the chapter's first audio on link, its one track; muted items are left out. A track may hold several chapters,
// told apart by regions: with a region of this chapter's own only the audio playing inside it counts, and one that runs into it is read from the
// region's start; with none, audio inside another chapter's region is left out. With no audio there is nothing to record over, so the take goes on.
func boothPunchTop(saved tracks.Project, state bridge.TrackState, link string, own *tracks.Span, others []tracks.Span) BoothPunch {
	var start, end float64
	found := false
	for _, item := range state.Items {
		if (item.Muted != nil && *item.Muted) || (item.TrackGUID != "" && !strings.EqualFold(item.TrackGUID, link)) {
			continue
		}
		from, to := item.Position, item.Position+item.Length
		playsIn := func(span tracks.Span) bool { return from < span.End && to > span.Start }
		if own != nil {
			if !playsIn(*own) {
				continue
			}
			from, to = max(from, own.Start), min(to, own.End)
		} else if slices.ContainsFunc(others, playsIn) {
			continue
		}
		if !found || from < start {
			start, end, found = from, to, true
		}
	}
	if !found {
		return BoothPunch{Outcome: wordtimes.PunchNeverRecorded}
	}
	out := BoothPunch{Outcome: wordtimes.PunchFound, Reason: boothPunchChapterStart, TrackGUID: link, Start: &start, End: &end}
	for _, track := range saved.Tracks {
		if strings.EqualFold(track.GUID, link) {
			out.TrackName = track.Name
		}
	}
	return out
}

package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"

	"desktop/internal/bridge"
	"desktop/internal/coverage"
	"desktop/internal/dawport"
	"desktop/internal/editlog"
	"desktop/internal/passagetakes"
)

// deleteRangeTimeout bounds one delete_range request: the patient read of the track's items, the chapter folder's track list, then
// the command, a single undo block in REAPER.
const deleteRangeTimeout = readThenWriteTimeout + bridge.DefaultAnswerTimeout + bridge.LateAnswerWait

// trimRangeTimeout bounds DawTrimRange: the patient read of the track's items, then delete_range.
const trimRangeTimeout = readThenWriteTimeout

const (
	// The mode, fade, pad and room-tone sentences are delete_range's own (bridge's badRange), so the page reads the same words whichever side refused.
	cutBadModeSentence    = "The cut mode must be close or gap."
	cutBadFadeSentence    = "The fade must be a whole number of milliseconds from 0 to 500."
	cutBadPadSentence     = "The pad must be from 0 to 500 milliseconds."
	cutRoomToneSentence   = "Room tone fills a gap that keeps its length, so it needs the gap mode."
	cutPadAllSentence     = "The pad leaves nothing to cut."
	cutAlreadyCutSentence = "These words are already cut, so nothing was changed."
)

// DawDeleteRange cuts the words firstToken..lastToken of chapterID's stored alignment, and the words said and not in the
// script that said names (passagetakes.ResolveRange; -1, -1 for those alone), together with their audio (SND-6b, docs/reference/daw/capabilities.md; the research mock's deleteRange): the DAW splits the item at both ends of the range and moves the middle
// piece aside, and mode "close" moves the later audio up while "gap" leaves the length. fadeMs is the fade at each seam; padMs
// (0 to 500) cuts that much less at each end of the words' audio; roomTone (gap only) fills the gap with the chapter's room
// tone, which an engine with none refuses, cutting nothing (SN-E97). The page sends a chapter id, the word indices, and the
// mode, fade, pad and room-tone choice, never a GUID or a time: the item and its project seconds are resolved here from the
// stored alignment and the saved project (threat model row 5f), and one request is one item. The answer is
// a DawResult: the cut_range capability's own sentence when the resolver refuses it (a standalone launch, a DAW not
// answering, an engine that cannot cut yet), checked first; then a mode, fade or pad
// delete_range does not take, or room tone with "close"; then the range's own refusals (passagetakes.ResolveRange: words not
// heard, two items, and a range or item that is stale with code stale); words every one of which the edit log already holds as
// cut are a no-op, changed false. Nothing is sent to the DAW on any of them. A chapter the manuscript does not have has no
// stored alignment, so it is the stale refusal too.
func (h *Host) DawDeleteRange(chapterID string, firstToken int, lastToken int, mode string, fadeMs int, padMs int, roomTone bool, said []int) (string, error) {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), deleteRangeTimeout)
	defer cancel()
	run := h.runLog.Begin("delete_range", "chapter_id", chapterID)
	result, err := dawDeleteRangeIn(ctx, svc, resolver.Support(dawport.CapCutRange), svc.rangeCutter, h.rangeItems(svc, resolver), h.editLog(), chapterID, firstToken, lastToken, mode, fadeMs, padMs, roomTone, said...)
	switch {
	case err != nil:
		run.End("error")
	case result.Refused != "":
		run.End("refused")
	default:
		run.End("ok")
	}
	return encodeBinding(result, err)
}

// dawDeleteRangeIn is DawDeleteRange with the launch's cut_range support, role and edit log given. cutter is nil with no
// live adapter.
func dawDeleteRangeIn(ctx context.Context, svc hostServices, support dawport.Support, cutter dawport.RangeCutter, live splitLive, cuts *editlog.Service,
	chapterID string, firstToken, lastToken int, mode string, fadeMs, padMs int, roomTone bool, said ...int) (dawport.Result, error) {
	if !support.Available {
		return dawport.RefusedSupport(support), nil
	}
	cutMode := dawport.CutMode(mode)
	if cutMode != dawport.CutClose && cutMode != dawport.CutGap {
		return dawport.Refused(cutBadModeSentence), nil
	}
	if fadeMs < 0 || fadeMs > bridge.MaxCutFadeMs {
		return dawport.Refused(cutBadFadeSentence), nil
	}
	if padMs < 0 || padMs > dawport.MaxCutPadMs {
		return dawport.Refused(cutBadPadSentence), nil
	}
	if roomTone && cutMode != dawport.CutGap {
		return dawport.Refused(cutRoomToneSentence), nil
	}
	if svc.coverage == nil {
		return dawport.Result{}, errNoProject
	}
	view, err := svc.coverage.Alignment(chapterID, coverageSettings(svc.settings).Alignment)
	if err != nil {
		return dawport.Result{}, err
	}
	resolved, refused := passagetakes.ResolveRange(view, chapterID, firstToken, lastToken, said...)
	if refused != nil {
		return *refused, nil
	}
	stored, err := cuts.CutsList(chapterID)
	if err != nil {
		return dawport.Result{}, err
	}
	// The stored cuts do not know a said word by its index, so a range with one is not answered "already cut" here: the page
	// offers no cut word again and the live read refuses a repeat. Audacity is not read live, so the page's check is its only one.
	if len(said) == 0 && resolved.AllCut(cutHolds(stored)) {
		return dawport.OK(cutAlreadyCutSentence, false), nil
	}
	name := readAloudAdapterName(svc)
	if cutter == nil {
		return dawport.RefusedOff(readAloudConnectionRefusal(name, reaperStandalone).Message), nil
	}
	now, moved, err := followItem(ctx, name, live, view, resolved.Request)
	if err != nil || moved != nil {
		return refusedOr(moved), err
	}
	request := dawport.DeleteRangeRequest{RangeRequest: now, Mode: cutMode, FadeMs: fadeMs, PadMs: padMs, RoomTone: roomTone}
	if cutMode == dawport.CutClose {
		// The later audio of every voice inside the chapter's folder moves up with it (narration_range.lua).
		request.ChapterTrack = chapterFolderTrack(svc, chapterID)
	}
	if _, ok := request.Padded(); !ok {
		return dawport.Refused(cutPadAllSentence), nil
	}
	result, err := cutter.DeleteRange(ctx, request)
	if err != nil {
		return cutRefusal(name, err), nil
	}
	return result, nil
}

const (
	trimBadRangeSentence  = "The gap to shorten is not a usable pair of times, so nothing was changed."
	trimItemStaleSentence = "That gap's item is no longer on this chapter's track in the %s project, so nothing was shortened. Read the project again."
	trimOutsideSentence   = "That gap is no longer inside its item in the %s project, so nothing was shortened. Read the project again."
	trimDoneSentence      = "Shortened the gap in %s."
	trimSharedSentence    = "Two items in the %s project share an id and both hold that gap, so nothing was shortened. Shorten it in the DAW."
)

// DawTrimRange shortens a gap between words: it hides start..end project seconds of itemID, an item of chapterID, with fadeMs (0 to
// 500) at the seam (SN-E112: Clean up's Gaps, "Shorten to N s"). It is the cut_range role's DeleteRange with no words, no pad and
// no room tone, in mode close: the piece goes to the muted Cuts track and the audio after it moves up; nothing is deleted. itemID
// is the item's id as the finding recorded it: the host looks it up on the chapter's one linked track as the DAW reports it now
// (chapter_track_state), checks the gap is inside it, and sends the item it read itself, so an id is never sent to the DAW as
// given (threat model row 5f). A trim splits its item, so the page sends a chapter's trims latest first, having asked DawLocateGaps where each is now. The answer is a DawResult
// the cut_range capability's own sentence when the resolver refuses it, checked first; no live adapter is refused in a
// sentence; times or a fade out of bounds are refused; an item the track no longer holds or a gap outside it is refused with code
// stale. Nothing is sent to the DAW on any of them.
func (h *Host) DawTrimRange(chapterID string, itemID string, start float64, end float64, fadeMs int) (string, error) {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), trimRangeTimeout)
	defer cancel()
	run := h.runLog.Begin("trim_range", "chapter_id", chapterID)
	live := h.stackSourcesIn(svc, resolver.Support(dawport.CapTrackState)).live
	result, err := dawTrimRangeInFolder(ctx, readAloudAdapterName(svc), resolver.Support(dawport.CapCutRange), svc.rangeCutter, live,
		h.gapCheck(svc, resolver, chapterID), chapterFolderTrack(svc, chapterID), chapterID, itemID, start, end, fadeMs)
	endStackRun(run, result, err)
	return encodeBinding(result, err)
}

// dawTrimRangeIn is DawTrimRange with the launch's cut_range support, the engine's role (nil with no live adapter) and the track
// read given. name is the engine's name for the sentences.
func dawTrimRangeIn(ctx context.Context, name string, support dawport.Support, cutter dawport.RangeCutter, live splitLive,
	chapterID, itemID string, start, end float64, fadeMs int) (dawport.Result, error) {
	return dawTrimRangeInFolder(ctx, name, support, cutter, live, nil, "", chapterID, itemID, start, end, fadeMs)
}

// dawTrimRangeInFolder is dawTrimRangeIn for a chapter whose linked track is the folder chapterTrack: the cut then moves the later audio of every
// voice inside it. With several voices and no folder to name there is no safe cut, and it is refused.
func dawTrimRangeInFolder(ctx context.Context, name string, support dawport.Support, cutter dawport.RangeCutter, live splitLive, gap gapCheck, chapterTrack,
	chapterID, itemID string, start, end float64, fadeMs int) (dawport.Result, error) {
	if !support.Available {
		return dawport.RefusedSupport(support), nil
	}
	if cutter == nil {
		return dawport.RefusedOff(readAloudConnectionRefusal(name, reaperStandalone).Message), nil
	}
	if !(start >= 0) || math.IsInf(end, 0) || !(end > start) {
		return dawport.Refused(trimBadRangeSentence), nil
	}
	if fadeMs < 0 || fadeMs > bridge.MaxCutFadeMs {
		return dawport.Refused(cutBadFadeSentence), nil
	}
	items, refused, err := live(ctx, chapterID)
	if err != nil {
		return splitRefusal(name, err), nil
	}
	if refused != nil {
		return *refused, nil
	}
	if chapterTrack == "" && voiceTracksWithAudio(items) > 1 {
		return rippleRefusal(name, "Shortening a gap"), nil
	}
	// Items can share a GUID (a track copied in from another project), so the one the gap is in is taken, not the first (#4463).
	if gap != nil {
		if refusal := gap(items, itemID, start, end); refusal != nil {
			return *refusal, nil
		}
	}
	wanted := splitGUID(itemID)
	var item *dawport.TrackItem
	found, holding := false, 0
	for i := range items {
		if wanted == "" || splitGUID(items[i].ItemGUID) != wanted {
			continue
		}
		found = true
		if start >= items[i].Position-gainTolerance && end <= items[i].Position+items[i].Length+gainTolerance {
			item, holding = &items[i], holding+1
		}
	}
	switch {
	case !found:
		return dawport.RefusedStale(fmt.Sprintf(trimItemStaleSentence, name)), nil
	case holding == 0:
		return dawport.RefusedStale(fmt.Sprintf(trimOutsideSentence, name)), nil
	case holding > 1:
		return dawport.Refused(fmt.Sprintf(trimSharedSentence, name)), nil
	}
	request := dawport.DeleteRangeRequest{RangeRequest: dawport.RangeRequest{ChapterID: chapterID, ItemGUID: item.ItemGUID, Start: start, End: end},
		Mode: dawport.CutClose, FadeMs: fadeMs, ChapterTrack: chapterTrack}
	result, err := cutter.DeleteRange(ctx, request)
	if err != nil {
		return cutRefusal(name, err), nil
	}
	if result.OK && result.Changed {
		result.Message = fmt.Sprintf(trimDoneSentence, name)
	}
	return result, nil
}

// saidAt is where an added word a cut names was heard, from the chapter's stored alignment: by its index among the added
// words (DawDeleteRange's said), or the token it was heard as. A word whose text is not the one there, or with no time of its
// own, is not placed.
func saidAt(view coverage.AlignmentView, word editlog.SaidWord) editlog.SaidAt {
	at := func(item int, start, end float64) editlog.SaidAt {
		for _, candidate := range view.Items {
			if candidate.Index == item && end > start {
				return editlog.SaidAt{ItemGUID: candidate.ItemGUID, Start: start, End: end}
			}
		}
		return editlog.SaidAt{}
	}
	switch {
	case word.Token != nil && *word.Token >= 0 && *word.Token < len(view.Tokens):
		if token := view.Tokens[*word.Token]; token.Item != nil && token.Start != nil && token.End != nil {
			return at(*token.Item, *token.Start, *token.End)
		}
	case word.Index != nil:
		index := 0
		for _, extra := range view.WireExtras() {
			for _, added := range extra.Words {
				if index == *word.Index && added.Text == word.Text && added.Timing != coverage.TimingUnplaced {
					return at(added.Item, added.Start, added.End)
				}
				index++
			}
		}
	}
	return editlog.SaidAt{}
}

// cutHolds answers whether a word is in one of the chapter's stored cuts whose words still match the manuscript. A cut's
// keys are editlog's `paragraphId:ordinal`.
func cutHolds(stored editlog.Cuts) func(passagetakes.Word) bool {
	held := map[passagetakes.Word]bool{}
	for _, cut := range stored.Cuts {
		if cut.Stale {
			continue
		}
		for _, key := range cut.Keys {
			at := strings.LastIndexByte(key, ':')
			if at < 0 {
				continue
			}
			if ordinal, err := strconv.Atoi(key[at+1:]); err == nil {
				held[passagetakes.Word{ParagraphID: key[:at], Ordinal: ordinal}] = true
			}
		}
	}
	return func(word passagetakes.Word) bool { return held[word] }
}

// cutRefusal words an error the role returned rather than answered: the role answers its own refusals as a Result, so
// these are a capability refusal, the bridge not answering, or no answer in time.
func cutRefusal(name string, err error) dawport.Result {
	if refused, ok := dawport.RefusedFrom(err); ok {
		return refused
	}
	switch {
	case errors.Is(err, bridge.ErrAnswerLate):
		return dawport.Refused(lateAnswerSentence(name))
	case errors.Is(err, bridge.ErrNoAnswer):
		return dawport.RefusedOff(readAloudConnectionRefusal(name, reaperNotRunning).Message)
	case errors.Is(err, bridge.ErrUnavailable):
		return dawport.RefusedOff(readAloudConnectionRefusal(name, reaperStandalone).Message)
	case errors.Is(err, context.DeadlineExceeded):
		return dawport.Refused(fmt.Sprintf("%s did not answer the cut within %d seconds. Check the project before trying again.", name, int(deleteRangeTimeout.Seconds())))
	}
	return dawport.Refused(fmt.Sprintf("%s could not cut the words: %s.", name, err.Error()))
}

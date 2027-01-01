package main

import (
	"context"
	"desktop/internal/creditsid"
	"fmt"
	"strings"
	"sync"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/evidence"
	"desktop/internal/findings"
	"desktop/internal/gapreview"
	"desktop/internal/passagetakes"
	"desktop/internal/runlog"
	"desktop/internal/tracks"
)

// The workspace's Takes panel: the alternate takes of a chapter passage and "Use this take". The page sends a chapter
// id and a range of token indices (and, to choose, the id of a candidate this host offered), never a GUID, a file or a
// time: every one of those is read here from the chapter's stored alignment, the Booth's passage map and the saved
// REAPER project (internal/passagetakes), exactly as WorkspaceGoTo does for a word (threat model rows 5l and 4f).

// takeRequestTimeout bounds the wait for REAPER to answer one take request from the Takes panel (and the range
// requests that share it): an edit REAPER has read is waited for until it lands (writeCommandTimeout).
const takeRequestTimeout = writeCommandTimeout

// workspaceTakesResolved reads the alternates of the passage [firstToken, lastToken] of chapterID, with the saved
// project they were resolved against (a choice acts on that project's GUIDs).
func (h *Host) workspaceTakesResolved(svc hostServices, chapterID string, firstToken, lastToken int) (passagetakes.Resolved, tracks.Project, error) {
	if svc.coverage == nil || svc.manuscript == nil {
		return passagetakes.Resolved{}, tracks.Project{}, errNoProject
	}
	view, err := svc.coverage.Alignment(chapterID, coverageSettings(svc.settings).Alignment)
	if err != nil {
		return passagetakes.Resolved{}, tracks.Project{}, err
	}
	project, err := h.tracksList()
	if err != nil {
		return passagetakes.Resolved{}, tracks.Project{}, err
	}
	// The Booth's passage map places the passages it recorded (TK-1 part 2). A map that cannot be read places nothing:
	// every take is then placed by the alignment, as for a chapter recorded elsewhere.
	marks, err := h.passageMapIn(svc, nil).List(chapterID)
	if err != nil {
		marks = nil
	}
	resolved, err := passagetakes.Resolve(passagetakes.Input{
		ChapterID: chapterID, View: view, FirstToken: firstToken, LastToken: lastToken, Project: project, Marks: marks,
		Retakes: h.retakesAfterAudio(svc, chapterID),
	})
	return resolved, project, err
}

// manuscriptChapterTitle is the display title of the manuscript's narration chapter chapterID.
func manuscriptChapterTitle(svc hostServices, chapterID string) (string, error) {
	if kind, ok := creditsid.Kind(chapterID); ok {
		return creditsid.Title(kind), nil
	}
	data, err := svc.manuscript.Load()
	if err != nil {
		return "", err
	}
	for _, raw := range asObjects(data["chapters"]) {
		if id, _ := raw["id"].(string); id == chapterID {
			title, _ := raw["title"].(string)
			return displayTitle(title), nil
		}
	}
	return "", fmt.Errorf("no chapter of the manuscript has the id %q; reload the workspace", chapterID)
}

// displayTitle joins a heading's lines with ": ", as the manuscript's chapter list shows them.
func displayTitle(title string) string {
	var lines []string
	for _, line := range strings.Split(title, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			lines = append(lines, line)
		}
	}
	return strings.Join(lines, ": ")
}

func asObjects(value any) []map[string]any {
	list, _ := value.([]any)
	objects := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if object, ok := item.(map[string]any); ok {
			objects = append(objects, object)
		}
	}
	return objects
}

// WorkspaceTakes lists the takes the narrator can set beside the passage (the tokens firstToken to lastToken of the
// chapter's stored alignment, snapped out to whole paragraphs): the other takes of the item it was heard on, the other
// and the other retakes of its line on a fixed-lane track (EP6). It reads only; it works with REAPER closed.
func (h *Host) WorkspaceTakes(chapterID string, firstToken int, lastToken int) (string, error) {
	resolved, _, err := h.workspaceTakesResolved(h.services(), chapterID, firstToken, lastToken)
	return encodeBinding(resolved.View, err)
}

// WorkspaceTakeEvidence answers, for each take WorkspaceTakes offers for the same passage and in the same order, the
// share of the passage's script words it read as written (from the stored alignment of its range), what its own
// source range measures (the longest pause, level, noise floor and breaths, each a value or a reason; clarity is not
// measured) and where its place came from ("map" for a take the Booth's passage map stamped over the passage, "aligned"
// for one recorded elsewhere). It reads the project and starts no job; each range's measured figures are kept in the
// project's evidence cache while its file is unchanged, so only the first call for a take decodes it. A take whose file
// cannot be read has reasons, not an error. A passage WorkspaceTakes refuses is refused with the same sentence.
func (h *Host) WorkspaceTakeEvidence(chapterID string, firstToken int, lastToken int) (string, error) {
	svc := h.services()
	resolved, _, err := h.workspaceTakesResolved(svc, chapterID, firstToken, lastToken)
	if err != nil {
		return "", err
	}
	folder := svc.config.projectFolder
	measures := passagetakes.NewMeasureCache(passagetakes.MeasureRange, evidence.NewCacheStore(folder), folder)
	return encodeBinding(passagetakes.Evidence(resolved, measures), nil)
}

// WorkspaceUseTake makes a take of the passage the one that plays (EP7). candidateID is one of the
// ids WorkspaceTakes just offered: the host re-reads the alternates from the saved project and refuses an id it does
// not offer, so nothing but a listed take can be chosen. What happens depends on where the take came from: another take
// of the item is made active (set_active_take, one undo step); another retake on a fixed-lane track becomes the lane
// that plays (pick_retake_lane). Every REAPER refusal is answered as a refused outcome and changes nothing.
func (h *Host) WorkspaceUseTake(chapterID string, firstToken int, lastToken int, candidateID string) (string, error) {
	svc := h.services()
	resolved, project, err := h.workspaceTakesResolved(svc, chapterID, firstToken, lastToken)
	if err != nil {
		return "", err
	}
	choice, offered := resolved.Choice(candidateID)
	if !offered {
		return encodeBinding(passagetakes.Outcome{
			Outcome: passagetakes.OutcomeRefused, Reason: passagetakes.ReasonNotOffered,
			Message: "That take isn't one of this passage's takes any more, so nothing was changed. The list has been read again.",
		}, nil)
	}
	if status := reaperStatus(svc); status.Connection != reaperConnected {
		return encodeBinding(passagetakes.Outcome{Outcome: passagetakes.OutcomeRefused, Reason: status.Connection, Message: status.Message}, nil)
	}
	run := h.runLog.Begin("use_take", "chapter_id", chapterID, "action", choice.Candidate.Action, "source", choice.Candidate.Source)
	ctx, cancel := context.WithTimeout(context.Background(), takeRequestTimeout)
	defer cancel()
	resolver, _ := h.dawResolverFor(svc)
	outcome := passagetakes.Use(ctx, workspaceTakeActors(svc, resolver, project, run), choice)
	if outcome.Outcome == passagetakes.OutcomeRefused {
		run.End("refused")
	} else {
		run.End("ok")
	}
	return encodeBinding(outcome, nil)
}

// workspaceTakeActors are the REAPER requests WorkspaceUseTake may make, each through the DAW port's own role (or the
// retake lanes service), so each is gated exactly as the same request from another page (dawport.CapTakes,
// CapRetakeLanes). Making a take active uses svc.takeSelector behind the launch's resolver, as
// WorkspaceHideTakes does: h.dawPortResolver's adapter (p5aAdapter) has no takes role.
func workspaceTakeActors(svc hostServices, resolver *dawport.Resolver, project tracks.Project, run *runlog.Run) passagetakes.Actors {
	return passagetakes.Actors{
		SetActiveTake: func(ctx context.Context, itemGUID, takeGUID string) (bool, error) {
			if support := resolver.Support(dawport.CapTakes); !support.Available {
				return false, roleRefusal(&dawport.NotSupportedError{Capability: dawport.CapTakes, Support: support})
			}
			if svc.takeSelector == nil {
				return false, bridge.ErrUnavailable
			}
			set, err := svc.takeSelector.SetActiveTake(ctx, itemGUID, takeGUID)
			return set.Changed, err
		},
		PickLane: func(lineID, itemGUID string) error {
			if svc.retakeLanes == nil {
				return bridge.ErrUnavailable
			}
			return svc.retakeLanes.Pick(project, lineID, itemGUID, run)
		},
	}
}

// retakesAfterAudio are the chapter's retakes after the last audio as the recording check listed them, in the order they
// stand in the project, from that list's one file. A list that cannot be read adds no take and is logged.
func (h *Host) retakesAfterAudio(svc hostServices, chapterID string) []passagetakes.Retake {
	if svc.findings == nil {
		return nil
	}
	listed, err := svc.findings.ListScope(gapreview.RetakeAnalyzer, chapterID, findings.Query{Sort: findings.SortTime})
	if err != nil {
		_ = h.log.Report("retakes_unreadable", err.Error())
		return nil
	}
	// Asked only once there is a retake to list: it reads the chapter's links and the DAW's tracks, and this runs for every line.
	folder := sync.OnceValue(func() string { return chapterFolderTrack(svc, chapterID) })
	var out []passagetakes.Retake
	for _, finding := range listed {
		first, firstOK := finding.Evidence["paragraph"].(float64)
		last, lastOK := finding.Evidence["last_paragraph"].(float64)
		at := finding.TimeRange
		// A used retake stands in the old read's place now: it is the line's own take, not one after the last audio.
		if !firstOK || !lastOK || at == nil || at.SourceStart == nil || at.SourceEnd == nil || retakeUsed(finding) {
			continue
		}
		why := ""
		if _, ok := number(finding, "first_token"); !ok {
			why = retakeOldCheckSentence
		}
		if folder() != "" {
			why = retakeFolderSentence
		}
		out = append(out, passagetakes.Retake{
			UseReason: why,
			ID:        finding.ID, ItemGUID: finding.Source.ItemGUID, TakeGUID: finding.Source.TakeGUID,
			FirstParagraph: int(first), LastParagraph: int(last), SourceStart: *at.SourceStart, SourceEnd: *at.SourceEnd,
		})
	}
	return out
}

package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/coverage"
	"desktop/internal/dawport"
	"desktop/internal/editlog"
	"desktop/internal/findings"
	"desktop/internal/gapreview"
	"desktop/internal/passagetakes"
	"desktop/internal/tracks"
)

// Use the new read (#5114): a retake the recording check found after the last audio, put in the old read's place, and Put the
// old read back. The page sends a chapter id and the retake's finding id, never a GUID or a time: the words come from the
// finding and the chapter's stored alignment, the retake's audio from the finding, and both follow their items as the DAW has
// them now (threat model row 5u).

const (
	// retakeFadeMs is the fade at each seam, Replace audio's default.
	retakeFadeMs = 10

	retakeGoneSentence       = "That retake is not in this chapter's list any more, so nothing changed."
	retakeOldCheckSentence   = "This retake was listed by an earlier version. Check the recording again, then use it."
	retakeUsedSentence       = "This retake is already in the old read's place."
	retakeNotUsedSentence    = "This retake is not in the old read's place, so there is nothing to put back."
	retakeNotCurrentSentence = "The chapter's recording check is out of date, so nothing changed. Check the recording again."
	retakeFolderSentence     = "This chapter has several voices on their own tracks. The app cannot move them along yet."
	retakeLanesSentence      = passagetakes.LanesSentence
)

// RetakePlanView is what RetakePlan answers, for the question before the change: the paragraphs the retake reads again, the
// word it stops at when it stops half way, and how far the audio after the old read moves (later when positive). A refusal
// is Result's, with nothing else set.
type RetakePlanView struct {
	Result        dawport.Result `json:"result"`
	Paragraph     int            `json:"paragraph"`
	LastParagraph int            `json:"lastParagraph"`
	StopsAt       string         `json:"stopsAt"`
	Shift         float64        `json:"shift"`
}

// RetakeAnswer is what DawUseRetake and DawRestoreRetake answer.
type RetakeAnswer struct {
	Result    dawport.Result `json:"result"`
	FindingID string         `json:"findingId"`
}

// retakeDeps is what the retake bindings need from the host, so the tests give their own.
type retakeDeps struct {
	support   dawport.Support
	mover     dawport.RangeReplacer
	daw       string
	log       *editlog.Service
	findings  *findings.Store
	alignment func(chapterID string) (coverage.AlignmentView, error)
	// folder is the GUID of the chapter's linked folder of voices, or "".
	folder  func(chapterID string) string
	project func() (tracks.Project, error)
	// items is the live read the words and the retake follow before they are sent; nil sends them as the saved project has them.
	items splitLive
}

func (h *Host) retakeDeps(svc hostServices) retakeDeps {
	replace := h.replaceDeps(svc)
	return retakeDeps{
		support: replace.support, mover: replace.replacer, daw: replace.daw, log: replace.log, findings: svc.findings,
		alignment: replace.alignment, folder: replace.folder, project: h.tracksList, items: replace.items,
	}
}

// retakePlanned is a retake ready to be moved.
type retakePlanned struct {
	view      RetakePlanView
	finding   findings.Finding
	alignment coverage.AlignmentView
	old       passagetakes.CutRange
	// retake is the retake's two ends, each a point of its item.
	retake [2]dawport.RangeRequest
}

// RetakePlan works out what using a retake would do, and changes nothing.
func (h *Host) RetakePlan(chapterID, findingID string) (string, error) {
	planned, err := planRetake(h.retakeDeps(h.services()), chapterID, findingID)
	return encodeBinding(planned.view, err)
}

// findRetake is the chapter's retake findingID; one an earlier check listed counts only when older is true.
func findRetake(deps retakeDeps, chapterID, findingID string, older bool) (findings.Finding, bool, error) {
	if deps.findings == nil {
		return findings.Finding{}, false, errNoProject
	}
	listed, err := deps.findings.ListScope(gapreview.RetakeAnalyzer, chapterID, findings.Query{IncludeNotInLatestRun: older})
	if err != nil {
		return findings.Finding{}, false, err
	}
	at := slices.IndexFunc(listed, func(f findings.Finding) bool { return f.ID == findingID })
	if at < 0 {
		return findings.Finding{}, false, nil
	}
	return listed[at], true, nil
}

func retakeUsed(finding findings.Finding) bool {
	used, _ := finding.Evidence[gapreview.UsedKey].(bool)
	return used
}

// retakeMoved is whether the retake was put in the old read's place and not put back, whatever a later check heard: the DAW
// decides at put-back whether the two reads are still there.
func retakeMoved(finding findings.Finding) bool {
	once, _ := finding.Evidence[gapreview.UsedOnceKey].(bool)
	return once || retakeUsed(finding)
}

// number reads a number of a finding's evidence, which a stored file gives as float64.
func number(finding findings.Finding, key string) (int, bool) {
	value, ok := finding.Evidence[key].(float64)
	return int(value), ok
}

func planRetake(deps retakeDeps, chapterID, findingID string) (retakePlanned, error) {
	refuse := func(result dawport.Result) (retakePlanned, error) {
		return retakePlanned{view: RetakePlanView{Result: result}}, nil
	}
	if !deps.support.Available {
		return refuse(dawport.RefusedSupport(deps.support))
	}
	finding, found, err := findRetake(deps, chapterID, findingID, false)
	if err != nil {
		return retakePlanned{}, err
	}
	if !found {
		return refuse(dawport.RefusedStale(retakeGoneSentence))
	}
	if retakeUsed(finding) {
		return refuse(dawport.Refused(retakeUsedSentence))
	}
	first, firstOK := number(finding, "first_token")
	end, endOK := number(finding, "end_token")
	paragraph, _ := number(finding, "paragraph")
	last, _ := number(finding, "last_paragraph")
	endItem, _ := finding.Evidence["end_item_guid"].(string)
	at := finding.TimeRange
	endSource, sourceOK := finding.Evidence["end_source_time"].(float64)
	if !firstOK || !endOK || end <= first || endItem == "" || !sourceOK || at == nil || at.SourceStart == nil {
		return refuse(dawport.Refused(retakeOldCheckSentence))
	}
	if deps.folder != nil && deps.folder(chapterID) != "" {
		return refuse(dawport.Refused(retakeFolderSentence))
	}
	project, err := deps.project()
	if err != nil {
		return retakePlanned{}, err
	}
	track, _, ok := project.ItemByGUID(finding.Source.ItemGUID)
	if !ok {
		return refuse(dawport.RefusedStale(retakeNotCurrentSentence))
	}
	if track.FixedLanes {
		return refuse(dawport.Refused(retakeLanesSentence))
	}
	view, err := deps.alignment(chapterID)
	if err != nil {
		return retakePlanned{}, err
	}
	// The words the check heard read again must still be those words.
	if end > len(view.Tokens) || finding.Manuscript == nil || !sameWords(view.Tokens[first:end], finding.Manuscript.Expected) {
		return refuse(dawport.RefusedStale(retakeNotCurrentSentence))
	}
	old, refused := passagetakes.ResolveRange(view, chapterID, first, end-1)
	if refused != nil {
		return refuse(*refused)
	}
	if _, replaced, err := deps.log.ReplacedWords(chapterID, wordKeys(old.Words)); err != nil {
		return retakePlanned{}, err
	} else if replaced {
		return refuse(dawport.Refused(replaceAlreadySentence))
	}
	from, fromOK := pointOf(view, chapterID, finding.Source.ItemGUID, *at.SourceStart)
	to, toOK := pointOf(view, chapterID, endItem, endSource)
	if !fromOK || !toOK || to.Start <= from.Start || from.Start < old.Request.End {
		return refuse(dawport.RefusedStale(retakeNotCurrentSentence))
	}
	stops, _ := finding.Evidence["stops_at"].(string)
	return retakePlanned{
		view: RetakePlanView{
			Result: dawport.OK("", false), Paragraph: paragraph, LastParagraph: last, StopsAt: stops,
			Shift: (to.Start - from.Start) - (old.Request.End - old.Request.Start),
		},
		finding: finding, alignment: view, old: old, retake: [2]dawport.RangeRequest{from, to},
	}, nil
}

// sameWords reports whether the tokens say text, whatever stands between its words.
func sameWords(tokens []coverage.TokenLine, text string) bool {
	words := make([]string, 0, len(tokens))
	for _, token := range tokens {
		words = append(words, token.Text)
	}
	return strings.Join(words, " ") == strings.Join(strings.Fields(text), " ")
}

// pointOf is the project second of a point of an item's source, as a range of no length, from the item the check read.
func pointOf(view coverage.AlignmentView, chapterID, itemGUID string, source float64) (dawport.RangeRequest, bool) {
	for _, item := range view.Items {
		if !strings.EqualFold(item.ItemGUID, itemGUID) || !item.Live {
			continue
		}
		at := item.Position + (source-item.SourceStart)/playRate(item.PlayRate)
		if math.IsNaN(at) || at < item.Position-gainTolerance || at > item.Position+item.Length+gainTolerance {
			return dawport.RangeRequest{}, false
		}
		return dawport.RangeRequest{ChapterID: chapterID, ItemGUID: item.ItemGUID, Start: at, End: at}, true
	}
	return dawport.RangeRequest{}, false
}

// DawUseRetake puts the retake in the old read's place in the DAW (one undo step there), marks its finding used and settles
// it. The old read is set aside, never deleted.
func (h *Host) DawUseRetake(chapterID, findingID string) (string, error) {
	svc := h.services()
	ctx, cancel := context.WithTimeout(context.Background(), replaceTimeout)
	defer cancel()
	run := h.runLog.Begin("use_retake", "chapter_id", chapterID)
	answer, err := dawUseRetakeIn(ctx, h.retakeDeps(svc), chapterID, findingID)
	run.End(runOutcome(answer.Result, err))
	return encodeBinding(answer, err)
}

func dawUseRetakeIn(ctx context.Context, deps retakeDeps, chapterID, findingID string) (RetakeAnswer, error) {
	answer := func(result dawport.Result) (RetakeAnswer, error) {
		return RetakeAnswer{Result: result, FindingID: findingID}, nil
	}
	planned, err := planRetake(deps, chapterID, findingID)
	if err != nil {
		return RetakeAnswer{}, err
	}
	if !planned.view.Result.OK {
		return answer(planned.view.Result)
	}
	if deps.mover == nil {
		return answer(dawport.RefusedOff(replaceNotConnected(deps.daw)))
	}
	ranges := []dawport.RangeRequest{planned.old.Request, planned.retake[0], planned.retake[1]}
	for i := range ranges {
		live, moved, err := followItem(ctx, deps.daw, deps.items, planned.alignment, ranges[i])
		if err != nil || moved != nil {
			return answer(refusedOr(moved))
		}
		ranges[i] = live
	}
	got, err := deps.mover.UseRetake(ctx, dawport.UseRetakeRequest{
		ItemGUID: ranges[0].ItemGUID, Start: ranges[0].Start, End: ranges[0].End,
		RetakeItemGUID: ranges[1].ItemGUID, RetakeStart: ranges[1].Start,
		RetakeEndItemGUID: ranges[2].ItemGUID, RetakeEnd: ranges[2].Start,
		FadeMs: retakeFadeMs, ID: findingID,
	})
	if err != nil {
		result := replaceRefusal(deps.daw, err)
		// A late answer leaves it unknown whether the move landed. Marked used, Put the old read back stays offered and the DAW
		// says at that point; if it did not land, the next check hears the retake again and opens the note.
		if errors.Is(err, bridge.ErrAnswerLate) {
			if markErr := markRetake(deps, chapterID, planned.finding, true); markErr != nil {
				result.Message += " The app could not keep a record of it (" + markErr.Error() + ")."
			}
		}
		return answer(result)
	}
	if !got.Result.OK {
		return answer(got.Result)
	}
	if err := markRetake(deps, chapterID, planned.finding, true); err != nil {
		result := got.Result
		result.Message += " The app could not keep a record of it (" + err.Error() + "). Use Undo now to take it back."
		return answer(result)
	}
	return answer(got.Result)
}

// markRetake settles a used retake's finding as a fix made in the edit and marks it, or opens it again.
func markRetake(deps retakeDeps, chapterID string, finding findings.Finding, used bool) error {
	evidence := map[string]any{}
	for key, value := range finding.Evidence {
		evidence[key] = value
	}
	delete(evidence, gapreview.UsedKey)
	delete(evidence, gapreview.UsedOnceKey)
	status, fix := findings.StatusUnreviewed, []findings.Fix(nil)
	if used {
		evidence[gapreview.UsedKey], evidence[gapreview.UsedOnceKey] = true, true
		status, fix = findings.StatusAccepted, []findings.Fix{findings.FixEdit}
	}
	finding.Evidence, finding.NotInLatestRun = evidence, false
	if _, err := deps.findings.MergeAnalyzerFindings(gapreview.RetakeAnalyzer, chapterID, []findings.Finding{finding}); err != nil {
		return err
	}
	_, _, err := deps.findings.RecordDecision(finding.ID, finding.EvidenceVersion, status, "", time.Now().UTC().Format(time.RFC3339), fix...)
	return err
}

// DawRestoreRetake puts the old read back (one undo step in the DAW): the new read goes after the last audio, and the answer
// says where. It works after a restart.
func (h *Host) DawRestoreRetake(chapterID, findingID string) (string, error) {
	svc := h.services()
	ctx, cancel := context.WithTimeout(context.Background(), replaceTimeout)
	defer cancel()
	run := h.runLog.Begin("restore_retake", "chapter_id", chapterID)
	answer, err := dawRestoreRetakeIn(ctx, h.retakeDeps(svc), chapterID, findingID)
	run.End(runOutcome(answer.Result, err))
	return encodeBinding(answer, err)
}

func dawRestoreRetakeIn(ctx context.Context, deps retakeDeps, chapterID, findingID string) (RetakeAnswer, error) {
	answer := func(result dawport.Result) (RetakeAnswer, error) {
		return RetakeAnswer{Result: result, FindingID: findingID}, nil
	}
	if !deps.support.Available {
		return answer(dawport.RefusedSupport(deps.support))
	}
	finding, found, err := findRetake(deps, chapterID, findingID, true)
	if err != nil {
		return RetakeAnswer{}, err
	}
	if !found {
		return answer(dawport.Refused(retakeGoneSentence))
	}
	if !retakeMoved(finding) {
		return answer(dawport.Refused(retakeNotUsedSentence))
	}
	if deps.folder != nil && deps.folder(chapterID) != "" {
		return answer(dawport.Refused(retakeFolderSentence))
	}
	if deps.mover == nil {
		return answer(dawport.RefusedOff(replaceNotConnected(deps.daw)))
	}
	got, err := deps.mover.RestoreRetake(ctx, findingID)
	if err != nil {
		return answer(replaceRefusal(deps.daw, err))
	}
	if !got.Result.OK {
		return answer(got.Result)
	}
	if got.At > 0 {
		got.Result.Message += fmt.Sprintf(" The new read is after the last audio, at %s.", clockText(got.At))
	}
	if err := markRetake(deps, chapterID, finding, false); err != nil {
		got.Result.Message += " The app could not mark it put back (" + err.Error() + ")."
	}
	return answer(got.Result)
}

// clockText is a position as Editing and Proof write it: hh:mm:ss.fff.
func clockText(seconds float64) string {
	ms := int64(math.Round(seconds * 1000))
	return fmt.Sprintf("%02d:%02d:%02d.%03d", ms/3600000, ms/60000%60, ms/1000%60, ms%1000)
}

// RetakeForget opens a used retake's finding again: what the app's Undo calls once the DAW has taken the move back.
func (h *Host) RetakeForget(chapterID, findingID string) (string, error) {
	deps := h.retakeDeps(h.services())
	return encodeBinding(retakeForgetIn(deps, chapterID, findingID))
}

func retakeForgetIn(deps retakeDeps, chapterID, findingID string) (RetakeAnswer, error) {
	finding, found, err := findRetake(deps, chapterID, findingID, true)
	if err != nil {
		return RetakeAnswer{}, err
	}
	if !found || !retakeMoved(finding) {
		return RetakeAnswer{Result: dawport.OK("", false), FindingID: findingID}, nil
	}
	return RetakeAnswer{Result: dawport.OK("", false), FindingID: findingID}, markRetake(deps, chapterID, finding, false)
}

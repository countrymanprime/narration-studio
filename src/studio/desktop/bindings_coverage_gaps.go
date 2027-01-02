package main

import (
	"fmt"
	"sync"

	"desktop/internal/coverage"
	"desktop/internal/gapreview"
	"desktop/internal/stages"
)

// The narrator's call on a recording-check gap. A check only measures: nothing here runs on its own, and
// neither binding is ever called by a run. Each takes ids only, a chapter and a gap of that chapter's latest result,
// and is refused with a sentence (nothing written) when the result is stale or was never made, or the gap is not in it.

// CoverageGapAccept turns one gap of the chapter's current check into a note with the accepted decision, and answers
// that finding. The same gap again answers the same finding and writes nothing.
func (h *Host) CoverageGapAccept(chapterID, gapID string) (string, error) {
	service, err := h.gapReview()
	if err != nil {
		return "", err
	}
	return encodeBinding(service.Accept(chapterID, gapID))
}

// CoverageGapIgnore remembers that the narrator passed on one gap of the chapter's current check. It makes no note.
func (h *Host) CoverageGapIgnore(chapterID, gapID string) (string, error) {
	service, err := h.gapReview()
	if err != nil {
		return "", err
	}
	return encodeBinding(nil, service.Ignore(chapterID, gapID))
}

// CoverageGapReviews answers {gapId: "accepted" | "ignored"} for the gaps of the chapter's current check that have a
// review. A stale or absent result, and a gap without a review, are not in it.
func (h *Host) CoverageGapReviews(chapterID string) (string, error) {
	service, err := h.gapReview()
	if err != nil {
		return encodeBinding(map[string]gapreview.Decision{}, nil)
	}
	return encodeBinding(service.Reviews(chapterID))
}

// gapReview builds the review service over one services() snapshot, so a project switch in the middle of a call never
// mixes two projects.
func (h *Host) gapReview() (*gapreview.Service, error) {
	svc := h.services()
	if svc.coverage == nil || svc.findings == nil || svc.config.projectFolder == "" {
		return nil, errNoProject
	}
	alignment := coverageSettings(svc.settings).Alignment
	return gapreview.New(gapreview.Config{
		Project:  svc.config.projectFolder,
		Findings: svc.findings,
		Reporter: h.persist,
		Previous: func(recordID string) ([]coverage.GapLine, bool) {
			report, ok := svc.coverage.Outdated(recordID)
			if !ok {
				return nil, false
			}
			gaps, _ := coverage.ClassifyGaps(report)
			return gaps, true
		},
		Current: func(chapterID string) (gapreview.Current, error) {
			result, err := svc.coverage.Result(chapterID, alignment)
			if err != nil {
				return gapreview.Current{}, err
			}
			if !result.Current() || result.Record == nil {
				return gapreview.Current{}, fmt.Errorf("%w", gapreview.ErrNotCurrent)
			}
			gaps, _ := coverage.ClassifyGaps(result.Result.Report)
			paragraphs := make([]string, 0, len(result.Result.Report.Paragraphs))
			for _, paragraph := range result.Result.Report.Paragraphs {
				paragraphs = append(paragraphs, paragraph.ID)
			}
			return gapreview.Current{EvidenceKey: result.Record.ID, Gaps: gaps, Paragraphs: paragraphs, Place: h.placeInProject()}, nil
		},
	}), nil
}

// placeInProject places a point of an item's audio on the saved project's timeline, read once, when a retake asks.
func (h *Host) placeInProject() func(coverage.RegionPosition) (gapreview.Placed, bool) {
	project := sync.OnceValues(h.tracksList)
	return func(position coverage.RegionPosition) (gapreview.Placed, bool) {
		read, err := project()
		at, ok := locateInProject(stages.EvidenceView{Project: read, ProjectErr: err}, position)
		if !ok {
			return gapreview.Placed{}, false
		}
		_, item, _ := read.ItemByGUID(position.ItemGUID)
		placed := gapreview.Placed{Seconds: at}
		if item.ActiveTake >= 0 && item.ActiveTake < len(item.Takes) {
			placed.File, placed.TakeGUID = item.Takes[item.ActiveTake].SourceFile, item.Takes[item.ActiveTake].GUID
		}
		rate := item.PlayRate
		if rate <= 0 {
			rate = 1
		}
		placed.ItemEnd = item.SourceStart + item.Length*rate
		return placed, true
	}
}

package main

import (
	"context"
	"sync"

	"desktop/internal/coverage"
	"desktop/internal/evidence"
	"desktop/internal/manuscript"
	"desktop/internal/pickuplist"
	"desktop/internal/pickups"
	"desktop/internal/stages"
)

// The pickup list: the lines to record again, merged from the recording check's gaps, the notes decided
// "Needs pickup" and the lines the narrator added, with the narrator's removals and leave-outs kept in
// <project>/<app>/pickups/pickup-list.json. Every binding takes ids and plain text only, never a path, and
// answers the whole list, so the page and the Booth read one shape.

// PickupsList answers the merged list and the chapters whose recording check added nothing, and why.
func (h *Host) PickupsList() (string, error) {
	return h.sharedRead("PickupsList", func() (string, error) { return encodeBinding(h.pickupList().List()) })
}

// PickupsOpenCount answers how many pickups of the list are still open, for a reader that shows the number only (the
// navigation's badge): the list's four sources are merged as PickupsList merges them, without what only a drawn list
// needs, and nothing is written to the DAW.
func (h *Host) PickupsOpenCount() (string, error) {
	return h.sharedRead("PickupsOpenCount", func() (string, error) {
		open, err := h.pickupList().OpenCount()
		return encodeBinding(map[string]int{"open": open}, err)
	})
}

// PickupsAdd adds a line by hand to a chapter, at a time in seconds into the chapter's recording. The paragraph whose
// text starts like the line is found; the same line twice is one pickup.
func (h *Host) PickupsAdd(chapterID string, time float64, line string) (string, error) {
	return encodeBinding(h.pickupList().Add(chapterID, time, line))
}

// PickupsRemove hides a pickup of any source from the list; a note or a check keeps its own record.
func (h *Host) PickupsRemove(id string) (string, error) {
	return encodeBinding(h.pickupList().Remove(id))
}

// PickupsSetIncluded puts a pickup in or leaves it out of the next pickup session.
func (h *Host) PickupsSetIncluded(id string, included bool) (string, error) {
	return encodeBinding(h.pickupList().SetIncluded(id, included))
}

// PickupsSetDone marks a pickup done or open: through its DAW marker when REAPER holds it (a refusal is the answer),
// otherwise kept in the list file until the marker can be written.
func (h *Host) PickupsSetDone(id string, done bool) (string, error) {
	return encodeBinding(h.pickupList().SetDone(id, done))
}

// pickupList builds the list service over one services() snapshot, so a project switch in the middle of a call never
// mixes two projects. The saved project is parsed at most once per call.
func (h *Host) pickupList() *pickuplist.Service {
	svc := h.services()
	config := pickuplist.Config{
		Project:    svc.config.projectFolder,
		Chapters:   pickupChapters(svc.manuscript),
		ChapterIDs: pickupChapterIDs(svc.manuscript),
		DAW:        pickupMarkers{service: svc.pickups, reachable: svc.reachability != nil && svc.reachability.Reachable()},
		Reporter:   h.persist,
	}
	if svc.findings != nil {
		config.Findings = svc.findings
	}
	if svc.coverage != nil {
		alignment := coverageSettings(svc.settings).Alignment
		view := sync.OnceValue(func() stages.EvidenceView {
			return svc.coverage.EvidenceView(context.Background(), manuscriptDocumentID(svc.manuscript))
		})
		// One pass answers every chapter of a build: one listing of the ledger, and each check's gaps from its result's summary.
		pass := sync.OnceValue(svc.coverage.Pass)
		config.Speech = func(chapterID string) pickuplist.Speech {
			current := view()
			if current.ProjectErr != nil {
				reason, ok := coverage.ReasonOf(current.ProjectErr)
				if !ok {
					reason = coverage.Reason(current.ProjectErr.Error())
				}
				return pickuplist.Speech{State: string(evidence.StateNever), Reasons: []string{string(reason)}}
			}
			result, summary, err := pass().Summary(current.Project, current.ProjectFile, chapterID, alignment)
			if err != nil {
				return pickuplist.Speech{State: "unreadable", Reasons: []string{err.Error()}}
			}
			return pickupSpeech(result, summary)
		}
		config.Locate = func(_ string, position coverage.RegionPosition) (float64, bool) {
			return locateInProject(view(), position)
		}
	}
	return pickuplist.New(config)
}

// pickupSpeech is a chapter's check as the list reads it: gaps only from a current result.
func pickupSpeech(result coverage.ChapterResult, summary *coverage.ResultSummary) pickuplist.Speech {
	speech := pickuplist.Speech{State: string(result.State), Reasons: result.Reasons}
	if result.State != evidence.StateCurrent || summary == nil {
		if result.State == evidence.StateCurrent {
			speech.State = string(evidence.StateStale)
		}
		return speech
	}
	speech.Gaps = summary.Gaps
	if result.Record != nil {
		speech.RecordID = result.Record.ID
	}
	return speech
}

// locateInProject places a point of an item's source on the saved project's timeline: the item's position plus the
// source time past the take's start, at the take's rate.
func locateInProject(view stages.EvidenceView, position coverage.RegionPosition) (float64, bool) {
	if view.ProjectErr != nil || position.ItemGUID == "" {
		return 0, false
	}
	for _, track := range view.Project.Tracks {
		for _, item := range track.Items {
			if item.GUID != position.ItemGUID {
				continue
			}
			rate := item.PlayRate
			if rate <= 0 {
				rate = 1
			}
			at := item.Position + (position.SourceTime-item.SourceStart)/rate
			if at < item.Position || at > item.Position+item.Length {
				return 0, false
			}
			return at, true
		}
	}
	return 0, false
}

// pickupChapterIDs is pickupChapters' ids alone: the manuscript's chapters in order, front matter and the credits left out,
// with no chapter list built and no recorded length asked. Like pickupChapters, a manuscript that cannot be read lists none.
func pickupChapterIDs(service *manuscript.Service) func() ([]string, error) {
	return func() ([]string, error) {
		if service == nil {
			return nil, nil
		}
		book, err := service.Book()
		if err != nil {
			return nil, nil
		}
		refs := book.ChapterRefs()
		ids := make([]string, 0, len(refs))
		for _, ref := range refs {
			if ref.ID != "" {
				ids = append(ids, ref.ID)
			}
		}
		return ids, nil
	}
}

// pickupChapters reads the manuscript's chapters in order, each with its lines and its recorded length when measured.
func pickupChapters(service *manuscript.Service) func() ([]pickuplist.Chapter, error) {
	return func() ([]pickuplist.Chapter, error) {
		if service == nil {
			return nil, nil
		}
		// The list needs each chapter's id and recorded length, not its recorded fraction: the measured chapter list would
		// evaluate every chapter's check once more than the build's own pass does (issue 3804).
		rows, err := service.ChaptersUnmeasured()
		if err != nil {
			return nil, nil
		}
		// One book gives every chapter's lines: each load of the manuscript reads and hashes the whole file (issue 3896).
		book, err := service.Book()
		if err != nil {
			return nil, err
		}
		lengths := service.RecordedLengths()
		chapters := make([]pickuplist.Chapter, 0, len(rows))
		for _, row := range rows {
			id, _ := row["id"].(string)
			if id == "" || manuscript.IsCredits(row) {
				continue // a pickup is a line of text to re-read; a credits file has none
			}
			chapter := pickuplist.Chapter{ID: id}
			if length, known := lengths[id]; known && length.Unavailable == "" {
				seconds := length.Seconds
				chapter.Seconds = &seconds
			}
			for _, line := range manuscriptLines(book, id) {
				chapter.Paragraphs = append(chapter.Paragraphs, pickuplist.Paragraph{ID: line.ID, Index: line.Index, Text: line.Text})
			}
			chapters = append(chapters, chapter)
		}
		return chapters, nil
	}
}

// pickupMarkers is the DAW side of the list over the pickups service (SN-D44): the markers its latest listing still
// holds, and Resolve or Reopen at a marker's position for a done state.
type pickupMarkers struct {
	service   *pickups.Service
	reachable bool
}

func (m pickupMarkers) Reachable() bool { return m.service != nil && m.reachable }

func (m pickupMarkers) Markers() ([]pickuplist.Marker, bool) {
	if m.service == nil {
		return nil, false
	}
	listed, _ := m.service.Snapshot()["markers"].([]any)
	markers := make([]pickuplist.Marker, 0, len(listed))
	for _, raw := range listed {
		marker, _ := raw.(map[string]any)
		start, ok := marker["start"].(float64)
		if !ok {
			continue
		}
		markers = append(markers, pickuplist.Marker{At: start, Done: marker["state"] == "done"})
	}
	return markers, len(markers) > 0
}

func (m pickupMarkers) SetDone(at float64, done bool) error {
	if done {
		return m.service.Resolve(at)
	}
	return m.service.Reopen(at)
}

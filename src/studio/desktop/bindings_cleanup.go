package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/editing"
	"desktop/internal/levelnormalize"
	"desktop/internal/measure"
)

// The Editing view's item-gain action: the first non-test caller of bridge.LevelMatchClient
// (src/studio/desktop/internal/bridge/levelnormalize.go), reached the same way bindings_navigation.go and chapterregions.go
// already reach their own REAPER roles - through dawport.Role[T](resolver, capability), never a cached adapter, so a
// capability the narrator promotes or a toggle they flip in Settings takes effect on the next click, with no restart.
// Preview reads the DAW's item volumes and changes nothing; Apply recomputes the same candidates rather than trusting whatever a caller last saw
// (chapterregions.go's own rule), so a stale UI can never apply a gain change the current project no longer supports.

var errNoGainCandidates = errors.New("no item on this chapter's linked track needs a gain change")

// errGainItemsGone is for items the saved project holds that the DAW no longer has: saying "none needs a change" would be a claim about items
// nothing was read of.
var errGainItemsGone = errors.New("the linked track's items have changed in REAPER since the project was saved: save the project and try again")

// gainItemsUnchecked is for a track whose readable items are all on target while others could not be checked: "every item is level" would be
// false.
func gainItemsUnchecked(count int) error {
	noun := "items on this chapter's linked track"
	if count == 1 {
		noun = "item on this chapter's linked track"
	}
	return fmt.Errorf("%d %s could not be checked (changed in REAPER since the project was saved, or turned all the way down); the others are already within the level", count, noun)
}

func gainAdjusterFrom(svc hostServices) dawport.GainAdjuster {
	if svc.dawPortResolver == nil {
		return nil
	}
	role, err := dawport.Role[dawport.GainAdjuster](svc.dawPortResolver, dawport.CapItemGain)
	if err != nil {
		return nil
	}
	return role
}

// linkedTrackGUID reads chapterID's own row of links (chapterTrackLinksIn, chapterlinks.go), refusing exactly the way
// chapterregions.go's own per-chapter loop does: no link, or more than one, is a plain-words refusal, never an error.
func linkedTrackGUID(links chapterTrackLinks, chapterID string) (guid, refusal string) {
	for _, chapter := range links.Chapters {
		if chapter.ChapterID != chapterID {
			continue
		}
		switch len(chapter.Links) {
		case 0:
			return "", "No track is linked to this chapter."
		case 1:
			return chapter.Links[0].TrackGUID, ""
		default:
			return "", "Several tracks are linked to this chapter; link one."
		}
	}
	return "", "This chapter is not in the manuscript."
}

// metricValueOf reads the measure.Report field target.Metric names; integrated loudness unless the target asks for
// RMS specifically, matching levelnormalize.Metric's own two values.
func metricValueOf(report measure.Report, metric levelnormalize.Metric) *float64 {
	if metric == levelnormalize.MetricRMS {
		return report.RMSdBFS
	}
	return report.IntegratedLUFS
}

// levelMeasured is one item's level of source audio, which neither the item's volume nor its take's is part of.
type levelMeasured struct {
	itemGUID string
	takeGUID string
	level    float64
}

// levelMatchMeasuredIn measures every analyzable item on chapterID's linked track (editing.ResolveTrack: the same
// item resolution the editing check uses, over the chapter's confirmed track link). Nothing here is cached: every call
// re-reads the saved
// project and re-measures every item from disk, the same "recompute, never trust a stale answer" rule
// chapterRegionPlanIn already follows. An item whose source cannot be read or measured is skipped, never fabricated.
func levelMatchMeasuredIn(svc hostServices, chapterID string, metric levelnormalize.Metric) (measured []levelMeasured, state linksProjectState, refusal string, err error) {
	links, err := chapterTrackLinksIn(svc)
	if err != nil {
		return nil, linksProjectError, "", err
	}
	if links.Project != linksProjectReady {
		return nil, links.Project, links.Message, nil
	}
	trackGUID, refusal := linkedTrackGUID(links, chapterID)
	if refusal != "" {
		return nil, linksProjectReady, refusal, nil
	}
	project, state, message := readLinksProject(svc)
	if state != linksProjectReady {
		return nil, state, message, nil
	}
	for _, track := range project.Tracks {
		if track.GUID != trackGUID {
			continue
		}
		for _, res := range editing.ResolveTrack(track) {
			if !res.Analyzable() {
				continue
			}
			source := res.Source
			report, err := measure.AnalyzeFileRange(source.File, measure.Range{
				StartSeconds: source.PlayedRange.Start, LengthSeconds: source.PlayedRange.End - source.PlayedRange.Start,
			})
			if err != nil {
				continue
			}
			if value := metricValueOf(report, metric); value != nil {
				measured = append(measured, levelMeasured{itemGUID: source.ItemGUID, takeGUID: source.TakeGUID, level: *value})
			}
		}
		return measured, linksProjectReady, "", nil
	}
	return nil, linksProjectReady, "The linked track is not in the saved REAPER project.", nil
}

// levelMatchCandidate is one item whose level, with the volumes the DAW has on it now, is off the target.
type levelMatchCandidate struct {
	bridge.GainCandidate
	// deltaDB is how far what is heard now moves.
	deltaDB float64
}

// levelMatchCandidatesIn measures the chapter's items, reads their volumes from the DAW (the saved project lags until it is saved) and
// returns the ones off target by more than the tolerance (levelnormalize.GainDeltaDB), so an item already matched is not one. An item whose
// volumes come to silence is left alone, as a deliberate mute. Each candidate's GainDB is the volume to set, not a change to add (#4988).
func levelMatchCandidatesIn(ctx context.Context, svc hostServices, chapterID string, target levelnormalize.Target) (candidates []levelMatchCandidate, skipped []bridge.StaleGainCandidate, state linksProjectState, refusal string, err error) {
	measured, state, refusal, err := levelMatchMeasuredIn(svc, chapterID, target.Metric)
	if err != nil || state != linksProjectReady || refusal != "" || len(measured) == 0 {
		return nil, nil, state, refusal, err
	}
	role := gainAdjusterFrom(svc)
	if role == nil {
		return nil, nil, state, "", bridge.ErrUnavailable
	}
	asked := make([]bridge.GainCandidate, len(measured))
	for i, m := range measured {
		asked[i] = bridge.GainCandidate{ItemGUID: m.itemGUID, TakeGUID: m.takeGUID, FindingID: "gain:" + m.itemGUID}
	}
	read, err := role.Read(ctx, asked)
	if err != nil {
		return nil, nil, state, "", lateAnswerError(readAloudAdapterName(svc), err)
	}
	if len(read.Items) == 0 {
		return nil, nil, state, "", errGainItemsGone
	}
	volumes := make(map[string]float64, len(read.Items))
	for _, item := range read.Items {
		volumes[strings.ToUpper(item.ItemGUID)] = item.ItemVolume * item.TakeVolume
	}
	unchecked := 0
	for i, m := range measured {
		volume, found := volumes[strings.ToUpper(m.itemGUID)]
		if !found || volume <= 0 {
			// Gone, another take, or turned all the way down: nothing can be said of its level.
			unchecked++
			continue
		}
		heard := m.level + 20*math.Log10(volume)
		deltaDB, needsChange, ok := levelnormalize.GainDeltaDB(&heard, target)
		if !ok || !needsChange {
			continue
		}
		candidate := asked[i]
		candidate.GainDB = target.ValueDB - m.level
		candidates = append(candidates, levelMatchCandidate{GainCandidate: candidate, deltaDB: deltaDB})
	}
	if len(candidates) == 0 && unchecked > 0 {
		return nil, nil, state, "", gainItemsUnchecked(unchecked)
	}
	return candidates, read.Stale, state, "", nil
}

type gainCandidateWire struct {
	ItemGUID string  `json:"itemGuid"`
	DeltaDB  float64 `json:"deltaDb"`
}

// levelMatchPreviewAnswer is LevelMatchPreview's payload: every item this chapter's linked track holds whose measured
// level differs from target by more than its tolerance, and the gain change that would bring it onto target. Nothing
// in REAPER changes: the host computes it from its own measurement and the volumes read_item_gain answers.
type levelMatchPreviewAnswer struct {
	Candidates []gainCandidateWire `json:"candidates"`
}

func levelMatchPreviewIn(ctx context.Context, svc hostServices, chapterID, metric string, targetValueDB, toleranceDB float64) (levelMatchPreviewAnswer, error) {
	target := levelnormalize.Target{Metric: levelnormalize.Metric(metric), ValueDB: targetValueDB, ToleranceDB: toleranceDB}
	candidates, _, state, refusal, err := levelMatchCandidatesIn(ctx, svc, chapterID, target)
	if err != nil {
		return levelMatchPreviewAnswer{}, err
	}
	if state != linksProjectReady || refusal != "" {
		return levelMatchPreviewAnswer{}, errors.New(refusal)
	}
	if len(candidates) == 0 {
		return levelMatchPreviewAnswer{}, errNoGainCandidates
	}
	wire := make([]gainCandidateWire, len(candidates))
	for i, c := range candidates {
		wire[i] = gainCandidateWire{ItemGUID: c.ItemGUID, DeltaDB: c.deltaDB}
	}
	return levelMatchPreviewAnswer{Candidates: wire}, nil
}

type gainChangeWire struct {
	ItemGUID     string  `json:"itemGuid"`
	BeforeVolume float64 `json:"beforeVolume"`
	AfterVolume  float64 `json:"afterVolume"`
}

type staleGainWire struct {
	FindingID string `json:"findingId"`
	ItemGUID  string `json:"itemGuid"`
	Reason    string `json:"reason"`
}

// levelMatchApplyAnswer is LevelMatchApply's payload: set_item_gain's own answer - every item REAPER actually
// changed, with its volume before and after, and which candidates were stale and so left untouched.
type levelMatchApplyAnswer struct {
	Changed []gainChangeWire `json:"changed"`
	Stale   []staleGainWire  `json:"stale"`
}

func levelMatchApplyIn(ctx context.Context, svc hostServices, chapterID, metric string, targetValueDB, toleranceDB float64) (levelMatchApplyAnswer, error) {
	target := levelnormalize.Target{Metric: levelnormalize.Metric(metric), ValueDB: targetValueDB, ToleranceDB: toleranceDB}
	candidates, skipped, state, refusal, err := levelMatchCandidatesIn(ctx, svc, chapterID, target)
	if err != nil {
		return levelMatchApplyAnswer{}, err
	}
	if state != linksProjectReady || refusal != "" {
		return levelMatchApplyAnswer{}, errors.New(refusal)
	}
	if len(candidates) == 0 {
		return levelMatchApplyAnswer{}, errNoGainCandidates
	}
	role := gainAdjusterFrom(svc)
	if role == nil {
		return levelMatchApplyAnswer{}, bridge.ErrUnavailable
	}
	sent := make([]bridge.GainCandidate, len(candidates))
	for i, c := range candidates {
		sent[i] = c.GainCandidate
	}
	result, err := role.Apply(ctx, sent)
	if err != nil {
		return levelMatchApplyAnswer{}, lateAnswerError(readAloudAdapterName(svc), err)
	}
	changed := make([]gainChangeWire, len(result.Changed))
	for i, c := range result.Changed {
		changed[i] = gainChangeWire{ItemGUID: c.ItemGUID, BeforeVolume: c.BeforeVolume, AfterVolume: c.AfterVolume}
	}
	// The items the read already found gone, or on another take, were not changed either.
	left := append(skipped, result.Stale...)
	stale := make([]staleGainWire, len(left))
	for i, s := range left {
		stale[i] = staleGainWire{FindingID: s.FindingID, ItemGUID: s.GUID, Reason: s.Reason}
	}
	return levelMatchApplyAnswer{Changed: changed, Stale: stale}, nil
}

// LevelMatchPreview measures every analyzable item on chapterID's linked track and proposes the gain change that
// would bring each one within toleranceDB of targetValueDB on metric ("integrated_lufs" or "rms_dbfs",
// levelnormalize.Metric's own values), counting the volumes REAPER has on each item now. It changes nothing.
func (h *Host) LevelMatchPreview(chapterID, metric string, targetValueDB, toleranceDB float64) (string, error) {
	return encodeBinding(levelMatchPreviewIn(context.Background(), h.services(), chapterID, metric, targetValueDB, toleranceDB))
}

// LevelMatchApply re-measures the same items LevelMatchPreview would (never the narrator's last-seen answer) and
// sends every item that still needs a change to REAPER's set_item_gain, in one undo block.
func (h *Host) LevelMatchApply(chapterID, metric string, targetValueDB, toleranceDB float64) (string, error) {
	return encodeBinding(levelMatchApplyIn(context.Background(), h.services(), chapterID, metric, targetValueDB, toleranceDB))
}

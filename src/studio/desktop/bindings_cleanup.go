package main

import (
	"context"
	"errors"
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

// errGainItemsGone is for a track none of whose saved items the DAW still has as they were. The page puts "The levels could not be read: " before
// it.
var errGainItemsGone = errors.New("save the project in REAPER first")

// levelMatchUnchecked is what a match could not judge: items gone from the DAW or on another take since the project was saved, and items turned
// all the way down, which are left as they are. Neither is an error, and neither may be read as "already level".
type levelMatchUnchecked struct {
	Unchecked int `json:"unchecked,omitempty"`
	Silent    int `json:"silent,omitempty"`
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
func levelMatchCandidatesIn(ctx context.Context, svc hostServices, chapterID string, target levelnormalize.Target) (candidates []levelMatchCandidate, skipped []bridge.StaleGainCandidate, silent int, state linksProjectState, refusal string, err error) {
	measured, state, refusal, err := levelMatchMeasuredIn(svc, chapterID, target.Metric)
	if err != nil || state != linksProjectReady || refusal != "" || len(measured) == 0 {
		return nil, nil, 0, state, refusal, err
	}
	role := gainAdjusterFrom(svc)
	if role == nil {
		return nil, nil, 0, state, "", bridge.ErrUnavailable
	}
	asked := make([]bridge.GainCandidate, len(measured))
	for i, m := range measured {
		asked[i] = bridge.GainCandidate{ItemGUID: m.itemGUID, TakeGUID: m.takeGUID, FindingID: "gain:" + m.itemGUID}
	}
	read, err := role.Read(ctx, asked)
	if err != nil {
		return nil, nil, 0, state, "", lateAnswerError(readAloudAdapterName(svc), err)
	}
	if len(read.Items) == 0 {
		return nil, nil, 0, state, "", errGainItemsGone
	}
	volumes := make(map[string]float64, len(read.Items))
	for _, item := range read.Items {
		volumes[strings.ToUpper(item.ItemGUID)] = item.ItemVolume * item.TakeVolume
	}
	for i, m := range measured {
		volume, found := volumes[strings.ToUpper(m.itemGUID)]
		if !found {
			// Gone or on another take: the read reported it.
			continue
		}
		if volume <= 0 {
			silent++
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
	return candidates, read.Stale, silent, state, "", nil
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
	levelMatchUnchecked
}

func levelMatchPreviewIn(ctx context.Context, svc hostServices, chapterID, metric string, targetValueDB, toleranceDB float64) (levelMatchPreviewAnswer, error) {
	target := levelnormalize.Target{Metric: levelnormalize.Metric(metric), ValueDB: targetValueDB, ToleranceDB: toleranceDB}
	candidates, skipped, silent, state, refusal, err := levelMatchCandidatesIn(ctx, svc, chapterID, target)
	if err != nil {
		return levelMatchPreviewAnswer{}, err
	}
	if state != linksProjectReady || refusal != "" {
		return levelMatchPreviewAnswer{}, errors.New(refusal)
	}
	wire := make([]gainCandidateWire, len(candidates))
	for i, c := range candidates {
		wire[i] = gainCandidateWire{ItemGUID: c.ItemGUID, DeltaDB: c.deltaDB}
	}
	return levelMatchPreviewAnswer{Candidates: wire, levelMatchUnchecked: levelMatchUnchecked{Unchecked: len(skipped), Silent: silent}}, nil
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
	levelMatchUnchecked
}

func levelMatchApplyIn(ctx context.Context, svc hostServices, chapterID, metric string, targetValueDB, toleranceDB float64) (levelMatchApplyAnswer, error) {
	target := levelnormalize.Target{Metric: levelnormalize.Metric(metric), ValueDB: targetValueDB, ToleranceDB: toleranceDB}
	candidates, skipped, silent, state, refusal, err := levelMatchCandidatesIn(ctx, svc, chapterID, target)
	if err != nil {
		return levelMatchApplyAnswer{}, err
	}
	if state != linksProjectReady || refusal != "" {
		return levelMatchApplyAnswer{}, errors.New(refusal)
	}
	var result bridge.ApplyGainResult
	if len(candidates) > 0 {
		role := gainAdjusterFrom(svc)
		if role == nil {
			return levelMatchApplyAnswer{}, bridge.ErrUnavailable
		}
		sent := make([]bridge.GainCandidate, len(candidates))
		for i, c := range candidates {
			sent[i] = c.GainCandidate
		}
		if result, err = role.Apply(ctx, sent); err != nil {
			return levelMatchApplyAnswer{}, lateAnswerError(readAloudAdapterName(svc), err)
		}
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
	return levelMatchApplyAnswer{Changed: changed, Stale: stale, levelMatchUnchecked: levelMatchUnchecked{Silent: silent}}, nil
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

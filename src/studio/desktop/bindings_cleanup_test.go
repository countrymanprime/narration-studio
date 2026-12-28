package main

import (
	"context"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/dawport"
	"desktop/internal/dawport/dawporttest"
	"desktop/internal/evidence"
	"desktop/internal/levelnormalize"
	"desktop/internal/measure"
)

// fakeResolver builds a resolver over a dawporttest.Fake declaring every capability at level, with a live, reachable
// runtime - the same shape TestRegionCreatorFromComesFromTheResolver (chapterregions_test.go) already uses for the
// Regions role.
func fakeResolver(level dawport.Level) (*dawport.Resolver, *dawporttest.Fake) {
	fake := dawporttest.NewFake(dawport.KindREAPER, dawporttest.Levels(level))
	resolver := dawport.NewResolver(dawport.ResolverConfig{
		Adapter: fake,
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})
	return resolver, fake
}

func TestGainAdjusterFromComesFromTheResolver(t *testing.T) {
	resolver, fake := fakeResolver(dawport.Supported)
	role := gainAdjusterFrom(hostServices{dawPortResolver: resolver})
	if role == nil {
		t.Fatal("no role from a resolver with a live adapter")
	}
	if _, err := role.Apply(context.Background(), []bridge.GainCandidate{{ItemGUID: "i", FindingID: "f", GainDB: 1}}); err != nil {
		t.Fatalf("Apply: %v", err)
	}
	if calls := fake.Calls(); len(calls) != 1 || calls[0] != "item_gain.Apply" {
		t.Fatalf("the role did not come from the resolver: calls = %v", calls)
	}
}

func TestGainAdjusterFromIsNilWithoutAResolver(t *testing.T) {
	if role := gainAdjusterFrom(hostServices{}); role != nil {
		t.Fatalf("role = %v, want nil with no resolver", role)
	}
}

func TestLinkedTrackGUID(t *testing.T) {
	links := chapterTrackLinks{Chapters: []chapterTrackLink{
		{ChapterID: "none"},
		{ChapterID: "one", Links: []evidence.TrackMapping{{TrackGUID: "T1"}}},
		{ChapterID: "many", Links: []evidence.TrackMapping{{TrackGUID: "T1"}, {TrackGUID: "T2"}}},
	}}
	tests := []struct {
		chapterID, wantGUID, wantRefusal string
	}{
		{"none", "", "No track is linked to this chapter."},
		{"one", "T1", ""},
		{"many", "", "Several tracks are linked to this chapter; link one."},
		{"missing", "", "This chapter is not in the manuscript."},
	}
	for _, tt := range tests {
		guid, refusal := linkedTrackGUID(links, tt.chapterID)
		if guid != tt.wantGUID || refusal != tt.wantRefusal {
			t.Errorf("linkedTrackGUID(%q) = (%q, %q), want (%q, %q)", tt.chapterID, guid, refusal, tt.wantGUID, tt.wantRefusal)
		}
	}
}

func TestMetricValueOf(t *testing.T) {
	lufs, rms := -20.0, -18.0
	report := measure.Report{IntegratedLUFS: &lufs, RMSdBFS: &rms}
	if got := metricValueOf(report, levelnormalize.MetricIntegratedLUFS); got != &lufs {
		t.Fatalf("integrated_lufs metric = %v, want the report's IntegratedLUFS pointer", got)
	}
	if got := metricValueOf(report, levelnormalize.MetricRMS); got != &rms {
		t.Fatalf("rms_dbfs metric = %v, want the report's RMSdBFS pointer", got)
	}
}

func TestLevelMatchCandidatesInMeasuresTheLinkedTrack(t *testing.T) {
	host := editingHost(t, false)
	// editingProject's fixture is half a second of a quiet tone peaking at -18 dBFS (bindings_editing_test.go);
	// its RMS sits well below -6 dBFS, so a target of -6 dBFS proposes a real gain change.
	target := levelnormalize.Target{Metric: levelnormalize.MetricRMS, ValueDB: -6, ToleranceDB: 1}
	svc, _ := gainServices(host)
	candidates, _, _, state, refusal, err := levelMatchCandidatesIn(context.Background(), svc, "c-0001", target)
	if err != nil {
		t.Fatal(err)
	}
	if state != linksProjectReady || refusal != "" {
		t.Fatalf("state = %v, refusal = %q, want ready with no refusal", state, refusal)
	}
	if len(candidates) != 1 {
		t.Fatalf("candidates = %#v, want exactly one (the linked track's one item)", candidates)
	}
	if candidates[0].ItemGUID != "{ITEM-1}" || candidates[0].GainDB <= 0 {
		t.Fatalf("candidate = %#v, want {ITEM-1} needing a positive gain change", candidates[0])
	}
	if candidates[0].FindingID == "" {
		t.Fatalf("candidate = %#v, want a non-empty synthesized finding id", candidates[0])
	}
}

func TestLevelMatchCandidatesInNoChangeWithinTolerance(t *testing.T) {
	host := editingHost(t, false)
	svc, _ := gainServices(host)
	candidates, _, _, _, _, err := levelMatchCandidatesIn(context.Background(), svc, "c-0001", levelnormalize.Target{Metric: levelnormalize.MetricRMS, ValueDB: -200, ToleranceDB: 1000})
	if err != nil {
		t.Fatal(err)
	}
	if len(candidates) != 0 {
		t.Fatalf("candidates = %#v, want none within a huge tolerance", candidates)
	}
}

func TestLevelMatchPreviewErrorsUnavailableWithNoResolver(t *testing.T) {
	host := editingHost(t, false)
	svc := host.services()
	svc.dawPortResolver = nil
	if _, err := levelMatchApplyIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1); !errors.Is(err, bridge.ErrUnavailable) {
		t.Fatalf("error = %v, want bridge.ErrUnavailable", err)
	}
}

func TestLevelMatchPreviewAndApplyGoThroughTheResolvedRole(t *testing.T) {
	host := editingHost(t, false)
	resolver, fake := fakeResolver(dawport.Supported)
	svc := host.services()
	svc.dawPortResolver = resolver

	preview, err := levelMatchPreviewIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.Candidates) != 1 || preview.Candidates[0].ItemGUID != "{ITEM-1}" {
		t.Fatalf("preview.Candidates = %#v, want the linked track's one item", preview.Candidates)
	}
	if _, err := levelMatchApplyIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1); err != nil {
		t.Fatal(err)
	}
	if calls := fake.Calls(); !slices.Equal(calls, []string{"item_gain.Read", "item_gain.Read", "item_gain.Apply"}) {
		t.Fatalf("calls = %v, want Preview to only read, and Apply to read and set, through the resolved role", calls)
	}
}

// itemGainAdapter is the fake REAPER adapter with its item-gain role replaced.
type itemGainAdapter struct {
	*dawporttest.Fake
	role dawport.GainAdjuster
}

func (a itemGainAdapter) Role(c dawport.Capability) any {
	if c == dawport.CapItemGain {
		return a.role
	}
	return a.Fake.Role(c)
}

// gainServicesWith is host's services with role as the DAW's item gain.
func gainServicesWith(host *Host, role dawport.GainAdjuster) hostServices {
	resolver := dawport.NewResolver(dawport.ResolverConfig{
		Adapter: itemGainAdapter{Fake: dawporttest.NewFake(dawport.KindREAPER, dawporttest.Levels(dawport.Supported)), role: role},
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})
	svc := host.services()
	svc.dawPortResolver = resolver
	return svc
}

// gainServices is host's services with a DAW whose items all stand at unity.
func gainServices(host *Host) (hostServices, *reaperItems) {
	items := &reaperItems{item: 1, take: 1}
	return gainServicesWith(host, items), items
}

// reaperItems stands in for the items of an open project: Read answers their volumes now, and Apply sets each item's volume as
// narration_level_normalize.lua does.
type reaperItems struct {
	item, take float64
	sent       []bridge.GainCandidate
}

func (r *reaperItems) Read(_ context.Context, candidates []bridge.GainCandidate) (bridge.ReadGainResult, error) {
	var result bridge.ReadGainResult
	for _, c := range candidates {
		result.Items = append(result.Items, bridge.ItemVolume{ItemGUID: c.ItemGUID, ItemVolume: r.item, TakeVolume: r.take})
	}
	return result, nil
}

func (r *reaperItems) Apply(_ context.Context, candidates []bridge.GainCandidate) (bridge.ApplyGainResult, error) {
	for _, c := range candidates {
		r.sent = append(r.sent, c)
		r.item = math.Pow(10, c.GainDB/20) / r.take
	}
	return bridge.ApplyGainResult{}, nil
}

// #4988: a second match with the same target changes nothing, a hand-set item volume is replaced, and the take's volume counts.
func TestLevelMatchTwiceChangesNothingTheSecondTime(t *testing.T) {
	for _, start := range []reaperItems{{item: 1, take: 1}, {item: 3, take: 1}, {item: 1, take: 2}} {
		host := editingHost(t, false)
		// The saved take has a GUID, as REAPER writes one.
		rpp := filepath.Join(host.config.projectFolder, "book.rpp")
		saved, err := os.ReadFile(rpp)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(rpp, []byte(strings.Replace(string(saved), "IGUID {ITEM-1}", "IGUID {ITEM-1}\n      GUID {TAKE-1}", 1)), 0o600); err != nil {
			t.Fatal(err)
		}
		items := start
		svc := gainServicesWith(host, &items)
		apply := func() error {
			_, err := levelMatchApplyIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1)
			return err
		}
		if err := apply(); err != nil {
			t.Fatalf("%+v: first apply: %v", start, err)
		}
		volume := items.item
		if err := apply(); err != nil {
			t.Fatalf("%+v: second apply: %v", start, err)
		}
		if preview, err := levelMatchPreviewIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1); err != nil || len(preview.Candidates) != 0 {
			t.Fatalf("%+v: preview after the match = %+v, %v, want an already matched item to read as no change", start, preview, err)
		}
		// The take measured is named, so REAPER can refuse the item when another is active.
		if items.sent[0].TakeGUID != "{TAKE-1}" {
			t.Fatalf("%+v: sent %+v without the measured take", start, items.sent[0])
		}
		if items.item != volume || len(items.sent) != 1 {
			t.Fatalf("%+v: volume %v then %v, sent %d times", start, volume, items.item, len(items.sent))
		}
	}
}

func TestLevelMatchSaysSoWhenTheItemsAreGone(t *testing.T) {
	host := editingHost(t, false)
	svc := gainServicesWith(host, &goneItems{})
	if _, err := levelMatchPreviewIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1); !errors.Is(err, errGainItemsGone) {
		t.Fatalf("error = %v, want the items said to have changed, not a claim that none needs a change", err)
	}
}

// #4988: an item turned all the way down is left as it is and said, not read as level and not an error.
func TestLevelMatchCountsAnItemTurnedAllTheWayDown(t *testing.T) {
	host := editingHost(t, false)
	silent := reaperItems{item: 0, take: 1}
	svc := gainServicesWith(host, &silent)
	preview, err := levelMatchPreviewIn(context.Background(), svc, "c-0001", string(levelnormalize.MetricRMS), -6, 1)
	if err != nil || len(preview.Candidates) != 0 || preview.Silent != 1 || preview.Unchecked != 0 {
		t.Fatalf("preview = %+v, %v, want one silent item and nothing to change", preview, err)
	}
}

type goneItems struct{ reaperItems }

func (*goneItems) Read(_ context.Context, candidates []bridge.GainCandidate) (bridge.ReadGainResult, error) {
	var result bridge.ReadGainResult
	for _, c := range candidates {
		result.Stale = append(result.Stale, bridge.StaleGainCandidate{FindingID: c.FindingID, GUID: c.ItemGUID, Reason: "item"})
	}
	return result, nil
}

// The wire contracts (`.claude/rules/wire-contracts.md`): one golden per answer shape, pinning the exact payload
// LevelMatchPreview and LevelMatchApply send, read by src/studio/ui/src/api/wireContracts.test.ts against their Zod schemas.

func TestLevelMatchPreviewContract(t *testing.T) {
	contractfile.Check(t, "level-match-preview", levelMatchPreviewAnswer{
		Candidates:          []gainCandidateWire{{ItemGUID: "{ITEM-1}", DeltaDB: 3.5}},
		levelMatchUnchecked: levelMatchUnchecked{Unchecked: 1, Silent: 1},
	})
}

func TestLevelMatchApplyContract(t *testing.T) {
	contractfile.Check(t, "level-match-apply", levelMatchApplyAnswer{
		Changed:             []gainChangeWire{{ItemGUID: "{ITEM-1}", BeforeVolume: 1, AfterVolume: 1.5}},
		Stale:               []staleGainWire{{FindingID: "gain:{ITEM-2}", ItemGUID: "{ITEM-2}", Reason: "item"}},
		levelMatchUnchecked: levelMatchUnchecked{Silent: 1},
	})
}

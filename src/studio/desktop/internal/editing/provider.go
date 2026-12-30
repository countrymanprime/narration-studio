// This file registers this package's signals into SR's engine
// (the Provider contract in src/studio/desktop/internal/stages/provider.go),
// following src/studio/desktop/internal/coverage/provider.go's own shape exactly:
// the engine and store are untouched. It reads stored evidence only: the
// confirmed mapping, each item's own ledger staleness, and the chapter's
// already-persisted silence_cleanup findings - never a decode, never a fresh
// composition. When every item is current, the findings a scan
// persisted at that same run are already the correct current-fingerprint
// candidates, so there is nothing left for this file to recompute.
package editing

import (
	"context"
	"errors"
	"time"

	"desktop/internal/evidence"
	"desktop/internal/findings"
	"desktop/internal/stages"
	"desktop/internal/tracks"
)

// SignalProvider is the editing stage's stages.Provider.
type SignalProvider struct {
	service *Service
}

// NewSignalProvider builds the provider over one project's editing service.
func NewSignalProvider(service *Service) *SignalProvider { return &SignalProvider{service: service} }

// Stage is the stage the editing signals judge finished.
func (p *SignalProvider) Stage() stages.Stage { return stages.StageEditing }

// SignalIDs declares the three signals this provider reports.
func (p *SignalProvider) SignalIDs() []string {
	return []string{EmptySpaceSignalID, ClickSignalID, BreathSignalID}
}

// Signals answers all three editing signals for one chapter against the
// shared, already-parsed saved project (view.Project, built once per
// evaluation by the service a later phase adds - stages.EvidenceView's own
// doc comment).
func (p *SignalProvider) Signals(ctx context.Context, chapter stages.ChapterContext, view stages.EvidenceView) ([]stages.Signal, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if p.service == nil {
		return nil, errors.New("no project is open")
	}
	now := time.Now().UTC()
	if view.ProjectErr != nil {
		return p.projectUnreadableSignals(view.ProjectErr, now), nil
	}

	choice, err := p.service.sourceChoice(chapter.DocumentID, chapter.ChapterID)
	if err != nil {
		return nil, err
	}
	if choice == SourceRender {
		return p.service.renderSignals(chapter, view, now)
	}

	// The three analyzers ask about the same items, and a chapter's items are often cuts of one recording: each file is read once.
	if view.Identify == nil {
		view.Identify = evidence.OncePerPass(p.service.config.Project, p.service.identify)
	}
	coverage, _, basisRecordIDs, err := p.service.gatherCoverage(chapter, view, AnalyzerSilence, AnalyzerVersion)
	if err != nil {
		return nil, err
	}
	clickCoverage, _, clickRecordIDs, err := p.service.gatherCoverage(chapter, view, AnalyzerClick, ClickAnalyzerVersion)
	if err != nil {
		return nil, err
	}
	breathCoverage, _, breathRecordIDs, err := p.service.gatherCoverage(chapter, view, AnalyzerBreath, BreathAnalyzerVersion)
	if err != nil {
		return nil, err
	}
	basis := func(ids []string) stages.Basis {
		return stages.Basis{LedgerRecordIDs: ids, ProjectFileModTime: view.ProjectFile.ModTime}
	}

	running := p.service.Busy() && p.service.State().ChapterID == chapter.ChapterID
	candidates, err := p.service.gatherCandidates(chapter.ChapterID, view)
	if err != nil {
		return nil, err
	}

	emptySpace := EmptySpaceSignal(EmptySpaceInput{
		Coverage: coverage, Policy: p.service.policy(), Candidates: candidates["silence"], Running: running,
		Basis: basis(basisRecordIDs), ComputedAt: now,
	})
	validations := DetectorValidations()
	click := ClassSignal(ClassSignalInput{
		ID: ClickSignalID, AnalyzerID: AnalyzerClick, AnalyzerVersion: ClickAnalyzerVersion, Validations: validations,
		Coverage: clickCoverage, Candidates: candidates["click"], Running: running, Basis: basis(clickRecordIDs), ComputedAt: now,
	})
	breath := ClassSignal(ClassSignalInput{
		ID: BreathSignalID, AnalyzerID: AnalyzerBreath, AnalyzerVersion: BreathAnalyzerVersion, Validations: validations,
		Coverage: breathCoverage, Candidates: candidates["breath"], Running: running, Basis: basis(breathRecordIDs), ComputedAt: now,
	})
	return []stages.Signal{emptySpace, click, breath}, nil
}

func (p *SignalProvider) projectUnreadableSignals(err error, now time.Time) []stages.Signal {
	basis := stages.Basis{LedgerRecordIDs: []string{}}
	emptySpace := unknownEditingSignal(
		stages.Signal{ID: EmptySpaceSignalID, Stage: stages.StageEditing, Evidence: []stages.Evidence{processedAudioCaveat(), itemsSourceEvidence()}, Basis: basis, ComputedAt: now},
		stages.CauseProjectUnreadable, "The saved REAPER project file could not be read: "+err.Error()+".",
	)
	return []stages.Signal{
		emptySpace,
		ClassSignal(ClassSignalInput{ID: ClickSignalID, AnalyzerID: AnalyzerClick, AnalyzerVersion: ClickAnalyzerVersion, Validations: DetectorValidations(), Basis: basis, ComputedAt: now}),
		ClassSignal(ClassSignalInput{ID: BreathSignalID, AnalyzerID: AnalyzerBreath, AnalyzerVersion: BreathAnalyzerVersion, Validations: DetectorValidations(), Basis: basis, ComputedAt: now}),
	}
}

// ledgerOf is the ledger a stage evaluation reads: the view's one listing of it, shared by every chapter and item of the
// evaluation (issue 3801), else the store, which lists its folder for every question.
func (s *Service) ledgerOf(view stages.EvidenceView) evidence.LedgerReader {
	if view.Ledger != nil {
		return view.Ledger
	}
	return s.ledger
}

// gatherCoverage is the provider's own read of stored evidence: the
// chapter's confirmed track, every item's own staleness against
// analyzerID's record at analyzerVersion
// (CurrentItemRecord, item-scoped per ledger.go's own header comment), and
// the typed reasons of every item Resolve refused. It never decodes audio.
func (s *Service) gatherCoverage(chapter stages.ChapterContext, view stages.EvidenceView, analyzerID, analyzerVersion string) (ChapterCoverage, string, []string, error) {
	trackGUID, err := s.confirmedTrackGUID(chapter.DocumentID, chapter.ChapterID)
	if err != nil {
		reason, _ := ReasonOf(err)
		coverage := ChapterCoverage{}
		switch reason {
		case ReasonUnmapped:
			coverage.Mapping, coverage.Unconfirmed = MappingUnmapped, s.suggested(chapter, view)
		case ReasonMultipleTracks:
			coverage.Mapping = MappingMultiple
		default:
			return ChapterCoverage{}, "", nil, err
		}
		return coverage, "", nil, nil
	}
	track, found := findTrackByGUID(view.Project, trackGUID)
	if !found {
		return ChapterCoverage{Mapping: MappingTrackMissing}, trackGUID, nil, nil
	}

	coverage := ChapterCoverage{Mapping: MappingOK}
	paramHash := scanParamHash(s.scanOptions())
	var recordIDs []string
	scopeKeys := newScopeKeys()
	for _, res := range ResolveTrack(track) {
		scopeKey := scopeKeys.key(res.Item.GUID) // for every item, skipped or not, so a twin keeps its name
		if !res.Analyzable() {
			if !res.Excluded {
				coverage.UnsupportedReasons = append(coverage.UnsupportedReasons, res.Reason)
			}
			continue
		}
		coverage.HasAnalyzableItems = true
		identity, err := view.Identify(res.Source.File)
		if err != nil {
			coverage.UnsupportedReasons = append(coverage.UnsupportedReasons, ReasonMissingFile)
			continue
		}
		key := evidence.ComputeAnalysisKey(identity, evidence.PlayedRange{Start: res.Source.PlayedRange.Start, End: res.Source.PlayedRange.End}, 1)
		scopeIn := ItemScopeInput{DocumentID: chapter.DocumentID, ChapterID: chapter.ChapterID, TrackGUID: track.GUID, Item: res.Item, Key: key, ScopeKey: scopeKey}
		staleness, err := CurrentItemRecord(s.ledgerOf(view), analyzerID, analyzerVersion, paramHash, scopeIn)
		if err != nil {
			return ChapterCoverage{}, trackGUID, nil, err
		}
		coverage.Items = append(coverage.Items, ItemCoverage{GUID: res.Item.GUID, State: staleness.State, Reasons: staleness.Reasons})
		if staleness.Record != nil {
			recordIDs = append(recordIDs, staleness.Record.ID)
		}
	}
	return coverage, trackGUID, recordIDs, nil
}

// gatherCandidates reads the chapter's already-persisted silence_cleanup
// findings (the scan's own output) and turns them into open/closed statuses
// per class (dismissed is the only status that is not open), keyed by
// evidence.class: silence, click or breath.
func (s *Service) gatherCandidates(chapterID string, view stages.EvidenceView) (map[string][]CandidateStatus, error) {
	byClass := map[string][]CandidateStatus{}
	if s.findings == nil {
		return byClass, nil
	}
	found, err := s.findingsIn(view)(findings.Query{Analyzer: analyzerName, ChapterID: chapterID})
	if err != nil {
		return nil, err
	}
	for _, finding := range found {
		class, _ := finding.Evidence["class"].(string)
		// A source key naming the render path (the render path's own findings,
		// composeAndPersistRender in render_service.go) is read separately by
		// gatherRenderCandidates below; an absent key (a finding from before the
		// render path) or "items" is this, the item path's own candidate.
		if src, _ := finding.Evidence["source"].(string); src != "" && src != "items" {
			continue
		}
		byClass[class] = append(byClass[class], CandidateStatus{Open: finding.Review.Status != findings.StatusDismissed, Evidence: findingEvidence(finding)})
	}
	return byClass, nil
}

// findingsIn is the evaluation's one reading of the findings, or the store itself outside an evaluation.
func (s *Service) findingsIn(view stages.EvidenceView) func(findings.Query) ([]findings.Finding, error) {
	if view.Findings != nil {
		return view.Findings
	}
	return s.findings.List
}

// FindingsSnapshot is the store's one reading for a whole evaluation (stages.EvidenceView.Findings), nil without a store.
func (s *Service) FindingsSnapshot() func(findings.Query) ([]findings.Finding, error) {
	if s == nil || s.findings == nil {
		return nil
	}
	return s.findings.SnapshotWhenAsked()
}

// gatherRenderCandidates is gatherCandidates' render-path counterpart:
// the same already-persisted findings, filtered to the render-sourced ones a
// render scan wrote (composeAndPersistRender, render_service.go), keyed by
// class the same way gatherCandidates itself is.
func (s *Service) gatherRenderCandidates(chapterID string, view stages.EvidenceView) (map[string][]CandidateStatus, error) {
	byClass := map[string][]CandidateStatus{}
	if s.findings == nil {
		return byClass, nil
	}
	found, err := s.findingsIn(view)(findings.Query{Analyzer: analyzerName, ChapterID: chapterID})
	if err != nil {
		return nil, err
	}
	for _, finding := range found {
		src, _ := finding.Evidence["source"].(string)
		if src != "render" {
			continue
		}
		class, _ := finding.Evidence["class"].(string)
		byClass[class] = append(byClass[class], CandidateStatus{Open: finding.Review.Status != findings.StatusDismissed, Evidence: findingEvidence(finding)})
	}
	return byClass, nil
}

// findingEvidence turns one finding into a stages.Evidence entry.
func findingEvidence(finding findings.Finding) stages.Evidence {
	entry := stages.Evidence{Kind: "candidate", Label: "Candidate", File: finding.Source.File}
	if finding.TimeRange != nil {
		entry.Range = &stages.TimeRange{Start: finding.TimeRange.Start, End: finding.TimeRange.End}
		entry.Value = finding.ConfidenceReason
	}
	return entry
}

// findTrackByGUID returns project's track with the given GUID.
func findTrackByGUID(project tracks.Project, trackGUID string) (tracks.Track, bool) {
	for _, track := range project.Tracks {
		if track.GUID == trackGUID {
			return track, true
		}
	}
	return tracks.Track{}, false
}

// suggested reports whether a track of the saved project that is not linked
// to any chapter has the chapter's title as its name (an unconfirmed fuzzy
// match is never used, but it is still worth naming to the narrator as a
// different action than "link this chapter") - the same check
// coverage.SignalProvider.suggested makes for its own stage.
func (s *Service) suggested(chapter stages.ChapterContext, view stages.EvidenceView) bool {
	var mapping evidence.MappingReader = s.mapping
	if view.Mapping != nil {
		mapping = view.Mapping
	}
	links, err := mapping.List(chapter.DocumentID)
	if err != nil {
		return false
	}
	linked := map[string]bool{}
	for _, link := range links {
		linked[link.TrackGUID] = true
	}
	var candidates []evidence.TrackCandidate
	for _, track := range view.Project.Tracks {
		if !linked[track.GUID] {
			candidates = append(candidates, evidence.TrackCandidate{TrackGUID: track.GUID, Name: track.Name})
		}
	}
	suggestions := evidence.MatchSuggester.Suggest(candidates, []evidence.ChapterCandidate{{ID: chapter.ChapterID, Title: chapter.Title}})
	return len(suggestions) > 0
}

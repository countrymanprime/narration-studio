package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"desktop/internal/analysistools"
	"desktop/internal/brand"
	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
	"desktop/internal/extractionport"
	"desktop/internal/guide"
	"desktop/internal/port"
	"desktop/internal/process"
)

// scanSource is a test source: it is available unless unavailable gives a reason, and extract is what it offers.
type scanSource struct {
	name, icon  string
	runs        bool
	unavailable string
	extract     func(context.Context, extractionport.Input) ([]extractionport.Raw, error)
}

func (s scanSource) Name() string     { return s.name }
func (s scanSource) Icon() string     { return s.icon }
func (s scanSource) Runs() bool       { return s.runs }
func (s scanSource) Assets() []string { return nil }
func (s scanSource) Scored() bool     { return true }

func (s scanSource) Available() extractionport.Availability {
	if s.unavailable != "" {
		return extractionport.Availability{Reason: s.unavailable}
	}
	return extractionport.Availability{OK: true}
}

func (s scanSource) Extractor() (extractionport.Extractor, error) {
	if a := s.Available(); !a.OK {
		return nil, &port.NotSupportedError{Capability: s.name, Support: port.Support{Level: port.NotYetAvailable, Message: a.Reason}}
	}
	return s, nil
}

func (s scanSource) Extract(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
	if s.extract == nil {
		return nil, nil
	}
	return s.extract(ctx, in)
}

// offers returns an extract that records its source's name in ran and offers raws.
func offers(ran *scanLog, name string, raws ...extractionport.Raw) func(context.Context, extractionport.Input) ([]extractionport.Raw, error) {
	return func(context.Context, extractionport.Input) ([]extractionport.Raw, error) {
		ran.add(name)
		return raws, nil
	}
}

type scanLog struct {
	mu sync.Mutex
	// +checklocks:mu
	names []string
}

func (l *scanLog) add(name string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.names = append(l.names, name)
}

func (l *scanLog) all() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.names)
}

func scanRegistry(sources ...scanSource) *port.Registry[extractionport.Source] {
	labels := map[string]string{extractionport.Rules: "Rules", extractionport.Imported: "Imported file", extractionport.LocalModel: "Local model",
		extractionport.Gliner: "GLiNER", extractionport.BookNLP: "BookNLP"}
	registry := &port.Registry[extractionport.Source]{Kind: "extraction source"}
	for _, s := range sources {
		registry.Register(port.Entry[extractionport.Source]{Name: s.name, Descriptor: port.Descriptor{Label: labels[s.name],
			Modes: []string{extractionport.ModeExtract}}, New: func() extractionport.Source { return s }})
	}
	return registry
}

func scanRaw(p extraction.Payload, confidence float64, paragraphID, quote string) extractionport.Raw {
	raw := extractionport.Raw{Payload: p, Confidence: &confidence}
	if quote != "" {
		raw.Quotes = []extractionport.Quote{{ParagraphID: paragraphID, Text: quote}}
	}
	return raw
}

// The rules' offers: a new entry the rule accepts, a property of the locked Duchess the rule accepts but the apply step
// cannot write, and a name it is not sure of.
var (
	rulesDodo    = scanRaw(extraction.Payload{Kind: extraction.KindEntry, Name: "The Dodo", Type: "Character"}, 0.9, "", "")
	rulesDuchess = scanRaw(extraction.Payload{Kind: extraction.KindProperty, Entry: "The Duchess", Key: "Manner", Value: "Stern"}, 0.95,
		"p-000002", "spoke sternly")
	rulesRabbit  = scanRaw(extraction.Payload{Kind: extraction.KindAlias, Entry: "White Rabbit", Alias: "Rabbit"}, 0.5, "", "")
	glinerHatter = scanRaw(extraction.Payload{Kind: extraction.KindEntry, Name: "The Hatter", Type: "Character"}, 0.6, "", "")
)

// scanHost is a host over a fresh project with no suggestions, whose Story Bible has Alice, the White Rabbit and the
// locked Duchess, the manuscript extractionParagraphs and the sources given.
func scanHost(t *testing.T, sources ...scanSource) (*Host, *apply.FakeBible, chan jobEnded) {
	t.Helper()
	bible := &apply.FakeBible{Entities: []apply.Entry{
		{ID: "alice", Name: "Alice", Category: "Character"},
		{ID: "white-rabbit", Name: "White Rabbit", Category: "Character"},
		{ID: "duchess", Name: "The Duchess", Category: "Character", Locked: true},
	}}
	host := &Host{extractionBible: bible, extractionSources: scanRegistry(sources...)}
	host.config.projectFolder = t.TempDir()
	host.extractionParagraphs = func() ([]extraction.Paragraph, error) { return slices.Clone(extractionParagraphs), nil }
	return host, bible, collectJobEnds(host)
}

func decodeScanJob(t *testing.T) func(string, error) ExtractionScanJob {
	return func(payload string, err error) ExtractionScanJob {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		var job ExtractionScanJob
		if err := json.Unmarshal([]byte(payload), &job); err != nil {
			t.Fatalf("%v: %s", err, payload)
		}
		return job
	}
}

// waitScan polls the state until the job leaves running.
func waitScan(t *testing.T, host *Host) ExtractionScanJob {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if job := decodeScanJob(t)(host.ExtractionScanState()); job.Phase != "running" {
			return job
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("the scan did not end")
	return ExtractionScanJob{}
}

func storedSuggestions(t *testing.T, host *Host) []store.Suggestion {
	t.Helper()
	list, err := host.extractionStore().List()
	if err != nil {
		t.Fatal(err)
	}
	return list
}

func storedAbout(t *testing.T, host *Host, ref string) store.Suggestion {
	t.Helper()
	for _, s := range storedSuggestions(t, host) {
		if s.Payload.Name == ref || s.Payload.Entry == ref && s.Kind == extraction.KindProperty || s.Payload.Alias == ref {
			return s
		}
	}
	t.Fatalf("no suggestion about %q", ref)
	return store.Suggestion{}
}

func TestExtractionScanRunsTheInstalledSourcesInOrder(t *testing.T) {
	ran := &scanLog{}
	host, _, events := scanHost(t,
		scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules", rulesRabbit)},
		scanSource{name: extractionport.Imported},
		scanSource{name: extractionport.LocalModel, runs: true, unavailable: "No local model is installed."},
		scanSource{name: extractionport.Gliner, runs: true, extract: offers(ran, "gliner", glinerHatter)},
		scanSource{name: extractionport.BookNLP, runs: true, extract: offers(ran, "booknlp")},
	)

	for _, refused := range [][]string{{"nope"}, {extractionport.Imported}, {strings.Repeat("x", 100)}, slices.Repeat([]string{"rules"}, 17)} {
		if _, err := host.ExtractionScan(refused); err == nil {
			t.Fatalf("scan %v was not refused", refused)
		}
	}
	if job := decodeScanJob(t)(host.ExtractionScanState()); job.Phase != "idle" {
		t.Fatalf("a refused scan started a job: %+v", job)
	}

	job := decodeScanJob(t)(host.ExtractionScan([]string{extractionport.BookNLP, extractionport.Gliner, extractionport.LocalModel}))
	if want := []string{"rules", "local-model", "gliner", "booknlp"}; !slices.Equal(job.Sources, want) || job.Kind != "extraction_scan" {
		t.Fatalf("job = %+v, want sources %v", job, want)
	}
	nextJobEnd(t, events)
	job = waitScan(t, host)
	// The rules run first; the sidecar sources start together, so which of them starts first is not promised (what is ingested,
	// and in which order, is: TestExtractionScanIngestsInTheRegistrysOrderWhicheverSourceFinishesFirst).
	if got := ran.all(); got[0] != "rules" || !slices.Equal(slices.Sorted(slices.Values(got[1:])), []string{"booknlp", "gliner"}) {
		t.Fatalf("ran %v, want the rules, then GLiNER and BookNLP in either order", got)
	}
	if !slices.Contains(job.Logs, "Skipped Local model: No local model is installed.") {
		t.Fatalf("the unavailable source's reason is not in the logs: %q", job.Logs)
	}
	if job.Phase != "success" || job.Added != 2 {
		t.Fatalf("job = %+v", job)
	}
	for _, s := range storedSuggestions(t, host) {
		if want := map[string]store.Source{"Rabbit": store.SourceRules, "The Hatter": store.SourceGLiNER}[s.Payload.Alias+s.Payload.Name]; s.Source != want {
			t.Fatalf("%+v came from %q", s.Payload, s.Source)
		}
	}

	ran = &scanLog{}
	host, _, events = scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules")},
		scanSource{name: extractionport.Gliner, runs: true, extract: offers(ran, "gliner")})
	if job := decodeScanJob(t)(host.ExtractionScan(nil)); !slices.Equal(job.Sources, []string{"rules"}) {
		t.Fatalf("a scan with no sources asked for runs %v, want the rules", job.Sources)
	}
	nextJobEnd(t, events)
	if !slices.Equal(ran.all(), []string{"rules"}) {
		t.Fatalf("ran %v", ran.all())
	}
}

// gate blocks an extract until it is opened or its context is cancelled, and says when it has started.
type gate struct {
	started, open chan struct{}
	cancelled     chan struct{}
}

func newGate() *gate {
	return &gate{started: make(chan struct{}), open: make(chan struct{}), cancelled: make(chan struct{})}
}

func (g *gate) extract(raws ...extractionport.Raw) func(context.Context, extractionport.Input) ([]extractionport.Raw, error) {
	return func(ctx context.Context, _ extractionport.Input) ([]extractionport.Raw, error) {
		close(g.started)
		select {
		case <-g.open:
			return raws, nil
		case <-ctx.Done():
			close(g.cancelled)
			return nil, ctx.Err()
		}
	}
}

func waitGate(t *testing.T, ch chan struct{}, what string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(10 * time.Second):
		t.Fatalf("%s did not happen", what)
	}
}

func TestSecondExtractionScanWhileRunningJoinsTheFirst(t *testing.T) {
	rules := newGate()
	host, _, events := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: rules.extract(rulesRabbit)},
		scanSource{name: extractionport.Gliner, runs: true})
	first := decodeScanJob(t)(host.ExtractionScan(nil))
	waitGate(t, rules.started, "the rules starting")
	second := decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner}))
	if *second.ID != *first.ID || second.Phase != "running" || !slices.Equal(second.Sources, []string{"rules"}) {
		t.Fatalf("the second scan %+v did not join the first %+v", second, first)
	}
	close(rules.open)
	if event := nextJobEnd(t, events); event.ID != *first.ID {
		t.Fatalf("ended %+v", event)
	}
	noMoreJobEnds(t, events)
}

func TestExtractionScanProgressIsReal(t *testing.T) {
	rules, gliner := newGate(), newGate()
	host, _, events := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: rules.extract(rulesRabbit)},
		scanSource{name: extractionport.Gliner, runs: true, extract: gliner.extract(glinerHatter)})
	decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner}))
	waitGate(t, rules.started, "the rules starting")
	job := decodeScanJob(t)(host.ExtractionScanState())
	if job.Percent != 0 || job.Message != "Scanning with Rules (1 of 2)." {
		t.Fatalf("while the rules run: %d%% %q", job.Percent, job.Message)
	}
	close(rules.open)
	waitGate(t, gliner.started, "GLiNER starting")
	job = decodeScanJob(t)(host.ExtractionScanState())
	if job.Percent != 50 || job.Message != "Scanning with GLiNER (2 of 2)." || job.Added != 1 {
		t.Fatalf("while GLiNER runs: %+v", job)
	}
	close(gliner.open)
	nextJobEnd(t, events)
	if job = waitScan(t, host); job.Percent != 100 || job.Phase != "success" {
		t.Fatalf("ended %+v", job)
	}

	// The last source done does not read 100 before the job ends.
	j := &extractionScanJob{phase: "running", sources: []string{"rules"}}
	j.sourceDone(1, 0, 0)
	if j.snapshot().Percent != 99 {
		t.Fatalf("percent after the last source = %d, want 99 until the job ends", j.snapshot().Percent)
	}
}

func TestExtractionScanCancelStopsTheProcessAndKeepsWhatWasIngested(t *testing.T) {
	gliner := newGate()
	ran := &scanLog{}
	host, _, events := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules", rulesRabbit, rulesDodo)},
		scanSource{name: extractionport.Gliner, runs: true, extract: gliner.extract(glinerHatter)})
	decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner}))
	waitGate(t, gliner.started, "GLiNER starting")
	if job := decodeScanJob(t)(host.ExtractionScanCancel()); job.Message != "Cancelling the scan." {
		t.Fatalf("cancel answered %+v", job)
	}
	waitGate(t, gliner.cancelled, "GLiNER seeing the cancel")
	event := nextJobEnd(t, events)
	if event.Kind != jobKindExtractionScan || event.Outcome != jobOutcomeCancelled {
		t.Fatalf("ended %+v", event)
	}
	job := waitScan(t, host)
	if job.Phase != "cancelled" || job.Added != 2 || job.Message != "Scan cancelled. Kept 2 suggestions from the sources that finished." {
		t.Fatalf("job = %+v", job)
	}
	if list := storedSuggestions(t, host); len(list) != 2 || slices.ContainsFunc(list, func(s store.Suggestion) bool { return s.Source == store.SourceGLiNER }) {
		t.Fatalf("kept %+v", list)
	}
	if job := decodeScanJob(t)(host.ExtractionScanCancel()); job.Phase != "cancelled" {
		t.Fatalf("a cancel with nothing running answered %+v", job)
	}
}

func TestExtractionScanSkipsWhatWasOfferedOrRejected(t *testing.T) {
	ran := &scanLog{}
	host, _, events := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules", rulesRabbit, rulesDodo, rulesDuchess)})
	decodeScanJob(t)(host.ExtractionScan(nil))
	nextJobEnd(t, events)
	if job := waitScan(t, host); job.Added != 3 || job.Skipped != 0 {
		t.Fatalf("first scan %+v", job)
	}
	rabbit := storedAbout(t, host, "Rabbit")
	decodeDecision(t)(host.ExtractionReject(rabbit.ID))

	decodeScanJob(t)(host.ExtractionScan(nil))
	nextJobEnd(t, events)
	job := waitScan(t, host)
	if job.Added != 0 || job.Skipped != 3 || job.Message != "0 suggestions added; 3 already offered or rejected before." {
		t.Fatalf("second scan %+v", job)
	}
	if list := storedSuggestions(t, host); len(list) != 3 || storedAbout(t, host, "Rabbit").Status != extraction.StatusRejected {
		t.Fatalf("after scanning again: %+v", list)
	}
}

func TestExtractionScanAppliesAcceptedAutoInTheJob(t *testing.T) {
	ran := &scanLog{}
	host, bible, events := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules", rulesDuchess, rulesDodo, rulesRabbit)})
	decodeScanJob(t)(host.ExtractionScan(nil))
	nextJobEnd(t, events)
	if job := waitScan(t, host); job.Phase != "success" {
		t.Fatalf("job = %+v", job)
	}
	dodo := storedAbout(t, host, "The Dodo")
	if dodo.Status != extraction.StatusAcceptedAuto || dodo.Applied == nil || !dodo.Applied.Created {
		t.Fatalf("the Dodo was not applied: %+v", dodo)
	}
	entries, _ := bible.Entries()
	if i := slices.IndexFunc(entries, func(e apply.Entry) bool { return e.Name == "The Dodo" }); i < 0 || !entries[i].FlaggedEntry {
		t.Fatalf("the Story Bible has no flagged Dodo: %+v", entries)
	}
	duchess := storedAbout(t, host, "The Duchess")
	if duchess.Status != extraction.StatusNeedsVerification || duchess.Reason == "" || duchess.Applied != nil {
		t.Fatalf("the locked Duchess's property was not held with its reason: %+v", duchess)
	}
	if rabbit := storedAbout(t, host, "Rabbit"); rabbit.Status != extraction.StatusNeedsVerification || rabbit.Applied != nil {
		t.Fatalf("the unsure name was applied: %+v", rabbit)
	}
}

func TestExtractionScanEndsWithOneJobEndedEvent(t *testing.T) {
	ran := &scanLog{}
	host, _, events := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules", rulesDodo)})
	job := decodeScanJob(t)(host.ExtractionScan(nil))
	event := nextJobEnd(t, events)
	if event.ID != *job.ID || event.Kind != "extraction_scan" || event.Outcome != jobOutcomeSuccess || event.Message != "1 suggestion added." {
		t.Fatalf("ended %+v", event)
	}
	noMoreJobEnds(t, events)

	// A source that fails ends the job with an error, still with one event.
	host, _, events = scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: func(context.Context, extractionport.Input) ([]extractionport.Raw, error) {
		return nil, context.DeadlineExceeded
	}})
	decodeScanJob(t)(host.ExtractionScan(nil))
	if event := nextJobEnd(t, events); event.Outcome != jobOutcomeError {
		t.Fatalf("ended %+v", event)
	}
	noMoreJobEnds(t, events)
	if job := waitScan(t, host); job.Error == "" {
		t.Fatalf("job = %+v", job)
	}
}

func TestExtractionScanRefusesWithNoProjectOrManuscript(t *testing.T) {
	host := &Host{extractionSources: scanRegistry(scanSource{name: extractionport.Rules, runs: true})}
	if _, err := host.ExtractionScan(nil); err == nil {
		t.Fatal("a scan with no project was not refused")
	}
	host, _, _ = scanHost(t, scanSource{name: extractionport.Rules, runs: true})
	host.extractionParagraphs = func() ([]extraction.Paragraph, error) { return nil, nil }
	if _, err := host.ExtractionScan(nil); err == nil || err.Error() != sentenceNoManuscript {
		t.Fatalf("a scan with no manuscript answered %v", err)
	}
	if job := decodeScanJob(t)(host.ExtractionScanState()); job.Phase != "idle" || job.Sources == nil || job.Logs == nil {
		t.Fatalf("idle = %+v", job)
	}
}

// toolsHost is a host over a fresh project with a manuscript whose scan sources are the real registry: the Manuscript Guide
// sidecar is this test binary (runFakeGuideRender, which writes the arguments it was started with to the file returned and prints
// no suggestion), and the analysis catalog holds a pinned GLiNER and BookNLP small row, one small file each, neither
// installed.
func toolsHost(t *testing.T) (*Host, *analysistools.Manager, string) {
	t.Helper()
	weights := []byte("fake-weights")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(weights) }))
	t.Cleanup(server.Close)
	sum := sha256.Sum256(weights)
	row := func(id, source string) map[string]any {
		return map[string]any{"id": id, "provider": "test", "displayName": id, "version": "1", "license": "MIT", "ramGB": 1, "source": source,
			"files": []map[string]any{{"name": "weights.model", "url": server.URL + "/" + id, "sha256": hex.EncodeToString(sum[:]), "size": len(weights)}}}
	}
	catalog := filepath.Join(t.TempDir(), "analysis.json")
	raw, _ := json.Marshal(map[string]any{"catalogVersion": 1, "tools": []map[string]any{row("gliner", "gliner"), row("booknlp-small", "booknlp")}})
	if err := os.WriteFile(catalog, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	tools, err := analysistools.New(catalog, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	host, _, _ := scanHost(t)
	host.extractionSources = nil
	writeScanManuscript(t, host) // the rules row runs first in every scan and reads it
	host.assets = newAssetRegistry(t.TempDir(), nil, nil, nil, nil)
	host.assets.registerAnalysisTools(tools)
	host.config.manuscriptPython = os.Args[0]
	host.sidecars = process.NewSupervisor()
	t.Cleanup(func() { _ = host.sidecars.Close() })
	args := filepath.Join(t.TempDir(), "args.txt")
	t.Setenv(fakeGuideRenderEnv, "ok")
	t.Setenv("SHELL_FAKE_GUIDE_ARGS", args)
	return host, tools, args
}

// sourceRows is ExtractionSources by id.
func sourceRows(t *testing.T, host *Host) map[string]ExtractionSource {
	t.Helper()
	payload, err := host.ExtractionSources()
	if err != nil {
		t.Fatal(err)
	}
	var rows []ExtractionSource
	if err := json.Unmarshal([]byte(payload), &rows); err != nil {
		t.Fatal(err)
	}
	byID := map[string]ExtractionSource{}
	for _, row := range rows {
		byID[row.ID] = row
	}
	return byID
}

// scanWith runs one scan of source to its end and answers the job and the arguments the sidecar was last started with.
func scanWith(t *testing.T, host *Host, args, source string) (ExtractionScanJob, []string) {
	t.Helper()
	_ = os.Remove(args)
	if _, err := host.ExtractionScan([]string{source}); err != nil {
		t.Fatal(err)
	}
	job := waitScan(t, host)
	raw, _ := os.ReadFile(args)
	return job, strings.Split(strings.TrimSpace(string(raw)), "\n")
}

func argAfter(args []string, flag string) string {
	if i := slices.Index(args, flag); i >= 0 && i+1 < len(args) {
		return args[i+1]
	}
	return ""
}

// G22: the host scan registers the GLiNER and BookNLP adapters. Not installed, each answers not downloaded and a scan
// skips it with that reason; installed, a scan with that source starts the sidecar's suggest command for it with the
// registry's install folder.
func TestExtractionRegistryRunsTheGlinerAndBookNLPAdaptersWhenInstalled(t *testing.T) {
	host, tools, args := toolsHost(t)
	rows := sourceRows(t, host)
	if ids := slices.Sorted(func(yield func(string) bool) {
		for id := range rows {
			if !yield(id) {
				return
			}
		}
	}); strings.Join(ids, ",") != "booknlp,gliner,imported,local-model,rules" {
		t.Fatalf("sources = %v", ids)
	}
	for id, reason := range map[string]string{extractionport.Gliner: "GLiNER is not downloaded.", extractionport.BookNLP: "BookNLP is not downloaded."} {
		if row := rows[id]; row.Available || row.Reason != reason || !row.Runs {
			t.Fatalf("%s before install = %+v, want unavailable with %q", id, row, reason)
		}
		job, _ := scanWith(t, host, args, id)
		if job.Phase != "success" || !slices.ContainsFunc(job.Logs, func(l string) bool { return strings.Contains(l, "Skipped") && strings.Contains(l, reason) }) {
			t.Fatalf("a scan with %s not installed = %+v", id, job)
		}
	}

	for _, tool := range []struct{ asset, source, label string }{
		{"gliner", extractionport.Gliner, "GLiNER"},
		{"booknlp-small", extractionport.BookNLP, "BookNLP"},
	} {
		if err := tools.Install(context.Background(), tool.asset); err != nil {
			t.Fatal(err)
		}
		if row := sourceRows(t, host)[tool.source]; !row.Available {
			t.Fatalf("%s installed = %+v, want available", tool.source, row)
		}
		job, started := scanWith(t, host, args, tool.source)
		if job.Phase != "success" || !slices.Contains(job.Logs, tool.label+" offered 0 suggestions.") {
			t.Fatalf("a scan with %s installed = %+v", tool.source, job)
		}
		if len(started) == 0 || started[0] != "suggest" || argAfter(started, "--source") != tool.source ||
			argAfter(started, "--install") != tools.InstallDir(tool.asset) {
			t.Fatalf("the %s sidecar started with %q, want suggest --source %s --install %s", tool.source, started, tool.source, tools.InstallDir(tool.asset))
		}
	}
}

// The rules row runs in the host: with no Manuscript Guide sidecar configured, a scan with the rules reads the project's
// manuscript and offers what the rules find.
func TestExtractionRegistryRunsTheRulesWithNoSidecar(t *testing.T) {
	host, _, _ := scanHost(t)
	host.extractionSources = nil
	writeScanManuscript(t, host)
	if row := sourceRows(t, host)[extractionport.Rules]; !row.Available {
		t.Fatalf("rules with no sidecar = %+v", row)
	}
	if _, err := host.ExtractionScan([]string{extractionport.Rules}); err != nil {
		t.Fatal(err)
	}
	job := waitScan(t, host)
	// The White Rabbit, and Alice, whom "Alice thought" shows to be a name; never the Duchess, a rank named once.
	if job.Phase != "success" || !slices.Contains(job.Logs, "Rules offered 2 suggestions.") {
		t.Fatalf("a scan with the rules = %+v", job)
	}
	if got := storedAbout(t, host, "White Rabbit"); got.Source != extractionport.Rules || got.Payload.Type != "Character" {
		t.Fatalf("stored = %+v", got)
	}
	if got := storedAbout(t, host, "Alice"); got.Source != extractionport.Rules {
		t.Fatalf("stored = %+v", got)
	}
}

// writeScanManuscript writes extractionParagraphs as the project's canonical manuscript, which the rules row reads.
func writeScanManuscript(t *testing.T, host *Host) {
	t.Helper()
	var paragraphs []map[string]any
	for _, p := range extractionParagraphs {
		paragraphs = append(paragraphs, map[string]any{"id": p.ID, "chapterId": p.ChapterID, "chapterTitle": "Chapter", "text": p.Text})
	}
	raw, _ := json.Marshal(map[string]any{"schemaVersion": 1, "documentId": "d", "paragraphs": paragraphs,
		"chapters": []any{map[string]any{"id": "c-0001"}, map[string]any{"id": "c-0002"}}})
	manuscript := filepath.Join(host.config.projectFolder, brand.ProjectFolder, "manuscript", "manuscript.json")
	if err := os.MkdirAll(filepath.Dir(manuscript), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manuscript, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

// SidecarSourcesReadTogetherAndAreIngestedInOrder: GLiNER waits until BookNLP has started, which only happens when they read at
// the same time; BookNLP then finishes first, and its offers are still ingested after GLiNER's.
func TestExtractionScanIngestsInTheRegistrysOrderWhicheverSourceFinishesFirst(t *testing.T) {
	bookStarted, glinerMay := make(chan struct{}), make(chan struct{})
	host, _, events := scanHost(t,
		scanSource{name: extractionport.Rules, runs: true},
		scanSource{name: extractionport.Gliner, runs: true, extract: func(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
			select {
			case <-bookStarted:
			case <-time.After(5 * time.Second):
				return nil, errors.New("BookNLP never started while GLiNER was reading")
			}
			<-glinerMay
			return []extractionport.Raw{glinerHatter}, nil
		}},
		scanSource{name: extractionport.BookNLP, runs: true, extract: func(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
			close(bookStarted)
			defer close(glinerMay)
			return []extractionport.Raw{rulesDodo}, nil
		}},
	)
	decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner, extractionport.BookNLP}))
	nextJobEnd(t, events)
	job := waitScan(t, host)
	if job.Phase != "success" || job.Added != 2 {
		t.Fatalf("job = %+v", job)
	}
	logs := strings.Join(job.Logs, "\n")
	if strings.Index(logs, "GLiNER offered") > strings.Index(logs, "BookNLP offered") || !strings.Contains(logs, "BookNLP offered") {
		t.Fatalf("GLiNER's offers were not ingested before BookNLP's:\n%s", logs)
	}
}

func TestExtractionScanShowsPartsReadAndCountsThoseThatFailed(t *testing.T) {
	cpus, memory := coverageCPUs, coverageFreeMemoryMB
	coverageCPUs, coverageFreeMemoryMB = func() int { return 8 }, func() int { return 32000 }
	t.Cleanup(func() { coverageCPUs, coverageFreeMemoryMB = cpus, memory })
	step := make(chan struct{})
	release := make(chan struct{})
	host, _, events := scanHost(t,
		scanSource{name: extractionport.Rules, runs: true},
		scanSource{name: extractionport.Gliner, runs: true, extract: func(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
			if in.Workers != 4 {
				return nil, fmt.Errorf("8 processors and plenty of memory planned %d workers, want 4 (half the processors)", in.Workers)
			}
			in.Note("GLiNER could not run its workers side by side, so it read the book in one piece.")
			in.Progress(1, 4, nil)
			close(step)
			<-release
			in.Progress(4, 4, []string{"c-0002", "c-0003"})
			return []extractionport.Raw{glinerHatter}, nil
		}},
	)
	decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner}))
	waitGate(t, step, "the first part")
	job := decodeScanJob(t)(host.ExtractionScanState())
	if job.Message != "GLiNER: 1 of 4 parts" || job.Percent != 62 {
		t.Fatalf("while reading: %d%% %q", job.Percent, job.Message)
	}
	close(release)
	nextJobEnd(t, events)
	job = waitScan(t, host)
	if job.Phase != "success" || !slices.Contains(job.Logs, "GLiNER could not read 2 parts of the book; what it did read was kept.") {
		t.Fatalf("ended %+v", job)
	}
	if !slices.Contains(job.Logs, "GLiNER could not run its workers side by side, so it read the book in one piece.") {
		t.Fatalf("the source's note is not in the result box logs: %q", job.Logs)
	}
	for _, line := range job.Logs {
		if strings.Contains(line, "read 1 of 4") {
			t.Fatalf("a part's progress was logged: %q", line)
		}
	}
}

// cancellingBible presses Cancel while the scan is adding its first entry, and records what the job said then.
type cancellingBible struct {
	*apply.FakeBible
	press func()
}

func (b *cancellingBible) Create(name, category string, aliases []string, description string) (string, error) {
	if b.press != nil {
		b.press()
		b.press = nil
	}
	return b.FakeBible.Create(name, category, aliases, description)
}

// Adding what a source found is a stage of its own: it says where it is, and Cancel stops it (#3660).
func TestExtractionScanSaysWhatItIsAddingAndCancelStopsIt(t *testing.T) {
	ran := &scanLog{}
	var raws []extractionport.Raw
	for _, name := range []string{"Brook", "Cole", "Dara"} {
		raws = append(raws, scanRaw(extraction.Payload{Kind: extraction.KindEntry, Name: name, Type: "Character"}, 0.9, "", ""))
	}
	host, fake, _ := scanHost(t, scanSource{name: extractionport.Gliner, runs: true, extract: offers(ran, "gliner", raws...)})
	said := ""
	host.extractionBible = &cancellingBible{FakeBible: fake, press: func() {
		said = decodeScanJob(t)(host.ExtractionScanState()).Message
		decodeScanJob(t)(host.ExtractionScanCancel())
	}}
	if _, err := host.ExtractionScan([]string{extractionport.Gliner}); err != nil {
		t.Fatal(err)
	}
	job := waitScan(t, host)
	if want := "Adding entries: 0 of 3"; said != want {
		t.Fatalf("said %q, want %q", said, want)
	}
	if job.Phase != "cancelled" || job.Added != 3 || len(fake.Entities) != 4 {
		t.Fatalf("job %+v with %d entries", job, len(fake.Entities))
	}
	if cole := storedAbout(t, host, "Cole"); cole.Applied != nil || cole.Status != extraction.StatusNeedsVerification {
		t.Fatalf("Cole is listed as %+v", cole)
	}

	// The next scan finds nothing new and still adds what was left.
	if _, err := host.ExtractionScan([]string{extractionport.Gliner}); err != nil {
		t.Fatal(err)
	}
	if job := waitScan(t, host); job.Phase != "success" || len(fake.Entities) != 6 {
		t.Fatalf("job %+v with %d entries", job, len(fake.Entities))
	}
}

// Stopping a scan used to throw away what was already read: BookNLP's finished read waiting behind GLiNER, and the lines of
// every entry the scan had added, which only the end of a full scan matched (#3742).
func TestExtractionScanCancelKeepsWhatWasReadAndStillFindsTheQuotedLines(t *testing.T) {
	gliner := newGate()
	booknlpRead := make(chan struct{})
	ran := &scanLog{}
	host, _, events := scanHost(t,
		scanSource{name: extractionport.Gliner, runs: true, extract: gliner.extract()},
		scanSource{name: extractionport.BookNLP, runs: true, extract: func(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
			defer close(booknlpRead)
			return offers(ran, "booknlp", glinerHatter)(ctx, in)
		}},
		scanSource{name: extractionport.Rules, runs: true, extract: offers(ran, "rules", rulesDodo)})
	refreshed := 0
	host.refreshCues = func(ctx context.Context, _ ...string) (guide.CueCounts, error) {
		refreshed++
		return guide.CueCounts{Cues: 4, Attributed: 3}, ctx.Err()
	}
	decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner, extractionport.BookNLP}))
	waitGate(t, gliner.started, "GLiNER starting")
	waitGate(t, booknlpRead, "BookNLP finishing")
	decodeScanJob(t)(host.ExtractionScanCancel())
	nextJobEnd(t, events)

	job := waitScan(t, host)
	if job.Phase != "cancelled" || job.Added != 2 || refreshed != 1 {
		t.Fatalf("job = %+v, cues refreshed %d times", job, refreshed)
	}
	if hatter := storedAbout(t, host, "The Hatter"); hatter.Source != store.SourceBookNLP {
		t.Fatalf("kept %+v", hatter)
	}
	if !slices.Contains(job.Logs, "Found 4 quoted lines; 3 with a speaker.") {
		t.Fatalf("logs %q", job.Logs)
	}
}

// A Cancel during the adding stops everything that adds: a read that had finished behind it is kept, and waits.
func TestExtractionScanCancelWhileAddingAddsNothingMore(t *testing.T) {
	ran := &scanLog{}
	booknlpRead := make(chan struct{})
	host, fake, _ := scanHost(t,
		scanSource{name: extractionport.Gliner, runs: true, extract: func(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
			<-booknlpRead
			return offers(ran, "gliner", scanRaw(extraction.Payload{Kind: extraction.KindEntry, Name: "Brook", Type: "Character"}, 0.9, "", ""))(ctx, in)
		}},
		scanSource{name: extractionport.BookNLP, runs: true, extract: func(ctx context.Context, in extractionport.Input) ([]extractionport.Raw, error) {
			defer close(booknlpRead)
			return offers(ran, "booknlp", scanRaw(extraction.Payload{Kind: extraction.KindEntry, Name: "Cole", Type: "Character"}, 0.9, "", ""))(ctx, in)
		}})
	host.extractionBible = &cancellingBible{FakeBible: fake, press: func() { decodeScanJob(t)(host.ExtractionScanCancel()) }}
	decodeScanJob(t)(host.ExtractionScan([]string{extractionport.Gliner, extractionport.BookNLP}))
	job := waitScan(t, host)
	if job.Phase != "cancelled" || job.Added != 2 || len(fake.Entities) != 4 {
		t.Fatalf("job %+v with %d entries", job, len(fake.Entities))
	}
	if cole := storedAbout(t, host, "Cole"); cole.Applied != nil || cole.Reason != store.ReasonStopped {
		t.Fatalf("Cole is %+v", cole)
	}
}

// The quoted lines of a long book take a while to find, so Cancel stops that stage too.
func TestExtractionScanCancelStopsTheFindingOfQuotedLines(t *testing.T) {
	host, _, _ := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(&scanLog{}, "rules")})
	finding := make(chan struct{})
	host.refreshCues = func(ctx context.Context, _ ...string) (guide.CueCounts, error) {
		close(finding)
		<-ctx.Done()
		return guide.CueCounts{}, ctx.Err()
	}
	decodeScanJob(t)(host.ExtractionScan(nil))
	waitGate(t, finding, "the quoted lines")
	decodeScanJob(t)(host.ExtractionScanCancel())
	job := waitScan(t, host)
	if job.Phase != "cancelled" || !slices.Contains(job.Logs, "Stopped before the quoted lines were found. The next scan finds them.") {
		t.Fatalf("job %+v", job)
	}
}

// The activity log says where a scan has been: a long stage's start once, a short one not at all (#3660).
func TestExtractionScanLogsTheStartOfALongStage(t *testing.T) {
	job := &extractionScanJob{phase: "running"}
	job.counted(0, loggedStage, "Adding entries: 0 of 10")
	job.counted(5, loggedStage, "Adding entries: 5 of 10")
	job.counted(0, loggedStage-1, "Pronunciations: 0 of 9")
	if want := []string{"Adding entries: 0 of 10"}; !slices.Equal(job.logs, want) || job.message != "Pronunciations: 0 of 9" {
		t.Fatalf("logs %q, message %q", job.logs, job.message)
	}

	host, _, _ := scanHost(t, scanSource{name: extractionport.Rules, runs: true, extract: offers(&scanLog{}, "rules")})
	cueSeam(host, guide.CueCounts{}, nil)
	decodeScanJob(t)(host.ExtractionScan(nil))
	if logs := waitScan(t, host).Logs; !slices.Contains(logs, "Finding the quoted lines") {
		t.Fatalf("logs %q", logs)
	}
}

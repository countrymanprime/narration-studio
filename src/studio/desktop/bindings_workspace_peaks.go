package main

import (
	"context"
	"errors"
	"runtime"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"desktop/internal/coverage"
	"desktop/internal/evidence"
	"desktop/internal/measure"
	"desktop/internal/tracks"
)

// The chapter workspace's waveform strip: host-computed peaks (measure.ComputePeaks/PeaksFile) for every
// analyzed item of a chapter's stored alignment, in one call so the canvas can draw the whole chapter's strip without a
// round trip per item. The peaks themselves are cached by source identity in the evidence cache
// (measure.CachedPeaksFile): a chapter whose items share retakes of the same source file, or a chapter reopened later,
// is answered from disk rather than re-decoded.

// workspacePeaksTimeout bounds one WorkspacePeaks call so a very large or unreadable source cannot hang the binding:
// the spike measured 3.4 s for a whole hour of audio (docs/research/edit-and-proof-spike-ep0.md), so this leaves ample
// room for a chapter's several items plus a cold cache.
var workspacePeaksTimeout = 30 * time.Second

// peaksReadLimit bounds how long one recording's peaks may be read in the background after the call that asked for them has gone: a read that
// outlives the call keeps going and fills the cache, so the next ask finds it (#4042). It is generous because a read is a whole file.
const peaksReadLimit = 10 * time.Minute

// stillReading is the Reason of an item whose recording was still being read when the call's time ran out. The read goes on in the background,
// so the strip shows what it has and the next ask has the rest.
const stillReading = "this recording is still being read, so its waveform is not drawn yet."

// WorkspacePeaksItem is one analyzed item's waveform, or why it has none: Index matches
// WorkspaceAlignment's own AlignmentItem.Index, so the UI zips the two answers together without a second
// lookup by GUID. Peaks is nil, and Reason set, for an item that is not live in the saved project, whose
// source audio is missing, or whose source is not a WAV (measure.ErrNotWAV: "no waveform" per EP12 A) -
// never an error, since one bad item must not blank the rest of the strip.
type WorkspacePeaksItem struct {
	Index  int            `json:"index"`
	Peaks  *measure.Peaks `json:"peaks,omitempty"`
	Reason string         `json:"reason,omitempty"`
	// Pending is set with a Reason when the item's recording is still being read: the host reads on in the background, so asking again finds the
	// waveform. Any other Reason will not change by asking again.
	Pending bool `json:"pending,omitempty"`
}

// WorkspacePeaksView is WorkspacePeaks' answer: chapterID echoed back and one entry per item of the
// chapter's current alignment, in Index order.
type WorkspacePeaksView struct {
	ChapterID string               `json:"chapterId"`
	Items     []WorkspacePeaksItem `json:"items"`
}

var errAppClosing = errors.New("The app is closing.") //nolint:staticcheck // shown to the narrator

// WorkspacePeaks answers the waveform strip's peaks for every analyzed item of chapterID's stored alignment:
// each item's played range, over its active take's source file, at measure.DefaultPeaksPerSecond, from the
// evidence cache. It refuses only when there is no project or the chapter's alignment itself cannot be read
// (the same errors WorkspaceAlignment already answers) - a single item with no usable source answers a
// Reason instead of failing the whole call.
func (h *Host) WorkspacePeaks(chapterID string) (string, error) {
	svc := h.services()
	if svc.coverage == nil {
		return "", errNoProject
	}
	view, err := svc.coverage.Alignment(chapterID, coverageSettings(svc.settings).Alignment)
	if err != nil {
		return "", err
	}
	project, err := h.tracksList()
	if err != nil {
		return "", err
	}
	store := evidence.NewCacheStore(svc.config.projectFolder)
	ctx, cancel := context.WithTimeout(context.Background(), workspacePeaksTimeout)
	defer cancel()

	h.mu.RLock()
	life := h.ctx
	if life == nil {
		life = context.Background()
	}
	// Made under the lock a switch takes, so a switch from here on refuses this call's reads (peaksFlights.leave).
	open := h.config.projectFolder == svc.config.projectFolder
	// After ServiceShutdown nothing is read: a read started now would outlive the wait for the host's background work (#4092).
	closing := life.Err() != nil
	sources := newPeaksSources(ctx, life, store, svc.config.projectFolder)
	h.mu.RUnlock()
	if closing {
		return "", errAppClosing
	}
	if !open {
		return "", errNoProject
	}
	sources.spawn = h.goBackground
	sources.readAhead(project, view.Items)
	items := make([]WorkspacePeaksItem, 0, len(view.Items))
	for _, alignmentItem := range view.Items {
		items = append(items, itemPeaks(sources, project, alignmentItem))
	}
	return encodeBinding(WorkspacePeaksView{ChapterID: chapterID, Items: items}, nil)
}

// sourcePeaks is one source file's whole peaks, or why it has none.
type sourcePeaks struct {
	whole   measure.Peaks
	reason  string
	pending bool // the recording is still being read
}

// peaksSources identifies each source file and reads its cached peaks once, however many items ask: a chapter cut
// into many items is mostly one recording, and reading it once an item took 1.7 s a call for 300 items of an hour's
// recording (#3767). One peaksSources serves one WorkspacePeaks call, so the next call sees the files as they are
// then. The two steps are apart because an item's range is checked between them, as it was when each item did both.
type peaksSources struct {
	ctx           context.Context
	life          context.Context   // the host's: a read that outlives the call stops with it
	spawn         func(work func()) // starts a read that outlives the call: the host's goBackground, so a test can wait for it
	store         *evidence.CacheStore
	projectFolder string
	identify      evidence.SourceIdentifier // each file's identity as it is on disk at the first ask of this call
	peaks         map[string]sourcePeaks
	flights       *peaksFlights
	asked         uint64 // this call's place among the asks: the newest decodes first (decodeSlots)
	left          uint64 // how often the project had been switched away from when this call began
}

func newPeaksSources(ctx, life context.Context, store *evidence.CacheStore, projectFolder string) *peaksSources {
	return &peaksSources{left: sharedPeaksFlights.timesLeft(projectFolder), ctx: ctx, life: life, store: store, projectFolder: projectFolder, identify: evidence.OncePerPass(projectFolder, evidence.Identify), peaks: map[string]sourcePeaks{}, flights: sharedPeaksFlights, asked: peaksAsks.Add(1), spawn: func(work func()) { go work() }}
}

// readAhead starts the reads of every live item's source at once, a few at a time, so a chapter cut from several recordings waits for the longest
// of them and not for all of them one after the other. Each read is joined by whole() when the item loop reaches it.
func (s *peaksSources) readAhead(project tracks.Project, items []coverage.AlignmentItem) {
	var files []string
	seen := map[string]bool{}
	for _, item := range items {
		if !item.Live || item.Length <= 0 {
			continue
		}
		if _, projectItem, ok := project.ItemByGUID(item.ItemGUID); ok {
			if take := projectItem.Active(); take.SourceFile != "" && take.SourceAvailable && !seen[take.SourceFile] {
				seen[take.SourceFile] = true
				files = append(files, take.SourceFile)
			}
		}
	}
	if len(files) < 2 {
		return
	}
	for _, file := range files {
		_, _ = s.identify(file) // read one after the other, before the peaks reads compete for the disk; readSource handles the error
	}
	answers := make([]sourcePeaks, len(files))
	var wg sync.WaitGroup
	for i, file := range files {
		wg.Add(1)
		go func() {
			defer wg.Done()
			answers[i] = s.readSource(file)
		}()
	}
	wg.Wait()
	// What each read answered is kept for the item loop: a recording read before the call's time ran out is not asked for again.
	for i, file := range files {
		s.peaks[file] = answers[i]
	}
}

// whole answers file's whole peaks from the evidence cache (measure.CachedPeaksFile), or the reason an item over it
// has no waveform. A file the read-ahead already answered is not asked again.
func (s *peaksSources) whole(file string) sourcePeaks {
	if read, ok := s.peaks[file]; ok {
		return read
	}
	read := s.readSource(file)
	s.peaks[file] = read
	return read
}

// readSource is one file's answer from its flight. It touches no map of s, so readAhead may call it from several goroutines.
func (s *peaksSources) readSource(file string) sourcePeaks {
	identity, err := s.identify(file)
	if err != nil {
		return sourcePeaks{reason: "this item's source audio could not be read"}
	}
	whole, err := s.flights.read(s.ctx, s.life, s.spawn, s.store, s.projectFolder, s.left, s.asked, identity, file)
	switch {
	case errors.Is(err, errPeaksPending):
		return sourcePeaks{reason: stillReading, pending: true}
	case errors.Is(err, measure.ErrNotWAV):
		return sourcePeaks{reason: "no waveform"}
	case err != nil:
		return sourcePeaks{reason: "this item's waveform could not be computed"}
	}
	return sourcePeaks{whole: whole}
}

// itemPeaks answers one alignment item's peaks, cut from its source's whole peaks (sources reads a source once a
// call). Every way it can fail to have any - not live, the item no longer in the saved project, no source file, an
// unreadable source, or a source that is not a WAV - answers its own Reason rather than an error, so the rest of
// the chapter's strip still draws.
func itemPeaks(sources *peaksSources, project tracks.Project, item coverage.AlignmentItem) WorkspacePeaksItem {
	if !item.Live {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item is no longer in the REAPER project"}
	}
	_, projectItem, ok := project.ItemByGUID(item.ItemGUID)
	if !ok {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item is no longer in the REAPER project"}
	}
	take := projectItem.Active()
	if take.SourceFile == "" || !take.SourceAvailable {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item's source audio was not found"}
	}
	if item.Length <= 0 {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item has no played range"}
	}
	// In the order each item took these when it read its own source: a file that cannot be read, then a bad range,
	// then what the file's peaks answer.
	if _, err := sources.identify(take.SourceFile); err != nil {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item's source audio could not be read"}
	}
	rng := measure.Range{StartSeconds: item.SourceStart, LengthSeconds: item.Length * item.PlayRate}
	if rng.Validate() != nil {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item's waveform could not be computed"}
	}
	source := sources.whole(take.SourceFile)
	if source.reason != "" {
		return WorkspacePeaksItem{Index: item.Index, Reason: source.reason, Pending: source.pending}
	}
	peaks, err := measure.SlicePeaks(source.whole, rng)
	if err != nil {
		return WorkspacePeaksItem{Index: item.Index, Reason: "this item's waveform could not be computed"}
	}
	// The item starts after its recording's last sample: there is nothing to draw, and the page says why.
	if peaks.Buckets == 0 {
		return WorkspacePeaksItem{Index: item.Index, Reason: noAudioInRange}
	}
	return WorkspacePeaksItem{Index: item.Index, Peaks: &peaks}
}

// noAudioInRange is the reason of an item whose played range holds none of its recording.
const noAudioInRange = "this item has no audio: it starts after its recording ends"

// errPeaksPending answers a read whose call gave up waiting: the read itself goes on.
var errPeaksPending = errors.New("the recording is still being read")

// peaksFlight is one recording's read in progress, joined by every call that asks for the same file as it is on disk.
type peaksFlight struct {
	done    chan struct{}
	peaks   measure.Peaks
	err     error
	project string
	cancel  context.CancelFunc
	rank    decodeRank
}

// peaksFlights are the reads in progress, by project and source identity. A read is not tied to the call that started it: when that call's time runs
// out it answers errPeaksPending, the read finishes in the background and writes the evidence cache, and the next call finds it done (or joins it
// while it runs) instead of starting the whole file again and timing out again (#4042). It is tied to its project: a switch away stops it (#4093).
type peaksFlights struct {
	mu sync.Mutex
	// A finished read stays here when the cache could not take it (a full disk, a read-only folder), so the next ask is answered from memory
	// instead of decoding the whole file again (#4093).
	// +checklocks:mu
	running map[string]*peaksFlight
	// +checklocks:mu
	left map[string]uint64 // by project: how often it has been switched away from
}

func (f *peaksFlights) timesLeft(project string) uint64 {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.left[project]
}

// leave stops and forgets every read of a project, and refuses the reads a call begun before now has yet to start.
func (f *peaksFlights) leave(project string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.left[project]++
	for key, flight := range f.running {
		if flight.project == project {
			flight.cancel()
			delete(f.running, key)
		}
	}
}

// finish takes a flight out of the running ones, unless its result is to be kept, and wakes the calls waiting for it.
func (f *peaksFlights) finish(key string, flight *peaksFlight, keep bool) {
	f.mu.Lock()
	if !keep && f.running[key] == flight {
		delete(f.running, key)
	}
	f.mu.Unlock()
	close(flight.done)
}

var sharedPeaksFlights = &peaksFlights{running: map[string]*peaksFlight{}, left: map[string]uint64{}}

// peaksAsks numbers the WorkspacePeaks calls (and any other decode that waits for a slot), so the newest ask can go first.
var peaksAsks atomic.Uint64

func (f *peaksFlights) read(ctx, life context.Context, spawn func(func()), store *evidence.CacheStore, project string, left, asked uint64, identity evidence.SourceIdentity, file string) (measure.Peaks, error) {
	// A recording the cache already holds is answered at once, even to a call whose time has run out: the probe reads the cache with a context that
	// is already cancelled, so a miss costs nothing and starts no decode.
	probe, stop := context.WithCancel(ctx)
	stop()
	cached := func() (measure.Peaks, error) {
		return measure.CachedPeaksFile(probe, store, identity, file, nil, measure.DefaultPeaksPerSecond)
	}
	if peaks, err := cached(); err == nil {
		return peaks, nil
	}
	key := project + "\x00" + file + "\x00" + identity.ModTime.String() + "\x00" + identity.PartialHash
	f.mu.Lock()
	if f.left[project] != left { // the project was switched away while this call was getting here
		f.mu.Unlock()
		return measure.Peaks{}, context.Canceled
	}
	flight, joined := f.running[key]
	if !joined {
		flight = &peaksFlight{done: make(chan struct{}), project: project}
		f.running[key] = flight
	}
	flight.rank.waiters.Add(1)
	defer flight.rank.waiters.Add(-1)
	flight.rank.asked.Store(max(asked, flight.rank.asked.Load()))
	if !joined {
		own, cancel := context.WithCancel(context.WithValue(life, decodeRankKey{}, &flight.rank)) // the read outlives the call, not the host or its project
		flight.cancel = cancel
		spawn(func() {
			defer cancel()
			limited, stopLimit := context.WithTimeout(own, peaksReadLimit)
			defer stopLimit()
			flight.peaks, flight.err = measure.CachedPeaksFile(limited, store, identity, file, nil, measure.DefaultPeaksPerSecond)
			_, missed := cached()
			f.finish(key, flight, flight.err == nil && missed != nil && own.Err() == nil)
		})
	}
	f.mu.Unlock()
	select {
	case <-flight.done:
	default:
		select {
		case <-flight.done:
		case <-ctx.Done():
			return measure.Peaks{}, errPeaksPending
		}
	}
	return flight.peaks, flight.err
}

// decodeRank is where one read stands in the queue for a decode slot: while a call waits for it, the number of the newest such ask, and zero once
// every call has given up, so a read nobody waits for goes after the ones somebody does (#4093). It changes while the read is queued.
type decodeRank struct {
	waiters atomic.Int32
	asked   atomic.Uint64
}

func (r *decodeRank) value() uint64 {
	if r.waiters.Load() == 0 {
		return 0
	}
	return r.asked.Load()
}

type decodeRankKey struct{}

// decodeSlots bounds the whole-file peaks decodes of the whole process to the machine's cores (#4042): every read, and every segment of a long
// file's read, holds one while it decodes and waits for no other, so a chapter of many recordings, or the page reading its neighbours, queues
// instead of decoding all at once. A freed slot goes to the waiter of the highest rank, the longest waiting among equals. A done context never
// takes a free slot.
type decodeSlots struct {
	mu sync.Mutex
	// +checklocks:mu
	free int
	// +checklocks:mu
	queue []*slotWaiter
}

type slotWaiter struct {
	rank  *decodeRank
	ready chan struct{}
}

func newDecodeSlots(n int) *decodeSlots { return &decodeSlots{free: n} }

var sharedDecodeSlots = newDecodeSlots(max(1, runtime.NumCPU()))

func (s *decodeSlots) acquire(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	if s.free > 0 {
		s.free--
		s.mu.Unlock()
		return nil
	}
	rank, ok := ctx.Value(decodeRankKey{}).(*decodeRank)
	if !ok { // a decode outside the flights: its caller is waiting for it
		rank = &decodeRank{}
		rank.waiters.Store(1)
		rank.asked.Store(peaksAsks.Add(1))
	}
	waiter := &slotWaiter{rank: rank, ready: make(chan struct{})}
	s.queue = append(s.queue, waiter)
	s.mu.Unlock()
	select {
	case <-waiter.ready:
		return nil
	case <-ctx.Done():
		s.mu.Lock()
		at := slices.Index(s.queue, waiter)
		if at >= 0 {
			s.queue = slices.Delete(s.queue, at, at+1)
		}
		s.mu.Unlock()
		if at < 0 { // handed a slot as it gave up
			s.release()
		}
		return ctx.Err()
	}
}

func (s *decodeSlots) release() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.queue) == 0 {
		s.free++
		return
	}
	next := 0
	for i := 1; i < len(s.queue); i++ {
		if s.queue[i].rank.value() > s.queue[next].rank.value() {
			next = i
		}
	}
	close(s.queue[next].ready)
	s.queue = slices.Delete(s.queue, next, next+1)
}

func init() { measure.RunSegments = runDecodes }

// runDecodes is measure.RunSegments for the host: the n pieces of work run at once, each holding a decode slot while it works. The first error
// that is not a cancellation stops the others and is answered (the cancellation it caused is not), or the cancellation when that is all there is.
func runDecodes(ctx context.Context, n int, work func(ctx context.Context, i int) error) error {
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	errs := make([]error, n)
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if errs[i] = sharedDecodeSlots.acquire(ctx); errs[i] != nil {
				return
			}
			defer sharedDecodeSlots.release()
			if errs[i] = work(ctx, i); errs[i] != nil {
				stop()
			}
		}()
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil && !errors.Is(e, context.Canceled) {
			return e
		}
	}
	for _, e := range errs {
		if e != nil {
			return e
		}
	}
	return nil
}

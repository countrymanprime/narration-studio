package bridge

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// GainCandidate is one item to set the volume of. GainDB is what the item's own volume and its take's must come to together (the target level
// minus the level of the source audio, internal/levelnormalize), so sending it twice changes nothing the second time (#4988). Unlike a cleanup
// candidate, a gain change touches the whole item: there is no take or cut range.
type GainCandidate struct {
	ItemGUID string
	// TakeGUID is the take whose audio was measured, empty for none: REAPER leaves the item alone when another take is active.
	TakeGUID  string
	GainDB    float64
	FindingID string
}

// ItemVolume is what REAPER holds for one item now, both linear (REAPER's D_VOL unit): the item's own volume and the size of its active take's
// (1 with no take; an inverted polarity counts by its size).
type ItemVolume struct {
	ItemGUID               string
	ItemVolume, TakeVolume float64
}

// ReadGainResult is read_item_gain's answer: the volumes of the items found, and the ones that no longer resolve.
type ReadGainResult struct {
	Items []ItemVolume
	Stale []StaleGainCandidate
}

// StaleGainCandidate is one candidate GAIN_STALE reported: its finding id, the item GUID that failed, and why: "item" when it is not in the
// project, "take" when its active take is not the one measured, or is turned all the way down.
type StaleGainCandidate struct {
	FindingID, GUID, Reason string
}

// GainChange is one item set_item_gain actually changed: its volume before and after, linear (REAPER's D_VOL
// unit), so a before/after report needs no second measurement pass.
type GainChange struct {
	ItemGUID                  string
	BeforeVolume, AfterVolume float64
}

// ApplyGainResult is set_item_gain's answer.
type ApplyGainResult struct {
	Changed []GainChange
	Stale   []StaleGainCandidate
}

// LevelMatchClient sends gain changes to REAPER (src/studio/integrations/reaper/narration_level_normalize.lua). Like
// CleanupClient, one call can raise any number of GAIN_STALE and GAIN_ITEM events before its one terminal summary
// event, so a request accumulates every event for its run before answering.
type LevelMatchClient struct {
	client *Client
	mu     sync.Mutex // guards everything below
	// +checklocks:mu
	timeout time.Duration
	// +checklocks:mu
	lateWait time.Duration
	// +checklocks:mu
	pending map[string]*levelMatchRun
	// +checklocks:mu
	next uint64
}

type levelMatchRun struct {
	// guarded by LevelMatchClient.mu (checklocks cannot name another type's lock)
	stale []StaleGainCandidate
	// guarded by LevelMatchClient.mu (checklocks cannot name another type's lock)
	changed []GainChange
	// guarded by LevelMatchClient.mu (checklocks cannot name another type's lock)
	items []ItemVolume
	done  chan levelMatchAnswer
}

type levelMatchAnswer struct {
	stale   []StaleGainCandidate
	changed []GainChange
	items   []ItemVolume
	err     error
}

// NewLevelMatchClient subscribes to the gain-change answers on client. With a nil client every request is
// ErrUnavailable.
func NewLevelMatchClient(client *Client) *LevelMatchClient {
	c := &LevelMatchClient{client: client, timeout: DefaultAnswerTimeout, lateWait: LateAnswerWait, pending: map[string]*levelMatchRun{}}
	if client != nil {
		client.Subscribe(Subscription{
			Tags:    []string{"GAIN_STALE", "GAIN_ITEM", "GAIN_APPLIED", "ITEM_GAIN", "ITEM_GAIN_READ", "ERROR"},
			Owns:    c.owns,
			Handle:  c.handle,
			Invalid: c.invalid,
		})
	}
	return c
}

// SetLateWait changes how long a command is waited for after REAPER has read it.
func (c *LevelMatchClient) SetLateWait(wait time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.lateWait = wait
}

// SetTimeout changes how long a request waits for its answer.
func (c *LevelMatchClient) SetTimeout(timeout time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.timeout = timeout
}

// Apply asks REAPER to set every candidate's item volume (set_item_gain), in one undo block. A candidate GAIN_STALE reports is left untouched.
func (c *LevelMatchClient) Apply(ctx context.Context, candidates []GainCandidate) (ApplyGainResult, error) {
	got, err := c.request(ctx, "set_item_gain", candidates, func(candidate GainCandidate) []string {
		return []string{candidate.ItemGUID, candidate.TakeGUID, formatSeconds(candidate.GainDB), candidate.FindingID}
	})
	if err != nil {
		return ApplyGainResult{}, err
	}
	return ApplyGainResult{Changed: got.changed, Stale: got.stale}, nil
}

// Read asks REAPER what each candidate's item and take volumes are now (read_item_gain). It changes nothing; the candidates' GainDB is not sent.
func (c *LevelMatchClient) Read(ctx context.Context, candidates []GainCandidate) (ReadGainResult, error) {
	got, err := c.request(ctx, "read_item_gain", candidates, func(candidate GainCandidate) []string {
		return []string{candidate.ItemGUID, candidate.TakeGUID, candidate.FindingID}
	})
	if err != nil {
		return ReadGainResult{}, err
	}
	return ReadGainResult{Items: got.items, Stale: got.stale}, nil
}

// request writes the candidate list, sends command and collects the run's events up to its summary.
func (c *LevelMatchClient) request(ctx context.Context, command string, candidates []GainCandidate, row func(GainCandidate) []string) (levelMatchAnswer, error) {
	var none levelMatchAnswer
	if c.client == nil {
		return none, ErrUnavailable
	}
	if len(candidates) == 0 {
		return none, errors.New("no gain candidates were given")
	}
	runID, run, timeout, lateWait := c.open()
	defer c.close(runID)
	path, err := c.writePayload(runID, candidates, row)
	if err != nil {
		return none, err
	}
	defer c.client.Expect()()
	target, err := c.client.Send(command, []string{runID, path})
	if err != nil {
		return none, fmt.Errorf("could not send %s to REAPER: %w", command, err)
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	var got levelMatchAnswer
	select {
	case got = <-run.done:
	case <-timer.C:
		if c.client.Retract(target) {
			return none, ErrNoAnswer
		}
		// REAPER read the command, so wait for its answer, as Actions does: a gain change may be about to land, and a slow read is still wanted
		// (a match reads first, so giving up on it early would refuse a match a slow link could make).
		if got, err = awaitLate(ctx, run.done, lateWait); err != nil {
			// A read changes nothing, so it is not said to have maybe done something.
			if !waitsLate(command, nil) {
				return none, ErrNoAnswer
			}
			return none, err
		}
	case <-ctx.Done():
		if c.client.Retract(target) {
			return none, ctx.Err()
		}
		return none, fmt.Errorf("%w: %w", ErrAnswerLate, ctx.Err())
	}
	if got.err != nil {
		return none, got.err
	}
	return got, nil
}

// writePayload writes one row per candidate (row says which fields), refusing a candidate with no identity rather than sending REAPER a row it
// would silently drop.
func (c *LevelMatchClient) writePayload(runID string, candidates []GainCandidate, row func(GainCandidate) []string) (string, error) {
	var payload strings.Builder
	for _, candidate := range candidates {
		if candidate.ItemGUID == "" || candidate.FindingID == "" {
			return "", errors.New("every gain candidate needs an item and a finding id")
		}
		payload.WriteString(strings.Join(row(candidate), "|"))
		payload.WriteByte('\n')
	}
	path := filepath.Join(c.client.sessionDir, "gain_"+runID+".txt")
	if err := os.WriteFile(path, []byte(payload.String()), 0o600); err != nil {
		return "", fmt.Errorf("could not write the gain candidate list: %w", err)
	}
	return path, nil
}

func (c *LevelMatchClient) open() (string, *levelMatchRun, time.Duration, time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.next++
	runID := fmt.Sprintf("gan%d-%d", time.Now().UnixNano(), c.next)
	run := &levelMatchRun{done: make(chan levelMatchAnswer, 1)}
	c.pending[runID] = run
	return runID, run, c.timeout, c.lateWait
}

func (c *LevelMatchClient) close(runID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.pending, runID)
}

func (c *LevelMatchClient) owns(runID string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	_, ok := c.pending[runID]
	return ok
}

func (c *LevelMatchClient) handle(event Event) {
	switch event.Tag {
	case "ERROR":
		c.finish(event.RunID, levelMatchAnswer{err: errorAnswer(event)})
	case "GAIN_STALE":
		c.appendStale(event.RunID, StaleGainCandidate{FindingID: event.Fields[2], GUID: event.Fields[3], Reason: event.Fields[4]})
	case "GAIN_ITEM":
		c.appendChanged(event.RunID, GainChange{ItemGUID: event.Fields[2], BeforeVolume: numberAt(event.Fields, 3), AfterVolume: numberAt(event.Fields, 4)})
	case "ITEM_GAIN":
		c.appendItem(event.RunID, ItemVolume{ItemGUID: event.Fields[2], ItemVolume: numberAt(event.Fields, 3), TakeVolume: numberAt(event.Fields, 4)})
	case "GAIN_APPLIED", "ITEM_GAIN_READ":
		c.finish(event.RunID, levelMatchAnswer{})
	}
}

func (c *LevelMatchClient) appendStale(runID string, stale StaleGainCandidate) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if run, ok := c.pending[runID]; ok {
		run.stale = append(run.stale, stale)
	}
}

func (c *LevelMatchClient) appendChanged(runID string, change GainChange) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if run, ok := c.pending[runID]; ok {
		run.changed = append(run.changed, change)
	}
}

func (c *LevelMatchClient) appendItem(runID string, item ItemVolume) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if run, ok := c.pending[runID]; ok {
		run.items = append(run.items, item)
	}
}

// finish hands a run its answer, once, with the stale and changed candidates it accumulated. An empty run ID is a
// session-level problem (an ERROR with no run) and answers every request in flight, like Navigator.settle.
func (c *LevelMatchClient) finish(runID string, got levelMatchAnswer) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for id, run := range c.pending {
		if runID != "" && id != runID {
			continue
		}
		answer := got
		answer.stale = append([]StaleGainCandidate(nil), run.stale...)
		answer.changed = append([]GainChange(nil), run.changed...)
		answer.items = append([]ItemVolume(nil), run.items...)
		select {
		case run.done <- answer:
		default: // already answered
		}
	}
}

func (c *LevelMatchClient) invalid(event Event, reason error) {
	if event.RunID == "" {
		return
	}
	c.finish(event.RunID, levelMatchAnswer{err: fmt.Errorf("REAPER sent an answer this app could not read (%v): import the app's script from this app's REAPER folder again", reason)})
}

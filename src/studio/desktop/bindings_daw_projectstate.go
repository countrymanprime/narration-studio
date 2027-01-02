package main

import (
	"os"
	"time"

	"desktop/internal/dawport"
)

// DawProjectState tells the UI the DAW project as last saved against the live one: when the saved file was written,
// whether REAPER has edits it does not have, and the transport. Everything is read from what the host already has, through the Heartbeat role the resolver hands out (as daw_transport_changed is,
// bindings_daw_transport.go): the open .rpp and the edit counter from the heartbeat, and the file's modification time
// from a stat here, never from Lua. The wire schema, golden payloads, wireContracts row and mock live in src/studio/ui/src/api
// (docs/architecture/wire-contracts.md).

// DawProjectState answers {savedAt, unsavedChanges, playState, playPosition} (dawport.ProjectState). With no DAW, the
// heartbeat capability unavailable or turned off, or a DAW not answering, it is the idle payload: stopped, 0, null, false.
func (h *Host) DawProjectState() (string, error) {
	return encodeBinding(h.dawProjectState(), nil)
}

func (h *Host) dawProjectState() dawport.ProjectState {
	svc := h.services()
	if h.recordsInApp(svc) {
		h.observeUnsaved("", time.Time{}, 0, false)
		return dawport.NewProjectState(dawport.ProjectStateInput{Transport: dawport.Transport{Recording: svc.recorder.Recording()}, HasTransport: true})
	}
	resolver, _ := h.dawResolverFor(svc)
	in := dawport.ProjectStateInput{KeepsSavedProject: true}
	if svc.reachability == nil || !resolver.Support(dawport.CapHeartbeat).Available || !svc.reachability.Reachable() {
		h.observeUnsaved("", time.Time{}, 0, false)
		return dawport.NewProjectState(in)
	}
	heartbeat := dawport.Heartbeat(svc.reachability)
	path, _ := heartbeat.CurrentProject()
	var modTime time.Time
	if path != "" {
		if info, err := os.Stat(path); err == nil {
			modTime = info.ModTime()
			in.SavedAt = &modTime
		} else {
			path = ""
		}
	}
	count, counted := heartbeat.ChangeCount()
	// The tracker takes the first count it sees as saved, so an edit made before the host looked (a take recorded before the app started, or
	// while REAPER was not answering) is only REAPER's own flag's to tell (#3307).
	tracked := h.observeUnsaved(path, modTime, count, counted)
	// A heartbeat heard before the file was saved says nothing of the saved file: straight after a save it would still say unsaved.
	heard, dirty := heartbeat.Dirty()
	in.UnsavedChanges = tracked || (path != "" && dirty && heard.After(modTime))
	in.Transport, in.HasTransport = heartbeat.Transport()
	return dawport.NewProjectState(in)
}

// observeUnsaved feeds one look to the host's UnsavedTracker under h.mu.
func (h *Host) observeUnsaved(path string, savedAt time.Time, count int, counted bool) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.dawUnsavedTracker.Observe(path, savedAt, count, counted)
}

// observeDawProjectState is one tick of transcriptLoop (app.go): it reads the project state and drops it, so
// dawUnsavedTracker takes its baseline at launch and after each save as they happen, not only when a page next asks
// DawProjectState (an edit made before that first ask would otherwise become the baseline and read as saved).
func (h *Host) observeDawProjectState() {
	_ = h.dawProjectState()
}

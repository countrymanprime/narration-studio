package main

import (
	"path/filepath"
	"strings"

	"desktop/internal/dawport"
)

// daw_project_edited tells the UI the DAW project was edited: its payload is the heartbeat's change counter (REAPER's
// GetProjectStateChangeCount), which rises on every edit, saved or not, and restarts when a project opens, with whether another project is open than at the last tick (two projects can have the same count, #3583). The Editing page holds a table of where
// each word plays in the project (WorkspaceWordTimes) made at one count and asks for a new one when the count moves. Nothing is sent to the DAW: the
// counter is what the heartbeat already carries (as DawProjectState's unsaved flag is made from it).

// dawProjectEdited is the daw_project_edited payload.
type dawProjectEdited struct {
	ChangeCount    int  `json:"changeCount"`
	ProjectChanged bool `json:"projectChanged"`
}

// pollDawProjectEdited is one tick of transcriptLoop (app.go): it emits daw_project_edited when the counter or the open project differs from the last
// one it saw, and not at all while the DAW cannot be read.
func (h *Host) pollDawProjectEdited() {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	if svc.reachability == nil || !resolver.Support(dawport.CapHeartbeat).Available || !svc.reachability.Reachable() {
		return
	}
	count, counted := dawport.Heartbeat(svc.reachability).ChangeCount()
	if !counted {
		return
	}
	project, _ := dawport.Heartbeat(svc.reachability).CurrentProject()
	h.mu.Lock()
	// The same file in another case is the same project on Windows (as Reachability.Matches compares it).
	switched := h.dawEditSeen && !strings.EqualFold(filepath.Clean(project), filepath.Clean(h.dawEditProject))
	changed := !h.dawEditSeen || switched || count != h.dawEditCount
	h.dawEditCount, h.dawEditProject, h.dawEditSeen = count, project, true
	ctx := h.ctx
	h.mu.Unlock()
	if changed && ctx != nil {
		emitEvent("daw_project_edited", dawProjectEdited{ChangeCount: count, ProjectChanged: switched})
	}
}

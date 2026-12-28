package main

// holdProject keeps the open project attached until the returned func is called: a switch, a DAW change that rebuilds the services
// and an update restart are refused meanwhile (idleLockedFor). Take it before the services() snapshot, as `defer h.holdProject()()`,
// in anything that writes project data with no job of its own to show it is running (#60): a Story Bible edit or decision, the work
// after an import, and the start of a build or a reading session. Never call it while holding h.mu.
func (h *Host) holdProject() (release func()) {
	// Under the read lock, so a hold cannot land between a switch's check and its reconfigure.
	h.mu.RLock()
	defer h.mu.RUnlock()
	h.holds.Add(1)
	return func() { h.holds.Add(-1) }
}

// goRefreshCues refreshes the dialogue cues in the background, holding the project from before the caller returns.
func (h *Host) goRefreshCues(why string, chapterIDs ...string) {
	release := h.holdProject()
	h.goBackground(func() {
		defer release()
		h.refreshCuesInBackground(why, chapterIDs...)
	})
}

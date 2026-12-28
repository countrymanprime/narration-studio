package main

import (
	"context"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/transportsync"
)

// DawTransportSync and its live event daw_position_changed are the host's side of the Editing page's transport sync
// (docs/design/editing-daw-transport-sync.md). What each action does is internal/transportsync's; this file only gives it the launch's
// transport_sync support and role, and the project REAPER should have open. The wire schema, golden payloads, wireContracts rows and mock live in
// src/studio/ui/src/api (docs/architecture/wire-contracts.md).

// DawTransportSync runs one action on the DAW's transport: "cursor" puts the edit cursor at seconds, "play" starts the transport at seconds, "stop"
// stops it, "playRange" plays from seconds to until and has the DAW stop itself at until, and "watch" takes or renews the lease on the
// daw_position_changed stream (seconds is ignored by "stop" and "watch", until by all but "playRange"). The answer is a DawResult:
// the capability's own sentence when the resolver refuses it, a DAW that has another project open, a recording in progress, or a time that is not
// usable, each with nothing changed. It adds no undo step. For "play" and "playRange", chapterID names the chapter whose linked track the DAW plays
// alone: the host resolves the track from the chapter's link, the DAW selects it and solos it in place, and puts the narrator's selection, solos
// and mute back when the play ends. A chapter with no (or several) linked tracks, or whose track has no audio at the start, is refused with
// nothing changed and nothing played. An empty chapterID plays the project as it is.
func (h *Host) DawTransportSync(action string, seconds, until float64, chapterID string) (string, error) {
	svc := h.services()
	trackGUID := ""
	if chapterID != "" && (action == transportsync.ActionPlay || action == transportsync.ActionPlayRange) {
		links, err := chapterTrackLinksIn(svc)
		if err != nil {
			return encodeBinding(dawport.Refused("The app could not read which track this chapter is linked to, so it did not ask the DAW to play: "+err.Error()), nil)
		}
		guid, refusal := linkedTrackGUID(links, chapterID)
		if refusal != "" {
			return encodeBinding(dawport.Refused(refusal+" Nothing was played in the DAW."), nil)
		}
		trackGUID = guid
	}
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := transportSyncContext(action)
	defer cancel()
	same := func() bool {
		path := h.rememberSyncProject(svc)
		return path != "" && svc.reachability != nil && svc.reachability.Matches(path)
	}
	result := transportsync.Do(ctx, readAloudAdapterName(svc), resolver.Support(dawport.CapTransportSync), svc.transportSyncer, same, action, seconds, until, trackGUID)
	return encodeBinding(result, nil)
}

// transportSyncContext bounds one call of the transport. Each is waited for as long as a change: a play, a stop or a cursor move the DAW
// has read, and the watch, whose renewal taken back at the short wait read to the page as a refused lease and ended a play on a slow
// link (#3752). The watch changes nothing, so it is a bridge.PatientRead. A DAW gone quiet is seen by the page, from positions that stop.
func transportSyncContext(action string) (context.Context, context.CancelFunc) {
	base := context.Background()
	if action == transportsync.ActionWatch {
		base = bridge.PatientRead(base)
	}
	return context.WithTimeout(base, writeCommandTimeout)
}

// rememberSyncProject resolves the .rpp that is this book's project and keeps it for emitDawPosition; "" when the folder has none or several unchosen.
func (h *Host) rememberSyncProject(svc hostServices) string {
	path := ""
	if folder := svc.config.projectFolder; folder != "" {
		if selected, err := selectedProjectFile(folder, svc.settings); err == nil {
			path = selected
		}
	}
	h.dawSyncProject.mu.Lock()
	h.dawSyncProject.path = path
	h.dawSyncProject.mu.Unlock()
	return path
}

// emitDawPosition relays one streamed position as daw_position_changed. It runs on the bridge loop, so it only reads what is already in memory.
func (h *Host) emitDawPosition(position dawport.TransportPosition) {
	h.dawSyncProject.mu.Lock()
	path := h.dawSyncProject.path
	h.dawSyncProject.mu.Unlock()
	svc := h.services()
	same := path != "" && svc.reachability != nil && svc.reachability.Matches(path)
	emitEvent("daw_position_changed", transportsync.Payload(position, same))
}

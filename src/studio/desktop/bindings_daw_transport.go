package main

import (
	"encoding/json"

	"desktop/internal/dawport"
)

// daw_transport_changed tells the UI whether the DAW is playing or recording, read from the
// Heartbeat role the resolver hands out, so a consumer (the quiet booth) no longer needs the
// click-refreshed ReadAloudReaperState.recording. It is pushed only, like daw_capabilities_changed: there is no
// binding to read it, and the first tick after launch pushes the current value. The wire schema, golden payloads,
// wireContracts row and mock live in src/studio/ui/src/api (docs/architecture/wire-contracts.md).

// dawTransport is the payload {playing, recording, position?}: position (project seconds, as of the last heartbeat) only
// while playing or recording. With no transport to read (no DAW, the heartbeat capability unavailable or turned off, a DAW
// not answering, or an older bridge script), it is neither playing nor recording.
func (h *Host) dawTransport() map[string]any {
	svc := h.services()
	if h.recordsInApp(svc) {
		return builtinTransportPayload(svc.recorder.Recording())
	}
	resolver, _ := h.dawResolverFor(svc)
	var heartbeat dawport.Heartbeat
	if svc.reachability != nil {
		heartbeat = svc.reachability
	}
	return dawTransportPayload(resolver, heartbeat)
}

func dawTransportPayload(resolver *dawport.Resolver, heartbeat dawport.Heartbeat) map[string]any {
	payload := map[string]any{"playing": false, "recording": false}
	if heartbeat == nil || !resolver.Support(dawport.CapHeartbeat).Available {
		return payload
	}
	transport, ok := heartbeat.Transport()
	if !ok {
		return payload
	}
	payload["playing"], payload["recording"] = transport.Playing, transport.Recording
	if transport.Playing || transport.Recording {
		payload["position"] = transport.Position
	}
	return payload
}

// dawTransportChanged computes the payload and reports whether it differs from the last one it saw (a marshalled JSON
// comparison, as pollDawCapabilities does), recording it as the new last one.
func (h *Host) dawTransportChanged() (map[string]any, bool) {
	payload := h.dawTransport()
	encodedBytes, err := json.Marshal(payload)
	if err != nil {
		return payload, false
	}
	encoded := string(encodedBytes)
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := encoded != h.dawTransportSnapshot
	h.dawTransportSnapshot = encoded
	return payload, changed
}

// pollDawTransport is one tick of transcriptLoop (app.go): it emits daw_transport_changed only when the transport changed
// since the last tick. The bridge script sends a heartbeat at once when REAPER starts or stops playing or recording, so a
// change reaches the UI within one tick of that heartbeat.
func (h *Host) pollDawTransport() {
	payload, changed := h.dawTransportChanged()
	// The computer stays awake while any take records; this runs every tick, changed or not (wakelock_host.go).
	h.keepAwake()
	// A take started in the DAW itself stops a running check too.
	if changed && h.dawTransport()["recording"] == true {
		h.giveWayToTake()
	}
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if changed && ctx != nil {
		emitEvent("daw_transport_changed", payload)
	}
}

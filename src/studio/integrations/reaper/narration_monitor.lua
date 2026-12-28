-- Input monitoring for the Booth's lane (REAPER's I_RECMON), loaded by narration_ui_bridge.lua, which passes the shared helpers as the chunk
-- argument. The Booth records the narrator's voice, who needs to hear it, so arm_lane (narration_transport.lua) with its `monitor` argument
-- turns monitoring on for the lane it arms when the track has it off, through monitor_lane below. It reads the track list, the play state and the
-- open project, and writes only I_RECMON and its ledger file.
--
-- I_RECMON reads 0 (off), 1 (on) or 2 (on, but silent while recording: REAPER's "auto" tape mode). Only 0 is changed: a track the narrator
-- already monitors, in either way, is left exactly as it is, and is not ours to put back. Setting it adds no undo point, does not mark
-- the project unsaved and does not move the project's change count (REAPER 7.82 on Linux, docs/research/2026-11-16-booth-arms-and-monitors.md).
--
-- What was turned on is remembered (a row per track: its GUID and the value it had, always 0), and monitor_restore puts it back where the value
-- is still the one this file set (1): a track the narrator switched off or to auto meanwhile is theirs and is kept. The lane the Booth moved to
-- makes the earlier lane's row go back at once, so one voice at a time is monitored. A row is keyed by the track's GUID alone, which Save as
-- keeps and a new project never reuses; the one risk is a copy of a project with the same GUIDs open in another tab.
--
-- A row whose track is not in the project in front (another tab is in front, or the project is not open yet) becomes a ghost: it stays on the
-- ledger and is tried again whenever the project in front or its track count changes, on the bridge's tick, and is dropped once its track
-- resolves, whatever the track reads. At most MAX_ROWS rows are kept, the oldest dropped first, so a row for a deleted track cannot live forever.
--
-- The rows are also written to a file in REAPER's resource folder, so a REAPER closed while a lane was monitored is put right the first time this
-- bridge can: its first tick, or its first arm_lane with monitor or monitor_restore if one comes before it, as narration_transport.lua does for a
-- play, and never while REAPER records. Only a row of value 0 is accepted from the file, so a damaged file cannot write another value into a
-- track. A real REAPER crash with a lane monitored is pending (the harness reads a leftover file, not a killed process); see
-- docs/architecture/reaper-bridge.md.
--
-- monitor_restore answers MONITOR_RESTORED|run|restored|kept|waiting. While REAPER records, or a record_start is waiting for REAPER to report
-- recording, it touches nothing and answers waiting 1: the rows are put back on the first tick after the recording has stopped, so leaving the
-- Booth during a take neither cuts the narrator's monitoring nor leaves it on for good. What a waited restore did is never reported: no event
-- follows the stop. A second argument `cancel` only drops a restore that is waiting (the Booth was entered again during the take); any other second
-- argument is an ERROR and changes nothing.

local core = ...
local event = core.event

local LEDGER_FILE = 'narration_monitor_ledger.txt'
local ON = 1

local normalize_guid, find_track = core.normalize_guid, core.find_track
local function recording()
  return math.floor(reaper.GetPlayState() / 4) % 2 == 1
end

return function(registry)
  -- REAPER records, or a record_start has pressed record and waits for REAPER to say so: the take is not to be touched. A start the watch gave up on (#3610)
  -- is not waited for: its window has no end, so a restore held back by it could leave the monitoring on for good.
  local function busy()
    if recording() then
      return true
    end
    local take = registry.transport_recording and registry.transport_recording()
    return take ~= nil and not take.started
  end

  local ledger = core.track_ledger({ file = LEDGER_FILE, field = 'I_RECMON', set = ON })
  -- rows are the lanes this bridge monitored, ghosts the rows whose track was not in the project in front when they were tried.
  local state, put_back, add_ghosts = ledger.state, ledger.put_back, ledger.add_ghosts
  local persist, recover, claim = ledger.persist, ledger.recover, ledger.claim

  -- Turns monitoring on for `track` when it is off, after putting back the other lanes this file monitored. Answers 1 when it turned it on. The ledger
  -- is written first: nothing is switched when it cannot be (a REAPER that crashed with a lane on and no row would leave it on for good), except that a
  -- lane already on the ledger is turned on again.
  registry.monitor_lane = function(track)
    -- The Booth is entered again: a restore that waited for a recording to stop is not to take this lane's monitoring back.
    state.waiting = false
    recover()
    local guid = normalize_guid(reaper.GetTrackGUID(track))
    local mine, others = claim(guid)
    local needs = reaper.GetMediaTrackInfo_Value(track, 'I_RECMON') == 0
    local before = state.rows
    state.rows = { mine or (needs and { guid = guid, was = 0 }) or nil }
    local written = persist()
    if needs and not mine and not written then
      state.rows = before
      return 0
    end
    local _, _, left = put_back(others)
    if #left > 0 then
      add_ghosts(left)
      persist()
    end
    if needs then
      reaper.SetMediaTrackInfo_Value(track, 'I_RECMON', ON)
      return 1
    end
    return 0
  end

  -- Puts back what this file turned on, after reading a leftover the file may hold.
  local function release()
    recover()
    local restored, kept, left = put_back(state.rows)
    state.rows = {}
    add_ghosts(left)
    persist()
    return restored, kept
  end

  registry.register('monitor_restore', function(ctx, args)
    local run = args[1] or ''
    local mode = args[2] or ''
    if mode ~= '' and mode ~= 'cancel' then
      event(ctx.session_dir, 'ERROR', run, 'Unsupported monitor_restore argument.')
      return
    end
    if mode == 'cancel' then
      -- The Booth was entered again while a restore waited for a take: it is not to take the lane back when the take stops. Touches nothing else.
      state.waiting = false
      event(ctx.session_dir, 'MONITOR_RESTORED', run, 0, 0, 0)
      return
    end
    if busy() then
      state.waiting = #state.rows > 0
      event(ctx.session_dir, 'MONITOR_RESTORED', run, 0, 0, state.waiting and 1 or 0)
      return
    end
    state.waiting = false
    local restored, kept = release()
    event(ctx.session_dir, 'MONITOR_RESTORED', run, restored, kept, 0)
  end)

  -- Called by the tick loop once a tick: recovers the file, rewrites a ledger that could not be written, finishes a restore that waited for a
  -- recording to stop, and tries the ghosts again when the project in front or its track count has changed since they were last tried.
  registry.monitor_tick = function()
    if busy() then
      return
    end
    state.in_tick = true
    state.tick_wrote = false
    recover()
    ledger.retry_unsaved()
    if state.waiting then
      state.waiting = false
      release()
    end
    ledger.retry_ghosts()
    state.in_tick = false
  end
end

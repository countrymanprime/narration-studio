-- File-session adapter for the React-owned workspace of the app.
-- No UI lives here: this module only reads REAPER selection state, applies
-- take markers, and moves the edit cursor on commands from the Go host.
--
-- This file owns the command loop and the registry that dispatches to the
-- commands; every command lives in a feature file listed in FEATURE_FILES
-- (narration_cleanup.lua, narration_compare.lua, narration_line_identity.lua, narration_pickups.lua,
-- narration_render.lua, narration_project_state.lua, narration_retake_lanes.lua, narration_navigation.lua,
-- narration_track_state.lua, narration_transport.lua, narration_workspace.lua, narration_regions.lua,
-- narration_punch.lua, narration_track_select.lua, narration_track_create.lua, narration_tracks_read.lua, narration_master_render.lua, narration_takes.lua,
-- narration_roll.lua, narration_range.lua, narration_replace.lua, narration_media_file.lua, narration_undo.lua, narration_levels.lua,
-- narration_meters.lua, narration_voice_sample_region.lua, narration_save_project.lua, narration_solo_chapter.lua, narration_open_project.lua).
-- To add a command, put it in a new narration_<feature>.lua that returns
-- `function(registry)` and calls `registry.register(name, function(ctx, args) ... end)`,
-- list the file below and in scripts/release/reaper-files.mjs, and write its
-- harness tests. See docs/architecture/reaper-bridge.md.

local M = {}

-- The feature files, loaded once next to this file. A missing or broken one fails
-- the load, so the launcher reports it before it starts the app.
M.FEATURE_FILES = {
  'narration_cleanup.lua',
  'narration_compare.lua',
  'narration_level_normalize.lua',
  'narration_line_identity.lua',
  'narration_pickups.lua',
  'narration_render.lua',
  'narration_open_project.lua',
  'narration_project_state.lua',
  'narration_retake_lanes.lua',
  'narration_navigation.lua',
  'narration_track_state.lua',
  'narration_transport.lua',
  'narration_monitor.lua',
  'narration_workspace.lua',
  'narration_punch.lua',
  'narration_regions.lua',
  'narration_voice_sample_region.lua',
  'narration_track_select.lua',
  'narration_track_create.lua',
  'narration_tracks_read.lua',
  'narration_master_render.lua',
  'narration_takes.lua',
  'narration_roll.lua',
  'narration_range.lua',
  'narration_replace.lua',
  'narration_media_file.lua',
  'narration_levels.lua',
  'narration_meters.lua',
  'narration_undo.lua',
  'narration_preroll.lua',
  'narration_save_project.lua',
  'narration_solo_chapter.lua',
}

local function own_directory()
  local source = debug and debug.getinfo and debug.getinfo(1, 'S').source or ''
  local path = source:match('^@(.+)$')
  if not path then
    -- The launcher sits in this folder and is the running action, so its path names it.
    local _, action_path = reaper.get_action_context()
    path = action_path
  end
  return (path or ''):match('^(.*)[\\/][^\\/]-$') or '.'
end

local directory = own_directory()
local core = dofile(directory .. package.config:sub(1, 1) .. 'narration_bridge_core.lua')
M.brand = core.brand
local features = {}
for _, name in ipairs(M.FEATURE_FILES) do
  local chunk = assert(loadfile(core.join(directory, name)))
  local register = chunk(core)
  assert(type(register) == 'function', name .. ' must return function(registry)')
  features[#features + 1] = register
end

-- A registry holding every built-in command. Each call gives fresh feature state (the Transcript Compare runs).
function M.new_registry()
  local registry = core.new_registry()
  for _, register in ipairs(features) do
    register(registry)
  end
  registry.register('close', function(ctx)
    ctx.stop()
  end)
  return registry
end

-- How often the reachability heartbeat (PROJECT_STATUS) is appended, in reaper.time_precise() seconds: frequent enough that the Go host's own poll (transcriptLoop, 150ms) notices REAPER closing
-- quickly, rare enough not to grow events.log without bound over a long session.
M.HEARTBEAT_INTERVAL_SECONDS = 1.5
-- The least time between two reads of the track list revision that the edit counter asked for (the heartbeat function).
M.REVISION_MIN_SECONDS = 0.1

-- The bridge running in this REAPER publishes its session folder in a non-persistent ExtState, which every script in the same
-- REAPER reads and which is gone when REAPER closes, so the launcher action reuses it instead of starting a second loop
-- (the startup script starts one at every REAPER start). The marker file says the loop that wrote it has not stopped.
M.SESSION_SECTION, M.SESSION_KEY, M.RUNNING_FILE = core.brand.identity.reaperResourceFolder, 'session', 'bridge-running.txt'

-- The timing diagnostic (#2251, docs/research/reaper-bridge-performance.md), off unless the non-persistent ExtState
-- M.SESSION_SECTION / M.TIMING_KEY holds any value. On, the loop times each tick, the commands-folder listing and each
-- command, and every TIMING_REPORT_SECONDS appends one summary line to <session>/TIMING_FILE and REAPER's console. Off, it
-- reads the switch once every TIMING_CHECK_SECONDS and writes nothing. A line holds counts, milliseconds and the names of
-- registered commands only.
M.TIMING_KEY, M.TIMING_FILE = 'bridge_timing', 'bridge-timing.log'
M.TIMING_CHECK_SECONDS, M.TIMING_REPORT_SECONDS = 1, 10

local function new_timing(now)
  return { started = now, ticks = {}, listing_total = 0, listing_max = 0, commands = {} }
end
local function percentile(sorted, q)
  return sorted[math.min(#sorted, math.floor(q * #sorted) + 1)] or 0
end
local function timing_line(timing, now)
  local ticks, total = timing.ticks, 0
  table.sort(ticks)
  for _, value in ipairs(ticks) do
    total = total + value
  end
  local window = now - timing.started
  local parts = {
    os.date('!%Y-%m-%dT%H:%M:%SZ'),
    string.format('window_s=%.1f ticks=%d', window, #ticks),
    string.format(
      'tick_ms p50=%.3f p99=%.3f max=%.3f busy=%.2f%%',
      percentile(ticks, 0.5) * 1000,
      percentile(ticks, 0.99) * 1000,
      (ticks[#ticks] or 0) * 1000,
      window > 0 and 100 * total / window or 0
    ),
    string.format('listing_ms total=%.1f max=%.3f', timing.listing_total * 1000, timing.listing_max * 1000),
  }
  local names = {}
  for name in pairs(timing.commands) do
    names[#names + 1] = name
  end
  table.sort(names)
  for _, name in ipairs(names) do
    local command = timing.commands[name]
    parts[#parts + 1] = string.format('%s n=%d total_ms=%.1f max_ms=%.1f', name, command.n, command.total * 1000, command.max * 1000)
  end
  return table.concat(parts, ' ') .. '\n'
end

-- The session folder of the bridge loop running in this REAPER, or nil when none runs.
function M.live_session()
  local session_dir = reaper.GetExtState(M.SESSION_SECTION, M.SESSION_KEY)
  if session_dir == '' or not core.file_exists(core.join(session_dir, M.RUNNING_FILE)) then
    return nil
  end
  return session_dir
end

-- A new session folder under <resource path>/<launcher folder>/sessions, with its commands folder; the app finds the sessions there.
function M.new_session_dir()
  local root = core.join(core.join(reaper.GetResourcePath(), core.brand.identity.reaperResourceFolder), 'sessions')
  local session_dir = core.join(root, 'hub_' .. tostring(reaper.time_precise()):gsub('[%.]', ''))
  reaper.RecursiveCreateDirectory(core.join(session_dir, 'commands'), 0)
  return session_dir
end

function M.run(session_dir, registry)
  registry = registry or M.new_registry()
  local commands_dir, active = core.join(session_dir, 'commands'), true
  local running_file = core.join(session_dir, M.RUNNING_FILE)
  local marker = io.open(running_file, 'w')
  if marker then
    marker:write('1\n')
    marker:close()
  end
  reaper.SetExtState(M.SESSION_SECTION, M.SESSION_KEY, session_dir, false)
  local function withdraw()
    os.remove(running_file)
    if reaper.GetExtState(M.SESSION_SECTION, M.SESSION_KEY) == session_dir then
      reaper.DeleteExtState(M.SESSION_SECTION, M.SESSION_KEY, false)
    end
  end
  local ctx = {
    session_dir = session_dir,
    event = function(tag, ...)
      core.event(session_dir, tag, ...)
    end,
    stop = function()
      active = false
    end,
  }
  -- last_heartbeat_at is nil until the first tick, so the very first tick always sends one immediately: the app
  -- should not wait a full interval after REAPER starts before it can tell REAPER is running.
  local last_heartbeat_at = nil
  -- last_play_state is GetPlayState's value in the last heartbeat sent: a change (play, record, stop) sends one at once,
  -- so the host learns REAPER started recording without waiting out the interval.
  local last_play_state = nil
  -- The time the last heartbeat read, so checking the timing switch costs no clock read of its own; and the timing being
  -- collected, nil while the diagnostic is off.
  local last_now, timing, timing_checked_at = nil, nil, nil
  -- The track list's revision (narration_tracks_read.lua) in the last heartbeat sent, and the edit counter it was read at. The revision is
  -- read again when a heartbeat is due and, between two, on a tick where the edit counter has moved: a track added, renamed, moved or removed
  -- sends a heartbeat at once, so the host reads the list again then and at no other time. The read every interval catches a change the
  -- counter does not count (an edit a script makes outside an undo block).
  -- A source that moves the counter on every tick must not make every tick read the list: between two heartbeats the revision is read at most
  -- once every REVISION_MIN_SECONDS, and a counter move inside that wait is read when it ends.
  local last_revision, last_change_count, revision_read_at, last_dirty = '', nil, nil, nil
  local function heartbeat()
    local now = reaper.time_precise()
    last_now = now
    local play_state = reaper.GetPlayState()
    local change_count = reaper.APIExists('GetProjectStateChangeCount') and reaper.GetProjectStateChangeCount(0) or ''
    -- A heartbeat goes at once when the project is saved (the unsaved flag clears), so the host hears it straight away. An edit waits for the
    -- next one: a mute or an arm may mark the project changed and must not send a heartbeat each.
    local dirty = ''
    if reaper.APIExists('IsProjectDirty') then
      dirty = reaper.IsProjectDirty(0) ~= 0 and '1' or '0'
    end
    local due = not last_heartbeat_at
      or (now - last_heartbeat_at) >= M.HEARTBEAT_INTERVAL_SECONDS
      or play_state ~= last_play_state
      or (last_dirty == '1' and dirty == '0')
    local revision = last_revision
    local moved = change_count ~= last_change_count and (not revision_read_at or (now - revision_read_at) >= M.REVISION_MIN_SECONDS)
    if registry.tracks_revision and (due or moved) then
      -- A revision that cannot be read is sent empty, and the host then judges its list by age: the heartbeat itself must not stop for it.
      local ok, value = pcall(registry.tracks_revision)
      revision = ok and value or ''
      last_change_count, revision_read_at = change_count, now
    end
    if not due and revision == last_revision then
      return
    end
    last_heartbeat_at, last_play_state, last_revision, last_dirty = now, play_state, revision, dirty
    -- EnumProjects(-1, '') returns the active tab's path for a saved project and the exact empty string (never
    -- nil) for an unsaved one (spike S6, docs/reference/daw/reaper.md); the run field
    -- (second argument to ctx.event) is deliberately empty, the broadcast shape events.go's fan-out already
    -- delivers to every subscriber regardless of which run they own (Subscription.wants).
    local _, rpp = reaper.EnumProjects(-1, '')
    rpp = rpp or ''
    -- The fourth field is REAPER's edit counter (GetProjectStateChangeCount), appended for DAW chapter-track auto-sync,
    -- so the host can tell the project changed before it is saved. It is empty on a REAPER without the call,
    -- and wire.go treats it as optional, so an older script's three-field heartbeat still passes.
    -- The fifth and sixth fields are the transport: GetPlayState's bit field (1 playing, 2 paused, 4 recording)
    -- and GetPlayPosition in seconds. wire.go treats both as optional, so an older script's heartbeat still passes.
    local play_position = string.format('%.6f', reaper.GetPlayPosition() or 0)
    -- A seventh field, 1, only while the timing diagnostic is on: the host then writes its record-press timeline too
    -- (docs/research/record-press-timeline.md).
    -- The eighth field is the track list's revision, so the seventh is sent empty while the diagnostic is off.
    -- The ninth is REAPER's own unsaved flag (IsProjectDirty, #3307): the host's edit counter cannot tell what was already unsaved when it
    -- first looked. Empty on a REAPER without the call.
    ctx.event('PROJECT_STATUS', '', rpp, rpp == '' and '1' or '0', change_count, play_state, play_position, timing and '1' or '', revision, dirty)
  end
  local function check_timing()
    if not last_now or (timing_checked_at and last_now - timing_checked_at < M.TIMING_CHECK_SECONDS) then
      return
    end
    timing_checked_at = last_now
    if reaper.GetExtState(M.SESSION_SECTION, M.TIMING_KEY) == '' then
      timing = nil
    elseif not timing then
      timing = new_timing(reaper.time_precise())
    end
  end
  local function report_timing(started)
    local now = reaper.time_precise()
    timing.ticks[#timing.ticks + 1] = now - started
    if now - timing.started < M.TIMING_REPORT_SECONDS then
      return
    end
    local line = timing_line(timing, now)
    local handle = io.open(core.join(session_dir, M.TIMING_FILE), 'a')
    if handle then
      handle:write(line)
      handle:close()
    end
    reaper.ShowConsoleMsg(line)
    timing = new_timing(now)
  end
  local function tick()
    check_timing()
    local started = timing and reaper.time_precise()
    local names = core.command_files(commands_dir)
    if timing then
      local listing = reaper.time_precise() - started
      timing.listing_total, timing.listing_max = timing.listing_total + listing, math.max(timing.listing_max, listing)
    end
    for _, name in ipairs(names) do
      local path = core.join(commands_dir, name)
      local handle = io.open(path, 'r')
      -- A file that cannot be opened is already gone (a listing can be stale): nothing to run, nothing to report.
      if handle then
        local line = handle:read('*l') or ''
        handle:close()
        os.remove(path)
        local command = core.split(line, 8)
        if command[1] ~= '1' then
          ctx.event('ERROR', '', 'Unsupported hub protocol')
        else
          local handler = registry.lookup(command[2])
          if handler then
            local args = {}
            for index = 3, #command do
              args[#args + 1] = command[index]
            end
            local command_started = timing and reaper.time_precise()
            -- One append for everything the command answers (narration_bridge_core.lua, batched).
            core.batched(handler, ctx, args)
            if timing then
              local spent = reaper.time_precise() - command_started
              local entry = timing.commands[command[2]] or { n = 0, total = 0, max = 0 }
              entry.n, entry.total, entry.max = entry.n + 1, entry.total + spent, math.max(entry.max, spent)
              timing.commands[command[2]] = entry
            end
          else
            ctx.event('ERROR', command[3] or '', 'Unsupported workspace command')
          end
        end
      end
    end
    heartbeat()
    -- A host that holds a watch lease (watch_transport, narration_transport.lua) is sent the transport as it changes.
    if registry.transport_watch_tick then
      registry.transport_watch_tick(ctx)
    end
    -- After the transport's tick: a play's isolation is put right first (narration_solo_chapter.lua).
    if registry.solo_chapter_tick then
      registry.solo_chapter_tick()
    end
    if registry.monitor_tick then
      registry.monitor_tick()
    end
    if timing then
      report_timing(started)
    end
    if active then
      reaper.defer(tick)
    else
      withdraw()
    end
  end
  reaper.defer(tick)
end

return M

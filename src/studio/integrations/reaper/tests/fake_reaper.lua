-- A fake `reaper` API table for the bridge harness: an in-memory project (tracks, items, takes, markers, regions,
-- item extension data, an undo log, a `defer` queue) exposing only the ReaScript functions the the app
-- scripts call. It mimics REAPER's return shapes (for example `EnumProjectMarkers3` returns idx + 1, `P_EXT` reads
-- return `false, ''` for a missing key), so a test drives the same code path REAPER would. It does not model audio.
--
-- Directory primitives that Lua's standard library lacks (`EnumerateFiles`, `RecursiveCreateDirectory`) come from
-- the `host` table the Python runner injects (see run_lua_tests.py).

local Fake = {}
Fake.__index = Fake

local function native_color(r, g, b)
  -- REAPER on Windows packs BGR; the bridge adds the custom-colour flag itself.
  return r + g * 256 + b * 65536
end

local function make_guid(n)
  return string.format('{%08X-0000-4000-8000-%012X}', n, n)
end

local function by_position(a, b)
  return a.pos < b.pos
end

function Fake.new(host)
  local self = setmetatable({}, Fake)
  self.host = host
  self.project_path = ''
  self.tracks = {}
  self.items = {}
  self.markers = {}
  self.cursor = 0
  self.undo = {}
  self.arrange_updates = 0
  self.listing_cache = {}
  self.stale_names = {}
  self.open_undo_blocks = 0
  self.deferred = {}
  self.missing_api = {}
  self.next_guid = 1
  self.calls = {}
  self.render_info = {}
  self.render_info_string = {}
  -- GetProjectStateChangeCount(0) - REAPER's own coarse edit counter (narration_project_state.lua). Starts at 0,
  -- like a freshly opened project; a test bumps it directly (`s.fake.change_count = s.fake.change_count + 1`) to
  -- model an edit, the way REAPER increments it on any change.
  self.change_count = 0
  -- The change count the project file holds (IsProjectDirty is false when they match); a save sets it. A test sets
  -- save_fails to model a file REAPER cannot write: the save does nothing and the project stays dirty.
  self.saved_count = 0
  -- Transport and loop state (narration_navigation.lua). A new project has an empty time selection and loop range
  -- (both 0..0), repeat off and the transport stopped. The time selection and the loop points are kept apart unless a
  -- test sets linked_loop: REAPER 7.80 links them by default (seen in a real REAPER 7.80 check) but the link is a preference, so a
  -- bridge that wants repeat to loop a window must set both, and the unlinked fake proves it does.
  -- play_state is GetPlayState's bit field: 1 playing, 2 paused, 4 recording.
  self.time_selection = { 0, 0 }
  self.loop_points = { 0, 0 }
  self.repeat_on = 0
  self.play_state = 0
  -- GetPlayPosition (narration_track_state.lua): the what-you-hear position, set by a test.
  self.play_position = 0
  -- GetPlayPosition2 (narration_punch.lua): the position being processed, which REAPER documents as the one that has
  -- not yet passed the audio device's output latency. Spike S4 decides which of the two anchors a word; both are read.
  self.play_position2 = 0
  -- GetAudioDeviceInfo('IDENT_IN'): the open input device's name; nil when the device is closed (REAPER answers false).
  self.audio_input = nil
  -- GetAudioDeviceInfo('IDENT_OUT'): the open output device's name; nil when the device is closed.
  self.audio_output = nil
  -- GetInputChannelName(index): the open input device's channel names, 1-based here; nil past the last channel.
  self.input_channels = {}
  -- REAPER's configuration variables, by name, as the text get_config_var_string answers (narration_roll.lua reads
  -- autoxfade). A name a test leaves unset reads as `false, ''`. Nothing in the fake writes them.
  self.config = {}
  self.exit_handlers = {}
  -- Previews of files on disk (narration_media_file.lua): every CF_CreatePreview, in order, as
  -- { source, values, playing, stopped, gone }. media_lengths is GetMediaSourceLength by file path (a path left out is
  -- 0 seconds long); unreadable_sources names files PCM_Source_CreateFromFile answers nil for. Modelled on the reference text
  -- (SWS's ReaScript.cpp and the REAPER SDK's reaper_plugin_functions.h, read on GitHub on 2026-10-12), not on a run in REAPER
  -- (pending the QA pass, #1495).
  self.previews = {}
  self.media_lengths = {}
  self.unreadable_sources = {}
  self.sources_created = 0
  self.sources_destroyed = 0
  -- The master track (GetMasterTrack): not in self.tracks, as REAPER keeps it out of CountTracks/GetTrack. Its GUID is
  -- fixed so it never shifts the GUIDs the other tests' tracks and items get.
  self.master = { name = 'MASTER', items = {}, guid = '{0000FFFF-0000-4000-8000-00000000FFFE}', armed = false }
  -- The Main section of REAPER's action list, in enumeration order: { id = command ID, name = action-list text }.
  -- Starts with a few real native actions (IDs confirmed in REAPER 7.80 by the S5 spike) so a lookup has to skip
  -- past non-matching entries; a test adds more with Fake:add_action.
  self.actions = {
    { id = 40012, name = 'Item: Split items at edit or play cursor (select right)' },
    { id = 40209, name = 'Item: Apply track/take FX to items' },
    { id = 42230, name = 'File: Render project, using the most recent render settings, auto-close render dialog' },
  }
  -- What kbd_getTextFromCmd answers per command ID, as REAPER 7.82 named them (docs/research/reaper-item-fx-dialog-2026-10-24.md).
  self.action_texts = { [40638] = 'Item: Show FX chain for item take' }
  self.reaper = self:build_api()
  return self
end

-- Model builders ---------------------------------------------------------------------------------------------------

function Fake:new_guid()
  local guid = make_guid(self.next_guid)
  self.next_guid = self.next_guid + 1
  return guid
end

-- A track's record arm (I_RECARM) is `track.armed`; its record input (I_RECINPUT) is `track.rec_input`, 0 when unset;
-- its mute (B_MUTE) is `track.muted` and its extension data (P_EXT) `track.ext`.
function Fake:new_track(name, selected)
  return { name = name or 'Track', selected = selected or false, items = {}, guid = self:new_guid(), armed = false, muted = false, ext = {} }
end

-- Adds a hardware output send (volume as a linear gain, 1.0 by default) to a track, the master by default.
function Fake:add_hw_output(volume, track)
  track = track or self.master
  track.hw_outs = track.hw_outs or {}
  track.hw_outs[#track.hw_outs + 1] = { vol = volume or 1.0 }
  return track.hw_outs[#track.hw_outs]
end

-- A send from one track to another (master_chain_read, #2995): one record kept in from.sends and in to.receives, as REAPER
-- answers one route from both ends (category 0 on the sender, -1 on the receiver). Fields as GetTrackSendInfo_Value names them
-- (B_MUTE, B_PHASE, B_MONO, D_VOL, D_PAN, I_SENDMODE, I_SRCCHAN, I_DSTCHAN), unity and post-fader by default. Modelled on the
-- ReaScript reference text, not on a run in REAPER (pending the owner's pass on #2995).
function Fake:add_send(from, to, fields)
  local send = { mute = 0, phase = 0, mono = 0, vol = 1.0, pan = 0, mode = 0, src = 0, dst = 0 }
  for key, value in pairs(fields or {}) do
    send[key] = value
  end
  from.sends = from.sends or {}
  from.sends[#from.sends + 1] = send
  to.receives = to.receives or {}
  to.receives[#to.receives + 1] = send
  return send
end

function Fake:add_track(name, selected)
  local track = self:new_track(name, selected)
  self.tracks[#self.tracks + 1] = track
  return track
end

-- Puts a track in fixed item lane mode (I_FREEMODE 2) with `count` lanes. `plays` is the lane play state per lane
-- (0-based, REAPER's C_LANEPLAYS: 0 silent, 1 plays exclusively, 2 plays with others); every lane plays (2) when it
-- is omitted, which is what REAPER 7.80 read back after placing retakes on lanes in spike S7.
function Fake:set_fixed_lanes(track, count, plays)
  track.free_mode = 2
  track.lane_count = count
  track.lane_plays = {}
  for lane = 0, count - 1 do
    track.lane_plays[lane] = plays and plays[lane + 1] or 2
  end
end

-- opts: position, length, selected, guid, source (file name; nil = no take), startoffs, playrate, midi, notes,
-- take_name, lane (the item's fixed lane, I_FIXEDLANE; 0 when omitted)
function Fake:add_item(track, opts)
  opts = opts or {}
  local item = {
    track = track,
    position = opts.position or 0,
    length = opts.length or 1,
    selected = opts.selected or false,
    guid = opts.guid or self:new_guid(),
    ext = {},
    notes = opts.notes or '',
    takes = {},
    lane = opts.lane or 0,
    muted = opts.muted or false,
    fadein = opts.fadein or 0,
    fadeout = opts.fadeout or 0,
  }
  if opts.source or opts.midi then
    item.takes[1] = {
      item = item,
      source = { file = opts.source or '' },
      startoffs = opts.startoffs or 0,
      playrate = opts.playrate == nil and 1 or opts.playrate,
      midi = opts.midi or false,
      name = opts.take_name or '',
      markers = {},
      ext = {},
      guid = opts.take_guid or self:new_guid(),
    }
  end
  track.items[#track.items + 1] = item
  table.sort(track.items, function(a, b)
    return a.position < b.position
  end)
  self.items[#self.items + 1] = item
  return item
end

function Fake:add_region(first, last, name)
  self:insert_marker({ is_region = true, pos = first, rgnend = last, name = name, color = 0 })
end

-- Markers and regions are numbered separately (REAPER 7.80: marker 1 and region 1 can both exist).
function Fake:insert_marker(marker)
  local used = {}
  for _, existing in ipairs(self.markers) do
    if existing.is_region == marker.is_region then
      used[existing.index] = true
    end
  end
  local index = 1
  while used[index] do
    index = index + 1
  end
  marker.index = index
  self.markers[#self.markers + 1] = marker
  table.sort(self.markers, by_position)
  return index
end

-- Splits an item at `at` (project seconds) the way REAPER does: the new right half is a new item with a new GUID,
-- and both halves keep the extension data. Returns the right half.
function Fake:split_item(item, at)
  local file = item.takes[1] and item.takes[1].source.file
  local right = self:add_item(item.track, { position = at, length = item.position + item.length - at, source = file })
  item.length = at - item.position
  for key, value in pairs(item.ext) do
    right.ext[key] = value
  end
  return right
end

-- Lists `name` in `directory` although the file is gone, the way a cached REAPER listing does after a file was removed.
function Fake:add_stale_listing(directory, name)
  self.stale_names[directory] = self.stale_names[directory] or {}
  table.insert(self.stale_names[directory], name)
end

-- Adds an action to the Main section of the action list (a native action, or a script such as
-- "Script: Magnolius_DeClick.lua" once the narrator has loaded it).
function Fake:add_action(id, name)
  self.actions[#self.actions + 1] = { id = id, name = name }
end

-- The parameters a loaded FX has: a copy of fake.fx_param_template when a test sets one, else a gain in dB (continuous),
-- a mix from 0 to 1 and a mode with whole steps.
function Fake:fx_params()
  local template = self.fx_param_template
    or {
      { name = 'Gain', value = 0, min = -24, max = 24, unit = ' dB' },
      { name = 'Mix', value = 1, min = 0, max = 1 },
      { name = 'Mode', value = 0, min = 0, max = 3, step = 1 },
    }
  local out = {}
  for index, param in ipairs(template) do
    local copy = {}
    for key, value in pairs(param) do
      copy[key] = value
    end
    out[index] = copy
  end
  return out
end

-- Makes `APIExists(name)` answer false, the way an older REAPER lacks a newer function.
function Fake:remove_api(name)
  self.missing_api[name] = true
end

-- Mirrors what the S5 spike observed in a real REAPER (docs/reference/daw/reaper.md): reading
-- RENDER_TARGETS predicts one file per region, named `<folder>/<region name>.wav`, only when RENDER_PATTERN is
-- literally "$region" and RENDER_BOUNDSFLAG is 3 ("all regions"); any other configuration predicts nothing.
--
-- For render_with_fx (narration_master_render.lua), custom time bounds (RENDER_BOUNDSFLAG 0) with a plain pattern (no
-- `$` wildcard) predict the one file `<folder>/<pattern>.<render_ext>`: render_ext is "wav" unless a test sets it, to
-- model a narrator whose last-used render format is not WAV. (Not yet checked in REAPER: the owner's scripted pass,
-- #510, records what RENDER_TARGETS answers for custom bounds.)
function Fake:render_targets()
  local folder = self.render_info_string['RENDER_FILE'] or ''
  local pattern = self.render_info_string['RENDER_PATTERN'] or ''
  if self.render_info['RENDER_BOUNDSFLAG'] == 0 and pattern ~= '' and not pattern:find('$', 1, true) then
    return folder .. '/' .. pattern .. '.' .. (self.render_ext or 'wav')
  end
  if pattern ~= '$region' or self.render_info['RENDER_BOUNDSFLAG'] ~= 3 then
    return ''
  end
  local names = {}
  for _, marker in ipairs(self.markers) do
    if marker.is_region then
      names[#names + 1] = folder .. '/' .. marker.name .. '.wav'
    end
  end
  return table.concat(names, ';')
end

-- What action 42230 does in the fake (Main_OnCommand, below): one entry in fake.renders, and a file per target.
function Fake:render()
  self.renders = self.renders or {}
  local targets = self:render_targets()
  self.renders[#self.renders + 1] = {
    targets = targets,
    boundsflag = self.render_info['RENDER_BOUNDSFLAG'],
    startpos = self.render_info['RENDER_STARTPOS'],
    endpos = self.render_info['RENDER_ENDPOS'],
    settings = self.render_info['RENDER_SETTINGS'],
    addtoproj = self.render_info['RENDER_ADDTOPROJ'],
  }
  if self.render_writes_nothing then
    return
  end
  for target in targets:gmatch('([^;]+)') do
    local handle = io.open(target, 'wb')
    if handle then
      handle:write('RIFF....WAVE')
      handle:close()
    end
  end
end

-- Recording ------------------------------------------------------------------------------------------------------

-- REAPER starts recording on the armed tracks from the edit cursor. What the project held then is kept, so the stop's
-- undo point can put it back. A recording is not an item until it stops (docs/reference/daw/reaper.md).
function Fake:begin_recording()
  local armed = {}
  for _, track in ipairs(self.tracks) do
    if track.armed then
      armed[#armed + 1] = track
    end
  end
  self.play_state = 5
  local spans = {}
  for _, track in ipairs(armed) do
    -- A span armed at the start has no `from` of its own: it starts at the recording's position.
    spans[#spans + 1] = { track = track }
  end
  self.recording_from = { snapshot = self:snapshot(), position = self.cursor, tracks = armed, spans = spans }
end

-- How long after an arm switched during a take the newly armed track starts recording: 64 ms, three 1024-frame blocks at
-- 48 kHz (docs/research/2026-10-30-booth-sub-track-recording.md, section 6a, row 7).
local ARM_SWITCH_GAP = 0.064

-- A track armed or disarmed while REAPER records (row 7): a disarmed track's recording ends at the play position, and an
-- armed one starts recording ARM_SWITCH_GAP after it. Both become items at the stop.
function Fake:arm_during_recording(track, on)
  local from = self.recording_from
  for _, span in ipairs(from.spans) do
    if span.track == track and not span['until'] then
      if not on then
        span['until'] = self.play_position
      end
      return
    end
  end
  if on then
    from.spans[#from.spans + 1] = { track = track, from = self.play_position + ARM_SWITCH_GAP }
  end
end

-- A stop, from the Stop button, a second CSurf_OnRecord or (stop_recording called by a test) the narrator in REAPER.
-- REAPER 7.82 made each armed track's recording an item (fake.record_seconds long, 1 s unless a test sets it), added one
-- undo point labelled "Recorded media" and raised the change count by one; one Undo took the items away
-- (docs/research/reaper-recording-undo-2026-10-23.md). A recording that leaves nothing, with no track armed, adds no point.
function Fake:stop_recording()
  local from = self.recording_from
  self.recording_from = nil
  self.play_state = 0
  if not from or #from.spans == 0 then
    return
  end
  local stop = from.position + (self.record_seconds or 1)
  for _, span in ipairs(from.spans) do
    local starts, ends = span.from or from.position, span['until'] or stop
    self:add_item(span.track, { position = starts, length = math.max(0, ends - starts), source = 'recorded.wav' })
  end
  self.undo[#self.undo + 1] = { label = 'Recorded media', snapshot = from.snapshot }
  self.change_count = self.change_count + 1
end

-- Deferred queue --------------------------------------------------------------------------------------------------

-- Runs every function queued at the time of the call once (one REAPER "frame"). Functions queued while running
-- wait for the next call, exactly like reaper.defer.
function Fake:pump()
  if self.record_pending then
    self.record_pending = self.record_pending - 1
    if self.record_pending <= 0 then
      self.record_pending = nil
      self:begin_recording()
    end
  end
  local queue = self.deferred
  self.deferred = {}
  for _, fn in ipairs(queue) do
    fn()
  end
  -- The SWS reference: a preview is destroyed at the end of a defer cycle once playback finished or was never started with
  -- CF_Preview_Play. Its pointer is then invalid, which the fake shows as CF_Preview_GetValue answering false.
  for _, preview in ipairs(self.previews) do
    if preview.finished or not preview.playing then
      preview.gone = true
    end
  end
end

-- Ends a preview the way playback reaching the end of the file does: SWS destroys it at the end of the cycle.
function Fake:finish_preview(preview)
  preview.finished = true
end

-- Ends the script the way REAPER does when the narrator terminates it or quits: every reaper.atexit handler runs once.
function Fake:exit()
  local handlers = self.exit_handlers
  self.exit_handlers = {}
  for _, fn in ipairs(handlers) do
    fn()
  end
end

-- The transport buttons pressed, in order (OnPlayButton, OnStopButton).
function Fake:transport_calls()
  local out = {}
  for _, call in ipairs(self.calls) do
    if call.name == 'OnPlayButton' or call.name == 'OnStopButton' then
      out[#out + 1] = call.name
    end
  end
  return out
end

-- The tracks and items with the values an edit changes (position, length, track, mute, fades, names, extension data),
-- and each take's FX list, each FX's parameter values and enabled state, extension data and volume envelope (apply_fx_range,
-- remove_fx_range, fx_range_set_param, fx_range_bypass and reduce_range_gain change them inside their block). The rest of a
-- take is kept by reference: no command here changes it inside an undo block a test then undoes.
function Fake:snapshot()
  local copy = function(t)
    local out = {}
    for key, value in pairs(t) do
      out[key] = value
    end
    return out
  end
  local shot = { tracks = copy(self.tracks), items = copy(self.items), track_state = {}, item_state = {}, take_state = {} }
  for _, track in ipairs(self.tracks) do
    shot.track_state[track] = { items = copy(track.items), name = track.name, muted = track.muted, ext = copy(track.ext or {}) }
  end
  for _, item in ipairs(self.items) do
    shot.item_state[item] = {
      position = item.position,
      length = item.length,
      track = item.track,
      muted = item.muted,
      fadein = item.fadein,
      fadeout = item.fadeout,
      takes = copy(item.takes),
      active_index = item.active_index or false,
    }
    for _, take in ipairs(item.takes) do
      local fx_state = {}
      for _, fx in ipairs(take.fx or {}) do
        local values = {}
        for index, param in ipairs(fx.params or {}) do
          values[index] = param.value
        end
        fx_state[#fx_state + 1] = { fx = fx, enabled = fx.enabled, values = values }
      end
      shot.take_state[take] = {
        fx = copy(take.fx or {}),
        fx_state = fx_state,
        ext = copy(take.ext or {}),
        volume_env = take.volume_env or false,
        env_points = take.volume_env and copy(take.volume_env.points) or false,
      }
    end
  end
  return shot
end

-- Undo the last undo block the way the REAPER reference describes Undo: every track and item as it was when the block
-- opened, the tracks and items it added gone. (REAPER also replaces the item objects, which a test re-resolves by GUID;
-- the fake keeps them.) Returns the block's label.
function Fake:undo_last_block()
  local entry = table.remove(self.undo)
  assert(entry and entry.snapshot, 'fake reaper: no undo block to undo')
  self:restore(entry.snapshot)
  return entry.label
end

-- Puts back the tracks and items a snapshot (Fake:snapshot) holds.
function Fake:restore(shot)
  self.tracks, self.items = shot.tracks, shot.items
  for track, state in pairs(shot.track_state) do
    track.items, track.name, track.muted, track.ext = state.items, state.name, state.muted, state.ext
  end
  for item, state in pairs(shot.item_state) do
    for key, value in pairs(state) do
      item[key] = value
    end
  end
  for take, state in pairs(shot.take_state) do
    take.fx, take.ext = state.fx, state.ext
    for _, saved in ipairs(state.fx_state) do
      saved.fx.enabled = saved.enabled
      for index, value in ipairs(saved.values) do
        saved.fx.params[index].value = value
      end
    end
    take.volume_env = state.volume_env or nil
    if take.volume_env then
      take.volume_env.points = state.env_points
    end
  end
end

function Fake:undo_labels()
  local labels = {}
  for _, entry in ipairs(self.undo) do
    labels[#labels + 1] = entry.label
  end
  return labels
end

-- REAPER enumerates project items by track, then by position; a test that adds them in another order must not see
-- insertion order.
function Fake:ordered_items()
  local out = {}
  for _, track in ipairs(self.tracks) do
    for _, item in ipairs(track.items) do
      out[#out + 1] = item
    end
  end
  return out
end

-- The undo label REAPER gives a change to an item's take FX: "Item on track <n> <track name>" (REAPER 7.82).
function Fake:fx_item_label(take)
  local track = take.item.track
  for index, candidate in ipairs(self.tracks) do
    if candidate == track then
      return 'Item on track ' .. index .. ' ' .. tostring(track.name)
    end
  end
  return 'Item'
end

-- The narrator picks a plug-in in REAPER's open "Add FX to Item" browser and clicks Add (REAPER 7.82,
-- docs/research/reaper-item-fx-dialog-2026-10-24.md): the plug-in is appended to the take the browser opened for, the chain
-- window opens on it, and REAPER adds its own undo point. `name` is the FX name as TakeFX_GetFXName reads it.
function Fake:choose_fx(name)
  local take = assert(self.fx_browser, 'no Add FX browser is open').take
  self.fx_browser = nil
  take.fx = take.fx or {}
  take.fx[#take.fx + 1] = { name = name, guid = self:new_guid(), enabled = true, params = self:fx_params() }
  take.chain_visible = #take.fx - 1
  self.undo[#self.undo + 1] = { label = 'Add FX: ' .. self:fx_item_label(take) .. ': ' .. name:gsub('^%w+: ', ''):gsub(' %(.*%)$', '') }
end

-- The narrator clicks Cancel in the Add FX browser: nothing changes and no undo point is added.
function Fake:cancel_fx_browser()
  self.fx_browser = nil
end

function Fake:selected_items()
  local out = {}
  for _, item in ipairs(self:ordered_items()) do
    if item.selected then
      out[#out + 1] = item
    end
  end
  return out
end

function Fake:selected_tracks()
  local out = {}
  for _, track in ipairs(self.tracks) do
    if track.selected then
      out[#out + 1] = track
    end
  end
  return out
end

-- The API table ---------------------------------------------------------------------------------------------------

function Fake:add_project_api(api)
  local fake = self
  function api.APIExists(name)
    return api[name] ~= nil and not fake.missing_api[name]
  end
  -- Project tabs. The tab in front is fake.front_tab (the fake itself until a test switches or adds one) with fake.project_path; the
  -- others are fake.background, each { id =, path = }. EnumProjects(-1) answers the front one, 0.. every tab.
  function api.EnumProjects(index, _)
    local front = fake.front_tab or fake
    if index == -1 then
      return front, fake.project_path
    end
    if index == 0 then
      return front, fake.project_path
    end
    local tab = (fake.background or {})[index]
    if tab then
      return tab.id, tab.path
    end
    return nil, ''
  end
  local function to_background()
    fake.background = fake.background or {}
    fake.background[#fake.background + 1] = { id = fake.front_tab or fake, path = fake.project_path }
  end
  function api.SelectProjectInstance(project)
    fake.calls[#fake.calls + 1] = { name = 'SelectProjectInstance' }
    for index, tab in ipairs(fake.background or {}) do
      if tab.id == project then
        table.remove(fake.background, index)
        to_background()
        fake.front_tab, fake.project_path = tab.id, tab.path
        return
      end
    end
  end
  -- Main_openProject(name) loads into the tab in front. open_fails models a file REAPER cannot read.
  function api.Main_openProject(name)
    fake.calls[#fake.calls + 1] = { name = 'Main_openProject', file = name, replaced = fake.project_path }
    if not fake.open_fails then
      fake.project_path = (name:gsub('^noprompt:', ''))
    end
  end
  function fake.new_tab()
    if not fake.new_tab_fails then
      to_background()
      fake.front_tab, fake.project_path = {}, ''
    end
  end
  function api.GetResourcePath()
    return fake.resource_path or ''
  end
  -- get_config_var_string(name): `true, value` for a known variable, `false, ''` otherwise. The ReaScript reference
  -- says it returns the variable "as string"; how REAPER formats an integer variable is not run (narration_roll.lua).
  function api.get_config_var_string(name)
    local value = fake.config[name]
    if value == nil then
      return false, ''
    end
    return true, value
  end
  -- TimeMap_GetTimeSigAtTime(proj, time): the time signature's numerator and denominator and the tempo in quarter notes a minute;
  -- one tempo for the whole project here (fake.timesig, 4/4 at 120 unless a test sets it), REAPER 7.82's default.
  function api.TimeMap_GetTimeSigAtTime(_, _)
    local sig = fake.timesig or { 4, 4, 120 }
    return sig[1], sig[2], sig[3]
  end
  -- GetProjectLength(proj): the end of the last item, from the items the fake holds. A recording in progress is not
  -- an item yet, as in REAPER (docs/reference/daw/reaper.md, "Media sources and recording").
  function api.GetProjectLength(_)
    local last = 0
    for _, item in ipairs(fake.items) do
      last = math.max(last, (item.position or 0) + (item.length or 0))
    end
    return last
  end
  function api.GetProjectStateChangeCount(_)
    return fake.change_count
  end
  -- IsProjectDirty(proj): non-zero while the project has edits its file lacks.
  function api.IsProjectDirty(_)
    return fake.change_count ~= fake.saved_count and 1 or 0
  end
  -- Main_SaveProject(proj, forceSaveAsIn): saves to the project's own file. A project that was never saved has none, and REAPER
  -- opens a file dialog and waits for the narrator, which the fake records as dialog_opened and then leaves unsaved.
  function api.Main_SaveProject(_, force_save_as)
    fake.calls[#fake.calls + 1] = { name = 'Main_SaveProject', force_save_as = force_save_as }
    if fake.project_path == '' then
      fake.dialog_opened = true
    elseif not fake.save_fails then
      fake.saved_count = fake.change_count
      fake.saves = (fake.saves or 0) + 1
    end
  end
  function api.get_action_context()
    return true, fake.action_path or '', 0, 0, 0, 0
  end
  function api.GetOS()
    return fake.os_name or 'Win64'
  end
  function api.time_precise()
    fake.clock = (fake.clock or 1000) + (fake.clock_step or 1)
    return fake.clock
  end
  -- ExtState with persist false: one value per section and key, shared by every script in this REAPER and gone when it
  -- closes; an unset key reads ''. Seen in REAPER 7.82 (docs/research/reaper-startup-bridge-2026-10-23.md): a script started
  -- later read the value __startup.lua set. Persisted ExtState (reaper-extstate.ini) is not modelled; the bridge never uses it.
  fake.ext_state = fake.ext_state or {}
  function api.SetExtState(section, key, value, _)
    fake.ext_state[section .. '\0' .. key] = tostring(value)
  end
  function api.GetExtState(section, key)
    return fake.ext_state[section .. '\0' .. key] or ''
  end
  function api.DeleteExtState(section, key, _)
    fake.ext_state[section .. '\0' .. key] = nil
  end
  -- REAPER's console window: each message appended as REAPER shows it (it adds no line break of its own).
  function api.ShowConsoleMsg(message)
    fake.console = (fake.console or '') .. tostring(message)
  end
  -- AddRemoveReaScript(add, section, path, commit): adding a path already in the action list answers the same command id, as
  -- REAPER 7.82 did (53004 twice for one path, docs/research/reaper-startup-bridge-2026-10-23.md).
  fake.script_actions = fake.script_actions or {}
  function api.AddRemoveReaScript(add, section, path, commit)
    fake.calls[#fake.calls + 1] = { name = 'AddRemoveReaScript', add = add, section = section, path = path, commit = commit }
    if not add then
      fake.script_actions[path] = nil
      return 0
    end
    fake.script_actions[path] = fake.script_actions[path] or (53000 + #fake.calls)
    return fake.script_actions[path]
  end
  function api.ShowMessageBox(text, title, kind)
    fake.calls[#fake.calls + 1] = { name = 'ShowMessageBox', text = text, title = title, kind = kind }
    return 1
  end
  function api.ExecProcess(command, timeout)
    fake.calls[#fake.calls + 1] = { name = 'ExecProcess', command = command, timeout = timeout }
    return ''
  end
  function api.defer(fn)
    fake.deferred[#fake.deferred + 1] = fn
    return true
  end
  -- Like REAPER: the listing is CACHED per directory and only `EnumerateFiles(dir, -1)` re-reads it (seen in REAPER
  -- 7.80: a file created after the first call stays invisible, and a removed one stays listed, until it is cleared).
  -- REAPER promises no order and lists files only, so the fake hands names back last-name-first: a bridge that relies
  -- on the listing being sorted must sort it itself.
  function api.EnumerateFiles(directory, index)
    if index == -1 then
      fake.listing_cache[directory] = nil
      return nil
    end
    local names = fake.listing_cache[directory]
    if not names then
      names = {}
      local listed = fake.host.listdir(directory)
      for position = #listed, 1, -1 do
        names[#names + 1] = listed[position]
      end
      for _, stale in ipairs(fake.stale_names[directory] or {}) do
        names[#names + 1] = stale
      end
      fake.listing_cache[directory] = names
    end
    return names[index + 1]
  end
  -- Subdirectories are cached like files (REAPER documents the same -1 re-read for both) and handed back in reverse
  -- order, so a caller that needs an order must sort.
  function api.EnumerateSubdirectories(directory, index)
    local key = 'dirs:' .. directory
    if index == -1 then
      fake.listing_cache[key] = nil
      return nil
    end
    local names = fake.listing_cache[key]
    if not names then
      names = {}
      local listed = fake.host.listsubdirs(directory)
      for position = #listed, 1, -1 do
        names[#names + 1] = listed[position]
      end
      fake.listing_cache[key] = names
    end
    return names[index + 1]
  end
  function api.PreventUIRefresh(delta)
    fake.ui_refresh_hold = (fake.ui_refresh_hold or 0) + delta
  end
  function api.RecursiveCreateDirectory(path, _)
    return fake.host.makedirs(path)
  end
  function api.UpdateArrange()
    fake.arrange_updates = fake.arrange_updates + 1
  end
  function api.ColorToNative(r, g, b)
    return native_color(r, g, b)
  end
  -- The outermost block remembers the tracks and items as they were when it opened (Fake:snapshot), so a test can
  -- undo it with Fake:undo_last_block.
  function api.Undo_BeginBlock2(_)
    if fake.open_undo_blocks == 0 then
      fake.block_snapshot = fake:snapshot()
    end
    fake.open_undo_blocks = fake.open_undo_blocks + 1
  end
  function api.Undo_EndBlock2(_, label, flags)
    if fake.open_undo_blocks == 0 then
      error('fake reaper: Undo_EndBlock2 without Undo_BeginBlock2')
    end
    fake.open_undo_blocks = fake.open_undo_blocks - 1
    -- A block closed with no description is modelled as recording no point (assumed, not yet seen in REAPER: the QA
    -- pass, #1495); repair_click and reduce_range_gain close that way when REAPER made no envelope.
    if label == '' then
      return
    end
    fake.undo[#fake.undo + 1] = { label = label, flags = flags, snapshot = fake.open_undo_blocks == 0 and fake.block_snapshot or nil }
  end
  function api.Undo_OnStateChange(label)
    fake.undo[#fake.undo + 1] = { label = label }
  end
  -- The top of the undo history (narration_undo.lua). Undo_CanUndo2 names the next point's label, as REAPER 7.80 named a
  -- block's right after it closed (S0: "<app name>: stamp manuscript line IDs"), and nil when there is none, as the
  -- ReaScript reference says ("NULL if not"; not seen in a run: the QA pass, #1495). Undo_DoUndo2 undoes the top point and
  -- answers 1, or 0 with nothing to undo; a block's point puts its tracks and items back (Fake:restore), and a point a test
  -- pushed with no snapshot (a narrator's edit, say) only leaves the history. Each call is recorded in fake.calls.
  function api.Undo_CanUndo2(_)
    local top = fake.undo[#fake.undo]
    return top and top.label or nil
  end
  function api.Undo_DoUndo2(_)
    fake.calls[#fake.calls + 1] = { name = 'Undo_DoUndo2', in_block = fake.open_undo_blocks > 0 }
    local entry = table.remove(fake.undo)
    if not entry then
      return 0
    end
    -- REAPER 7.82 raised the change count on an Undo (docs/research/reaper-recording-undo-2026-10-23.md).
    fake.change_count = fake.change_count + 1
    if entry.snapshot then
      fake:restore(entry.snapshot)
    end
    return 1
  end
  -- Records every call in fake.calls: narration_render.lua's harness tests assert this is never invoked, since the
  -- S5 spike proved it (or a real render action's ID passed to the RENDER_STATS getter, below) can actually
  -- trigger a render.
  --
  -- Action 42230 ("File: Render project, using the most recent render settings, auto-close render dialog") renders
  -- like REAPER: it writes every predicted target (Fake:render_targets) as a small WAV-looking file, and records the
  -- settings it rendered with in fake.renders, so render_with_fx's tests can check the bounds, the master mix and that
  -- nothing is added to the project. fake.render_writes_nothing models a render that failed or was cancelled.
  function api.Main_OnCommand(command_id, flag)
    fake.calls[#fake.calls + 1] = { name = 'Main_OnCommand', command_id = command_id, flag = flag }
    if command_id == 40859 then
      fake.new_tab()
    elseif command_id == 42230 then
      fake:render()
    elseif command_id == 40638 then
      -- "Item: Show FX chain for item take" on the selected items (REAPER 7.82): a take with no FX gets the Add FX browser
      -- (fake.fx_browser, answered by Fake:choose_fx or Fake:cancel_fx_browser) and its chain stays hidden; a take with FX
      -- shows its chain. A second press leaves it open.
      for _, item in ipairs(fake:selected_items()) do
        local take = item.takes[item.active_index or 1]
        if take and #(take.fx or {}) == 0 then
          fake.fx_browser = { take = take }
        elseif take then
          take.chain_visible = take.chain_visible or 0
        end
      end
    elseif command_id == 40693 then
      -- "Take: Toggle take volume envelope" on each selected item's active take: makes the envelope when the take has
      -- none, and otherwise shows or hides it (reduce_range_gain, from the reference; pending the QA pass, #1495).
      -- fake.makes_no_volume_envelope models REAPER declining to make one.
      for _, item in ipairs(fake:selected_items()) do
        local take = item.takes[item.active_index or 1]
        if take and not take.volume_env and fake.makes_no_volume_envelope then
          fake.calls[#fake.calls].declined = true
        elseif take and not take.volume_env then
          take.volume_env = { points = {}, visible = true }
        elseif take then
          take.volume_env.visible = not take.volume_env.visible
        end
      end
    end
    return true
  end
  -- The action list (narration_cleanup.lua). Per the ReaScript docs (not yet checked in a real REAPER: see
  -- docs/research/reaper-cleanup-launchers.md): SectionFromUniqueID(0) is the Main section, and
  -- kbd_enumerateActions(section, index) answers the command ID and the action-list text, or 0 past the end.
  local main_section = { unique_id = 0 }
  function api.SectionFromUniqueID(unique_id)
    if unique_id == 0 then
      return main_section
    end
    return nil
  end
  -- kbd_getTextFromCmd(id, section): the action-list text of a command ID, '' for one the fake does not know. The texts are
  -- the ones REAPER 7.82 answered (fake.action_texts; a test changes it to model a renumbered action).
  function api.kbd_getTextFromCmd(command_id, section)
    if section ~= main_section then
      return ''
    end
    return fake.action_texts[command_id] or ''
  end
  function api.kbd_enumerateActions(section, index)
    fake.calls[#fake.calls + 1] = { name = 'kbd_enumerateActions', index = index }
    if section ~= main_section then
      return 0, ''
    end
    local action = fake.actions[index + 1]
    if not action then
      return 0, ''
    end
    return action.id, action.name
  end
  -- The numeric project-info keys (RENDER_BOUNDSFLAG, RENDER_ADDTOPROJ, ...). Every call is recorded in fake.calls
  -- the same way Main_OnCommand is, so a test can assert which keys were touched.
  function api.GetSetProjectInfo(_, key, value, set)
    fake.calls[#fake.calls + 1] = { name = 'GetSetProjectInfo', key = key, value = value, set = set }
    if set then
      fake.render_info[key] = value
      return true
    end
    return fake.render_info[key] or 0
  end
  -- The string project-info keys (RENDER_FILE, RENDER_PATTERN, RENDER_TARGETS, RENDER_STATS, ...). RENDER_TARGETS
  -- is computed (Fake:render_targets), matching what a real REAPER predicts before any render runs; every other
  -- key is a plain store/read, matching the S5 spike's finding that RENDER_PATTERN reads back literally, not
  -- resolved.
  function api.GetSetProjectInfo_String(_, key, value, set)
    fake.calls[#fake.calls + 1] = { name = 'GetSetProjectInfo_String', key = key, value = value, set = set }
    if key == 'RENDER_TARGETS' then
      return true, fake:render_targets()
    end
    if set then
      fake.render_info_string[key] = value
      return true, value
    end
    return true, fake.render_info_string[key] or ''
  end
end

-- Transport, time selection, loop points and repeat (narration_navigation.lua).
function Fake:add_transport_api(api)
  local fake = self
  -- GetSet_LoopTimeRange2(proj, isSet, isLoop, start, end, allowautoseek): isLoop picks the loop points over the time
  -- selection; it answers the (new) start and end either way.
  -- With fake.linked_loop (REAPER 7.80's default, "Loop points linked to time selection", seen in a real REAPER 7.80 check),
  -- setting either one sets both.
  function api.GetSet_LoopTimeRange2(_, is_set, is_loop, first, last, _)
    local range = is_loop and fake.loop_points or fake.time_selection
    if is_set then
      range[1], range[2] = first, last
      if fake.linked_loop then
        local other = is_loop and fake.time_selection or fake.loop_points
        other[1], other[2] = first, last
      end
    end
    return range[1], range[2]
  end
  -- GetSetRepeat(val): -1 asks, 0 clears, 1 sets, anything above 1 toggles; it answers the (new) state.
  function api.GetSetRepeat(value)
    if value == 0 or value == 1 then
      fake.repeat_on = value
    elseif value > 1 then
      fake.repeat_on = 1 - fake.repeat_on
    end
    return fake.repeat_on
  end
  function api.GetPlayState()
    return fake.play_state
  end
  function api.GetPlayPosition()
    return fake.play_position
  end
  function api.GetPlayPosition2()
    return fake.play_position2
  end
  -- GetAudioDeviceInfo(attribute): false when the attribute is unknown or no device is open, like REAPER.
  function api.GetAudioDeviceInfo(attribute)
    if attribute == 'IDENT_IN' and fake.audio_input then
      return true, fake.audio_input
    end
    if attribute == 'IDENT_OUT' and fake.audio_output then
      return true, fake.audio_output
    end
    return false, ''
  end
  -- GetInputChannelName(channelIndex): the hardware input channel's name, nil past the device's last channel. What REAPER
  -- answers there and with the device closed is not yet observed (docs/reference/daw/reaper.md), so the bridge treats
  -- nil and '' alike.
  function api.GetInputChannelName(index)
    return fake.input_channels[index + 1]
  end
  function api.OnPlayButton()
    fake.calls[#fake.calls + 1] = { name = 'OnPlayButton' }
    fake.play_state = 1
  end
  -- CSurf_OnRecord toggles recording ("Toggles recording on and off. Starts recording from edit-cursor-position."). A
  -- test sets fake.record_fails to model a REAPER that did not start (no input, a dialog in the way), or
  -- fake.record_delay_ticks to have GetPlayState report recording only that many defer cycles later.
  function api.CSurf_OnRecord()
    fake.calls[#fake.calls + 1] = { name = 'CSurf_OnRecord' }
    if math.floor(fake.play_state / 4) % 2 == 1 then
      fake:stop_recording()
    elseif fake.record_delay_ticks then
      fake.record_pending = fake.record_delay_ticks
    elseif not fake.record_fails then
      fake:begin_recording()
    end
  end
  function api.OnStopButton()
    fake.calls[#fake.calls + 1] = { name = 'OnStopButton' }
    fake:stop_recording()
  end
  function api.GetTrackGUID(track)
    return track.guid
  end
  function api.atexit(fn)
    fake.exit_handlers[#fake.exit_handlers + 1] = fn
  end
end

function Fake:add_item_api(api)
  local fake = self
  function api.CountSelectedMediaItems(_)
    return #fake:selected_items()
  end
  function api.GetSelectedMediaItem(_, index)
    return fake:selected_items()[index + 1]
  end
  function api.CountSelectedTracks(_)
    return #fake:selected_tracks()
  end
  function api.GetSelectedTrack(_, index)
    return fake:selected_tracks()[index + 1]
  end
  -- Deselects every track, then selects the one named (select_track, narration_track_select.lua). Real REAPER opens no
  -- undo point for a selection change; the fake records nothing in self.undo either. REAPER 7.82 raises
  -- GetProjectStateChangeCount by one per SetTrackSelected call, even for the state the track already has, and not for
  -- SetOnlyTrackSelected or an I_SELECTED write (docs/research/2026-11-16-select-without-edit-real-reaper.md).
  function api.SetTrackSelected(track, selected)
    fake.calls[#fake.calls + 1] = { name = 'SetTrackSelected', selected = selected }
    track.selected = selected
    -- Counted as an edit, yet the project stays clean (IsProjectDirty 0) in the recorded run, so saved_count moves with it.
    fake.change_count = fake.change_count + 1
    fake.saved_count = fake.saved_count + 1
  end
  function api.SetOnlyTrackSelected(track)
    for _, other in ipairs(fake.tracks) do
      other.selected = false
    end
    track.selected = true
  end
  function api.CountMediaItems(_)
    return #fake:ordered_items()
  end
  function api.GetMediaItem(_, index)
    return fake:ordered_items()[index + 1]
  end
  function api.CountTrackMediaItems(track)
    return #track.items
  end
  function api.GetTrackMediaItem(track, index)
    return track.items[index + 1]
  end
  function api.CountTracks(_)
    return #fake.tracks
  end
  function api.GetTrack(_, index)
    return fake.tracks[index + 1]
  end
  function api.GetMasterTrack(_)
    return fake.master
  end
  -- Track_GetPeakInfo: the linear peak a track's meter shows on a channel, track.peaks = { left, right }, 0 when unset. REAPER 7.82
  -- (2026-10-24, docs/research/reaper-meters-2026-10-24.md) answered the meter's decaying value, metered an armed track's input with
  -- its monitoring off or on, answered 0 for an unarmed, silent track, and carried the input to the master only with monitoring on.
  -- The fake answers what a test sets, armed or not.
  function api.Track_GetPeakInfo(track, channel)
    return (track.peaks or {})[channel + 1] or 0
  end
  -- Hardware output sends (narration_levels.lua): category 1 of GetTrackNumSends / GetTrackSendInfo_Value /
  -- SetTrackSendInfo_Value, kept as track.hw_outs = { { vol = gain }, ... } (Fake:add_hw_output). Modelled on the ReaScript
  -- reference text (category < 0 receives, 0 sends, 1 hardware outputs; D_VOL a linear gain, 1.0 = 0 dB), not on a run in
  -- REAPER (pending the QA pass, #1495). Set answers false for an index that does not exist, or when fake.send_set_fails.
  -- Every Set is recorded in fake.calls.
  -- Sends (category 0) and receives (category < 0) are Fake:add_send's records (master_chain_read, #2995), read by their
  -- GetTrackSendInfo_Value names; pending a run in REAPER like the rest.
  local SEND_FIELDS = {
    B_MUTE = 'mute',
    B_PHASE = 'phase',
    B_MONO = 'mono',
    D_VOL = 'vol',
    D_PAN = 'pan',
    I_SENDMODE = 'mode',
    I_SRCCHAN = 'src',
    I_DSTCHAN = 'dst',
  }
  local function routes(track, category)
    if category == 1 then
      return track.hw_outs or {}
    elseif category == 0 then
      return track.sends or {}
    end
    return track.receives or {}
  end
  function api.GetTrackNumSends(track, category)
    return #routes(track, category)
  end
  function api.GetTrackSendInfo_Value(track, category, index, param)
    local send = routes(track, category)[index + 1]
    if category == 1 then
      return send and param == 'D_VOL' and send.vol or 0.0
    end
    if not send then
      return 0.0
    end
    local field = SEND_FIELDS[param]
    if not field then
      error('fake reaper: unmodelled send value ' .. tostring(param))
    end
    return send[field]
  end
  function api.SetTrackSendInfo_Value(track, category, index, param, value)
    fake.calls[#fake.calls + 1] = { name = 'SetTrackSendInfo_Value', category = category, index = index, param = param, value = value }
    local send = category == 1 and param == 'D_VOL' and (track.hw_outs or {})[index + 1] or nil
    if not send or fake.send_set_fails then
      return false
    end
    send.vol = value
    return true
  end
  -- What REAPER 7.82 on Linux does with an FX chain's name (the real-REAPER CI run, 2026-10-19): a name relative to the FXChains
  -- folder, with forward slashes and the extension, loads; the file's full path does not (-1). fake.fx_full_path_loads and
  -- fake.fx_relative_fails model a REAPER that behaves the other way round.
  function fake.chain_name_loads(name)
    local absolute = name:match('^/') ~= nil or name:match('^%a:[\\/]') ~= nil or name:match('^\\\\') ~= nil
    if absolute then
      return fake.fx_full_path_loads == true
    end
    return not fake.fx_relative_fails
  end
  -- Track FX (apply_fx_chain): a chain adds fake.chain_fx_count FX (1 unless set); fake.fx_load_fails refuses it.
  function api.TrackFX_AddByName(track, name, rec_fx, instantiate)
    fake.calls[#fake.calls + 1] = { name = 'TrackFX_AddByName', fx = name, rec_fx = rec_fx, instantiate = instantiate }
    if fake.fx_load_fails or not fake.chain_name_loads(name) then
      return -1
    end
    track.fx = track.fx or {}
    local first = #track.fx
    for _ = 1, fake.chain_fx_count or 1 do
      track.fx[#track.fx + 1] = { name = name }
    end
    return first
  end
  function api.TrackFX_GetCount(track)
    return #(track.fx or {})
  end
  -- A slot's name as REAPER shows it in the FX chain window (the plug-in's name, or the narrator's rename), and whether
  -- it is switched on. A slot the test left without `enabled` is on, as a newly added FX is.
  function api.TrackFX_GetFXName(track, fx, _)
    local slot = (track.fx or {})[fx + 1]
    if not slot then
      return false, ''
    end
    return true, slot.name
  end
  function api.TrackFX_GetEnabled(track, fx)
    local slot = (track.fx or {})[fx + 1]
    return slot ~= nil and slot.enabled ~= false
  end
  -- A slot's parameters (master_chain_read, #2995): slot.params, the normalized values, none unless a test sets them. Modelled on
  -- the ReaScript reference text (0 to 1 per parameter), not on a run in REAPER (pending the owner's pass on #2995).
  -- Whether a slot is offline (slot.offline), which REAPER keeps apart from bypass. Pending a run in REAPER like the rest.
  function api.TrackFX_GetOffline(track, fx)
    local slot = (track.fx or {})[fx + 1]
    return slot ~= nil and slot.offline == true
  end
  function api.TrackFX_GetNumParams(track, fx)
    local slot = (track.fx or {})[fx + 1]
    -- slot.num_params overrides the count, so a test can answer one REAPER should never give (a negative count).
    return slot and (slot.num_params or #(slot.params or {})) or 0
  end
  function api.TrackFX_GetParamNormalized(track, fx, param)
    local slot = (track.fx or {})[fx + 1]
    return slot and (slot.params or {})[param + 1] or 0.0
  end
  function api.GetMediaItem_Track(item)
    return item.track
  end
  function api.GetTrackName(track)
    return true, track.name
  end
  function api.GetMediaItemInfo_Value(item, key)
    if key == 'D_POSITION' then
      return item.position
    elseif key == 'D_LENGTH' then
      return item.length
    elseif key == 'I_FIXEDLANE' then
      return item.lane
    elseif key == 'C_LANEPLAYS' then
      return fake:lane_plays(item.track, item.lane)
    elseif key == 'D_VOL' then
      return item.vol or 1
    elseif key == 'B_MUTE' then
      return item.muted and 1 or 0
    elseif key == 'D_FADEINLEN' then
      return item.fadein
    elseif key == 'D_FADEOUTLEN' then
      return item.fadeout
    end
    error('fake reaper: unmodelled item value ' .. tostring(key))
  end
  -- REAPER 7.82 adds its own "Unselect all items" undo point when SelectAllMediaItems(0, false) unselects anything outside an
  -- undo block; SetMediaItemSelected adds none (docs/research/reaper-item-fx-dialog-2026-10-24.md).
  function api.SelectAllMediaItems(_, selected)
    local changed = false
    for _, item in ipairs(fake.items) do
      changed = changed or (item.selected and not selected)
      item.selected = selected
    end
    if changed and fake.open_undo_blocks == 0 then
      fake.undo[#fake.undo + 1] = { label = 'Unselect all items' }
    end
  end
  function api.SetMediaItemSelected(item, selected)
    item.selected = selected
  end
  function api.SetEditCurPos(position, moveview, seekplay)
    fake.cursor, fake.cursor_moveview, fake.cursor_seekplay = position, moveview, seekplay
  end
  function api.GetCursorPosition()
    return fake.cursor or 0
  end
  -- GUID and extension data. A missing P_EXT key reads as `false, ''`, like REAPER.
  function api.GetSetMediaItemInfo_String(item, key, value, set)
    if key == 'GUID' then
      if set then
        item.guid = value
      end
      return true, item.guid
    end
    local ext = key:match('^P_EXT:(.+)$')
    if ext then
      if set then
        item.ext[ext] = value
        return true, value
      end
      local current = item.ext[ext]
      if current == nil then
        return false, ''
      end
      return true, current
    end
    if key == 'P_NOTES' then
      if set then
        item.notes = value
      end
      return true, item.notes
    end
    return false, ''
  end
  -- Forgets the item's reference to its take(s): the source file on disk is never touched, matching REAPER's own
  -- documented behaviour (narration_range.lua's delete_range). Returns true when found, like REAPER.
  function api.DeleteTrackMediaItem(track, item)
    fake.calls[#fake.calls + 1] = { name = 'DeleteTrackMediaItem' }
    for index, candidate in ipairs(track.items) do
      if candidate == item then
        table.remove(track.items, index)
        for global_index, global_item in ipairs(fake.items) do
          if global_item == item then
            table.remove(fake.items, global_index)
            break
          end
        end
        return true
      end
    end
    return false
  end
  -- MoveMediaItemToTrack(item, track): the item leaves its track's list for the other's, keeping its position, GUID and
  -- takes (the ReaScript reference; not run). Recorded in fake.calls.
  -- AddMediaItemToTrack (delete_range's room tone): a new empty item at 0, 0 seconds long and with no take, a new GUID, on
  -- the track, the way the ReaScript reference documents it; recorded in fake.calls with whether an undo block was open.
  function api.AddMediaItemToTrack(track)
    fake.calls[#fake.calls + 1] = { name = 'AddMediaItemToTrack', in_block = fake.open_undo_blocks > 0 }
    return fake:add_item(track, { position = 0, length = 0 })
  end
  function api.MoveMediaItemToTrack(item, track)
    fake.calls[#fake.calls + 1] = { name = 'MoveMediaItemToTrack' }
    for index, candidate in ipairs(item.track.items) do
      if candidate == item then
        table.remove(item.track.items, index)
        break
      end
    end
    item.track = track
    track.items[#track.items + 1] = item
    table.sort(track.items, function(a, b)
      return a.position < b.position
    end)
    return true
  end
  -- InsertTrackAtIndex(index, wantDefaults): a new, empty track at index (0-based), named '' as REAPER names a new
  -- track. Recorded in fake.calls.
  function api.InsertTrackAtIndex(index, want_defaults)
    fake.calls[#fake.calls + 1] = { name = 'InsertTrackAtIndex', index = index, defaults = want_defaults }
    local track = fake:new_track('')
    track.rec_mon = fake.new_track_rec_mon -- REAPER's default for a new track's monitoring: a test sets it (unset reads 0; whether a real REAPER inserts at 0 is pending, #3670)
    table.insert(fake.tracks, index + 1, track)
  end
  -- A track's name (P_NAME), GUID and extension data (P_EXT:key, which reads `false, ''` when missing, like an item's).
  -- A set is recorded in fake.calls.
  function api.GetSetMediaTrackInfo_String(track, key, value, set)
    if set then
      fake.calls[#fake.calls + 1] = { name = 'GetSetMediaTrackInfo_String', key = key, value = value }
    end
    if key == 'P_NAME' then
      if set then
        track.name = value
      end
      return true, track.name
    elseif key == 'GUID' then
      return true, track.guid
    end
    local ext = key:match('^P_EXT:(.+)$')
    if ext then
      track.ext = track.ext or {}
      if set then
        track.ext[ext] = value
        return true, value
      end
      local current = track.ext[ext]
      if current == nil then
        return false, ''
      end
      return true, current
    end
    return false, ''
  end
end

function Fake:add_take_api(api)
  local fake = self
  function api.GetActiveTake(item)
    return item.takes[item.active_index or 1]
  end
  function api.TakeIsMIDI(take)
    return take.midi
  end
  function api.GetMediaItemTake_Source(take)
    return take.source
  end
  function api.GetMediaSourceFileName(source, _)
    return source.file
  end
  -- A section source (`set_section` in a test) has a parent, the whole file's source, and no file name of its own, as REAPER up to 7.55.
  function api.GetMediaSourceParent(source)
    return source.parent
  end
  function api.PCM_Source_GetSectionInfo(source)
    if not source.parent then
      return false, 0, 0, false
    end
    return true, source.offset, source.length, source.reverse == true
  end
  function api.GetMediaItemTakeInfo_Value(take, key)
    if key == 'D_STARTOFFS' then
      return take.startoffs
    elseif key == 'D_PLAYRATE' then
      return take.playrate
    elseif key == 'D_VOL' then
      -- A take's volume as a factor, 1 (0 dB) for a new take (REAPER's documented default; no REAPER run read it yet).
      return take.vol or 1
    end
    error('fake reaper: unmodelled take value ' .. tostring(key))
  end
  -- The setter counterpart of GetMediaItemTakeInfo_Value: D_STARTOFFS (the take-review source-offset alignment) and
  -- D_VOL (hide_takes) and D_PLAYRATE (delete_range's room tone). The item D_LENGTH setter is below (remove_fx_range's join, split_take).
  function api.SetMediaItemTakeInfo_Value(take, key, value)
    fake.calls[#fake.calls + 1] = { name = 'SetMediaItemTakeInfo_Value', key = key, value = value }
    if key == 'D_STARTOFFS' then
      take.startoffs = value
      return true
    elseif key == 'D_VOL' then
      take.vol = value
      return true
    elseif key == 'D_PLAYRATE' then
      take.playrate = value
      return true
    end
    error('fake reaper: unmodelled take value setter ' .. tostring(key))
  end
  -- CountTakes/GetTake enumerate every take of an item (not just the active one), the way a command
  -- re-resolves a take by GUID after Undo_EndBlock2.
  function api.CountTakes(item)
    return #item.takes
  end
  function api.GetTake(item, index)
    return item.takes[index + 1]
  end
  -- AddTakeToMediaItem appends a new, inactive take (REAPER: it never touches I_CURTAKE - the previously active
  -- take stays active, confirmed by the take-mechanics spike). SetActiveTake (set_active_take, narration_workspace.lua)
  -- records every call in fake.calls, so a test of any other command can assert it never switched the active take.
  function api.AddTakeToMediaItem(item)
    local take = { item = item, source = { file = '' }, startoffs = 0, playrate = 1, midi = false, name = '', markers = {}, ext = {}, guid = fake:new_guid() }
    item.takes[#item.takes + 1] = take
    return take
  end
  function api.SetActiveTake(take)
    fake.calls[#fake.calls + 1] = { name = 'SetActiveTake' }
    for index, candidate in ipairs(take.item.takes) do
      if candidate == take then
        take.item.active_index = index
      end
    end
  end
  function api.UpdateItemInProject(_)
    fake.item_updates = (fake.item_updates or 0) + 1
  end
  -- Take FX (apply_fx_range). A chain file adds one FX per `fake.chain_fx_count` (1 unless a test sets it),
  -- each with its own GUID; a test sets fake.fx_load_fails to model REAPER refusing the file. Every call is recorded in
  -- fake.calls.
  function api.TakeFX_AddByName(take, name, instantiate)
    fake.calls[#fake.calls + 1] = { name = 'TakeFX_AddByName', fx = name, instantiate = instantiate }
    if fake.fx_load_fails or not fake.chain_name_loads(name) then
      return -1
    end
    take.fx = take.fx or {}
    local first = #take.fx
    for _ = 1, fake.chain_fx_count or 1 do
      take.fx[#take.fx + 1] = { name = name, guid = fake:new_guid(), enabled = true, params = fake:fx_params() }
    end
    return first
  end
  function api.TakeFX_GetCount(take)
    return #(take.fx or {})
  end
  -- TakeFX_Show(take, index, flag) and TakeFX_GetChainVisible(take) as REAPER 7.82 answered them: flag 1 shows the chain
  -- (visible reads the FX index, or -2 when the chain is empty) with no undo point, flag 0 hides it and adds REAPER's
  -- "Close FX chain: ..." point; hidden reads -1. Every TakeFX_Show is recorded in fake.calls.
  function api.TakeFX_Show(take, index, flag)
    fake.calls[#fake.calls + 1] = { name = 'TakeFX_Show', index = index, flag = flag }
    if flag == 1 then
      take.chain_visible = #(take.fx or {}) == 0 and -2 or index
    elseif flag == 0 and take.chain_visible then
      take.chain_visible = nil
      fake.undo[#fake.undo + 1] = { label = 'Close FX chain: ' .. fake:fx_item_label(take) }
    end
  end
  function api.TakeFX_GetChainVisible(take)
    return take.chain_visible or -1
  end
  -- TakeFX_GetFXGUID(take, fx): the FX's GUID, or nil for an index the take does not have (the ReaScript reference; not
  -- run).
  function api.TakeFX_GetFXGUID(take, index)
    local fx = (take.fx or {})[index + 1]
    return fx and fx.guid or nil
  end
  -- TakeFX_GetFXName(take, fx, buf): true and the FX's name, or false and '' for an index the take does not have.
  function api.TakeFX_GetFXName(take, index, _)
    local fx = (take.fx or {})[index + 1]
    if not fx then
      return false, ''
    end
    return true, fx.name
  end
  -- An FX's parameters and its enabled state (fx_range_params, fx_range_set_param, fx_range_bypass), as the ReaScript
  -- reference documents the calls (not run in REAPER, #1495). Every setter is recorded in fake.calls. An index the take
  -- or the FX does not have answers false, 0 or '' the way REAPER answers it for a bad index.
  local function fx_at(take, index)
    return (take.fx or {})[index + 1]
  end
  local function param_at(take, index, param)
    local fx = fx_at(take, index)
    return fx and (fx.params or {})[param + 1] or nil
  end
  function api.TakeFX_GetNumParams(take, index)
    local fx = fx_at(take, index)
    return fx and #(fx.params or {}) or 0
  end
  function api.TakeFX_GetParamName(take, index, param, _)
    local p = param_at(take, index, param)
    return p ~= nil, p and p.name or ''
  end
  -- TakeFX_GetParam(take, fx, param): the value, then the lowest and highest it takes.
  function api.TakeFX_GetParam(take, index, param)
    local p = param_at(take, index, param)
    if not p then
      return 0, 0, 0
    end
    return p.value, p.min, p.max
  end
  -- TakeFX_GetParameterStepSizes(take, fx, param): false for a continuous parameter; else true, the step, the small and
  -- large steps, and whether it is a toggle.
  function api.TakeFX_GetParameterStepSizes(take, index, param)
    local p = param_at(take, index, param)
    if not p or not p.step then
      return false, 0, 0, 0, false
    end
    return true, p.step, p.step, p.step, p.toggle or false
  end
  -- TakeFX_GetFormattedParamValue(take, fx, param, buf): the value as the FX shows it.
  function api.TakeFX_GetFormattedParamValue(take, index, param, _)
    local p = param_at(take, index, param)
    if not p then
      return false, ''
    end
    return true, string.format('%g', p.value) .. (p.unit or '')
  end
  -- fake.param_set_fails makes TakeFX_SetParam refuse; fake.param_quantum rounds what it stores, as an FX with steps does.
  function api.TakeFX_SetParam(take, index, param, value)
    fake.calls[#fake.calls + 1] = { name = 'TakeFX_SetParam', fx = index, param = param, value = value, in_block = fake.open_undo_blocks > 0 }
    local p = param_at(take, index, param)
    if fake.param_set_fails or not p then
      return false
    end
    local quantum = fake.param_quantum
    p.value = quantum and math.floor(value / quantum + 0.5) * quantum or value
    return true
  end
  function api.TakeFX_GetEnabled(take, index)
    local fx = fx_at(take, index)
    return fx ~= nil and fx.enabled ~= false
  end
  function api.TakeFX_SetEnabled(take, index, enabled)
    fake.calls[#fake.calls + 1] = { name = 'TakeFX_SetEnabled', fx = index, enabled = enabled, in_block = fake.open_undo_blocks > 0 }
    local fx = fx_at(take, index)
    if fx then
      -- REAPER 7.82 adds one undo point ("FX bypass toggle: ...") for every TakeFX_SetEnabled that changes the state, outside an
      -- undo block or inside one the narrator has no say in (the real-REAPER CI run, 2026-10-19).
      if (fx.enabled ~= false) ~= enabled and fake.open_undo_blocks == 0 then
        fake.undo[#fake.undo + 1] = { label = 'FX bypass toggle: ' .. tostring(fx.name) }
      end
      fx.enabled = enabled
    end
  end
  -- fake.fx_delete_fails makes TakeFX_Delete refuse, as REAPER answers false for an FX it does not delete.
  -- TakeFX_Delete(take, fx): removes the FX at a 0-based index; false for an index the take does not have. Recorded in
  -- fake.calls.
  function api.TakeFX_Delete(take, index)
    fake.calls[#fake.calls + 1] = { name = 'TakeFX_Delete', index = index }
    if fake.fx_delete_fails or not (take.fx or {})[index + 1] then
      return false
    end
    table.remove(take.fx, index + 1)
    return true
  end
  -- SplitMediaItem the way REAPER documents it: the original item becomes the left half and the right half is a new
  -- item (new GUID) returned, or nil when the position is not strictly inside the item. Both halves keep the item's
  -- extension data and every take (the right half's takes get new GUIDs and a source offset moved by the split), with
  -- the same take active and each take's FX copied.
  function api.SplitMediaItem(item, at)
    fake.calls[#fake.calls + 1] = { name = 'SplitMediaItem', at = at }
    if at <= item.position or at >= item.position + item.length then
      return nil
    end
    local right = fake:add_item(item.track, { position = at, length = item.position + item.length - at })
    right.active_index = item.active_index
    for key, value in pairs(item.ext) do
      right.ext[key] = value
    end
    for index, take in ipairs(item.takes) do
      local copy =
        { item = right, source = take.source, playrate = take.playrate, midi = take.midi, name = take.name, markers = {}, ext = {}, guid = fake:new_guid() }
      copy.startoffs = take.startoffs + (at - item.position) * take.playrate
      copy.fx = {}
      for _, fx in ipairs(take.fx or {}) do
        -- REAPER 7.82 gives each piece a copy under the same FX GUID (docs/research/reaper-item-fx-dialog-2026-10-24.md).
        copy.fx[#copy.fx + 1] = { name = fx.name, guid = fx.guid, enabled = fx.enabled, params = fx.params }
      end
      right.takes[index] = copy
    end
    item.length = at - item.position
    -- The left half keeps the fade-in and the right half the fade-out; neither has a fade at the split.
    right.fadeout, item.fadeout = item.fadeout, 0
    right.muted = item.muted
    return right
  end
  -- GetItemStateChunk / SetItemStateChunk (unstack_takes): the item's state as REAPER's text chunk, modelled only for
  -- the takes. The first take's lines follow the item's own, and each further take follows a `TAKE` line (`TAKE SEL`
  -- for the active one), with nested blocks such as <SOURCE ...> between a `<` line and a `>` line (the RPP format in
  -- the ReaScript reference; not run). Set keeps the takes whose GUIDs the chunk still lists, in its order, and reads
  -- the active take from `TAKE SEL` (the first take otherwise). Set is recorded in fake.calls.
  function api.GetItemStateChunk(item, _, _)
    local lines = { '<ITEM', string.format('POSITION %.14g', item.position), string.format('LENGTH %.14g', item.length), 'IGUID ' .. item.guid }
    for index, take in ipairs(item.takes) do
      if index > 1 then
        lines[#lines + 1] = index == (item.active_index or 1) and 'TAKE SEL' or 'TAKE'
      end
      lines[#lines + 1] = 'NAME "' .. take.name .. '"'
      lines[#lines + 1] = string.format('SOFFS %.14g', take.startoffs)
      lines[#lines + 1] = 'GUID ' .. take.guid
      lines[#lines + 1] = '<SOURCE WAVE'
      lines[#lines + 1] = 'FILE "' .. take.source.file .. '"'
      lines[#lines + 1] = '>'
    end
    lines[#lines + 1] = '>'
    return true, table.concat(lines, '\n') .. '\n'
  end
  function api.SetItemStateChunk(item, chunk, _)
    fake.calls[#fake.calls + 1] = { name = 'SetItemStateChunk' }
    local by_guid = {}
    for _, take in ipairs(item.takes) do
      by_guid[take.guid] = take
    end
    local takes, active, depth = {}, 1, 0
    for line in chunk:gmatch('[^\n]+') do
      local text = line:match('^%s*(.-)%s*$')
      if depth == 1 then
        if text == 'TAKE SEL' then
          active = #takes + 1
        end
        local guid = text:match('^GUID (%S+)$')
        if guid then
          takes[#takes + 1] = assert(by_guid[guid], 'fake reaper: the chunk names a take the item does not have')
        end
      end
      if text:sub(1, 1) == '<' then
        depth = depth + 1
      elseif text == '>' then
        depth = depth - 1
      end
    end
    item.takes, item.active_index = takes, active
    return true
  end
  function api.SetMediaItemTake_Source(take, source)
    take.source = source
  end
  -- PCM_Source_CreateFromFile does not check the file exists here; the fake's source is an opaque handle, the same
  -- way REAPER's is. A caller checks the file itself (core.file_exists) before calling this.
  function api.PCM_Source_CreateFromFile(path)
    if fake.unreadable_sources[path] then
      return nil
    end
    fake.sources_created = fake.sources_created + 1
    return { file = path }
  end
  -- GetMediaSourceLength(source): the length in seconds and whether it is in quarter notes (never, for audio).
  function api.GetMediaSourceLength(source)
    return fake.media_lengths[source.file] or 0, false
  end
  function api.PCM_Source_Destroy(source)
    fake.sources_destroyed = fake.sources_destroyed + 1
    source.destroyed = true
  end
  -- SWS previews (CF_CreatePreview and CF_Preview_*), from the SWS reference text: the preview does not take ownership of
  -- the source, and CF_Preview_Stop stops and destroys it. A value set or read on a destroyed preview fails here; what SWS
  -- answers for one is not documented, and not run in REAPER.
  function api.CF_CreatePreview(source)
    local preview = { source = source, values = { D_POSITION = 0, B_LOOP = 0 }, playing = false, stopped = false, gone = false }
    fake.previews[#fake.previews + 1] = preview
    return preview
  end
  function api.CF_Preview_SetValue(preview, name, value)
    if preview.gone then
      return false
    end
    preview.values[name] = value
    return true
  end
  function api.CF_Preview_GetValue(preview, name)
    if preview.gone then
      return false, 0
    end
    return true, preview.values[name] or 0
  end
  function api.CF_Preview_Play(preview)
    if preview.gone then
      return false
    end
    preview.playing = true
    return true
  end
  function api.CF_Preview_Stop(preview)
    if preview.gone then
      return false
    end
    preview.stopped = true
    preview.gone = true
    return true
  end
  -- OpenMediaExplorer(mediafn, play): opens the file in the Media Explorer; play false "will just select it" (the SDK's text).
  function api.OpenMediaExplorer(path, play)
    fake.calls[#fake.calls + 1] = { name = 'OpenMediaExplorer', path = path, play = play }
    return true
  end
  -- GUID and take-level extension data (extending docs/architecture/manuscript-line-identity.md's item-level P_EXT to take granularity). A
  -- missing P_EXT key reads as `false, ''`, like REAPER, and like the item-level function above.
  function api.GetSetMediaItemTakeInfo_String(take, key, value, set)
    if key == 'GUID' then
      if set then
        take.guid = value
      end
      return true, take.guid
    end
    local ext = key:match('^P_EXT:(.+)$')
    if ext then
      if set then
        take.ext[ext] = value
        return true, value
      end
      local current = take.ext[ext]
      if current == nil then
        return false, ''
      end
      return true, current
    end
    return false, ''
  end
  -- A take's volume envelope (reduce_range_gain, narration_range.lua) as take.volume_env = { points = { { time, value,
  -- shape } }, visible }, nil until action 40693 makes one. Point times are seconds from the item's start and values are
  -- in the envelope's own scale. Modelled on the ReaScript reference, not on a run in REAPER (pending the QA pass, #1495):
  -- the volume envelope is in fader scaling (mode 1), but ScaleToEnvelopeMode(1, x) here is a stand-in (the square root)
  -- rather than REAPER's curve, so a value written without the conversion reads back wrong. Envelope_Evaluate models only
  -- linear segments: the value before the first point is the first point's, after the last the last's, and an empty
  -- envelope reads the 0 dB default.
  function api.GetTakeEnvelopeByName(take, name)
    if name == 'Volume' then
      return take.volume_env
    end
    return nil
  end
  function api.GetEnvelopeScalingMode(_)
    return 1
  end
  function api.ScaleToEnvelopeMode(mode, value)
    if mode == 1 then
      return math.sqrt(value)
    end
    return value
  end
  function api.ScaleFromEnvelopeMode(mode, value)
    if mode == 1 then
      return value * value
    end
    return value
  end
  function api.CountEnvelopePoints(env)
    return #env.points
  end
  function api.GetEnvelopePoint(env, index)
    local point = env.points[index + 1]
    if not point then
      return false, 0, 0, 0, 0, false
    end
    return true, point.time, point.value, point.shape, 0, false
  end
  local function sort_points(env)
    table.sort(env.points, function(a, b)
      return a.time < b.time
    end)
  end
  function api.InsertEnvelopePoint(env, time, value, shape, _, _, no_sort)
    fake.calls[#fake.calls + 1] = { name = 'InsertEnvelopePoint', time = time, value = value, shape = shape }
    env.points[#env.points + 1] = { time = time, value = value, shape = shape }
    if not no_sort then
      sort_points(env)
    end
    return true
  end
  function api.Envelope_SortPoints(env)
    sort_points(env)
    return true
  end
  function api.Envelope_Evaluate(env, time, _, _)
    local points = env.points
    if #points == 0 then
      return 0, math.sqrt(1), 0, 0, 0
    end
    if time <= points[1].time then
      return 0, points[1].value, 0, 0, 0
    end
    for index = 2, #points do
      local before, after = points[index - 1], points[index]
      if time <= after.time then
        local span = after.time - before.time
        local share = span > 0 and (time - before.time) / span or 1
        return 0, before.value + (after.value - before.value) * share, 0, 0, 0
      end
    end
    return 0, points[#points].value, 0, 0, 0
  end
  function api.GetNumTakeMarkers(take)
    return #take.markers
  end
  function api.GetTakeMarker(take, index)
    local marker = take.markers[index + 1]
    if not marker then
      return -1, '', 0
    end
    return marker.srcpos, marker.name, marker.color
  end
  -- Take markers stay ordered by source position, and the return value is the index the marker ended up at.
  function api.SetTakeMarker(take, index, name, srcpos, color)
    local marker = { name = name or '', srcpos = srcpos or 0, color = color or 0 }
    if index >= 0 then
      table.remove(take.markers, index + 1)
    end
    take.markers[#take.markers + 1] = marker
    table.sort(take.markers, function(a, b)
      return a.srcpos < b.srcpos
    end)
    for position, candidate in ipairs(take.markers) do
      if candidate == marker then
        return position - 1
      end
    end
  end
end

function Fake:add_marker_api(api)
  local fake = self
  function api.EnumProjectMarkers3(_, index)
    local marker = fake.markers[index + 1]
    if not marker then
      return 0, false, 0, 0, '', 0, 0
    end
    return index + 1, marker.is_region, marker.pos, marker.rgnend, marker.name, marker.index, marker.color
  end
  function api.AddProjectMarker2(_, is_region, pos, rgnend, name, wantidx, color)
    if fake.add_marker_fails then
      return -1
    end
    local marker = { is_region = is_region, pos = pos, rgnend = rgnend, name = name, color = color or 0 }
    if wantidx and wantidx >= 0 then
      marker.index = wantidx
      fake.markers[#fake.markers + 1] = marker
      table.sort(fake.markers, by_position)
      return wantidx
    end
    return fake:insert_marker(marker)
  end
  -- Renames or repositions a marker or region found by its markrgnindexnumber (the sixth EnumProjectMarkers3
  -- return value); unlike SetProjectMarker4 it cannot clear a name, which none of this bridge's callers need
  -- (research: `reaper-automation-surface.md:97`).
  -- SetProjectMarker4: color 0 leaves the colour unchanged; flags & 1 clears the name (never used by this bridge).
  function api.SetProjectMarker4(_, markrgnindexnumber, is_region, pos, rgnend, name, color, flags)
    fake.calls[#fake.calls + 1] = { name = 'SetProjectMarker4', index = markrgnindexnumber }
    for _, marker in ipairs(fake.markers) do
      if marker.index == markrgnindexnumber and marker.is_region == is_region then
        marker.pos, marker.rgnend, marker.name = pos, rgnend, (flags or 0) % 2 == 1 and '' or name
        if color and color ~= 0 then
          marker.color = color
        end
        table.sort(fake.markers, by_position)
        return true
      end
    end
    return false
  end
  -- DeleteProjectMarker(proj, markrgnindexnumber, isrgn): removes the marker or region with that number and kind, true when one was
  -- there. Numbers are not reused for a later marker (the next one is the highest plus one; see insert_marker).
  function api.DeleteProjectMarker(_, markrgnindexnumber, is_region)
    fake.calls[#fake.calls + 1] = { name = 'DeleteProjectMarker', index = markrgnindexnumber }
    if fake.delete_marker_fails then
      return false
    end
    for position, marker in ipairs(fake.markers) do
      if marker.index == markrgnindexnumber and marker.is_region == is_region then
        table.remove(fake.markers, position)
        return true
      end
    end
    return false
  end
  function api.SetProjectMarker3(_, markrgnindexnumber, is_region, pos, rgnend, name, color)
    for _, marker in ipairs(fake.markers) do
      if marker.index == markrgnindexnumber and marker.is_region == is_region then
        marker.pos, marker.rgnend, marker.name, marker.color = pos, rgnend, name, color or marker.color
        table.sort(fake.markers, by_position)
        return true
      end
    end
    return false
  end
end

-- The lane play state REAPER reads back for one lane of a track (track C_LANEPLAYS:<lane>). A track not in fixed-lane
-- mode has one lane, and it plays (1), as spike S7 read before lanes were turned on.
function Fake:lane_plays(track, lane)
  if not track.lane_plays then
    return lane == 0 and 1 or 0
  end
  return track.lane_plays[lane] or 0
end

-- Applies a lane play state the way REAPER 7.80 did in spike S7 (docs/research/reaper-spike-s7-fixed-lanes.md):
-- 1 makes the lane the only one playing (every other lane reads 0), 2 adds it alongside the others (a lane that
-- played exclusively reads 2 from then on), 0 silences it, even when it was the only lane playing.
function Fake:set_lane_plays(track, lane, value)
  if value == 1 then
    for other in pairs(track.lane_plays) do
      track.lane_plays[other] = 0
    end
  elseif value == 2 then
    for other, state in pairs(track.lane_plays) do
      if state == 1 then
        track.lane_plays[other] = 2
      end
    end
  end
  track.lane_plays[lane] = value
end

-- Fixed item lanes (narration_retake_lanes.lua). Every setter call is recorded in fake.calls, like Main_OnCommand,
-- so a test can assert the one value a command changed. The item-level C_LANEPLAYS setter is modelled with the
-- effect S7 saw (it is documented as read-only), so a command that used it would be caught by the recorded call.
function Fake:add_lane_api(api)
  local fake = self
  function api.GetMediaTrackInfo_Value(track, key)
    -- track.values overrides any key for a test; the string 'nil' answers nil, as a value REAPER does not have may (#2995).
    local override = (track.values or {})[key]
    if override ~= nil then
      if override == 'nil' then
        return nil
      end
      return override
    end
    if key == 'I_FREEMODE' then
      return track.free_mode or 0
    elseif key == 'I_NUMFIXEDLANES' then
      return track.lane_count or 1
    elseif key == 'I_RECARM' then
      return track.armed and 1 or 0
    elseif key == 'I_RECINPUT' then
      return track.rec_input or 0
    elseif key == 'I_RECMON' then
      -- 0 off, 1 on, 2 on but silent while recording; read back as set, and setting it adds no undo point and does not move the change
      -- count (REAPER 7.82, docs/research/2026-11-16-booth-arms-and-monitors.md). A track REAPER's own CI helper inserted read 1, so a test sets it.
      return track.rec_mon or 0
    elseif key == 'B_MUTE' then
      return track.muted and 1 or 0
    elseif key == 'I_SOLO' then
      return track.solo or 0
    elseif key == 'I_SELECTED' then
      return track.selected and 1 or 0
    elseif key == 'I_RECMODE' then
      return track.rec_mode or 0
    elseif key == 'I_FOLDERDEPTH' then
      -- The change in folder depth after this track (1 opens a folder, 0 none, -N closes N levels); 0 on a new track.
      return track.folder_depth or 0
    elseif key == 'D_VOL' then
      -- master_chain_read's mix (#2995), from the ReaScript reference text, pending a run in REAPER: a linear gain (1 is 0 dB),
      -- pan -1 to 1, phase inverted 1, and the send to the parent or master on unless a test turns it off.
      return track.volume or 1.0
    elseif key == 'D_PAN' then
      return track.pan or 0.0
    elseif key == 'B_PHASE' then
      return track.phase and 1 or 0
    elseif key == 'B_MAINSEND' then
      return track.main_send == false and 0 or 1
    elseif key == 'I_FXEN' then
      -- The track's whole FX chain switched on (1) or bypassed (0).
      return track.fx_enabled == false and 0 or 1
    elseif key == 'I_PANMODE' or key == 'D_PANLAW' or key == 'D_DUALPANL' then
      -- -1: the project's default pan mode and law; the left of a dual pan hard left.
      return -1
    elseif key == 'D_WIDTH' or key == 'D_DUALPANR' then
      return 1.0
    elseif key == 'I_NCHAN' then
      return 2
    end
    local lane = key:match('^C_LANEPLAYS:(%d+)$')
    if lane then
      return fake:lane_plays(track, tonumber(lane))
    end
    error('fake reaper: unmodelled track value ' .. tostring(key))
  end
  function api.SetMediaTrackInfo_Value(track, key, value)
    fake.calls[#fake.calls + 1] = { name = 'SetMediaTrackInfo_Value', key = key, value = value }
    local lane = key:match('^C_LANEPLAYS:(%d+)$')
    if lane and track.lane_plays then
      fake:set_lane_plays(track, tonumber(lane), value)
    elseif key == 'I_FREEMODE' then
      track.free_mode = value
    elseif key == 'I_NUMFIXEDLANES' then
      track.lane_count = value
    elseif key == 'I_RECARM' then
      if fake.recording_from and (value ~= 0) ~= (track.armed == true) then
        fake:arm_during_recording(track, value ~= 0)
      end
      track.armed = value ~= 0
    elseif key == 'B_MUTE' then
      track.muted = value ~= 0
    elseif key == 'I_SOLO' then
      track.solo = value
    elseif key == 'I_SELECTED' then
      track.selected = value ~= 0
    elseif key == 'I_FOLDERDEPTH' then
      track.folder_depth = value
    elseif key == 'I_RECINPUT' then
      track.rec_input = value
    elseif key == 'I_RECMON' then
      track.rec_mon = value
    elseif key == 'I_RECMODE' then
      track.rec_mode = value
    elseif not lane then
      error('fake reaper: unmodelled track value setter ' .. tostring(key))
    end
    return true
  end
  function api.SetMediaItemInfo_Value(item, key, value)
    fake.calls[#fake.calls + 1] = { name = 'SetMediaItemInfo_Value', key = key, value = value }
    if key == 'I_FIXEDLANE' then
      item.lane = value
    elseif key == 'C_LANEPLAYS' and item.track.lane_plays then
      fake:set_lane_plays(item.track, item.lane, value)
    elseif key == 'D_VOL' then
      item.vol = value
    elseif key == 'D_FADEINLEN' then
      item.fadein = value
    elseif key == 'D_FADEOUTLEN' then
      item.fadeout = value
    elseif key == 'D_POSITION' then
      item.position = value
      table.sort(item.track.items, function(a, b)
        return a.position < b.position
      end)
    elseif key == 'D_LENGTH' then
      -- remove_fx_range's join lengthens the piece it keeps over the pieces it folds back in; split_take ends the item
      -- at its cut.
      item.length = value
    else
      error('fake reaper: unmodelled item value setter ' .. tostring(key))
    end
    return true
  end
  function api.UpdateTimeline()
    fake.timeline_updates = (fake.timeline_updates or 0) + 1
  end
end

function Fake:build_api()
  local api = {}
  self:add_project_api(api)
  self:add_item_api(api)
  self:add_take_api(api)
  self:add_marker_api(api)
  self:add_transport_api(api)
  self:add_lane_api(api)
  return api
end

return Fake

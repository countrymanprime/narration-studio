-- Recording in REAPER for the Read Aloud control bar, over the bridge: arm_only, arm_lane (the Booth's voice choice), record_start and record_stop
-- (the calls are in
-- docs/research/reaper-api-for-planned-commands.md). Loaded by narration_ui_bridge.lua, which passes the shared helpers
-- as the chunk argument. The read side (which tracks are armed, whether REAPER records) is chapter_track_state in
-- narration_track_state.lua; this file holds only the commands that change the transport or the arms.
--
-- The same file holds the five commands of the Editing page's transport sync (docs/design/editing-daw-transport-sync.md and
-- docs/design/play-a-range-in-the-daw.md): set_cursor, play_from, play_range, stop_play and watch_transport. None adds an undo point, and none touches a
-- recording (each answers 'REAPER is recording. Stop recording first.'). set_cursor moves the edit cursor and never seeks
-- playback. play_from puts the cursor at a time and starts the transport from it (a playing REAPER is seeked, a paused one
-- is stopped first so Play starts at the time). play_range does the same for a stretch (start, end, project seconds) and stops REAPER
-- itself once the play head has reached the end, from the tick loop, so a word or a note ends where the app planned it and the
-- project's FX chain is what plays; a deadline of the stretch's length plus two seconds stops it if the head never arrives, and any
-- other play, a stop, or the narrator stopping REAPER drops the stretch. stop_play stops a playing or paused transport. watch_transport takes a
-- lease of 1 to 10 seconds and, while it holds, makes the tick loop send TRANSPORT|<empty run>|playState|playPosition|
-- editCursor: at once when the play state changes or the cursor moves by more than a millisecond, and about four times a
-- second while REAPER plays. A lease that is not renewed runs out, so a host that closed leaves no stream behind.
--
-- arm_only arms one track and disarms every other, remembering the arms the narrator had before the first arm_only.
-- They are put back when a recording this bridge started stops, whether record_stop stops it or the narrator stops it
-- in REAPER (a short defer watch notices), and by a record_stop that finds no recording of ours (a press refused after arm_only)
-- unless REAPER records or a start the watch gave up on may still begin, and only where an arm is still what arm_only left it: an arm the narrator
-- changed meanwhile is theirs and is kept. A track arm is not in REAPER's undo history, so arm_only opens no undo block (narration_track_create.lua arms the track it creates through the same loop, inside its own add-track block, and forgets these remembered arms). It is refused,
-- with no arm moved, while REAPER records, plays or is paused; arm_lane is refused only while recording.
--
-- arm_lane is arm_only for the Booth's lane choice while no take runs: the same arming, but the arms become the
-- narrator's, so nothing is remembered and a later stop leaves the lane armed (the app and the DAW stay in agreement, #3429).
--
-- record_start records only when REAPER is stopped and exactly one track is armed, the named one. record_stop stops
-- only the recording this bridge started (RECORD_NOT_OURS otherwise, after putting back any arms still remembered unless REAPER records). Neither calls Main_OnCommand: recording starts
-- with CSurf_OnRecord, pressed once after REAPER was seen stopped, since it is a toggle; RECORD_STARTED follows once
-- GetPlayState reports recording, which may be a few defer cycles later. An optional third argument `end` first moves
-- the edit cursor to the end of the last item on the named track (0 when empty), once every check has passed.
--
-- switch_voice moves a recording this bridge started to another voice track while REAPER keeps recording: the new track
-- armed and the old one disarmed in one call (docs/research/2026-10-30-booth-sub-track-recording.md, sections 6a row 7 and
-- 6b; pinned by transport_test.lua and roll_test.lua until the verification pass runs it with a real input).
--
-- RECORD_STOPPED and RECORD_ENDED end with undoPoints: how many points REAPER's undo history gained while the recording ran,
-- read as the rise of GetProjectStateChangeCount from the start to the stop (REAPER 7.82 added one, "Recorded media", per
-- stop, and two for a take with one roll, docs/research/reaper-recording-undo-2026-10-23.md). The bridge also keeps, for
-- narration_undo.lua's record_take, the change count and the top label right after the stop: the take is REAPER's last
-- action while both are unchanged. The label is REAPER's own text and is never written to events.log (threat model row 5f).

local core = ...
local event = core.event

local normalize_guid = core.normalize_guid
local track_guid = core.track_guid
local function tracks()
  local out = {}
  for index = 0, reaper.CountTracks(0) - 1 do
    out[#out + 1] = reaper.GetTrack(0, index)
  end
  return out
end
local function find_track(guid_text)
  local wanted = normalize_guid(guid_text)
  if wanted == '' then
    return nil
  end
  for _, track in ipairs(tracks()) do
    if track_guid(track) == wanted then
      return track
    end
  end
  return nil
end
local function armed(track)
  return reaper.GetMediaTrackInfo_Value(track, 'I_RECARM') ~= 0
end
local function set_armed(track, value)
  reaper.SetMediaTrackInfo_Value(track, 'I_RECARM', value and 1 or 0)
end
-- GetPlayState is a bit field (1 playing, 2 paused, 4 recording), read with arithmetic as narration_navigation.lua does.
local function recording()
  return math.floor(reaper.GetPlayState() / 4) % 2 == 1
end

-- Puts back the arms remembered by the first arm_only. A track still armed as arm_only left it goes back to what the
-- narrator had; a track whose arm changed since is kept; a track that is gone, or was added since, is left alone.
-- Answers how many were put back and how many kept, and forgets the remembered arms.
local function restore_arms(state)
  local saved = state.saved_arms
  state.saved_arms = nil
  if not saved then
    return 0, 0
  end
  local restored, kept = 0, 0
  for _, track in ipairs(tracks()) do
    local guid = track_guid(track)
    local before = saved.arms[guid]
    if before ~= nil then
      local now, left = armed(track), guid == saved.target
      if now ~= before then
        if now == left then
          set_armed(track, before)
          restored = restored + 1
        else
          kept = kept + 1
        end
      end
    end
  end
  return restored, kept
end

-- Where a stopped recording ended: the end of the item REAPER made from the recording's start on its track (the
-- latest when several start there), else the last play position read while it recorded (auto-punch records only the
-- time selection, so its item starts elsewhere), else nil.
local STOP_EPSILON = 0.0005
local TAKEN_OVER_END_SECONDS = 1
-- After switch_voice the last voice's item starts just after the switch (64 ms later in REAPER 7.82 at a 1024-frame device,
-- section 6a row 7 of docs/research/2026-10-30-booth-sub-track-recording.md; the delay grows with the device's buffer), so on
-- that voice it is the earliest item starting at or after the switch: audio already on that track later in the project
-- starts after it.
local function stopped_at(record)
  local track = find_track(record.track)
  local found
  if track and record.switched_at then
    local first
    for index = 0, reaper.CountTrackMediaItems(track) - 1 do
      local item = reaper.GetTrackMediaItem(track, index)
      local position = reaper.GetMediaItemInfo_Value(item, 'D_POSITION')
      if position >= record.switched_at - STOP_EPSILON and (not first or position < first) then
        first, found = position, position + reaper.GetMediaItemInfo_Value(item, 'D_LENGTH')
      end
    end
  elseif track then
    for index = 0, reaper.CountTrackMediaItems(track) - 1 do
      local item = reaper.GetTrackMediaItem(track, index)
      local position = reaper.GetMediaItemInfo_Value(item, 'D_POSITION')
      if math.abs(position - record.position) <= STOP_EPSILON then
        local stop = position + reaper.GetMediaItemInfo_Value(item, 'D_LENGTH')
        found = math.max(found or stop, stop)
      end
    end
  end
  -- A take taken over has no sure start (see taken_over), so an item's end counts only when it is where REAPER was recording.
  if record.taken_over and found and record.last_play and math.abs(found - record.last_play) > TAKEN_OVER_END_SECONDS then
    found = nil
  end
  return found or record.last_play
end

-- Ends the recording this bridge started: forgets it, puts the arms back, leaves the edit cursor where the recording
-- stopped and remembers the undo points it left (state.last_take, nil when it left none). Answers the arms restored and
-- kept, and the undo points.
--
-- REAPER's Stop leaves the edit cursor where recording began. The narrator goes on from where they stopped, so a
-- recording that ran ends with the cursor at its end, in view and without seeking playback, whoever pressed Stop. No
-- REAPER preference is read or changed. The undo points are counted before the move, and the take's change count read
-- after it, so the move is never counted as the take's nor makes record_take take it for another action.
-- How many defer cycles after a stop (about half a second) a seek of REAPER's back to where the recording began is undone.
local GUARD_CYCLES = 15

-- Keeps the cursor at the stop position for GUARD_CYCLES cycles: a cursor back at the recording's start (REAPER seeking
-- there after the stop) is put back at the stop; one anywhere else is the narrator's and ends the guard at once.
local function guard_stop(state, at, from)
  local guard = { at = at, from = from, cycles = GUARD_CYCLES }
  state.stop_guard = guard
  local function tick()
    if state.stop_guard ~= guard then
      return
    end
    local now = reaper.GetCursorPosition()
    if math.abs(now - guard.at) > STOP_EPSILON then
      if math.abs(now - guard.from) > STOP_EPSILON then
        state.stop_guard = nil
        return
      end
      reaper.SetEditCurPos(guard.at, true, false)
    end
    guard.cycles = guard.cycles - 1
    if guard.cycles <= 0 then
      state.stop_guard = nil
      return
    end
    reaper.defer(tick)
  end
  reaper.defer(tick)
end

local function finish(state)
  local record = state.recording
  state.recording = nil
  local restored, kept = restore_arms(state)
  local count = reaper.GetProjectStateChangeCount(0)
  local points = record and record.changes_before and math.max(0, count - record.changes_before) or 0
  local stop = record and record.started and stopped_at(record)
  if stop then
    reaper.SetEditCurPos(stop, true, false)
    count = reaper.GetProjectStateChangeCount(0)
    -- Where the narrator stopped on this track, for record_start's end rule.
    state.last_stop = { track = record.track, at = stop }
    guard_stop(state, stop, record.position)
  end
  local label = reaper.Undo_CanUndo2(0)
  if points > 0 and type(label) == 'string' and label ~= '' then
    state.last_take = { count = count, label = label, points = points }
  else
    state.last_take = nil
  end
  return restored, kept, points
end

-- A time in seconds written as plain decimal digits (no sign, exponent, hex or comma), at most MAX_SECONDS, or nil. The host
-- writes seconds this way; anything else is refused so a mangled number never moves the cursor to 0.
local MAX_SECONDS = 10000000
local function seconds_from(text)
  if type(text) ~= 'string' or not (text:match('^%d+$') or text:match('^%d+%.%d+$')) or #text > 24 then
    return nil
  end
  local value = tonumber(text)
  if not value or value > MAX_SECONDS then
    return nil
  end
  return value
end
local RECORDING = 'REAPER is recording. Stop recording first.'

-- Playing only the chapter's track (the Editing page names it): a play that names a track GUID selects that track, solos it in place (REAPER keeps the
-- tracks it routes to, its folder parents and the master audible, and silences the rest, so the sound is the linked track and nothing else) and puts
-- everything back when the play ends. The narrator's selection and solos, and the track's mute, are remembered first; a value is put back only where it
-- is still what the isolation left, so a change the narrator made meanwhile is kept. The remembered state is also written to a file in REAPER's
-- resource folder, so a REAPER that was closed or crashed mid-play is put right by the next bridge tick instead of staying soloed. The selection is written
-- through I_SELECTED, never SetTrackSelected: REAPER 7.82 raises GetProjectStateChangeCount by one per SetTrackSelected call (the host turns that into
-- daw_project_edited and Editing re-reads its word table), and an I_SELECTED, I_SOLO or B_MUTE write leaves the count, undo history and dirty flag alone
-- (docs/research/2026-11-16-select-without-edit-real-reaper.md).
local ISOLATION_FILE = 'narration_play_isolation.txt'
local SOLO_IN_PLACE = 2
local function isolation_path()
  return core.join(reaper.GetResourcePath(), ISOLATION_FILE)
end

local function flag(value)
  return value ~= 0
end

-- Puts back what the isolation changed. Answers the rows whose track REAPER could not find (the narrator switched to another project tab), which are kept
-- on disk and tried again.
local function put_back(rows)
  local unresolved = {}
  for _, row in ipairs(rows) do
    local track = find_track(row.guid)
    if not track then
      unresolved[#unresolved + 1] = row
    else
      if reaper.GetMediaTrackInfo_Value(track, 'I_SOLO') == row.set_solo then
        reaper.SetMediaTrackInfo_Value(track, 'I_SOLO', row.solo)
      end
      if flag(reaper.GetMediaTrackInfo_Value(track, 'I_SELECTED')) == row.set_selected then
        reaper.SetMediaTrackInfo_Value(track, 'I_SELECTED', row.selected and 1 or 0)
      end
      if row.set_mute ~= nil and reaper.GetMediaTrackInfo_Value(track, 'B_MUTE') == row.set_mute then
        reaper.SetMediaTrackInfo_Value(track, 'B_MUTE', row.mute)
      end
    end
  end
  return unresolved
end

-- Ticks between tries to remove an isolation file that would not go.
local FORGET_RETRY_TICKS = 64

-- Removes the isolation file. One that is still there (held open) is emptied, so it lists nothing for a later bridge start to put
-- "back" over what the narrator has set since (#4586), and the removal is tried again on a later tick.
local function forget_isolation(state)
  os.remove(isolation_path())
  local left = io.open(isolation_path(), 'r')
  state.forget_wait = nil
  if left then
    left:close()
    local out = io.open(isolation_path(), 'w')
    if out then
      out:close()
    end
    state.forget_wait = FORGET_RETRY_TICKS
  end
end

local save_isolation
local function release_isolation(state)
  local rows = state.isolated
  state.isolated = nil
  if not rows then
    return false
  end
  local left = put_back(rows)
  if #left > 0 then
    save_isolation(left)
    state.recovered, state.forget_wait = false, nil
  else
    forget_isolation(state)
  end
  return true
end

save_isolation = function(rows)
  local out = io.open(isolation_path(), 'w')
  if not out then
    return false
  end
  for _, row in ipairs(rows) do
    out:write(
      table.concat({
        row.guid,
        row.solo,
        row.set_solo,
        row.selected and 1 or 0,
        row.set_selected and 1 or 0,
        row.mute or '',
        row.set_mute or '',
      }, '\t'),
      '\n'
    )
  end
  out:close()
  return true
end

-- Reads the file a closed or crashed REAPER left and puts those tracks back; once per bridge start.
local function recover_isolation(state)
  if state.recovered then
    return
  end
  state.recovered = true
  local input = io.open(isolation_path(), 'r')
  if not input then
    return
  end
  if state.isolated then
    -- An isolation of this bridge is in place and has written its own file; that file is not a leftover.
    input:close()
    return
  end
  local rows = {}
  for line in input:lines() do
    local guid, solo, set_solo, selected, set_selected, mute, set_mute = line:match('^([^\t]+)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)$')
    if guid and tonumber(solo) and tonumber(set_solo) then
      rows[#rows + 1] = {
        guid = guid,
        solo = tonumber(solo),
        set_solo = tonumber(set_solo),
        selected = selected == '1',
        set_selected = set_selected == '1',
        mute = tonumber(mute),
        set_mute = tonumber(set_mute),
      }
    end
  end
  input:close()
  local left = put_back(rows)
  if #left > 0 then
    -- Their project is not the one in front (or not open yet): keep them and look again on a later tick.
    save_isolation(left)
    state.recovered, state.forget_wait = false, nil
  else
    forget_isolation(state)
  end
end

-- Whether `track`, or a track inside it when it is a folder of voices, has an item playing at project second `at`: the chapter's own
-- audio is what the page asked for. Soloing the folder in place plays its children (REAPER 7.82, the sub-track note's section 6a, row 13).
local function plays_at(track, at)
  for _, member in ipairs(core.with_descendants(track)) do
    for index = 0, reaper.CountTrackMediaItems(member) - 1 do
      local item = reaper.GetTrackMediaItem(member, index)
      local position = reaper.GetMediaItemInfo_Value(item, 'D_POSITION')
      if position <= at + 1e-6 and at < position + reaper.GetMediaItemInfo_Value(item, 'D_LENGTH') then
        return true
      end
    end
  end
  return false
end

local NO_TRACK = "The chapter's track is not in the REAPER project."
local NO_ISOLATION = "The chapter's track could not be soloed because REAPER's resource folder is not writable, so nothing was played."
local NO_AUDIO_THERE = "The chapter's track has no audio at that time in the REAPER project."

-- Resolves the track a play names. Answers nil, nil for a play that names none (it plays the project as it is), the track when it is there and
-- has audio at `start`, and false plus the sentence when it is not: nothing has been changed yet, so the page can say so and play in the app.
local function track_for_play(guid_text, start)
  if guid_text == nil or guid_text == '' then
    return nil, nil
  end
  local track = find_track(guid_text)
  if not track then
    return false, NO_TRACK
  end
  if not plays_at(track, start) then
    return false, NO_AUDIO_THERE
  end
  return track, nil
end

-- Selects `track` and silences every other track (solo in place), remembering what to put back. Replaces an isolation already in place.
local function isolate(state, track)
  -- A file left by an earlier REAPER is put right before this isolation writes its own.
  recover_isolation(state)
  release_isolation(state)
  local rows = {}
  for _, other in ipairs(tracks()) do
    local chosen = other == track
    local row = {
      guid = track_guid(other),
      solo = reaper.GetMediaTrackInfo_Value(other, 'I_SOLO'),
      selected = flag(reaper.GetMediaTrackInfo_Value(other, 'I_SELECTED')),
      set_solo = chosen and SOLO_IN_PLACE or 0,
      set_selected = chosen,
    }
    if chosen then
      row.mute = reaper.GetMediaTrackInfo_Value(other, 'B_MUTE')
      row.set_mute = 0
    end
    rows[#rows + 1] = row
  end
  if not save_isolation(rows) then
    return false
  end
  -- The file is this isolation's now: no retry may remove it.
  state.isolated, state.forget_wait = rows, nil
  for index, other in ipairs(tracks()) do
    local row = rows[index]
    if reaper.GetMediaTrackInfo_Value(other, 'I_SOLO') ~= row.set_solo then
      reaper.SetMediaTrackInfo_Value(other, 'I_SOLO', row.set_solo)
    end
    if flag(reaper.GetMediaTrackInfo_Value(other, 'I_SELECTED')) ~= row.set_selected then
      reaper.SetMediaTrackInfo_Value(other, 'I_SELECTED', row.set_selected and 1 or 0)
    end
    if row.set_mute ~= nil and row.mute ~= row.set_mute then
      reaper.SetMediaTrackInfo_Value(other, 'B_MUTE', row.set_mute)
    end
  end
  return true
end

-- Drops the stretch being played and whatever was silenced for it.
local function drop_range(state)
  state.range = nil
  release_isolation(state)
end

local function set_cursor(session_dir, run_id, text)
  local seconds = seconds_from(text)
  if not seconds then
    event(session_dir, 'ERROR', run_id, 'The place to put the cursor is not a usable number of seconds.')
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  -- Scroll the view, do not seek playback: like go_to and punch_to, going somewhere is not an edit.
  reaper.SetEditCurPos(seconds, true, false)
  core.cursor_moved()
  event(session_dir, 'CURSOR_SET', run_id, string.format('%.6f', seconds))
end

-- The stretch play_range is playing, or nil (kept in the module's state, which the registered handlers share): any other play, a stop or a newer
-- stretch replaces it, and REAPER stopped by the narrator drops it.
local function play_from(session_dir, state, run_id, text, track_text, release_loop)
  state.range = nil
  local seconds = seconds_from(text)
  if not seconds then
    event(session_dir, 'ERROR', run_id, 'The place to play from is not a usable number of seconds.')
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  local track, why = track_for_play(track_text, seconds)
  if track == false then
    event(session_dir, 'ERROR', run_id, why)
    return
  end
  -- The isolation of an earlier play is let go only now the new play is accepted: a refused one leaves the running play as it was.
  if track then
    if not isolate(state, track) then
      event(session_dir, 'ERROR', run_id, NO_ISOLATION)
      return
    end
  else
    release_isolation(state)
  end
  if release_loop then
    release_loop()
  end
  local play_state = reaper.GetPlayState()
  -- The app moves the cursor here: the stop guard must not put it back.
  core.cursor_moved()
  if play_state % 2 == 1 then
    reaper.SetEditCurPos(seconds, true, true)
  else
    if play_state ~= 0 then
      -- Paused: Play would carry on from where it paused, not from the time.
      reaper.OnStopButton()
    end
    reaper.SetEditCurPos(seconds, true, false)
    reaper.OnPlayButton()
  end
  state.own_play = { seen = false, waited = 0 }
  event(session_dir, 'TRANSPORT_PLAYING', run_id, string.format('%.6f', seconds))
end

-- How many ticks a play this app started is waited for to show before it is taken never to have started.
local OWN_START_TICKS = 30

-- The play this app started, kept while REAPER plays or pauses it: once REAPER stops (the narrator, the end of a stretch) or records, a play
-- that follows is the narrator's, and `stop_play` with `own` leaves it (#4655).
local function own_play_tick(state)
  local own = state.own_play
  if not own then
    return
  end
  local play_state = reaper.GetPlayState()
  if play_state >= 4 or (play_state == 0 and (own.seen or own.waited >= OWN_START_TICKS)) then
    state.own_play = nil
  elseif play_state == 0 then
    own.waited = own.waited + 1
  else
    own.seen = true
  end
end

local function stop_play(session_dir, state, run_id, only_own, release_loop)
  if only_own and not state.own_play then
    event(session_dir, 'TRANSPORT_STOPPED', run_id, string.format('%.6f', reaper.GetCursorPosition()), '0')
    return
  end
  state.own_play = nil
  state.range = nil
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  release_isolation(state)
  if release_loop then
    release_loop()
  end
  if reaper.GetPlayState() > 0 then
    reaper.OnStopButton()
  end
  event(session_dir, 'TRANSPORT_STOPPED', run_id, string.format('%.6f', reaper.GetCursorPosition()), only_own and '1' or nil)
end

-- play_range: the longest stretch the DAW is asked to play, the room around the start in which the play head counts as having arrived (REAPER still
-- reports the old head for a moment after a seek, and a head of another place is not this stretch), how far past the end a head still counts as near the
-- stretch (for telling another feature's play from this one), and how long past the stretch's own length the play is allowed before it is stopped anyway.
local MAX_RANGE_SECONDS = 600
local ARRIVE_BEFORE_SECONDS = 0.25
local ARRIVE_AFTER_SECONDS = 0.5
local RANGE_DEADLINE_SLACK_SECONDS = 2
-- How far the cursor may be from the stretch's start before the play is taken to be another feature's.
local RANGE_CURSOR_EPSILON = 0.01

-- Plays the project from `start` and stops it at `end`, both project seconds: the DAW's own transport, so its sound is the project's with the
-- narrator's FX chain. The stop is range_tick's, one tick after the play head passes the end, so it does not wait on the app.
local function play_range(session_dir, state, run_id, start_text, end_text, track_text, release_loop)
  local start, stop = seconds_from(start_text), seconds_from(end_text)
  if not start or not stop or stop <= start or stop - start > MAX_RANGE_SECONDS then
    event(session_dir, 'ERROR', run_id, 'The stretch to play is not a usable pair of times.')
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  local track, why = track_for_play(track_text, start)
  if track == false then
    event(session_dir, 'ERROR', run_id, why)
    return
  end
  if track then
    if not isolate(state, track) then
      event(session_dir, 'ERROR', run_id, NO_ISOLATION)
      return
    end
  else
    release_isolation(state)
  end
  if release_loop then
    release_loop()
  end
  local play_state = reaper.GetPlayState()
  -- The app moves the cursor here: the stop guard must not put it back.
  core.cursor_moved()
  if play_state % 2 == 1 then
    reaper.SetEditCurPos(start, true, true)
  else
    if play_state ~= 0 then
      reaper.OnStopButton()
    end
    reaper.SetEditCurPos(start, true, false)
    reaper.OnPlayButton()
  end
  state.range = { start = start, stop = stop, arrived = false, deadline = reaper.time_precise() + (stop - start) + RANGE_DEADLINE_SLACK_SECONDS }
  state.own_play = { seen = false, waited = 0 }
  event(session_dir, 'RANGE_PLAYING', run_id, string.format('%.6f', start), string.format('%.6f', stop))
end

-- One tick of a stretch being played: stops REAPER once the play head has arrived in it and passed its end (or the deadline passed), and drops
-- the stretch when REAPER is not playing any more (the narrator stopped it) or is recording.
local function range_tick(state)
  local range = state.range
  if not range then
    return
  end
  local play_state = reaper.GetPlayState()
  if play_state % 2 ~= 1 or play_state >= 4 then
    drop_range(state)
    return
  end
  local head = reaper.GetPlayPosition() or 0
  local near = head >= range.start - ARRIVE_BEFORE_SECONDS and head <= range.stop + ARRIVE_AFTER_SECONDS
  -- Another feature's play (Compare's pass, a navigation play) sets the cursor to its own start and presses Play without telling this module. A cursor
  -- that is no longer at the start, with a play head nowhere near the stretch, is that: the stretch is dropped, so it never stops a play it did not start.
  if not near and math.abs(reaper.GetCursorPosition() - range.start) > RANGE_CURSOR_EPSILON then
    drop_range(state)
    return
  end
  -- The head has arrived once it is read inside the stretch. A reading at or past the end is never an arrival: right after a seek REAPER can still
  -- report the head of the play before, which for the same stretch played twice sits just past its end.
  if not range.arrived and head >= range.start - ARRIVE_BEFORE_SECONDS and head < range.stop then
    range.arrived = true
  end
  if (range.arrived and head >= range.stop) or reaper.time_precise() >= range.deadline then
    drop_range(state)
    reaper.OnStopButton()
  end
end

-- One tick of a track isolated by a play with no stretch (play_from): put back once REAPER does not play any more.
local function isolation_tick(state)
  if not state.isolated then
    return
  end
  local play_state = reaper.GetPlayState()
  if play_state % 2 ~= 1 or play_state >= 4 then
    release_isolation(state)
  end
end

-- The watch: the longest lease a host can take, how often a playing position is sent, and how far the cursor must move to count as moved.
local MAX_LEASE_SECONDS = 10
local POSITION_INTERVAL_SECONDS = 0.25
local CURSOR_EPSILON = 0.001

local function watch_transport(session_dir, state, run_id, text)
  local lease = seconds_from(text)
  if not lease or lease <= 0 then
    event(session_dir, 'ERROR', run_id, 'The watch lease is not a usable number of seconds.')
    return
  end
  lease = math.min(lease, MAX_LEASE_SECONDS)
  local expires = reaper.time_precise() + lease
  if state.watch then
    state.watch.expires = expires
  else
    state.watch = { expires = expires }
  end
  event(session_dir, 'TRANSPORT_WATCHING', run_id, string.format('%d', math.floor(lease + 0.5)))
end

-- One tick of the watch, called by the bridge's tick loop after the commands: sends TRANSPORT when the play state changed, the
-- cursor moved, or REAPER has been playing for POSITION_INTERVAL_SECONDS since the last one, and drops the watch once its lease is up.
local function watch_tick(session_dir, state)
  local watch = state.watch
  if not watch then
    return
  end
  local now = reaper.time_precise()
  if now >= watch.expires then
    state.watch = nil
    return
  end
  local play_state, cursor = reaper.GetPlayState(), reaper.GetCursorPosition()
  local changed = watch.sent_at == nil or play_state ~= watch.play_state or math.abs(cursor - watch.cursor) > CURSOR_EPSILON
  local due = play_state % 2 == 1 and watch.sent_at ~= nil and (now - watch.sent_at) >= POSITION_INTERVAL_SECONDS
  if not (changed or due) then
    return
  end
  watch.play_state, watch.cursor, watch.sent_at = play_state, cursor, now
  event(session_dir, 'TRANSPORT', '', play_state, string.format('%.6f', reaper.GetPlayPosition() or 0), string.format('%.6f', cursor))
end

-- Arms `target` and disarms every other armed track: the one armed track record_start needs. Answers how many tracks were disarmed and whether any arm changed.
local function arm_exclusively(target)
  local disarmed, changed = 0, false
  for _, track in ipairs(tracks()) do
    if track == target then
      if not armed(track) then
        set_armed(track, true)
        changed = true
      end
    elseif armed(track) then
      set_armed(track, false)
      disarmed, changed = disarmed + 1, true
    end
  end
  return disarmed, changed
end

local function arm_only(session_dir, state, run_id, guid_text, keep, monitor_lane)
  if not reaper.APIExists('CountTracks') or not reaper.APIExists('SetMediaTrackInfo_Value') then
    event(session_dir, 'ERROR', run_id, 'This REAPER version cannot arm tracks.')
    return
  end
  -- state.recording is set from the moment record_start presses record, before GetPlayState reports it: a lane armed in that window
  -- would move the take to another track and drop the arms to put back.
  if recording() or (keep and state.recording and not state.recording.started) then
    event(session_dir, 'ERROR', run_id, 'REAPER is recording. Stop recording first.')
    return
  end
  -- A press that arms to record is refused while REAPER plays or is paused before any arm moves, as record_start would after: the
  -- host takes the transport from the heartbeat, which can be a beat behind, and the arms put back need a take of ours. The Booth's
  -- lane choice (keep) may arm while the transport runs.
  if not keep and reaper.GetPlayState() ~= 0 then
    event(session_dir, 'ERROR', run_id, 'REAPER is playing. Stop it first.')
    return
  end
  local target = find_track(guid_text)
  if not target then
    event(session_dir, 'TRACK_STALE', run_id, guid_text)
    return
  end
  if not state.saved_arms then
    local arms = {}
    for _, track in ipairs(tracks()) do
      arms[track_guid(track)] = armed(track)
    end
    state.saved_arms = { arms = arms }
  end
  state.saved_arms.target = track_guid(target)
  local disarmed, changed = arm_exclusively(target)
  local target_guid = state.saved_arms.target
  if keep then
    -- arm_lane: the arms are the narrator's now, so nothing is put back at a stop.
    state.saved_arms = nil
  end
  if monitor_lane then
    -- arm_lane with `monitor`: the lane's input monitoring is on too (narration_monitor.lua); the answer says whether this call turned it on.
    event(session_dir, 'ARMED', run_id, target_guid, disarmed, changed and 1 or 0, monitor_lane(target))
    return
  end
  event(session_dir, 'ARMED', run_id, target_guid, disarmed, changed and 1 or 0)
end

-- How many defer cycles record_start waits for GetPlayState to report recording after pressing record (about a second
-- at REAPER's usual defer rate). The reference does not say the state changes within the same cycle; the verification
-- pass (row B2) records whether it does.
local START_WAIT_CYCLES = 30

local function started(session_dir, record)
  record.started = true
  event(session_dir, 'RECORD_STARTED', record.run_id, record.track, string.format('%.6f', record.position))
end

-- Watches a recording this bridge started, one defer cycle at a time: first until REAPER reports it (or the wait runs
-- out), then until it stops or record_stop ends it first. A start record_stop cancelled while REAPER was still starting
-- is stopped if it begins after all, so a late start is never left running.
local function watch(session_dir, state, record)
  local function tick()
    if record.cancelled then
      if recording() then
        reaper.OnStopButton()
      elseif record.waited < START_WAIT_CYCLES then
        record.waited = record.waited + 1
        reaper.defer(tick)
      end
      return
    end
    if state.recording ~= record then
      return
    end
    if not record.started then
      if recording() then
        started(session_dir, record)
      else
        record.waited = record.waited + 1
        if record.waited >= START_WAIT_CYCLES then
          state.recording = nil
          -- REAPER may still start late: until the next start, a stop must not put the narrator's arms back under it.
          state.start_gave_up = true
          event(session_dir, 'ERROR', record.run_id, 'REAPER did not start recording.')
          return
        end
      end
      reaper.defer(tick)
      return
    end
    if recording() then
      -- Where REAPER records now, for where it stopped when no item starts at the recording's start.
      record.last_play = reaper.GetPlayPosition()
      reaper.defer(tick)
      return
    end
    local restored, kept, points = finish(state)
    event(session_dir, 'RECORD_ENDED', record.run_id, restored, kept, points)
  end
  reaper.defer(tick)
end

-- The end of the latest item on the track, or 0 when it has none: D_POSITION + D_LENGTH, so nothing on it is overwritten.
local function track_end(track)
  local last = 0
  for index = 0, reaper.CountTrackMediaItems(track) - 1 do
    local item = reaper.GetTrackMediaItem(track, index)
    last = math.max(last, reaper.GetMediaItemInfo_Value(item, 'D_POSITION') + reaper.GetMediaItemInfo_Value(item, 'D_LENGTH'))
  end
  return last
end

-- The set of track GUIDs in `text`, a comma-separated list in any spelling (case, braces, spaces): the tracks the host names as not the
-- chapter's audio, a music bed the narrator marked as not a voice (#3559). Empty for no list, which is every older host.
local function guid_set(text)
  local set = {}
  for token in tostring(text or ''):gmatch('[^,]+') do
    local guid = normalize_guid(token)
    if guid ~= '' then
      set[guid] = true
    end
  end
  return set
end

-- `folder` and every track inside it less the tracks `skip` names and everything inside a skipped folder: the tracks whose audio is the
-- chapter's. The folder itself always stays. A skip that names nothing here answers core.with_descendants.
local function chapter_audio_members(folder, skip)
  local members = core.with_descendants(folder)
  if next(skip) == nil then
    return members
  end
  local out = { members[1] }
  local inside = 0 -- folder levels still open inside a skipped folder
  for index = 2, #members do
    local member = members[index]
    local delta = reaper.GetMediaTrackInfo_Value(member, 'I_FOLDERDEPTH')
    if inside > 0 then
      inside = inside + delta
    elseif skip[track_guid(member)] then
      inside = math.max(delta, 0)
    else
      out[#out + 1] = member
    end
  end
  return out
end

-- The end of the latest item on the folder or any track inside it (nested folders too), muted tracks included, or 0 when it holds none:
-- a chapter linked to a folder of voices goes on after the whole chapter, not after one voice. Items count whether or not they are muted,
-- so nothing recorded is overwritten. A track `skip` names is not the chapter's audio: a music bed that runs on past the narration does
-- not move where the next take starts.
local function folder_end(folder, skip)
  local last = 0
  for _, track in ipairs(chapter_audio_members(folder, skip)) do
    last = math.max(last, track_end(track))
  end
  return last
end

local function record_start(session_dir, state, run_id, guid_text, start_rule, folder_text, skip_text, release_loop)
  -- end_only and chapter_end_only are Record from the end: the narrator asked for the end, so a cursor left on the last stop does not count.
  -- here_kept is a start at a chosen place (punch_to put the cursor there): refused where REAPER would not keep the audio underneath.
  local kept_only = start_rule == 'here_kept'
  if kept_only then
    start_rule = ''
  end
  local end_only = start_rule == 'end_only' or start_rule == 'chapter_end_only'
  if end_only then
    start_rule = start_rule == 'end_only' and 'end' or 'chapter_end'
  end
  if start_rule ~= '' and start_rule ~= 'end' and start_rule ~= 'chapter_end' then
    event(session_dir, 'ERROR', run_id, 'Unknown start rule: ' .. start_rule .. '.')
    return
  end
  if not reaper.APIExists('CSurf_OnRecord') or not reaper.APIExists('CountTracks') then
    event(session_dir, 'ERROR', run_id, 'This REAPER version cannot start recording.')
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, 'REAPER is already recording.')
    return
  end
  if reaper.GetPlayState() ~= 0 then
    event(session_dir, 'ERROR', run_id, 'REAPER is playing. Stop it first.')
    return
  end
  local target = find_track(guid_text)
  if not target then
    event(session_dir, 'TRACK_STALE', run_id, guid_text)
    return
  end
  local armed_tracks = {}
  for _, track in ipairs(tracks()) do
    if armed(track) then
      armed_tracks[#armed_tracks + 1] = track
    end
  end
  if #armed_tracks == 0 then
    event(session_dir, 'ERROR', run_id, 'No track is armed.')
    return
  elseif #armed_tracks > 1 then
    event(session_dir, 'ERROR', run_id, 'More than one track is armed.')
    return
  elseif armed_tracks[1] ~= target then
    event(session_dir, 'ERROR', run_id, 'Another track is armed.')
    return
  end
  local folder
  if start_rule == 'chapter_end' then
    folder = find_track(normalize_guid(folder_text))
    if not folder then
      event(session_dir, 'TRACK_STALE', run_id, folder_text)
      return
    end
    local inside = false
    for _, member in ipairs(core.with_descendants(folder)) do
      inside = inside or member == target
    end
    if not inside then
      event(session_dir, 'ERROR', run_id, 'The armed track is not inside the chapter folder.')
      return
    end
  end
  -- Without this REAPER would cut the old audio back, or put the take on a lane: the host records after the last audio instead.
  if kept_only and (core.overlap_refusal() ~= nil or reaper.GetMediaTrackInfo_Value(target, 'I_FREEMODE') == 2) then
    event(session_dir, 'ERROR', run_id, 'REAPER would not keep the audio at that place.')
    return
  end
  -- A kept finding loop would loop the take over the note's window.
  if release_loop then
    release_loop()
  end
  if start_rule == 'end' or start_rule == 'chapter_end' then
    -- Only now that every check passed. Like punch_to: scroll the view, do not seek playback, open no undo block. A cursor
    -- still where the last take on this track stopped is where the narrator goes on, later audio or not; anywhere else
    -- the take starts after the track's last item, so it never records over audio from a place nobody chose.
    local last = state.last_stop
    -- In a chapter folder the stop may have been on any voice of it: the narrator goes on from where the chapter was last stopped.
    local function stopped_here()
      if not last or math.abs(reaper.GetCursorPosition() - last.at) > STOP_EPSILON then
        return false
      end
      if not folder then
        return last.track == track_guid(target)
      end
      for _, member in ipairs(core.with_descendants(folder)) do
        if track_guid(member) == last.track then
          return true
        end
      end
      return false
    end
    local here = not end_only and stopped_here()
    if not here then
      reaper.SetEditCurPos(folder and math.max(folder_end(folder, guid_set(skip_text)), track_end(target)) or track_end(target), true, false)
    end
  end
  state.stop_guard = nil
  local record = {
    run_id = run_id,
    track = track_guid(target),
    position = reaper.GetCursorPosition(),
    waited = 0,
    changes_before = reaper.GetProjectStateChangeCount(0),
  }
  reaper.CSurf_OnRecord()
  state.recording = record
  state.start_gave_up = nil
  if recording() then
    started(session_dir, record)
  end
  watch(session_dir, state, record)
end

-- Moves a recording this bridge started to another voice while REAPER keeps recording (decision E1 of
-- docs/research/2026-10-30-booth-sub-track-recording.md): the new track is armed and the old one disarmed in the same
-- call, so REAPER ends the old voice's item and starts the new one's at the switch, with one undo point for the whole
-- take (section 6a, row 7). The remembered arms follow the voice, so the arms the narrator had come back at the stop.
-- Answers VOICE_SWITCHED|run|trackGuid|at, at being the play position of the switch.
local function switch_voice(session_dir, state, run_id, guid_text)
  local record = state.recording
  if not record then
    event(session_dir, 'RECORD_NOT_OURS', run_id)
    return
  end
  if not record.started then
    event(session_dir, 'ERROR', run_id, 'REAPER has not started recording yet.')
    return
  end
  if not recording() then
    -- The narrator stopped REAPER in this same cycle and the watch has not seen it yet: the take is over.
    event(session_dir, 'RECORD_NOT_OURS', run_id)
    return
  end
  local target = find_track(guid_text)
  if not target then
    event(session_dir, 'TRACK_STALE', run_id, guid_text)
    return
  end
  local at = reaper.GetPlayPosition()
  local guid = track_guid(target)
  if guid ~= record.track then
    local old = find_track(record.track)
    if not state.saved_arms then
      -- A recording started without arm_only: remember the arms as they are, the old voice armed.
      local arms = {}
      for _, track in ipairs(tracks()) do
        arms[track_guid(track)] = armed(track)
      end
      state.saved_arms = { arms = arms }
    end
    if state.saved_arms.arms[guid] == nil then
      state.saved_arms.arms[guid] = armed(target)
    end
    set_armed(target, true)
    if old then
      set_armed(old, false)
    end
    state.saved_arms.target = guid
    record.track, record.switched_at = guid, at
  end
  event(session_dir, 'VOICE_SWITCHED', run_id, guid, string.format('%.6f', at))
end

-- A take the narrator started in REAPER, as a record of ours, so that stopping it goes the way every stop goes: the cursor at its end,
-- where the next take goes on, one undo and the arms. It began where the edit cursor is while REAPER records (REAPER's Stop puts it
-- there) unless the narrator moved it during the take, maybe onto another item's start: the item found there is believed only when it
-- ends where REAPER was recording, else the play position is the end.
local function taken_over()
  local track = ''
  for _, candidate in ipairs(tracks()) do
    if armed(candidate) then
      track = track_guid(candidate)
      break
    end
  end
  return {
    track = track,
    position = reaper.GetCursorPosition(),
    changes_before = reaper.GetProjectStateChangeCount(0),
    started = true,
    taken_over = true,
  }
end

-- `any` is the narrator's own press on Stop: it stops whatever records, also a take started in REAPER (#5052). Every other stop (a cleanup
-- after a refused start, the app closing) comes without it and stops only what this bridge started.
local function record_stop(session_dir, state, run_id, any)
  if not state.recording and any and recording() then
    state.recording = taken_over()
    state.start_gave_up = nil
  end
  if not state.recording then
    -- A press that armed and was then refused (record_start found REAPER playing, punch_to failed) leaves no recording of ours to stop,
    -- but its arms are still the app's to put back: the host's stop after a refusal is how they come back. Not while REAPER records, which
    -- is the narrator's own take, and not after a start the watch gave up on, which REAPER may still begin on the arms as they are.
    if not recording() and not state.start_gave_up then
      restore_arms(state)
    end
    event(session_dir, 'RECORD_NOT_OURS', run_id)
    return
  end
  local record = state.recording
  if not record.started then
    record.cancelled = true
    event(session_dir, 'ERROR', record.run_id, 'Recording was stopped before REAPER started it.')
  end
  if recording() then
    -- Read before the stop: GetPlayPosition answers 0 just after it (docs/reference/daw/reaper.md, Transport).
    record.last_play = reaper.GetPlayPosition()
    reaper.OnStopButton()
  end
  local restored, kept, points = finish(state)
  event(session_dir, 'RECORD_STOPPED', run_id, restored, kept, points)
end

return function(registry)
  local state = {}
  registry.register('arm_only', function(ctx, args)
    arm_only(ctx.session_dir, state, args[1] or '', args[2] or '')
  end)
  registry.register('arm_lane', function(ctx, args)
    -- A third argument `monitor` also turns the lane's input monitoring on when it is off (narration_monitor.lua). Any other one is refused, and
    -- so is `monitor` when this bridge has no monitoring: a five-field answer would say the lane is not monitored as if the narrator had it on.
    local mode = args[3] or ''
    if mode ~= '' and mode ~= 'monitor' then
      event(ctx.session_dir, 'ERROR', args[1] or '', 'Unsupported arm_lane argument.')
      return
    end
    if mode == 'monitor' and not registry.monitor_lane then
      event(ctx.session_dir, 'ERROR', args[1] or '', 'This bridge cannot monitor a lane.')
      return
    end
    arm_only(ctx.session_dir, state, args[1] or '', args[2] or '', true, mode == 'monitor' and registry.monitor_lane or nil)
  end)
  registry.register('record_start', function(ctx, args)
    record_start(ctx.session_dir, state, args[1] or '', args[2] or '', args[3] or '', args[4] or '', args[5] or '', registry.navigation_release_loop)
  end)
  registry.register('record_stop', function(ctx, args)
    record_stop(ctx.session_dir, state, args[1] or '', args[2] == 'any')
  end)
  registry.register('switch_voice', function(ctx, args)
    switch_voice(ctx.session_dir, state, args[1] or '', args[2] or '')
  end)
  -- The app moved the cursor itself: the stop guard is for REAPER's seek after a stop, never for that.
  core.on_cursor_moved(function()
    state.stop_guard = nil
  end)
  core.on_playback_taken(function()
    state.own_play = nil
  end)
  registry.register('set_cursor', function(ctx, args)
    set_cursor(ctx.session_dir, args[1] or '', args[2] or '')
  end)
  registry.register('play_from', function(ctx, args)
    play_from(ctx.session_dir, state, args[1] or '', args[2] or '', args[3] or '', registry.navigation_release_loop)
  end)
  registry.register('play_range', function(ctx, args)
    play_range(ctx.session_dir, state, args[1] or '', args[2] or '', args[3] or '', args[4] or '', registry.navigation_release_loop)
  end)
  registry.register('stop_play', function(ctx, args)
    stop_play(ctx.session_dir, state, args[1] or '', args[2] == 'own', registry.navigation_release_loop)
  end)
  registry.register('watch_transport', function(ctx, args)
    watch_transport(ctx.session_dir, state, args[1] or '', args[2] or '')
  end)
  -- narration_track_create.lua: a created narration track is the one armed track (#3670), by the same loop as arm_only. Refused (false) while REAPER records or
  -- a record_start waits for REAPER to say so, as arm_lane is: the arm must not move a take already pressed. The arms are the narrator's from then on, so the
  -- arms arm_only remembered are forgotten, as arm_lane forgets them.
  registry.transport_arm_blocked = function()
    return recording() or (state.recording ~= nil and not state.recording.started)
  end
  registry.transport_arm_created = function(track)
    state.saved_arms = nil
    arm_exclusively(track)
  end
  -- Called by the tick loop (narration_ui_bridge.lua) once a tick after the commands.
  registry.transport_watch_tick = function(ctx)
    recover_isolation(state)
    if state.forget_wait then
      state.forget_wait = state.forget_wait - 1
      if state.forget_wait <= 0 then
        forget_isolation(state)
      end
    end
    range_tick(state)
    isolation_tick(state)
    own_play_tick(state)
    watch_tick(ctx.session_dir, state)
  end
  -- Whether a play has isolated a track, and the recovery of the isolation a closed REAPER left: narration_solo_chapter.lua waits for the first and runs
  -- the second before its own, so the two layers never restore each other's solos.
  registry.transport_isolated = function()
    return state.isolated ~= nil
  end
  registry.transport_recover = function()
    recover_isolation(state)
  end
  -- The recording this bridge started, or nil: narration_roll.lua restarts only that one (docs/reference/daw/capabilities.md).
  registry.transport_recording = function()
    return state.recording
  end
  -- The undo points the last recording this bridge started left, or nil: what narration_undo.lua's record_take may undo.
  -- forget is called once they are undone, so a second undo never reaches an older recording of the narrator's.
  -- A pickup marker renamed while the take was still the last action leaves a point on top of it (#4450). `before` is the change
  -- count and top label from before the rename; `open` counts, per marker, the marks over the take not yet taken back.
  registry.transport_marked_over_take = function(before, marker, delta)
    local last = state.last_take
    if last and last.count == before.count and before.label == (last.top or last.label) then
      last.count, last.top = reaper.GetProjectStateChangeCount(0), reaper.Undo_CanUndo2(0)
      last.over = (last.over or 0) + 1
      last.open = last.open or {}
      local open = (last.open[marker] or 0) + delta
      last.open[marker] = open ~= 0 and open or nil
    end
  end
  registry.transport_last_take = function()
    return state.last_take
  end
  registry.transport_forget_take = function()
    state.last_take = nil
  end
end

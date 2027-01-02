-- The PROJECT_STATUS reachability heartbeat narration_ui_bridge.lua's tick loop appends: the mechanism spike
-- S6 (docs/reference/daw/reaper.md) proved, wired into the same command loop compare_test.lua and
-- launcher_test.lua already exercise. Uses Session:all_events() (not :events(), which filters this tag out for every
-- other test file's sake - see harness.lua).

local H = require('harness')

local function only_event(s)
  local events = s:all_events()
  H.eq(#events, 1, 'expected exactly one event')
  return events[1]
end

-- The heartbeat less its last two fields: the timing switch (empty while off) and the track list's revision, which the tests at the end cover.
local function status(event)
  H.eq(event[8], '', 'the timing field is empty while the diagnostic is off')
  H.eq(event[9]:match('^%x+$') ~= nil and #event[9] == 16, true, 'the track list revision is 16 hex digits, got ' .. tostring(event[9]))
  return { event[1], event[2], event[3], event[4], event[5], event[6], event[7] }
end

H.test('the first tick sends a heartbeat naming the saved project, unsaved flag 0', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s:tick()
  H.eq(status(only_event(s)), { 'PROJECT_STATUS', '', 'C:\\Projects\\Book\\Book.rpp', '0', '0', '0', '0.000000' })
end)

H.test('an unsaved project heartbeats with an empty path and unsaved flag 1', function()
  local s = H.session({ project_path = '' })
  s:tick()
  H.eq(status(only_event(s)), { 'PROJECT_STATUS', '', '', '1', '0', '0', '0.000000' })
end)

H.test('the heartbeat run field is always empty, the broadcast shape events.go delivers to every subscriber', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s:tick()
  local event = only_event(s)
  H.eq(event[2], '', 'the run field (Fields[1] in Go) must be empty for a broadcast heartbeat')
end)

H.test('the heartbeat is throttled: it does not fire on every single tick', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  -- The fake clock (fake_reaper.lua) advances by exactly 1 unit per reaper.time_precise() call, and the bridge
  -- calls it once per tick inside heartbeat(): with HEARTBEAT_INTERVAL_SECONDS at 1.5, the pattern is
  -- fire / skip / fire / skip / fire ... (elapsed 0, 1, 2, 3, ... crossing 1.5 every other tick).
  s:tick() -- tick 1: fires (no previous heartbeat)
  s:tick() -- tick 2: elapsed 1 < 1.5, skipped
  local after_two = s:all_events()
  H.eq(#after_two, 1, 'the second tick must not send a second heartbeat one unit later')

  s:tick() -- tick 3: elapsed 2 >= 1.5, fires again
  local after_three = s:all_events()
  H.eq(#after_three, 1, 'the third tick fires the next heartbeat')
end)

H.test('a command in the same tick as a heartbeat still gets its own reply, and the heartbeat still appends', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s:send('close')
  local events = s:all_events()
  H.eq(#events, 1, 'close has no event of its own; only the heartbeat from this tick')
  H.eq(events[1][1], 'PROJECT_STATUS')
end)

H.test('events() filters the heartbeat out so every other test file sees only its own events', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s:tick()
  H.eq(s:events(), {}, 'the plain events() reader must not surface the heartbeat')
end)

H.test('the heartbeat carries the REAPER edit counter as its fourth field, and it follows the project', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake.change_count = 41
  s:tick()
  H.eq(only_event(s)[5], '41')
  s.fake.change_count = 42
  s:tick() -- throttled: no heartbeat
  s:tick()
  H.eq(only_event(s)[5], '42')
end)

H.test("the heartbeat's last field is REAPER's own unsaved flag, empty on a REAPER without the call (#3307)", function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake.change_count, s.fake.saved_count = 3, 3
  s:tick()
  H.eq(only_event(s)[10], '0')
  s.fake.change_count = 4
  s:tick() -- an edit waits for the next heartbeat
  s:tick()
  H.eq(only_event(s)[10], '1')
  s.fake.saved_count = 4
  s:tick() -- a save is heard at once
  H.eq(only_event(s)[10], '0')
  s.fake:remove_api('IsProjectDirty')
  s.fake.change_count = 5
  s:tick()
  s:tick()
  H.eq(only_event(s)[10], '')
end)

H.test('the heartbeat sends an empty edit counter on a REAPER without the call, and still sends the rest', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:remove_api('GetProjectStateChangeCount')
  s:tick()
  H.eq(status(only_event(s)), { 'PROJECT_STATUS', '', 'C:\\Projects\\Book\\Book.rpp', '0', '', '0', '0.000000' })
end)

-- docs/architecture/reaper-bridge.md: the heartbeat also carries the transport, so the host knows REAPER is playing or recording without asking
-- (the Heartbeat role reads; ReadAloudReaperState.recording was a click-refreshed read).

H.test('the heartbeat carries GetPlayState and the play position as its fifth and sixth fields', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake.play_state = 5
  s.fake.play_position = 12.5
  s:tick()
  local event = only_event(s)
  H.eq(event[6], '5', "playState is GetPlayState's bit field: 1 playing, 2 paused, 4 recording")
  H.eq(event[7], '12.500000', 'playPosition is GetPlayPosition, in seconds')
end)

H.test('a transport change sends a heartbeat at once, without waiting out the interval', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s:tick() -- fires (first heartbeat)
  s:all_events()
  s.fake.play_state = 5
  s:tick() -- elapsed 1 < 1.5, but the transport changed
  local events = s:all_events()
  H.eq(#events, 1, 'a record start must not wait for the next interval')
  H.eq(events[1][6], '5')
  s:tick() -- elapsed 1 since the last one, nothing changed: throttled again
  H.eq(#s:all_events(), 0, 'an unchanged transport is still throttled')
  s.fake.play_state = 0
  s:tick()
  local stopped = s:all_events()
  H.eq(#stopped, 1, 'a stop is sent at once too')
  H.eq(stopped[1][6], '0')
end)

H.test('a moving play position alone does not break the throttle', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake.play_state = 1
  s:tick()
  s:all_events()
  s.fake.play_position = 3
  s:tick() -- elapsed 1 < 1.5, the state is unchanged
  H.eq(#s:all_events(), 0, 'only a change of state, not the moving position, sends early')
end)

-- The Booth refuses Record when the project REAPER has open is not the linked one, and recovers when the narrator opens the right one.
-- Both depend on the heartbeat following the open project, so these pin that it does, and that it survives what a real session does.

H.test('opening another project is reported on the next heartbeat, by its own path', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s:tick()
  H.eq(only_event(s)[3], 'C:\\Projects\\Book\\Book.rpp')
  s.fake.project_path = 'D:\\Other\\Elsewhere.rpp'
  s:tick() -- throttled
  s:tick()
  H.eq(only_event(s)[3], 'D:\\Other\\Elsewhere.rpp', 'the host compares this path with the linked file, so it must follow the open project')
end)

H.test('a project path with spaces, Unicode, a network share or a very long name is sent whole', function()
  local long = 'C:\\' .. string.rep('long folder ', 25) .. 'Book.rpp'
  for _, path in ipairs({ 'C:\\My Books\\Café – 本.rpp', '\\\\server\\share\\Book.rpp', long }) do
    local s = H.session({ project_path = path })
    s:tick()
    H.eq(only_event(s)[3], path)
  end
end)

H.test('a project that is closed (no project handle) heartbeats as unsaved with an empty path, and keeps heartbeating', function()
  local s = H.session({ project_path = '' })
  s:tick()
  H.eq(only_event(s)[3], '')
  s:tick()
  s:tick()
  H.eq(only_event(s)[1], 'PROJECT_STATUS', 'a REAPER with nothing open is still a REAPER that answers')
end)

H.test('a bridge that starts again after REAPER restarted sends its heartbeat on its very first tick', function()
  for _ = 1, 2 do
    local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
    s:tick()
    H.eq(only_event(s)[1], 'PROJECT_STATUS', 'the host must hear a restarted REAPER at once, not after one interval')
  end
end)

-- #3859: the heartbeat carries the track list's revision, and a change to the list sends a heartbeat at once, so the host reads the list again
-- when it changed and at no other time.
local function revision_after_tick(s)
  s:tick()
  local events = s:all_events()
  return events[#events] and events[#events][9], #events
end

H.test('the track list revision is the same from one heartbeat to the next while the list is the same', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  local first = revision_after_tick(s)
  s:tick() -- throttled
  local third = revision_after_tick(s)
  H.eq(third, first)
end)

H.test('a track added, renamed, moved, put in a folder or removed changes the revision and sends a heartbeat at once', function()
  local changes = {
    added = function(fake)
      fake:add_track('Chapter 3')
    end,
    renamed = function(fake)
      fake.tracks[2].name = 'Chapter Two'
    end,
    moved = function(fake)
      fake.tracks[1], fake.tracks[2] = fake.tracks[2], fake.tracks[1]
    end,
    ['put in a folder'] = function(fake)
      fake.tracks[1].folder_depth, fake.tracks[2].folder_depth = 1, -1
    end,
    removed = function(fake)
      table.remove(fake.tracks, 2)
    end,
  }
  for name, change in pairs(changes) do
    local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
    s.fake:add_track('Chapter 1')
    s.fake:add_track('Chapter 2')
    local before = revision_after_tick(s)
    change(s.fake)
    s.fake.change_count = s.fake.change_count + 1
    -- One unit after the last heartbeat: the interval has not passed, so only the change sends this one.
    local after, sent = revision_after_tick(s)
    H.eq(sent, 1, name .. ': a heartbeat is sent on the tick the list changed')
    H.eq(after ~= before, true, name .. ': the revision changed')
  end
end)

H.test('an edit that leaves the track list alone raises the counter and sends no heartbeat before its time', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  s:tick()
  s:all_events()
  s.fake.change_count = s.fake.change_count + 1
  s:tick()
  H.eq(#s:all_events(), 0, 'the list is the same, so the heartbeat waits for its interval')
end)

-- The revision covers what the track list shows of REAPER's live half (GUID, name, folder depth): a mute, a selection or an arm is not a change
-- of the list, and a revision that moved on each would have every page read the tracks again on each click.
H.test('a track muted, selected or armed leaves the revision as it was', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  s.fake:add_track('Chapter 2')
  local before = revision_after_tick(s)
  s.fake.tracks[1].muted, s.fake.tracks[2].selected, s.fake.tracks[2].armed = true, true, true
  s.fake.change_count = s.fake.change_count + 1
  s:tick() -- the counter moved, so the revision is read, but it is the same: nothing is sent
  H.eq(#s:all_events(), 0, 'a mute, a selection or an arm sends no heartbeat at once')
  local after = revision_after_tick(s)
  H.eq(after, before)
end)

H.test('the heartbeat and tracks_read still agree after the list changed', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  local first = revision_after_tick(s)
  s.fake:add_track('Chapter 2')
  s.fake.tracks[1].name = 'Prologue'
  s.fake.change_count = s.fake.change_count + 1
  local beat, sent = revision_after_tick(s)
  H.eq(sent, 1, 'a heartbeat is sent on the tick the list changed')
  H.eq(beat ~= first, true)
  s:send('tracks_read', 'r1')
  H.eq(s:events()[1][6], beat)
end)

H.test('a track list change the edit counter does not count is in the next heartbeat', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  local before = revision_after_tick(s)
  s.fake.tracks[1].name = 'Prologue' -- no change_count: a script's edit outside an undo block
  s:tick() -- throttled, and the counter has not moved: nothing is read
  H.eq(#s:all_events(), 0)
  local after = revision_after_tick(s)
  H.eq(after ~= before, true)
end)

H.test('the revision the heartbeat carries is the one tracks_read answers for the same list', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  s.fake:add_track('Ch 2 | "The Sea"\nהים 🌊')
  local beat = revision_after_tick(s)
  s:send('tracks_read', 'r1')
  H.eq(s:events()[1][6], beat)
end)

H.test('two lists that differ only in where a name ends and its folder depth begins have different revisions', function()
  local function of(name, depth)
    local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
    local track = s.fake:add_track(name)
    track.guid, track.folder_depth = '{A}', depth
    return (revision_after_tick(s))
  end
  H.eq(of('Take 1', 0) ~= of('Take ', 10), true)
end)

H.test('a track replaced by another of the same name in the same place changes the revision', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  local before = revision_after_tick(s)
  s.fake.tracks[1] = s.fake:new_track('Chapter 1')
  s:tick() -- throttled
  local after = revision_after_tick(s)
  H.eq(after ~= before, true, 'the chapter link is to a GUID, so another track under the same name is another list')
end)

H.test('a REAPER that cannot list its tracks sends an empty revision and its heartbeat as before', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:remove_api('GetTrackGUID')
  s:tick()
  local event = only_event(s)
  H.eq(event[9], '')
  H.eq(event[1], 'PROJECT_STATUS')
end)

H.test('a track added or removed past the listing limit still changes the revision', function()
  local function of(count)
    local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
    for index = 1, count do
      s.fake:add_track('T').guid = '{' .. math.min(index, 2000) .. '}'
    end
    return (revision_after_tick(s))
  end
  H.eq(of(2001) ~= of(2002), true, 'the total is in the revision, as it is in TRACKS_READ_END')
end)

H.test('an edit counter that moves on every tick has the revision read at most once in a tenth of a second', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake.clock_step = 0.01
  s.fake:add_track('Chapter 1')
  local before = revision_after_tick(s)
  local reads = 0
  local real = reaper.CountTracks
  reaper.CountTracks = function(...)
    reads = reads + 1
    return real(...)
  end
  s.fake.tracks[1].name = 'Prologue'
  local sent = 0
  for _ = 1, 30 do
    s.fake.change_count = s.fake.change_count + 1
    s:tick()
    sent = sent + #s:all_events()
  end
  reaper.CountTracks = real
  H.eq(reads <= 4, true, reads .. ' reads of the track list in 30 ticks of 0.01 s')
  H.eq(sent, 1, 'the rename is still sent, once, when the wait ends')
  local s2 = s
  s2.fake.clock_step = 1
  H.eq(revision_after_tick(s2) ~= before, true)
end)

H.test('a revision that cannot be read is sent empty and the heartbeat goes on', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  local real = reaper.GetTrackGUID
  reaper.GetTrackGUID = function()
    error('REAPER raised')
  end
  s:tick()
  local event = only_event(s)
  s:tick()
  s:tick()
  local later = #s:all_events()
  reaper.GetTrackGUID = real
  H.eq(event[1], 'PROJECT_STATUS')
  H.eq(event[9], '')
  H.eq(later, 1, 'the next heartbeat is sent too')
end)

H.test('one edit just after a heartbeat is read when the wait ends, not at the next interval', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake.clock_step = 0.01
  s.fake:add_track('Chapter 1')
  local before = revision_after_tick(s)
  s.fake.tracks[1].name = 'Prologue'
  s.fake.change_count = s.fake.change_count + 1 -- once: the counter is still from here on
  local sent, after = 0, nil
  for _ = 1, 40 do -- 0.4 s, well inside the 1.5 s interval
    s:tick()
    for _, event in ipairs(s:all_events()) do
      sent, after = sent + 1, event[9]
    end
  end
  H.eq(sent, 1, 'the rename is sent once the tenth of a second has passed')
  H.eq(after ~= before, true)
end)

H.test('a revision that can no longer be read replaces the last one with an empty one at once', function()
  local s = H.session({ project_path = 'C:\\Projects\\Book\\Book.rpp' })
  s.fake:add_track('Chapter 1')
  local before = revision_after_tick(s)
  H.eq(#before, 16)
  local real = reaper.GetTrackGUID
  reaper.GetTrackGUID = function()
    error('REAPER raised')
  end
  s.fake.change_count = s.fake.change_count + 1
  local after, sent = revision_after_tick(s)
  reaper.GetTrackGUID = real
  H.eq(sent, 1, 'a heartbeat is sent at once: the host must not keep a list on a revision REAPER no longer confirms')
  H.eq(after, '')
end)

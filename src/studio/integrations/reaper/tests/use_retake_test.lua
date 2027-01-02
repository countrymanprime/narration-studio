-- use_retake and restore_retake (narration_replace.lua, #5114): a retake recorded after the chapter's last audio goes into
-- the old read's place, the old read to the muted Cuts track, and both come back.

local H = require('harness')

local LABEL = H.brand.name .. ': use new read'
local RETURN_LABEL = H.brand.name .. ': put old read back'
local CUTS_KEY = H.brand.identity.reaperExtPrefix .. 'cuts'
local ID = 't-0001'

-- One chapter item (0-20), an aside (22-24), the retake across two items (30-34 and 34-36, of which 31-35 is the retake)
-- and something said after it (38-40).
local function project()
  local s = H.session()
  local track = s.fake:add_track('Chapter 1')
  local item = s.fake:add_item(track, { position = 0, length = 20, source = 'ch1.wav' })
  local aside = s.fake:add_item(track, { position = 22, length = 2, source = 'aside.wav' })
  local first = s.fake:add_item(track, { position = 30, length = 4, source = 'retake-a.wav' })
  local second = s.fake:add_item(track, { position = 34, length = 2, source = 'retake-b.wav' })
  local after = s.fake:add_item(track, { position = 38, length = 2, source = 'after.wav' })
  return s, { track = track, item = item, aside = aside, first = first, second = second, after = after }
end

-- The words at 5-8 (3 s) read again at 31-35 (4 s).
local function use(s, p, start, finish, retake)
  s:send('use_retake', 'r1', p.item.guid, start or '5', finish or '8', p.first.guid, retake or ('31|' .. p.second.guid .. '|35|10|' .. ID))
end

local function layout(track)
  local out = {}
  for _, item in ipairs(track.items) do
    out[#out + 1] = { item.takes[1].source.file, item.position, item.length }
  end
  table.sort(out, function(a, b)
    return a[2] < b[2]
  end)
  return out
end

local function calls(s, name)
  local count = 0
  for _, call in ipairs(s.fake.calls) do
    if call.name == name then
      count = count + 1
    end
  end
  return count
end

local function cuts(s)
  for _, track in ipairs(s.fake.tracks) do
    if track.ext and track.ext[CUTS_KEY] then
      return track
    end
  end
end

H.test('use_retake moves the retake into the old read place, parks the old read and keeps every other pause', function()
  local s, p = project()
  use(s, p)
  local events = s:events()
  H.eq({ events[1][1], events[1][5], events[1][6] }, { 'RETAKE_USED', '1.000000', '1' })
  H.eq(layout(p.track), {
    { 'ch1.wav', 0, 5 },
    { 'retake-a.wav', 5, 3 }, -- 31-34
    { 'retake-b.wav', 8, 1 }, -- 34-35
    { 'ch1.wav', 9, 12 }, -- the rest of the chapter item, 1 s later
    { 'aside.wav', 23, 2 },
    { 'retake-a.wav', 31, 1 }, -- said before the retake: 30-31, 1 s later
    { 'retake-b.wav', 32, 1 }, -- said after it: was 35-36, and 38 stays 3 s after it began
    { 'after.wav', 35, 2 },
  })
  H.eq(cuts(s).muted, true)
  H.eq(layout(cuts(s)), { { 'ch1.wav', 5, 3 } })
  H.eq(#s.fake.undo, 1)
  H.eq(s.fake.undo[1].label, LABEL)
end)

H.test('restore_retake puts both reads back where they were', function()
  local s = H.session()
  local track = s.fake:add_track('Chapter 1')
  local item = s.fake:add_item(track, { position = 0, length = 20, source = 'ch1.wav' })
  s.fake:add_item(track, { position = 22, length = 2, source = 'aside.wav' })
  local retake = s.fake:add_item(track, { position = 30, length = 4, source = 'retake.wav' })
  s:send('use_retake', 'r1', item.guid, '5', '8', retake.guid, '30|' .. retake.guid .. '|34|10|' .. ID)
  H.eq(s:events()[1][1], 'RETAKE_USED')
  s:send('restore_retake', 'r2', ID)
  local back = s:events()[1]
  H.eq({ back[1], back[5], back[6] }, { 'RETAKE_RESTORED', '1', '30.000000' })
  -- The splits stay: the pieces play what the whole item played.
  H.eq(layout(track), {
    { 'ch1.wav', 0, 5 },
    { 'ch1.wav', 5, 3 },
    { 'ch1.wav', 8, 12 },
    { 'aside.wav', 22, 2 },
    { 'retake.wav', 30, 4 },
  })
  H.eq(layout(cuts(s)), {})
  H.eq(s.fake.undo[2].label, RETURN_LABEL)
end)

H.test('restore_retake changes nothing when either read is no longer as it was left', function()
  for _, broken in ipairs({ 'item', 'cut' }) do
    local s, p = project()
    use(s, p)
    s:events()
    if broken == 'item' then
      p.first.length = 1
      for _, item in ipairs(p.track.items) do
        if item.position == 8 then
          item.position = 8.5
        end
      end
    else
      cuts(s).items[1].length = 1
    end
    local before, undos = layout(p.track), #s.fake.undo
    s:send('restore_retake', 'r2', ID)
    H.eq(s:events(), { { 'ITEM_STALE', 'r2', ID, broken } })
    H.eq(layout(p.track), before)
    H.eq(#s.fake.undo, undos)
  end
end)

H.test('use_retake refuses while recording, out of place or stale, and changes nothing', function()
  for _, case in ipairs({
    { recording = true, want = 'REAPER is recording. Stop recording first.' },
    { start = '5', finish = '32', want = 'The words to replace are not inside that item.' },
    {
      retake = function(p)
        return '2|' .. p.second.guid .. '|35|10|' .. ID
      end,
      want = 'The retake is not where it was heard, so nothing changed.',
    },
  }) do
    local s, p = project()
    if case.recording then
      s.fake.play_state = 4
    end
    local before = layout(p.track)
    use(s, p, case.start, case.finish, case.retake and case.retake(p))
    H.eq(s:events(), { { 'ERROR', 'r1', case.want } })
    H.eq(layout(p.track), before)
    H.eq(#s.fake.undo, 0)
  end
  -- A stretch read before the words is no retake of them.
  local s0, p0 = project()
  s0:send('use_retake', 'r1', p0.item.guid, '5', '8', p0.item.guid, '1|' .. p0.item.guid .. '|4|10|' .. ID)
  H.eq(s0:events(), { { 'ERROR', 'r1', 'The retake is not where it was heard, so nothing changed.' } })
  H.eq(#s0.fake.undo, 0)
  local s, p = project()
  s:send('use_retake', 'r1', p.item.guid, '5', '8', '{00000000-0000-0000-0000-000000000000}', '31|' .. p.second.guid .. '|35|10|' .. ID)
  H.eq(s:events()[1][1], 'ITEM_STALE')
end)

H.test('use_retake takes the whole change back when a step fails', function()
  local s, p = project()
  s.fake.reaper.MoveMediaItemToTrack = function()
    error('boom')
  end
  use(s, p)
  H.eq(s:events(), { { 'ERROR', 'r1', 'REAPER could not finish, so the change was taken back.' } })
  local undone = 0
  for _, call in ipairs(s.fake.calls) do
    if call.name == 'Undo_DoUndo2' then
      undone = undone + 1
    end
  end
  H.eq(undone, 1)
end)

-- Nothing on the track may lie over anything else after a change that was answered.
local function no_overlap(track)
  local rows = layout(track)
  for index = 2, #rows do
    H.truthy(rows[index][2] >= rows[index - 1][2] + rows[index - 1][3] - 0.001, 'overlap at ' .. rows[index][2])
  end
end

-- p1 0-8, p2 8-20, r1 22-26 and r2 28-36: two retakes.
local function two_retakes()
  local s = H.session()
  local track = s.fake:add_track('Chapter 1')
  local p1 = s.fake:add_item(track, { position = 0, length = 8, source = 'p1.wav' })
  local p2 = s.fake:add_item(track, { position = 8, length = 12, source = 'p2.wav' })
  local r1 = s.fake:add_item(track, { position = 22, length = 4, source = 'r1.wav' })
  local r2 = s.fake:add_item(track, { position = 28, length = 8, source = 'r2.wav' })
  s:send('use_retake', 'r1', p1.guid, '5', '8', r1.guid, '22|' .. r1.guid .. '|26|10|a')
  H.eq(s:events()[1][1], 'RETAKE_USED')
  return s, { track = track, p1 = p1, p2 = p2, r1 = r1, r2 = r2 }
end

-- A chapter item 0-40 and three retakes after it: r1 42-45, r2 48-55 and r3 58-64, or back to back from 42.
local function three_retakes(close)
  local s = H.session()
  local track = s.fake:add_track('Chapter 1')
  local chapter = s.fake:add_item(track, { position = 0, length = 40, source = 'ch.wav' })
  local spans = close and { { 42, 4 }, { 46, 3 }, { 49, 3 } } or { { 42, 3 }, { 48, 7 }, { 58, 6 } }
  local retakes = {}
  for index, span in ipairs(spans) do
    retakes[index] = s.fake:add_item(track, { position = span[1], length = span[2], source = 'r' .. index .. '.wav' })
  end
  return s, track, chapter, retakes
end

-- The chapter item now holding the source second, and the project second it is at.
local function where(track, second)
  for _, item in ipairs(track.items) do
    local from = item.takes[1].startoffs
    if item.takes[1].source.file == 'ch.wav' and second >= from and second < from + item.length then
      return item, item.position + second - from
    end
  end
end

local ORDERS = { { 1, 2, 3 }, { 1, 3, 2 }, { 2, 1, 3 }, { 2, 3, 1 }, { 3, 1, 2 }, { 3, 2, 1 } }

H.test('any order of using and putting back three retakes succeeds, overlaps nothing and leaves none inside the chapter', function()
  -- The chapter's words each retake reads again, as source seconds.
  local words = { { 2, 5 }, { 12, 18 }, { 25, 29 } }
  for _, close in ipairs({ false, true }) do
    for _, using in ipairs(ORDERS) do
      for _, returning in ipairs(ORDERS) do
        local s, track, _, retakes = three_retakes(close)
        for _, n in ipairs(using) do
          local item, at = where(track, words[n][1])
          local r = retakes[n]
          local tail = r.position .. '|' .. r.guid .. '|' .. (r.position + r.length) .. '|10|t' .. n
          s:send('use_retake', 'u', item.guid, tostring(at), tostring(at + words[n][2] - words[n][1]), r.guid, tail)
          H.eq(s:events()[1][1], 'RETAKE_USED')
          no_overlap(track)
        end
        for _, n in ipairs(returning) do
          s:send('restore_retake', 'p', 't' .. n)
          H.eq(s:events()[1][1], 'RETAKE_RESTORED')
          no_overlap(track)
        end
        local chapter_end, first_retake = 0, math.huge
        for _, item in ipairs(track.items) do
          if item.takes[1].source.file == 'ch.wav' then
            chapter_end = math.max(chapter_end, item.position + item.length)
          else
            first_retake = math.min(first_retake, item.position)
          end
        end
        H.truthy(math.abs(chapter_end - 40) < 0.001, 'the chapter is as long as it was: ' .. chapter_end)
        H.truthy(first_retake >= chapter_end - 0.001, 'a retake stands inside the chapter at ' .. first_retake)
      end
    end
  end
end)

H.test('a recording made in the old pause stays, and the retake goes after it with that pause', function()
  local s, p = project()
  use(s, p)
  s:events()
  local take = s.fake:add_item(p.track, { position = 40, length = 10, source = 'new.wav' })
  s:send('restore_retake', 'r2', ID)
  H.eq(s:events()[1][1], 'RETAKE_RESTORED')
  no_overlap(p.track)
  local rows = layout(p.track)
  local first_back
  for _, row in ipairs(rows) do
    if row[1] == 'retake-a.wav' and row[3] == 3 then
      first_back = row[2]
    end
  end
  -- The retake was cut out of a longer recording, so there was no pause before it.
  H.eq(first_back, take.position + take.length)
end)

H.test('a retake of several items keeps their pause and overlap, their fades, and goes back', function()
  for _, second_at in ipairs({ 35, 33 }) do
    local s = H.session()
    local track = s.fake:add_track('Chapter 1')
    local item = s.fake:add_item(track, { position = 0, length = 20, source = 'ch.wav' })
    local a = s.fake:add_item(track, { position = 30, length = 3.01, source = 'ra.wav', fadein = 0.25, fadeout = 0.25 })
    local b = s.fake:add_item(track, { position = second_at, length = 2, source = 'rb.wav' })
    local before = layout(track)
    s:send('use_retake', 'r1', item.guid, '5', '8', a.guid, '30|' .. b.guid .. '|' .. (second_at + 2) .. '|10|c')
    H.eq(s:events()[1][1], 'RETAKE_USED')
    -- The seams: what meets the new read fades too.
    local left, right
    for _, other in ipairs(track.items) do
      if other.position == 0 then
        left = other
      elseif other.position == 5 + second_at + 2 - 30 then
        right = other
      end
    end
    H.eq({ left.fadeout, right.fadein }, { 0.01, 0.01 })
    s:send('restore_retake', 'r2', 'c')
    H.eq(s:events()[1][1], 'RETAKE_RESTORED')
    local now = layout(track)
    H.eq(now[#now - 1], before[2])
    H.eq(now[#now], before[3])
    H.eq({ a.fadein, a.fadeout, left.fadeout, right.fadein }, { 0.25, 0.25, 0, 0 })
  end
end)

H.test('restore_retake refuses when a copy of the new read is on the track', function()
  local s = H.session()
  local track = s.fake:add_track('Chapter 1')
  local item = s.fake:add_item(track, { position = 0, length = 20, source = 'ch.wav' })
  local retake = s.fake:add_item(track, { position = 30, length = 4, source = 'ra.wav' })
  s:send('use_retake', 'r1', item.guid, '5', '8', retake.guid, '30|' .. retake.guid .. '|34|10|d')
  H.eq(s:events()[1][1], 'RETAKE_USED')
  -- REAPER copies an item's extension data with it.
  local copy = s.fake:add_item(track, { position = 40, length = 4, source = 'ra.wav' })
  for key, value in pairs(retake.ext) do
    copy.ext[key] = value
  end
  local before = layout(track)
  s:send('restore_retake', 'r2', 'd')
  H.eq(s:events(), { { 'ITEM_STALE', 'r2', 'd', 'item' } })
  H.eq(layout(track), before)
end)

H.test('use_retake leaves the narrator last action alone when no undo point was made', function()
  local s, p = project()
  s.fake.reaper.MoveMediaItemToTrack = function()
    error('boom')
  end
  s.fake.reaper.Undo_CanUndo2 = function()
    return 'Move media items'
  end
  use(s, p)
  H.eq(s:events(), { { 'ERROR', 'r1', 'REAPER could not finish. Check the project.' } })
  H.eq(calls(s, 'Undo_DoUndo2'), 0)
end)

H.test('a neighbour that was its own item keeps its own fade after a put-back', function()
  local s = H.session()
  local track = s.fake:add_track('Chapter 1')
  local before = s.fake:add_item(track, { position = 0, length = 5, source = 'a.wav', fadeout = 0.4 })
  local item = s.fake:add_item(track, { position = 5, length = 10, source = 'b.wav' })
  local retake = s.fake:add_item(track, { position = 20, length = 4, source = 'r.wav' })
  s:send('use_retake', 'r1', item.guid, '5', '8', retake.guid, '20|' .. retake.guid .. '|24|10|f')
  H.eq(s:events()[1][1], 'RETAKE_USED')
  s:send('restore_retake', 'r2', 'f')
  H.eq(s:events()[1][1], 'RETAKE_RESTORED')
  H.eq(before.fadeout, 0.4)
end)

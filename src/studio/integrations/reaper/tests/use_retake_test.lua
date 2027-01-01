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
  local s, p = project()
  local before = layout(p.track)
  use(s, p)
  s:events()
  s:send('restore_retake', 'r2', ID)
  H.eq(s:events()[1][1], 'RETAKE_RESTORED')
  local now = layout(p.track)
  -- The splits stay: the pieces play what the whole items played.
  H.eq(now[1], { 'ch1.wav', 0, 5 })
  H.eq(now[2], { 'ch1.wav', 5, 3 })
  H.eq(now[3], { 'ch1.wav', 8, 12 })
  H.eq(now[4], before[2])
  H.eq(now[5], { 'retake-a.wav', 30, 1 })
  H.eq(now[6], { 'retake-a.wav', 31, 3 })
  H.eq(now[7], { 'retake-b.wav', 34, 1 })
  H.eq(now[8], { 'retake-b.wav', 35, 1 })
  H.eq(now[9], before[5])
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

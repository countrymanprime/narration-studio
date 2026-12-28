-- Setting item volumes to match a narrator-set loudness target: read_item_gain and set_item_gain

local H = require('harness')

local ITEM = '{AAAAAAAA-0000-4000-8000-000000000001}'
local MISSING = '{FFFFFFFF-0000-4000-8000-00000000FFFF}'

local function scene()
  local s = H.session({ project_path = H.join(host.tmpdir(), 'Book.rpp') })
  local track = s.fake:add_track('Narrator')
  local item = s.fake:add_item(track, { guid = ITEM, source = 'a.wav' })
  return s, track, item
end

local function payload(s, name, rows)
  local path = s:path(name)
  H.write_file(path, table.concat(rows, '\n') .. '\n')
  return path
end

local function row(item_guid, gain_db, finding_id, take_guid)
  return table.concat({ item_guid, take_guid or '', gain_db, finding_id }, '|')
end

H.test('set_item_gain reports a missing payload', function()
  local s = scene()
  s:send('set_item_gain', 'g1', s:path('missing.txt'))
  H.eq(s:events(), { { 'ERROR', 'g1', 'The level-match candidate list was not found.' } })
end)

H.test('set_item_gain sets the item volume to the given dB in one undo step', function()
  local s, track, item = scene()
  -- +6.0206 dB is a linear factor of 2 (20*log10(2)); the fake starts every item at D_VOL 1 (0 dB).
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '6.0206', 'f-1') }))
  H.eq(s:events(), { { 'GAIN_ITEM', 'g1', ITEM, '1.000000', '2.000000' }, { 'GAIN_APPLIED', 'g1', '1' } })
  H.truthy(math.abs(item.vol - 2) < 0.0001, 'the item volume doubled')
  H.eq(s.fake:undo_labels(), { H.brand.name .. ': apply level-match gain' })
  H.eq(s.fake.arrange_updates, 1)
  H.truthy(track.items[1] == item, 'the item was changed in place, not replaced')
end)

H.test('set_item_gain sent twice changes nothing the second time (#4988)', function()
  local s, _, item = scene()
  local path = payload(s, 'p.txt', { row(ITEM, '6.0206', 'f-1') })
  s:send('set_item_gain', 'g1', path)
  local first = item.vol
  s:send('set_item_gain', 'g2', path)
  H.eq(item.vol, first)
  H.eq(#s.fake.undo, 1, 'no second undo point for nothing changed')
end)

H.test('set_item_gain replaces a hand-set item volume rather than adding to it', function()
  local s, _, item = scene()
  item.vol = 3
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '-6.0206', 'f-1') }))
  H.truthy(math.abs(item.vol - 0.5) < 0.0001, 'the target volume, whatever it was before')
end)

H.test('set_item_gain counts the size of the take volume, an inverted one too, and leaves it alone', function()
  local s, _, item = scene()
  item.takes[1].vol = -2
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '6.0206', 'f-1') }))
  H.truthy(math.abs((item.vol or 1) - 1) < 0.0001, 'the take already gives the 6 dB')
  H.eq(item.takes[1].vol, -2)
end)

H.test('set_item_gain leaves an item alone whose take is turned all the way down', function()
  local s, _, item = scene()
  item.takes[1].vol = 0
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '6', 'f-1') }))
  H.eq(s:events(), { { 'GAIN_STALE', 'g1', 'f-1', ITEM, 'take' }, { 'GAIN_APPLIED', 'g1', '0' } })
  H.eq(item.vol, nil)
  H.eq(#s.fake.undo, 0)
end)

H.test('read_item_gain answers the item and take volumes now, and changes nothing', function()
  local s, _, item = scene()
  item.vol, item.takes[1].vol = 0.5, -2
  s:send('read_item_gain', 'r1', payload(s, 'p.txt', { ITEM .. '||f-1' }))
  H.eq(s:events(), { { 'ITEM_GAIN', 'r1', ITEM, '0.500000', '2.000000' }, { 'ITEM_GAIN_READ', 'r1', '1' } })
  H.eq(#s.fake.undo, 0)
end)

H.test('read_item_gain reports a gone item and gives no volume for it', function()
  local s = scene()
  s:send('read_item_gain', 'r1', payload(s, 'p.txt', { MISSING .. '||f-1' }))
  H.eq(s:events(), { { 'GAIN_STALE', 'r1', 'f-1', MISSING, 'item' }, { 'ITEM_GAIN_READ', 'r1', '0' } })
end)

H.test('read_item_gain reports a missing list', function()
  local s = scene()
  s:send('read_item_gain', 'r1', s:path('missing.txt'))
  H.eq(s:events(), { { 'ERROR', 'r1', 'The level-match item list was not found.' } })
end)

H.test('set_item_gain reports a stale item and never falls back to a neighbour', function()
  local s, track = scene()
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(MISSING, '3', 'f-1') }))
  H.eq(s:events(), { { 'GAIN_STALE', 'g1', 'f-1', MISSING, 'item' }, { 'GAIN_APPLIED', 'g1', '0' } })
  H.eq(track.items[1].vol, nil, 'the one real item is untouched')
end)

H.test('set_item_gain opens no undo block when every item is stale', function()
  local s = scene()
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(MISSING, '3', 'f-1') }))
  H.eq(#s.fake.undo, 0)
end)

H.test('set_item_gain reports a stale item and still applies the others in the same call', function()
  local s, track, item = scene()
  local other = s.fake:add_item(track, { guid = '{BBBBBBBB-0000-4000-8000-000000000002}', source = 'b.wav' })
  s:send(
    'set_item_gain',
    'g1',
    payload(s, 'p.txt', {
      row(MISSING, '3', 'f-1'),
      row(ITEM, '6.0206', 'f-2'),
    })
  )
  H.eq(s:events(), {
    { 'GAIN_STALE', 'g1', 'f-1', MISSING, 'item' },
    { 'GAIN_ITEM', 'g1', ITEM, '1.000000', '2.000000' },
    { 'GAIN_APPLIED', 'g1', '1' },
  })
  H.truthy(math.abs(item.vol - 2) < 0.0001)
  H.eq(other.vol, nil, 'a candidate not named in this call is untouched')
end)

H.test('set_item_gain does nothing while REAPER is recording', function()
  local s, _, item = scene()
  s.fake.play_state = 5
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '6', 'f-1') }))
  H.eq(s:events(), { { 'ERROR', 'g1', 'REAPER is recording. Stop recording first.' } })
  H.eq(item.vol, nil)
end)

H.test('set_item_gain with an unusable delta drops the row rather than guessing at zero', function()
  local s, _, item = scene()
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, 'soon', 'f-1') }))
  H.eq(s:events(), { { 'GAIN_APPLIED', 'g1', '0' } })
  H.eq(item.vol, nil)
end)

H.test('set_item_gain and read_item_gain refuse an item whose active take is not the one measured', function()
  local s, _, item = scene()
  local other = '{BBBBBBBB-0000-4000-8000-000000000002}'
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '6', 'f-1', other) }))
  s:send('read_item_gain', 'r1', payload(s, 'q.txt', { ITEM .. '|' .. other .. '|f-1' }))
  H.eq(s:events(), {
    { 'GAIN_STALE', 'g1', 'f-1', ITEM, 'take' },
    { 'GAIN_APPLIED', 'g1', '0' },
    { 'GAIN_STALE', 'r1', 'f-1', ITEM, 'take' },
    { 'ITEM_GAIN_READ', 'r1', '0' },
  })
  H.eq(item.vol, nil)
end)

H.test('set_item_gain takes the measured take by its GUID', function()
  local s, _, item = scene()
  s:send('set_item_gain', 'g1', payload(s, 'p.txt', { row(ITEM, '6.0206', 'f-1', item.takes[1].guid) }))
  H.truthy(math.abs(item.vol - 2) < 0.0001)
end)

H.test('read_item_gain answers while REAPER records, and set_item_gain does not', function()
  local s, _, item = scene()
  s.fake.play_state = 5
  s:send('read_item_gain', 'r1', payload(s, 'p.txt', { ITEM .. '||f-1' }))
  s:send('set_item_gain', 'g1', payload(s, 'q.txt', { row(ITEM, '6', 'f-1') }))
  local events = s:events()
  H.eq(events[2], { 'ITEM_GAIN_READ', 'r1', '1' })
  H.eq(events[3][1], 'ERROR')
  H.eq(item.vol, nil)
end)

-- Sets the volume of items so each matches a narrator-set loudness target: set_item_gain, and read_item_gain, which says what the volumes are now.
-- The host (src/studio/desktop/internal/levelnormalize) decides which items need a change, from a measurement of each item's source audio
-- (internal/measure.AnalyzeRange) and the volumes read here; this file only carries that out. Nothing here decides a target or measures anything,
-- and, like every other item-editing command in this bridge, it resolves by GUID and never guesses at a neighbour.
--
-- A volume is a linear factor (D_VOL 1.0 is 0 dB), on the item and on its take, and what is heard is their product. The host sends the gain the two
-- together must come to (target level minus source level); the item's D_VOL is set to that over the take's volume, never multiplied onto what the
-- item had, so matching twice changes nothing the second time and a hand-set item volume is replaced (#4988). The take's volume stays as it is:
-- only its size counts, since REAPER holds an inverted polarity as a negative take volume. Take envelopes and FX are not counted. Every item in a
-- call is changed in one undo block, so approving a whole batch or one item alone is always one Undo away; a stale item is reported and left alone.

local core = ...
local pipe_fields, event = core.pipe_fields, core.event

local UNDO_APPLY_GAIN = core.brand.name .. ': apply level-match gain'

local normalize_guid = core.normalize_guid
local item_guid = core.item_guid
local find_item = core.find_item
local take_guid = core.take_guid

local function recording()
  return math.floor(reaper.GetPlayState() / 4) % 2 == 1
end

-- The size of the active take's volume; 1 for an item with no take.
local function take_volume(item)
  local take = reaper.GetActiveTake(item)
  return take and math.abs(reaper.GetMediaItemTakeInfo_Value(take, 'D_VOL')) or 1
end

-- Payload rows are `item_guid|take_guid|gain_db|finding_id` (set) or `item_guid|take_guid|finding_id` (read); a row that is not well-formed is
-- dropped rather than guessed at. take_guid is the take the host measured, empty for none.
local function read_payload(path, with_gain)
  local input = io.open(path, 'r')
  if not input then
    return nil
  end
  local rows = {}
  for line in input:lines() do
    local fields = pipe_fields((line:gsub('\r$', '')), with_gain and 4 or 3)
    local item_text, take_text, finding_id = fields[1], fields[2], fields[with_gain and 4 or 3]
    local gain_db = with_gain and tonumber(fields[3]) or nil
    if (item_text or '') ~= '' and (finding_id or '') ~= '' and (gain_db or not with_gain) then
      rows[#rows + 1] = { item_text = item_text, take_text = take_text or '', gain_db = gain_db, finding_id = finding_id }
    end
  end
  input:close()
  return rows
end

-- The rows whose item is in the project with the measured take still the active one, after reporting the rest: another take's level was never
-- measured, so its volume says nothing about what would be heard.
local function resolve(session_dir, run_id, rows)
  local found = {}
  for _, row in ipairs(rows) do
    local item = find_item(normalize_guid(row.item_text))
    local take = item and reaper.GetActiveTake(item)
    if not item then
      event(session_dir, 'GAIN_STALE', run_id, row.finding_id, row.item_text, 'item')
    elseif row.take_text ~= '' and (not take or normalize_guid(take_guid(take)) ~= normalize_guid(row.take_text)) then
      event(session_dir, 'GAIN_STALE', run_id, row.finding_id, row.item_text, 'take')
    else
      found[#found + 1] = { item = item, guid = item_guid(item), gain_db = row.gain_db, row = row }
    end
  end
  return found
end

local function read_item_gain(session_dir, run_id, path)
  local rows = read_payload(path, false)
  if not rows then
    event(session_dir, 'ERROR', run_id, 'The level-match item list was not found.')
    return
  end
  local found = resolve(session_dir, run_id, rows)
  for _, entry in ipairs(found) do
    local volume = reaper.GetMediaItemInfo_Value(entry.item, 'D_VOL')
    event(session_dir, 'ITEM_GAIN', run_id, entry.guid, string.format('%.6f', volume), string.format('%.6f', take_volume(entry.item)))
  end
  event(session_dir, 'ITEM_GAIN_READ', run_id, #found)
end

local function set_item_gain(session_dir, run_id, path)
  local rows = read_payload(path, true)
  if not rows then
    event(session_dir, 'ERROR', run_id, 'The level-match candidate list was not found.')
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, 'REAPER is recording. Stop recording first.')
    return
  end
  local plan = {}
  for _, entry in ipairs(resolve(session_dir, run_id, rows)) do
    local take = take_volume(entry.item)
    -- A take turned all the way down cannot be brought to a level by the item's volume.
    if take == 0 then
      event(session_dir, 'GAIN_STALE', run_id, entry.row.finding_id, entry.row.item_text, 'take')
    else
      entry.volume = 10 ^ (entry.gain_db / 20) / take
      -- An item already there is not written, so sending the same set twice makes no second undo point.
      if math.abs(reaper.GetMediaItemInfo_Value(entry.item, 'D_VOL') - entry.volume) > entry.volume * 1e-6 then
        plan[#plan + 1] = entry
      end
    end
  end
  if #plan > 0 then
    reaper.Undo_BeginBlock2(0)
    for _, change in ipairs(plan) do
      local before = reaper.GetMediaItemInfo_Value(change.item, 'D_VOL')
      reaper.SetMediaItemInfo_Value(change.item, 'D_VOL', change.volume)
      event(session_dir, 'GAIN_ITEM', run_id, change.guid, string.format('%.6f', before), string.format('%.6f', change.volume))
    end
    reaper.Undo_EndBlock2(0, UNDO_APPLY_GAIN, -1)
    reaper.UpdateArrange()
  end
  event(session_dir, 'GAIN_APPLIED', run_id, #plan)
end

return function(registry)
  registry.register('read_item_gain', function(ctx, args)
    read_item_gain(ctx.session_dir, args[1] or '', args[2] or '')
  end)
  registry.register('set_item_gain', function(ctx, args)
    set_item_gain(ctx.session_dir, args[1] or '', args[2] or '')
  end)
end

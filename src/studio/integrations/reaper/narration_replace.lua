-- Replace a range of the narrator's words with a stretch of another narrator's audio, and put the narrator's audio back
-- (docs/reference/daw/capabilities.md#replace_range; docs/research/replace-audio.md). Loaded by narration_ui_bridge.lua, which
-- passes the shared helpers as the chunk argument.
--
-- Their audio is already in the project: a track of its own holds their file (the narrator, or the app's import, put it there).
-- The command never opens a path the host sent: it opens the file their item's take plays, read from the project, as
-- delete_range's room tone does.
--
-- replace_range(run, item_guid, start, end, source_guid, source_start|source_end|fade_ms|gain_db|id) replaces project seconds
-- start..end of the narrator's item with project seconds source_start..source_end of their item. The bridge keeps the rest of a
-- line in its eighth field, so the last five arguments arrive joined by '|'. Before any change it refuses (ERROR, in the
-- narrator's words): times that are not finite or not in order, a fade outside 0 to 500 whole milliseconds, a level change
-- outside -24 to 24 dB, an id that is not 1 to 64 letters, digits, '-' or '_', recording, a REAPER without a call it needs, a
-- range outside either item, their item on the narrator's track or on the Cuts track, their item with no audio take (none, or
-- MIDI), a neighbour on the narrator's track over the range, words already replaced (the narrator's item carries a
-- replacement id) and a file REAPER cannot open. A GUID that does not resolve answers ITEM_STALE|run|guid|item for the
-- narrator's item, ITEM_STALE|run|guid|source for theirs.
--
-- Then, in one undo block labelled "<app name>: replace audio" (the replace_range kind, narration_bridge_core.lua), it splits
-- the narrator's item at end and then start and moves the middle piece to the muted Cuts track, exactly as delete_range does,
-- and lays a new item on the narrator's track at start, as long as their stretch, with one take playing their file from the
-- stretch's place in it (their take's D_STARTOFFS plus the stretch's distance into their item at their D_PLAYRATE, which the
-- new take keeps) at the level change as its D_VOL. Every later item on the narrator's track, the right piece included, moves
-- by their length less the words' length, so a shorter read closes the gap and a longer one opens it. The seam fade is set on
-- the left piece's fade-out, both ends of the new item and the right piece's fade-in. Their item and every other track are
-- not touched. P_EXT records the replacement: on the new item <prefix>replacement (the id), <prefix>replacement_cut (the
-- parked piece's GUID) and <prefix>replacement_seams ('left right', '-' for none); on the parked piece <prefix>replaced_by.
-- Answers RANGE_REPLACED|run|newItemGuid|cutItemGuid|leftItemGuid|shift|undoPoints: shift is the seconds the later audio
-- moved (%.6f), leftItemGuid is empty when the words began at the item's start.
--
-- restore_replacement(run, new_item_guid, id) is "Put my audio back", which works after a save and reopen, when REAPER's undo
-- history is gone. The new item must carry the id (else ITEM_STALE|run|guid|replacement) and the piece it names must still be on
-- the Cuts track (else ITEM_STALE|run|cutGuid|cut). In one undo block labelled "<app name>: put audio back" it deletes the new
-- item (the app's own, playing a file it never wrote), moves the parked piece back to the new item's track at the new item's
-- current position, moves every later item on that track by the parked piece's length less the new item's, and sets to 0 the
-- fades where the piece meets the pieces it was split from, when they still touch it, since the audio there runs on. Answers
-- REPLACEMENT_RESTORED|run|restoredItemGuid|shift|undoPoints.
--
-- Run in REAPER 7.82 on Linux (scripts/ci/real-reaper/scenarios_replace.py; docs/operations/reaper-verification-pass.md): see the
-- capability's Checked line. Not run: an MP3 or a sample rate unlike the project's as their file, on Windows.

local core = ...
local event = core.event

local UNDO_REPLACE = core.undo_label('replace_range')
-- How far a section start or end may differ: the host sends six decimals.
local SECTION_TOLERANCE = 0.00001
local UNDO_RESTORE = core.undo_label('restore_replacement')
local PREFIX = core.brand.identity.reaperExtPrefix
local CUTS_KEY = core.CUTS_KEY
local REPLACEMENT_KEY = 'P_EXT:' .. PREFIX .. 'replacement'
local REPLACEMENT_CUT_KEY = 'P_EXT:' .. PREFIX .. 'replacement_cut'
local REPLACEMENT_SEAMS_KEY = 'P_EXT:' .. PREFIX .. 'replacement_seams'
local REPLACED_BY_KEY = 'P_EXT:' .. PREFIX .. 'replaced_by'
local MAX_FADE_MS = 500
local MAX_GAIN_DB = 24
-- As narration_range.lua: how close to an item's edge a time counts as that edge.
local EDGE_TOLERANCE = 0.000001

local RECORDING = 'REAPER is recording. Stop recording first.'
local BAD_ID = 'The replacement has no usable name.'
local NEEDED = {
  'SplitMediaItem',
  'MoveMediaItemToTrack',
  'InsertTrackAtIndex',
  'GetSetMediaTrackInfo_String',
  'AddMediaItemToTrack',
  'AddTakeToMediaItem',
  'PCM_Source_CreateFromFile',
  'SetMediaItemTake_Source',
  'DeleteTrackMediaItem',
}

local normalize_guid = core.normalize_guid
local item_guid = core.item_guid
local function find_item(text)
  local wanted = normalize_guid(text)
  if wanted == '' then
    return nil
  end
  for index = 0, reaper.CountMediaItems(0) - 1 do
    local item = reaper.GetMediaItem(0, index)
    if item_guid(item) == wanted then
      return item
    end
  end
  return nil
end
local function item_ext(item, key)
  local _, value = reaper.GetSetMediaItemInfo_String(item, key, '', false)
  return value or ''
end
local function recording()
  return math.floor(reaper.GetPlayState() / 4) % 2 == 1
end
local function finite(text)
  local value = tonumber(text or '')
  if not value or value ~= value or value == math.huge or value == -math.huge then
    return nil
  end
  return value
end
local function span(first_text, last_text)
  local first, last = finite(first_text), finite(last_text)
  if not first or not last or last - first <= EDGE_TOLERANCE then
    return nil
  end
  return first, last
end
local function valid_id(text)
  return type(text) == 'string' and #text <= 64 and text:match('^[%w_%-]+$') ~= nil
end
local function supported()
  for _, name in ipairs(NEEDED) do
    if not reaper.APIExists(name) then
      return false
    end
  end
  return true
end
local function start_of(item)
  return reaper.GetMediaItemInfo_Value(item, 'D_POSITION')
end
local function end_of(item)
  return start_of(item) + reaper.GetMediaItemInfo_Value(item, 'D_LENGTH')
end

-- The Cuts track, and whether it carries the key (narration_range.lua's find_cuts).
local find_cuts = core.find_cuts

-- Inside the undo block: the Cuts track found, keyed and muted, or added (narration_range.lua's ensure_cuts).
local ensure_cuts = core.ensure_cuts

-- Another item on the track that overlaps first..last; touching is not overlapping.
local function overlapping(track, item, first, last)
  for index = 0, reaper.CountTrackMediaItems(track) - 1 do
    local other = reaper.GetTrackMediaItem(track, index)
    if other ~= item and start_of(other) < last - EDGE_TOLERANCE and end_of(other) > first + EDGE_TOLERANCE then
      return true
    end
  end
  return false
end

-- The items on the track, other than item, that start at or after time, read before any change.
local function items_from(track, item, time)
  local out = {}
  for index = 0, reaper.CountTrackMediaItems(track) - 1 do
    local other = reaper.GetTrackMediaItem(track, index)
    if other ~= item and start_of(other) >= time - EDGE_TOLERANCE then
      out[#out + 1] = other
    end
  end
  return out
end

local function shift_items(items, by)
  for _, moved in ipairs(items) do
    reaper.SetMediaItemInfo_Value(moved, 'D_POSITION', start_of(moved) + by)
  end
end

-- source_start|source_end|fade_ms|gain_db|id, or source_start|source_end|fade_ms|gain_db|id|folder (the chapter's folder GUID: the later items of every
-- track inside it move too), or nil when it has another number of parts.
local function replace_tail(field)
  local parts = {}
  for part in (tostring(field or '') .. '|'):gmatch('([^|]*)|') do
    parts[#parts + 1] = part
  end
  -- A seventh part is their section's start; the sixth, the folder, is then '' for none.
  if #parts < 5 or #parts > 7 then
    return nil
  end
  return parts
end

-- Their audio, checked before any change: { take, file, offset, rate } for source_start..source_end of their item, or nil and
-- the refusal (an event tag and its fields).
local function their_audio(source, track, cuts, source_start, source_end, section_sent)
  local their_track = reaper.GetMediaItem_Track(source)
  if their_track == track then
    return nil, 'ERROR', 'Their audio must be on its own track, not on the track being changed.'
  end
  if cuts and their_track == cuts then
    return nil, 'ERROR', 'Their audio is on the Cuts track. Choose their audio on its own track.'
  end
  local take = reaper.GetActiveTake(source)
  if not take or reaper.TakeIsMIDI(take) then
    return nil, 'ERROR', 'Their item has no audio to use.'
  end
  local position = start_of(source)
  if source_start < position - EDGE_TOLERANCE or source_end > end_of(source) + EDGE_TOLERANCE then
    return nil, 'ERROR', 'The stretch of their audio is not inside their item.'
  end
  local rate = reaper.GetMediaItemTakeInfo_Value(take, 'D_PLAYRATE')
  local file, section, section_length = core.take_audio(take)
  if not file then
    return nil, 'ERROR', 'Their take plays reversed, which cannot be used.'
  end
  if file == '' then
    return nil, 'ERROR', 'Their item has no audio to use.'
  end
  -- The app placed the stretch with the section start of the saved project: another one now means another stretch.
  if math.abs(section - section_sent) > SECTION_TOLERANCE then
    return nil, 'ERROR', 'The section their take plays is not the one in the saved project. Save the project and try again.'
  end
  local into = reaper.GetMediaItemTakeInfo_Value(take, 'D_STARTOFFS') + (source_start - position) * rate
  if section_length and into + (source_end - source_start) * rate > section_length + SECTION_TOLERANCE then
    return nil, 'ERROR', 'That stretch runs past the end of the section their take plays.'
  end
  return { file = file, rate = rate, offset = section + into }
end

local function replace_range(session_dir, run_id, guid_text, start_text, end_text, source_text, tail)
  local first_cut, last_cut = span(start_text, end_text)
  if not first_cut then
    event(session_dir, 'ERROR', run_id, 'The words to replace are not a usable pair of times.')
    return
  end
  local parts = replace_tail(tail)
  if not parts or not valid_id(parts[5]) then
    event(session_dir, 'ERROR', run_id, BAD_ID)
    return
  end
  local source_start, source_end = span(parts[1], parts[2])
  if not source_start then
    event(session_dir, 'ERROR', run_id, 'The stretch of their audio is not a usable pair of times.')
    return
  end
  local fade_ms = finite(parts[3])
  if not fade_ms or fade_ms ~= math.floor(fade_ms) or fade_ms < 0 or fade_ms > MAX_FADE_MS then
    event(session_dir, 'ERROR', run_id, 'The fade must be a whole number of milliseconds from 0 to 500.')
    return
  end
  local gain_db = finite(parts[4])
  if not gain_db or gain_db < -MAX_GAIN_DB or gain_db > MAX_GAIN_DB then
    event(session_dir, 'ERROR', run_id, 'The level change must be from -24 to 24 dB.')
    return
  end
  local id = parts[5]
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  if not supported() then
    event(session_dir, 'ERROR', run_id, 'This REAPER version cannot replace audio.')
    return
  end
  local item = find_item(guid_text)
  if not item then
    event(session_dir, 'ITEM_STALE', run_id, guid_text, 'item')
    return
  end
  local source = find_item(source_text)
  if not source then
    event(session_dir, 'ITEM_STALE', run_id, source_text, 'source')
    return
  end
  local track = reaper.GetMediaItem_Track(item)
  local cuts, keyed = find_cuts()
  if cuts and track == cuts then
    event(session_dir, 'ERROR', run_id, 'That audio is already on the Cuts track.')
    return
  end
  if item_ext(item, REPLACEMENT_KEY) ~= '' then
    event(session_dir, 'ERROR', run_id, 'Those words are already replaced. Put your audio back first.')
    return
  end
  local section_sent = 0
  if parts[7] then
    section_sent = finite(parts[7])
    if not section_sent then
      event(session_dir, 'ERROR', run_id, 'The section of their take is not a usable time.')
      return
    end
  end
  local theirs, tag, refusal = their_audio(source, track, cuts, source_start, source_end, section_sent)
  if not theirs then
    event(session_dir, tag, run_id, refusal)
    return
  end
  local first, last = start_of(item), end_of(item)
  if first_cut < first - EDGE_TOLERANCE or last_cut > last + EDGE_TOLERANCE then
    event(session_dir, 'ERROR', run_id, 'The words to replace are not inside that item.')
    return
  end
  local split_start = first_cut - first > EDGE_TOLERANCE
  local split_end = last - last_cut > EDGE_TOLERANCE
  if not split_start then
    first_cut = first
  end
  if not split_end then
    last_cut = last
  end
  if overlapping(track, item, first_cut, last_cut) then
    event(session_dir, 'ERROR', run_id, 'Another item on the track overlaps the words to replace, so nothing changed.')
    return
  end
  local peers = core.ripple_peers(session_dir, run_id, parts[6], track, cuts, 'nothing changed')
  if not peers then
    return
  end
  local later = items_from(track, item, last_cut)
  -- Every other voice in the folder moves with it, so none may have audio under the words that are replaced.
  for _, peer in ipairs(peers) do
    if overlapping(peer, nil, first_cut, last_cut) then
      event(session_dir, 'ERROR', run_id, 'Another voice in the folder has audio under the words to replace, so nothing changed.')
      return
    end
  end
  for _, peer in ipairs(peers) do
    for _, moved in ipairs(items_from(peer, nil, last_cut)) do
      later[#later + 1] = moved
    end
  end

  local opened = reaper.PCM_Source_CreateFromFile(theirs.file)
  if not opened then
    event(session_dir, 'ERROR', run_id, 'REAPER could not open their audio.')
    return
  end
  local length = source_end - source_start
  local shift = length - (last_cut - first_cut)
  local fade = fade_ms / 1000
  reaper.Undo_BeginBlock2(0)
  local right = split_end and reaper.SplitMediaItem(item, last_cut) or nil
  local middle, left = item, nil
  if split_start then
    middle, left = reaper.SplitMediaItem(item, first_cut), item
  end
  reaper.MoveMediaItemToTrack(middle, ensure_cuts(cuts, keyed))
  if right then
    later[#later + 1] = right
  end
  shift_items(later, shift)

  local new = reaper.AddMediaItemToTrack(track)
  reaper.SetMediaItemInfo_Value(new, 'D_POSITION', first_cut)
  reaper.SetMediaItemInfo_Value(new, 'D_LENGTH', length)
  local take = reaper.AddTakeToMediaItem(new)
  reaper.SetMediaItemTake_Source(take, opened)
  reaper.SetMediaItemTakeInfo_Value(take, 'D_STARTOFFS', theirs.offset)
  if theirs.rate ~= 1 then
    reaper.SetMediaItemTakeInfo_Value(take, 'D_PLAYRATE', theirs.rate)
  end
  reaper.SetMediaItemTakeInfo_Value(take, 'D_VOL', 10 ^ (gain_db / 20))
  local edge = math.min(fade, length / 2)
  if fade > 0 then
    reaper.SetMediaItemInfo_Value(new, 'D_FADEINLEN', edge)
    reaper.SetMediaItemInfo_Value(new, 'D_FADEOUTLEN', edge)
    if left then
      reaper.SetMediaItemInfo_Value(left, 'D_FADEOUTLEN', fade)
    end
    if right then
      reaper.SetMediaItemInfo_Value(right, 'D_FADEINLEN', fade)
    end
  end
  local cut_guid = item_guid(middle)
  local left_guid = left and item_guid(left) or ''
  reaper.GetSetMediaItemInfo_String(new, REPLACEMENT_KEY, id, true)
  reaper.GetSetMediaItemInfo_String(new, REPLACEMENT_CUT_KEY, cut_guid, true)
  reaper.GetSetMediaItemInfo_String(new, REPLACEMENT_SEAMS_KEY, (left and left_guid or '-') .. ' ' .. (right and item_guid(right) or '-'), true)
  reaper.GetSetMediaItemInfo_String(middle, REPLACED_BY_KEY, id, true)
  reaper.Undo_EndBlock2(0, UNDO_REPLACE, -1)
  reaper.UpdateArrange()
  event(session_dir, 'RANGE_REPLACED', run_id, item_guid(new), cut_guid, left_guid, string.format('%.6f', shift), 1)
end

-- A seam piece named in REPLACEMENT_SEAMS_KEY that is still on track and touches the restored piece at `at`.
local function seam_piece(text, track, at, field)
  if text == nil or text == '-' then
    return nil
  end
  local piece = find_item(text)
  if not piece or reaper.GetMediaItem_Track(piece) ~= track then
    return nil
  end
  local edge = field == 'end' and end_of(piece) or start_of(piece)
  if math.abs(edge - at) > EDGE_TOLERANCE * 1000 then
    return nil
  end
  return piece
end

-- restore_replacement's last field: the replacement's id, or id|folder (the chapter's folder GUID: the later items of every track inside it move
-- back too). An older script reads the whole field as an id and refuses it, so a folder is never silently dropped.
local function restore_replacement(session_dir, run_id, guid_text, field)
  local id, folder_text = tostring(field or ''):match('^([^|]*)|?(.*)$')
  if not valid_id(id) then
    event(session_dir, 'ERROR', run_id, BAD_ID)
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  if not supported() then
    event(session_dir, 'ERROR', run_id, 'This REAPER version cannot put the audio back.')
    return
  end
  local new = find_item(guid_text)
  if not new then
    event(session_dir, 'ITEM_STALE', run_id, guid_text, 'item')
    return
  end
  if item_ext(new, REPLACEMENT_KEY) ~= id then
    event(session_dir, 'ITEM_STALE', run_id, guid_text, 'replacement')
    return
  end
  local cut_text = item_ext(new, REPLACEMENT_CUT_KEY)
  local cut = find_item(cut_text)
  local cuts = find_cuts()
  if not cut or not cuts or reaper.GetMediaItem_Track(cut) ~= cuts then
    event(session_dir, 'ITEM_STALE', run_id, cut_text, 'cut')
    return
  end
  local track = reaper.GetMediaItem_Track(new)
  local at, length = start_of(new), reaper.GetMediaItemInfo_Value(new, 'D_LENGTH')
  local cut_length = reaper.GetMediaItemInfo_Value(cut, 'D_LENGTH')
  local shift = cut_length - length
  local peers = core.ripple_peers(session_dir, run_id, folder_text, track, cuts, 'nothing changed')
  if not peers then
    return
  end
  local later = items_from(track, new, at + length)
  for _, peer in ipairs(peers) do
    if overlapping(peer, nil, at, at + length) then
      event(session_dir, 'ERROR', run_id, 'Another voice in the folder has audio where the replacement is, so nothing changed.')
      return
    end
  end
  for _, peer in ipairs(peers) do
    for _, moved in ipairs(items_from(peer, nil, at + length)) do
      later[#later + 1] = moved
    end
  end
  local seams = item_ext(new, REPLACEMENT_SEAMS_KEY)
  local left_text, right_text = seams:match('^(%S+) (%S+)$')
  local left = seam_piece(left_text, track, at, 'end')
  local right = seam_piece(right_text, track, at + length, 'start')

  reaper.Undo_BeginBlock2(0)
  reaper.DeleteTrackMediaItem(track, new)
  reaper.MoveMediaItemToTrack(cut, track)
  reaper.SetMediaItemInfo_Value(cut, 'D_POSITION', at)
  shift_items(later, shift)
  if left then
    reaper.SetMediaItemInfo_Value(left, 'D_FADEOUTLEN', 0)
    reaper.SetMediaItemInfo_Value(cut, 'D_FADEINLEN', 0)
  end
  if right then
    reaper.SetMediaItemInfo_Value(right, 'D_FADEINLEN', 0)
    reaper.SetMediaItemInfo_Value(cut, 'D_FADEOUTLEN', 0)
  end
  reaper.GetSetMediaItemInfo_String(cut, REPLACED_BY_KEY, '', true)
  reaper.Undo_EndBlock2(0, UNDO_RESTORE, -1)
  reaper.UpdateArrange()
  event(session_dir, 'REPLACEMENT_RESTORED', run_id, item_guid(cut), string.format('%.6f', shift), 1)
end

local IMPORT_LABEL = core.brand.name .. ': add their audio'
local CO_NARRATOR_KEY = 'P_EXT:' .. PREFIX .. 'co_narrator'
local THEIR_AUDIO_KEY = 'P_EXT:' .. PREFIX .. 'their_audio'
local MAX_NAME_CHARS = 80
local MAX_PATH_BYTES = 4096
local AUDIO_EXTENSIONS = { wav = true, flac = true, mp3 = true, ogg = true, aif = true, aiff = true }
local BAD_NAME = 'Their name must be 1 to 80 characters with no bar or control character.'
local BAD_PATH = 'Choose an audio file on this computer (WAV, FLAC, MP3, OGG or AIFF).'
local NOT_AUDIO = 'REAPER cannot read that file as audio.'
local IMPORT_NEEDED = {
  'InsertTrackAtIndex',
  'GetSetMediaTrackInfo_String',
  'AddMediaItemToTrack',
  'AddTakeToMediaItem',
  'PCM_Source_CreateFromFile',
  'SetMediaItemTake_Source',
  'GetMediaSourceLength',
  'PCM_Source_Destroy',
}

local function valid_name(text)
  if type(text) ~= 'string' or text:find('[%c|]') then
    return false
  end
  local chars = utf8.len(text)
  return chars ~= nil and chars >= 1 and chars <= MAX_NAME_CHARS and text:match('%S') ~= nil
end

-- A local, absolute path to a file with an audio extension: never a network path (\\server or //server), never relative.
local function valid_path(text)
  if type(text) ~= 'string' or text == '' or #text > MAX_PATH_BYTES or text:find('[%c|]') then
    return false
  end
  if text:match('^[\\/][\\/]') then
    return false
  end
  if not (text:match('^/') or text:match('^%a:[\\/]')) then
    return false
  end
  local extension = text:match('%.([%w]+)$')
  return extension ~= nil and AUDIO_EXTENSIONS[extension:lower()] == true
end

local track_guid = core.track_guid

-- import_audio_track(run, name, path) puts the file at path, which the narrator chose in the app, on a new track named for the
-- other narrator, after the last track: one item from 0 for the file's whole length, the track muted (their file never plays in the
-- mix or a render; a replacement plays its stretch on the narrator's own track) and keyed P_EXT:<prefix>co_narrator, the item keyed
-- <prefix>their_audio. It is the one command in this file that opens a path the host sent. Before any change it refuses a name that is
-- not 1 to 80 characters or holds a bar or control character, a path that is not a local absolute path to a .wav, .flac, .mp3, .ogg,
-- .aif or .aiff file (a network path is refused), a path the bar splits into more fields, a file that is not there, a file REAPER cannot
-- open or reads as 0 seconds long, and recording. One undo block, "<app name>: add their audio". Answers
-- AUDIO_TRACK_ADDED|run|trackGuid|itemGuid|length|undoPoints.
local function import_audio_track(session_dir, run_id, name, path, extra)
  if not valid_name(name) then
    event(session_dir, 'ERROR', run_id, BAD_NAME)
    return
  end
  if extra ~= nil or not valid_path(path) then
    event(session_dir, 'ERROR', run_id, BAD_PATH)
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  for _, api in ipairs(IMPORT_NEEDED) do
    if not reaper.APIExists(api) then
      event(session_dir, 'ERROR', run_id, 'This REAPER version cannot add their audio.')
      return
    end
  end
  if not core.file_exists(path) then
    event(session_dir, 'ERROR', run_id, 'That file is no longer there. Choose it again.')
    return
  end
  local source = reaper.PCM_Source_CreateFromFile(path)
  if not source then
    event(session_dir, 'ERROR', run_id, NOT_AUDIO)
    return
  end
  local length = reaper.GetMediaSourceLength(source)
  if not length or length <= EDGE_TOLERANCE then
    reaper.PCM_Source_Destroy(source)
    event(session_dir, 'ERROR', run_id, NOT_AUDIO)
    return
  end

  reaper.Undo_BeginBlock2(0)
  -- At the top level, never inside a folder left open at the end of the project (core.append_track).
  local track = core.append_track()
  reaper.GetSetMediaTrackInfo_String(track, 'P_NAME', name, true)
  reaper.GetSetMediaTrackInfo_String(track, CO_NARRATOR_KEY, '1', true)
  reaper.SetMediaTrackInfo_Value(track, 'B_MUTE', 1)
  local item = reaper.AddMediaItemToTrack(track)
  reaper.SetMediaItemInfo_Value(item, 'D_POSITION', 0)
  reaper.SetMediaItemInfo_Value(item, 'D_LENGTH', length)
  local take = reaper.AddTakeToMediaItem(item)
  reaper.SetMediaItemTake_Source(take, source)
  reaper.GetSetMediaItemInfo_String(item, THEIR_AUDIO_KEY, '1', true)
  reaper.Undo_EndBlock2(0, IMPORT_LABEL, -1)
  reaper.UpdateArrange()
  event(session_dir, 'AUDIO_TRACK_ADDED', run_id, track_guid(track), item_guid(item), string.format('%.6f', length), 1)
end

-- use_retake and restore_retake (#5114): a retake the narrator recorded after the chapter's last audio, put in the old
-- read's place, and both moved back.
--
-- use_retake(run, item_guid, start, end, retake_guid, retake_start|retake_end_guid|retake_end|fade_ms|id) moves project seconds
-- retake_start..retake_end of the narrator's track (from retake_guid's item to retake_end_guid's, which may be the same
-- item as the words') into the place of project seconds start..end of item_guid, in one undo block. Nothing is copied or
-- deleted: the old read goes to the muted Cuts track and the retake's own pieces move. Audio between the two moves by the
-- difference in length; audio after the retake closes by the retake's length less that, so its pauses stay. It refuses,
-- changing nothing, while recording, on a range outside its item, on a retake that does not start after the words, on an
-- item on another track, on another item over the words, and on words already replaced. A GUID that does not resolve answers
-- ITEM_STALE|run|guid|item, source or end. Answers RETAKE_USED|run|newItemGuid|cutItemGuid|shift|undoPoints: shift is the
-- seconds the audio between the two moved.
--
-- restore_retake(run, id) puts both back, after a save and reopen too. The retake goes back after the audio it followed,
-- found as it stands now, with the pause it had. The old read must still be on the Cuts track, every piece of the new read
-- still in its place, and the retake's own place free; else nothing changes and it says which (ITEM_STALE|run|id|cut, item
-- or place). Answers RETAKE_RESTORED|run|restoredItemGuid|shift|undoPoints.
local UNDO_USE = core.undo_label('use_retake')
local UNDO_RETURN = core.undo_label('restore_retake')
local NEW_KEY = 'P_EXT:' .. PREFIX .. 'retake_new'
local OLD_KEY = 'P_EXT:' .. PREFIX .. 'retake_old'
-- Marks the audio a retake followed, by the change's id. A split copies it, so the latest marked piece is where it ends now.
local PREV_KEY = 'P_EXT:' .. PREFIX .. 'retake_prev_'

local function set_ext(item, key, value)
  reaper.GetSetMediaItemInfo_String(item, key, value, true)
end

local function track_items(track)
  local out = {}
  for index = 0, reaper.CountTrackMediaItems(track) - 1 do
    out[#out + 1] = reaper.GetTrackMediaItem(track, index)
  end
  return out
end

local function split_at(track, time)
  for _, item in ipairs(track_items(track)) do
    if start_of(item) < time - EDGE_TOLERANCE and end_of(item) > time + EDGE_TOLERANCE then
      reaper.SplitMediaItem(item, time)
    end
  end
end

-- The track's items wholly inside first..last, in time order.
local function items_within(track, first, last)
  local out = {}
  for _, item in ipairs(track_items(track)) do
    if start_of(item) >= first - EDGE_TOLERANCE and end_of(item) <= last + EDGE_TOLERANCE then
      out[#out + 1] = item
    end
  end
  table.sort(out, function(a, b)
    return start_of(a) < start_of(b)
  end)
  return out
end

-- One undo block that is taken back whole when a step fails.
local function in_undo_block(session_dir, run_id, label, fn)
  reaper.Undo_BeginBlock2(0)
  local ok = pcall(fn)
  reaper.Undo_EndBlock2(0, label, -1)
  if not ok then
    -- Only this block's own point is undone: with none made, Undo would take back the narrator's last action.
    local taken = reaper.Undo_CanUndo2(0) == label
    if taken then
      reaper.Undo_DoUndo2(0)
    end
    local sentence = taken and 'REAPER could not finish, so the change was taken back.' or 'REAPER could not finish. Check the project.'
    event(session_dir, 'ERROR', run_id, sentence)
  end
  reaper.UpdateArrange()
  return ok
end

-- The fades of the audio meeting a stretch first..last: what ends where it starts, and what starts where it ends.
local function set_seams(track, first, last, fade)
  for _, item in ipairs(track_items(track)) do
    if math.abs(end_of(item) - first) <= EDGE_TOLERANCE * 1000 then
      reaper.SetMediaItemInfo_Value(item, 'D_FADEOUTLEN', fade)
    elseif math.abs(start_of(item) - last) <= EDGE_TOLERANCE * 1000 then
      reaper.SetMediaItemInfo_Value(item, 'D_FADEINLEN', fade)
    end
  end
end

local function use_retake(session_dir, run_id, guid_text, start_text, end_text, retake_text, tail)
  local first_cut, last_cut = span(start_text, end_text)
  local retake_text_start, end_guid, retake_text_end, fade_text, id = tostring(tail or ''):match('^([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)$')
  local retake_first, retake_last = span(retake_text_start, retake_text_end)
  local fade_ms = finite(fade_text)
  if not first_cut or not retake_first then
    event(session_dir, 'ERROR', run_id, 'The words and the retake are not usable pairs of times.')
    return
  end
  if not valid_id(id) then
    event(session_dir, 'ERROR', run_id, BAD_ID)
    return
  end
  if not fade_ms or fade_ms ~= math.floor(fade_ms) or fade_ms < 0 or fade_ms > MAX_FADE_MS then
    event(session_dir, 'ERROR', run_id, 'The fade must be a whole number of milliseconds from 0 to 500.')
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  if not supported() then
    event(session_dir, 'ERROR', run_id, 'This REAPER version cannot move audio.')
    return
  end
  local item, source, source_end = find_item(guid_text), find_item(retake_text), find_item(end_guid)
  for _, found in ipairs({ { item, guid_text, 'item' }, { source, retake_text, 'source' }, { source_end, end_guid, 'end' } }) do
    if not found[1] then
      event(session_dir, 'ITEM_STALE', run_id, found[2], found[3])
      return
    end
  end
  local track = reaper.GetMediaItem_Track(item)
  local cuts, keyed = find_cuts()
  if reaper.GetMediaItem_Track(source) ~= track or reaper.GetMediaItem_Track(source_end) ~= track or (cuts and track == cuts) then
    event(session_dir, 'ERROR', run_id, 'The retake is not on the same track as the words, so nothing changed.')
    return
  end
  if #item_ext(item, REPLACEMENT_KEY) > 0 then
    event(session_dir, 'ERROR', run_id, 'Those words are already replaced. Put your audio back first.')
    return
  end
  if first_cut < start_of(item) - EDGE_TOLERANCE or last_cut > end_of(item) + EDGE_TOLERANCE then
    event(session_dir, 'ERROR', run_id, 'The words to replace are not inside that item.')
    return
  end
  if
    retake_first < start_of(source) - EDGE_TOLERANCE
    or retake_first > end_of(source)
    or retake_last < start_of(source_end)
    or retake_last > end_of(source_end) + EDGE_TOLERANCE
    or retake_first < last_cut - EDGE_TOLERANCE
  then
    event(session_dir, 'ERROR', run_id, 'The retake is not where it was heard, so nothing changed.')
    return
  end
  local covered = overlapping(track, item, first_cut, last_cut)
  if covered then
    event(session_dir, 'ERROR', run_id, 'Another item on the track overlaps the words to replace, so nothing changed.')
    return
  end
  local old_length, length = last_cut - first_cut, retake_last - retake_first
  local moved_by = length - old_length
  local new_guid, cut_guid
  local done = in_undo_block(session_dir, run_id, UNDO_USE, function()
    split_at(track, last_cut)
    split_at(track, first_cut)
    split_at(track, retake_first)
    split_at(track, retake_last)
    local old = items_within(track, first_cut, last_cut)[1]
    local new = items_within(track, retake_first, retake_last)
    local between, after = {}, {}
    for _, other in ipairs(track_items(track)) do
      if start_of(other) >= retake_last - EDGE_TOLERANCE then
        after[#after + 1] = other
      elseif start_of(other) >= last_cut - EDGE_TOLERANCE and start_of(other) < retake_first - EDGE_TOLERANCE then
        between[#between + 1] = other
      end
    end
    local previous
    for _, other in ipairs(between) do
      if not previous or end_of(other) > end_of(previous) then
        previous = other
      end
    end
    local pause = retake_first - (previous and end_of(previous) or last_cut)
    if previous then
      set_ext(previous, PREV_KEY .. id, '1')
    end
    reaper.MoveMediaItemToTrack(old, ensure_cuts(cuts, keyed))
    shift_items(between, moved_by)
    shift_items(after, -old_length)
    local fade = math.min(fade_ms / 1000, length / 2)
    for index, piece in ipairs(new) do
      local offset = start_of(piece) - retake_first
      local fade_in = reaper.GetMediaItemInfo_Value(piece, 'D_FADEINLEN')
      local fade_out = reaper.GetMediaItemInfo_Value(piece, 'D_FADEOUTLEN')
      local piece_length = reaper.GetMediaItemInfo_Value(piece, 'D_LENGTH')
      reaper.SetMediaItemInfo_Value(piece, 'D_POSITION', first_cut + offset)
      set_ext(piece, NEW_KEY, string.format('%s %d %d %.6f %.6f %.6f %.6f', id, index, #new, offset, piece_length, fade_in, fade_out))
    end
    if fade > 0 then
      reaper.SetMediaItemInfo_Value(new[1], 'D_FADEINLEN', fade)
      reaper.SetMediaItemInfo_Value(new[#new], 'D_FADEOUTLEN', fade)
      set_seams(track, first_cut, first_cut + length, fade)
    end
    -- The old read keeps what its return needs: the two lengths, the pause before the retake and what that pause followed.
    set_ext(old, OLD_KEY, string.format('%s %.6f %.6f %.6f %d', id, old_length, length, pause, previous and 1 or 0))
    new_guid, cut_guid = item_guid(new[1]), item_guid(old)
  end)
  if done then
    event(session_dir, 'RETAKE_USED', run_id, new_guid, cut_guid, string.format('%.6f', moved_by), 1)
  end
end

local function restore_retake(session_dir, run_id, id)
  if not valid_id(id) then
    event(session_dir, 'ERROR', run_id, BAD_ID)
    return
  end
  if recording() then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  if not supported() then
    event(session_dir, 'ERROR', run_id, 'This REAPER version cannot put the audio back.')
    return
  end
  local cuts = find_cuts()
  local function stale(what)
    event(session_dir, 'ITEM_STALE', run_id, id, what)
  end
  local old, old_length, length, pause, followed
  for _, item in ipairs(cuts and track_items(cuts) or {}) do
    local found, a, b, c, d = item_ext(item, OLD_KEY):match('^(%S+) (%S+) (%S+) (%S+) (%S+)$')
    if found == id then
      old, old_length, length, pause, followed = item, tonumber(a), tonumber(b), tonumber(c), d == '1'
      break
    end
  end
  if not old or math.abs(reaper.GetMediaItemInfo_Value(old, 'D_LENGTH') - old_length) > 0.001 then
    return stale('cut')
  end
  local new, total, track = {}, nil, nil
  for index = 0, reaper.CountMediaItems(0) - 1 do
    local item = reaper.GetMediaItem(0, index)
    local found, n, count, offset, own, fade_in, fade_out = item_ext(item, NEW_KEY):match('^(%S+) (%d+) (%d+) (%S+) (%S+) (%S+) (%S+)$')
    if found == id and reaper.GetMediaItem_Track(item) ~= cuts then
      -- REAPER copies an item's extension data with it: two of one piece means a copy, and which is ours is not known.
      if new[tonumber(n)] then
        return stale('item')
      end
      new[tonumber(n)] = { item = item, offset = tonumber(offset), length = tonumber(own), fade_in = tonumber(fade_in), fade_out = tonumber(fade_out) }
      total, track = tonumber(count), reaper.GetMediaItem_Track(item)
    end
  end
  local at = new[1] and start_of(new[1].item)
  local mine = {}
  for index = 1, total or 1 do
    local piece = new[index]
    if
      not piece
      or reaper.GetMediaItem_Track(piece.item) ~= track
      or math.abs(start_of(piece.item) - at - piece.offset) > 0.001
      or math.abs(reaper.GetMediaItemInfo_Value(piece.item, 'D_LENGTH') - piece.length) > 0.001
    then
      return stale('item')
    end
    mine[piece.item] = true
  end
  -- The audio the retake followed, as it ends now; with none it followed the old read itself.
  local previous
  for _, other in ipairs(followed and track_items(track) or {}) do
    if item_ext(other, PREV_KEY .. id) ~= '' and (not previous or end_of(other) > end_of(previous)) then
      previous = other
    end
  end
  if followed and (not previous or start_of(previous) < at + length - EDGE_TOLERANCE) then
    return stale('place')
  end
  local between, after = {}, {}
  for _, other in ipairs(track_items(track)) do
    if not mine[other] then
      if start_of(other) >= at + length - EDGE_TOLERANCE then
        if previous and start_of(other) <= start_of(previous) + EDGE_TOLERANCE then
          between[#between + 1] = other
        else
          after[#after + 1] = other
        end
      elseif end_of(other) > at + EDGE_TOLERANCE then
        return stale('item')
      end
    end
  end
  local moved_by = old_length - length
  local home = (previous and end_of(previous) + moved_by or at + old_length) + pause
  for _, other in ipairs(after) do
    if start_of(other) + old_length < home + length - 0.001 then
      return stale('place')
    end
  end
  local guid
  local done = in_undo_block(session_dir, run_id, UNDO_RETURN, function()
    set_seams(track, at, at + length, 0)
    shift_items(between, moved_by)
    shift_items(after, old_length)
    for _, piece in ipairs(new) do
      reaper.SetMediaItemInfo_Value(piece.item, 'D_POSITION', home + piece.offset)
      reaper.SetMediaItemInfo_Value(piece.item, 'D_FADEINLEN', piece.fade_in)
      reaper.SetMediaItemInfo_Value(piece.item, 'D_FADEOUTLEN', piece.fade_out)
      set_ext(piece.item, NEW_KEY, '')
    end
    for _, other in ipairs(track_items(track)) do
      if item_ext(other, PREV_KEY .. id) ~= '' then
        set_ext(other, PREV_KEY .. id, '')
      end
    end
    reaper.MoveMediaItemToTrack(old, track)
    reaper.SetMediaItemInfo_Value(old, 'D_POSITION', at)
    set_ext(old, OLD_KEY, '')
    guid = item_guid(old)
  end)
  if done then
    event(session_dir, 'RETAKE_RESTORED', run_id, guid, string.format('%.6f', moved_by), 1)
  end
end

return function(registry)
  registry.register('use_retake', function(ctx, args)
    if registry.interrupt_compare then
      registry.interrupt_compare()
    end
    use_retake(ctx.session_dir, args[1] or '', args[2] or '', args[3], args[4], args[5] or '', args[6])
  end)
  registry.register('restore_retake', function(ctx, args)
    if registry.interrupt_compare then
      registry.interrupt_compare()
    end
    restore_retake(ctx.session_dir, args[1] or '', args[2] or '')
  end)
  registry.register('replace_range', function(ctx, args)
    if registry.interrupt_compare then
      registry.interrupt_compare()
    end
    replace_range(ctx.session_dir, args[1] or '', args[2] or '', args[3], args[4], args[5] or '', args[6])
  end)
  registry.register('restore_replacement', function(ctx, args)
    if registry.interrupt_compare then
      registry.interrupt_compare()
    end
    restore_replacement(ctx.session_dir, args[1] or '', args[2] or '', args[3] or '')
  end)
  registry.register('import_audio_track', function(ctx, args)
    import_audio_track(ctx.session_dir, args[1] or '', args[2], args[3], args[4])
  end)
end

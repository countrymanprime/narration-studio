-- Shared helpers and the command registry of the REAPER bridge (narration_ui_bridge.lua and the feature files it
-- loads: narration_compare.lua, narration_line_identity.lua). The protocol helpers here match bridge.go: fields are
-- percent-encoded and separated by `|`, and each event is one line of events.log; a command's events are appended together (`batched`).

local M = {}
local SEP = package.config:sub(1, 1)
local function join(base, child)
  return base .. SEP .. child
end

-- The product name and the identity values (narration_brand.lua, generated from config/brand.json), read from this file's
-- own folder. Feature files reach it as core.brand.
local function own_directory()
  local source = debug and debug.getinfo and debug.getinfo(1, 'S').source or ''
  local path = source:match('^@(.+)$')
  if not path then
    local _, action_path = reaper.get_action_context()
    path = action_path
  end
  return (path or ''):match('^(.*)[\\/][^\\/]-$') or '.'
end
M.brand = dofile(join(own_directory(), 'narration_brand.lua'))
local BRAND = M.brand

-- Every byte's %XX form, looked up by gsub for the bytes outside RFC 3986's unreserved set: a table, not a function, since
-- encode runs for every field of every event and a function call plus a string.format per byte was about 14 ms of a
-- 1000-item chapter_track_state in REAPER 7.82 (docs/research/reaper-bridge-performance.md).
local PERCENT = {}
for byte = 0, 255 do
  PERCENT[string.char(byte)] = string.format('%%%02X', byte)
end
local function encode(value)
  return tostring(value or ''):gsub('[^%w%-_%.~]', PERCENT)
end
local function decode(value)
  return (tostring(value or ''):gsub('%%(%x%x)', function(hex)
    return string.char(tonumber(hex, 16))
  end))
end
local function split(line, count)
  local fields, start = {}, 1
  while #fields < count - 1 do
    local at = line:find('|', start, true)
    if not at then
      break
    end
    fields[#fields + 1], start = decode(line:sub(start, at - 1)), at + 1
  end
  fields[#fields + 1] = decode(line:sub(start):gsub('[\r\n]+$', ''))
  return fields
end
-- events.log is read by the host every 150 ms and never trimmed by it, so a long session would grow it without bound (and a diagnostics export
-- would carry it). Past this size the next append starts the file again: the host notices a log shorter than its read offset and reads from the start
-- (events.go, newEventLines), and by then it has read everything but at most the last tick's lines.
local EVENTS_LOG_CAP = 8 * 1024 * 1024
local function append(path, text)
  local handle = io.open(path, 'a')
  if handle then
    local size = handle:seek('end')
    if size and size > EVENTS_LOG_CAP then
      handle:close()
      handle = io.open(path, 'w') or io.open(path, 'a')
    end
    if handle then
      handle:write(text)
      handle:close()
    end
  end
end
-- The lines events sent while `batched` runs a command, by file, and the files in the order each was first written.
-- nil when no command is running: an event then goes to its file at once.
local held = nil
local function event(session_dir, tag, ...)
  local values = { tag }
  for _, value in ipairs({ ... }) do
    values[#values + 1] = encode(value)
  end
  local path, line = join(session_dir, 'events.log'), table.concat(values, '|') .. '\n'
  if not held then
    append(path, line)
    return
  end
  local lines = held.lines[path]
  if not lines then
    lines = {}
    held.lines[path] = lines
    held.order[#held.order + 1] = path
  end
  lines[#lines + 1] = line
end
-- Runs fn(...) with the events it sends held, then appends them to events.log in one write, also when fn raises (the
-- error is raised again after the write). Opening the file once per line cost a 1000-item chapter_track_state about 4000
-- file system calls and 13 ms of REAPER's main thread in REAPER 7.82 (docs/research/reaper-bridge-performance.md). The lines and their
-- order are unchanged; the host may read a long write half-way, and its reader keeps a partial last line for the next read
-- (events.go, newEventLines). A batch inside a batch joins the outer one.
local function batched(fn, ...)
  if held then
    return fn(...)
  end
  held = { lines = {}, order = {} }
  local ok, err = pcall(fn, ...)
  local done = held
  held = nil
  for _, path in ipairs(done.order) do
    append(path, table.concat(done.lines[path]))
  end
  if not ok then
    error(err, 0)
  end
end
local JSON_ESCAPES = { ['\\'] = '\\\\', ['"'] = '\\"', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
local function json_escape(value)
  return (tostring(value or ''):gsub('[\\"\n\r\t]', JSON_ESCAPES))
end
-- One JSON line per bridge command at debug level, correlated by the host's run id (runlog.Run.ID(), a
-- different id than the per-request one `event` above carries) so a "Copy diagnostics" bundle can show REAPER's side of
-- a run next to the host's run.jsonl and a sidecar's stderr. A no-op unless the host asked for debug (level == 'debug')
-- and sent a run id; `fields` is an ordered list of {key, value} string pairs (ordered, not a table, so a test can read
-- them back deterministically). The same content rule as the host's run log (threat-model row 7a) applies:
-- ids, counts, tags and refusal reasons only, never project text.
local function debug_log(session_dir, run_id, level, event_name, fields)
  if level ~= 'debug' or not run_id or run_id == '' then
    return
  end
  local parts = {
    '"ts":"' .. os.date('!%Y-%m-%dT%H:%M:%S') .. '.000Z"',
    '"level":"debug"',
    '"run":"' .. json_escape(run_id) .. '"',
    '"event":"' .. json_escape(event_name) .. '"',
  }
  for _, pair in ipairs(fields or {}) do
    parts[#parts + 1] = '"' .. json_escape(pair[1]) .. '":"' .. json_escape(pair[2]) .. '"'
  end
  local handle = io.open(join(session_dir, 'bridge.jsonl'), 'a')
  if handle then
    handle:write('{' .. table.concat(parts, ',') .. '}\n')
    handle:close()
  end
end
-- reaper.EnumerateFiles caches a directory's listing until it is called with index -1: without that, a file created
-- after the first call is not listed and a removed one still is (seen in REAPER 7.80), so a command would be read late
-- or as a ghost. The clear comes first on every call.
local function command_files(directory)
  reaper.EnumerateFiles(directory, -1)
  local names, index = {}, 0
  while true do
    local name = reaper.EnumerateFiles(directory, index)
    if not name or name == '' then
      break
    end
    if name:match('%.cmd$') then
      names[#names + 1] = name
    end
    index = index + 1
  end
  table.sort(names)
  return names
end
local function file_exists(path)
  local f = io.open(path, 'rb')
  if f then
    f:close()
    return true
  end
  return false
end
-- Whether two paths name one project file: slashes folded, and case too on Windows and macOS, whose file systems ignore it (macOS by
-- default). On Linux two names differing in case are two files. A different spelling of one file (a symlink, a mapped drive) reads as
-- another file, which is the safe side.
local function same_path(a, b)
  local os_name = reaper.GetOS and reaper.GetOS() or ''
  local fold_case = os_name:match('^Win') ~= nil or os_name:match('^OS') ~= nil or os_name:match('^mac') ~= nil
  local function fold(path)
    path = path:gsub('\\', '/')
    return fold_case and path:lower() or path
  end
  return fold(a) == fold(b)
end
local function dirname(path)
  return path:match('^(.*)[\\/][^\\/]-$') or ''
end
local function safe_name(value)
  return (value:gsub('[<>:"/\\|?*]', '_'))
end
local function color(hex)
  local r, g, b = tonumber((hex or ''):sub(1, 2), 16) or 0, tonumber((hex or ''):sub(3, 4), 16) or 0, tonumber((hex or ''):sub(5, 6), 16) or 0
  -- ColorToNative returns an RGB value below bit 24; adding the custom-color
  -- flag is equivalent to setting that bit and keeps this bridge Lua 5.1-safe.
  return reaper.ColorToNative(r, g, b) + 0x1000000
end
local function pipe_fields(value, count)
  local out, start = {}, 1
  while #out < count - 1 do
    local at = value:find('|', start, true)
    if not at then
      break
    end
    out[#out + 1], start = value:sub(start, at - 1), at + 1
  end
  out[#out + 1] = value:sub(start)
  return out
end

-- A take marker's issue prefix: "MISREAD: ..." is MISREAD. Case-insensitive, empty when the name has none.
local function marker_kind(name)
  local prefix = tostring(name or ''):match('^%s*([%a_]+)%s*:')
  return prefix and prefix:upper() or ''
end
-- The name of a marker `take` already has for `kind` near `srcpos`, or nil: the same issue prefix within 0.15 s of source
-- time (docs/architecture/daw-integration.md). Transcript Compare's export and the Review page's approved marker
-- (narration_navigation.lua) both skip a marker this finds, so neither ever doubles one.
local function existing_take_marker(take, kind, srcpos)
  local count = reaper.GetNumTakeMarkers(take)
  for index = 0, count - 1 do
    local marker_pos, marker_name = reaper.GetTakeMarker(take, index)
    if marker_kind(marker_name) == tostring(kind or ''):upper() and math.abs(marker_pos - srcpos) <= 0.15 then
      return marker_name
    end
  end
  return nil
end

-- The undo-point label each kind of app action closes its undo block with, by the kind the host names it by
-- (dawport's action kinds). narration_range.lua writes them and narration_undo.lua undoes only a point whose label is
-- exactly one of them: the table is fixed here, so no string the host sends can widen what may be undone.
local UNDO_LABELS = {
  cut_range = BRAND.name .. ': delete words',
  replace_range = BRAND.name .. ': replace audio',
  restore_replacement = BRAND.name .. ': put audio back',
  use_retake = BRAND.name .. ': use new read',
  restore_retake = BRAND.name .. ': put old read back',
  -- Keep Take / Use this take: set_active_take (narration_workspace.lua) and pick_retake_lane (narration_retake_lanes.lua) both close with it.
  use_take = BRAND.name .. ': use take',
  -- Hide the other takes (narration_takes.lua's hide_takes closes its block with it).
  hide_takes = BRAND.name .. ': hide other takes',
  -- Stacked and un-stacked retries and a split take, each one block of narration_takes.lua.
  stack_takes = BRAND.name .. ': stack takes',
  unstack_takes = BRAND.name .. ': unstack takes',
  split_take = BRAND.name .. ': split take',
  -- The chain edits Editing's Undo reads back (narration_range.lua closes each block with the label of its kind).
  add_range_fx = BRAND.name .. ': add chain to range',
  remove_range_fx = BRAND.name .. ': remove chain from range',
  set_fx_param = BRAND.name .. ': change effect setting',
  bypass_fx = BRAND.name .. ': bypass effect',
  enable_fx = BRAND.name .. ': turn effect back on',
  -- Level matching (narration_level_normalize.lua) and Clean up's lowered stretches and repaired clicks (narration_range.lua).
  level_match = BRAND.name .. ': apply level-match gain',
  range_gain = BRAND.name .. ': lower stretches',
  click_repair = BRAND.name .. ': repair clicks',
}
local function undo_label(kind)
  if type(kind) ~= 'string' then
    return nil
  end
  return rawget(UNDO_LABELS, kind)
end

-- The registry maps a command name to a handler `handler(ctx, args)`: `ctx` carries the session directory, `event`
-- (append an event to events.log) and `stop` (end the loop); `args` are the command's fields after its name. A
-- name may be registered once, so two features cannot silently shadow each other's command.
function M.new_registry()
  local commands = {}
  local registry = {}
  function registry.register(name, handler)
    if type(name) ~= 'string' or name == '' then
      error('a bridge command needs a name', 2)
    end
    if type(handler) ~= 'function' then
      error('bridge command ' .. name .. ' needs a handler function', 2)
    end
    if commands[name] then
      error('bridge command ' .. name .. ' is already registered', 2)
    end
    commands[name] = handler
  end
  function registry.lookup(name)
    return commands[name]
  end
  function registry.names()
    local out = {}
    for name in pairs(commands) do
      out[#out + 1] = name
    end
    table.sort(out)
    return out
  end
  return registry
end

-- Loads an FX chain through `add(candidate)`, which is TrackFX_AddByName or TakeFX_AddByName with its other arguments bound
-- and answers the first new FX's index, or -1. REAPER 7.82 on Linux loads a chain by its name relative to FXChains (forward
-- slashes, the extension) and answers -1 for the file's full path (the real-REAPER CI run, 2026-10-19), so the listed name goes
-- first and the full path is the fallback for a REAPER that behaves the other way round. Answers the index, or -1.
function M.add_chain(add, name, path)
  local index = add(name)
  if index < 0 and path then
    index = add(path)
  end
  return index
end

-- `track` followed by every track inside it when it is a folder: the tracks after it until its folder depth closes, read from
-- I_FOLDERDEPTH (1 opens a folder, 0 changes nothing, -N closes N levels; REAPER 7.82, docs/research/2026-10-30-booth-sub-track-recording.md,
-- section 6a, row 1). A track that is not a folder answers itself alone. Reads only.
function M.with_descendants(track)
  local out = { track }
  local depth = reaper.GetMediaTrackInfo_Value(track, 'I_FOLDERDEPTH')
  if depth <= 0 then
    return out
  end
  local count = reaper.CountTracks(0)
  local index = 0
  while index < count and reaper.GetTrack(0, index) ~= track do
    index = index + 1
  end
  index = index + 1
  while depth > 0 and index < count do
    local inner = reaper.GetTrack(0, index)
    out[#out + 1] = inner
    depth = depth + reaper.GetMediaTrackInfo_Value(inner, 'I_FOLDERDEPTH')
    index = index + 1
  end
  return out
end

-- The tracks an edit that moves later audio ripples besides the item's own: with the chapter's folder GUID, every other track inside it except
-- the Cuts track (a chapter of several voices keeps them in step), none without. Answers the list, or nil after the refusal it has already sent
-- (a folder that does not resolve is TRACK_STALE; an item that is not inside it is an ERROR saying `unchanged`, e.g. "nothing was cut"; both
-- before anything changes).
function M.ripple_peers(session_dir, run_id, folder_text, track, cuts, unchanged)
  if folder_text == nil or folder_text == '' then
    return {}
  end
  local function bare(guid)
    return (tostring(guid or ''):gsub('[{}%s]', ''):upper())
  end
  local wanted = bare(folder_text)
  local folder
  for index = 0, reaper.CountTracks(0) - 1 do
    local candidate = reaper.GetTrack(0, index)
    if bare(reaper.GetTrackGUID(candidate)) == wanted then
      folder = candidate
      break
    end
  end
  if not folder then
    event(session_dir, 'TRACK_STALE', run_id, folder_text)
    return nil
  end
  local peers, inside = {}, false
  for _, member in ipairs(M.with_descendants(folder)) do
    if member == track then
      inside = true
    elseif member ~= cuts and member ~= folder then
      peers[#peers + 1] = member
    end
  end
  if not inside then
    event(session_dir, 'ERROR', run_id, 'The item is not inside the chapter folder, so ' .. unchanged .. '.')
    return nil
  end
  return peers
end

-- The parent of each track, by 1-based position (0 at the top level), from a list of folder depth changes (I_FOLDERDEPTH, one per track in
-- order): what REAPER shows as each track's folder. A close past the top level stays at the top level, as REAPER reads it. Reads only.
function M.folder_parents(deltas)
  local out, stack, depth = {}, {}, 0
  for position, delta in ipairs(deltas) do
    out[position] = stack[depth] or 0
    if delta > 0 then
      stack[depth + 1] = position
    end
    depth = math.max(depth + delta, 0)
  end
  return out
end

-- Every track's I_FOLDERDEPTH, in order.
function M.folder_deltas()
  local out = {}
  for index = 0, reaper.CountTracks(0) - 1 do
    out[#out + 1] = reaper.GetMediaTrackInfo_Value(reaper.GetTrack(0, index), 'I_FOLDERDEPTH')
  end
  return out
end

-- True when `after` (the depth changes with one track inserted at 1-based position `at`) leaves every other track in the folder it was in
-- before, and puts the new track in `parent` (a 1-based position in `before`, or 0 for the top level). The guard every track insert passes
-- before it writes anything: a structure that would move a chapter into another chapter's folder is refused, never written (#2251).
function M.insert_keeps_parents(before, after, at, parent)
  local was, now = M.folder_parents(before), M.folder_parents(after)
  -- A position in `before` is one further in `after` from the insert on.
  local function shifted(position)
    if position >= at then
      return position + 1
    end
    return position
  end
  for position = 1, #before do
    local old = was[position]
    if now[shifted(position)] ~= (old == 0 and 0 or shifted(old)) then
      return false
    end
  end
  return now[at] == (parent == 0 and 0 or shifted(parent))
end

-- Adds a track at the end of the project, at the top level, and answers it and its 0-based index. A project can end inside an open folder
-- (REAPER 7.82 accepts a last track whose I_FOLDERDEPTH leaves a folder open and closes it at the end), and a track appended there lands
-- inside that folder, so every chapter added afterwards would nest under the last chapter's folder (#2251). The previous last track closes
-- every folder still open instead, which changes no track's folder. Call it inside the caller's undo block.
function M.append_track()
  local count = reaper.CountTracks(0)
  local open = 0
  for _, delta in ipairs(M.folder_deltas()) do
    open = math.max(open + delta, 0)
  end
  if count > 0 and open > 0 then
    local last = reaper.GetTrack(0, count - 1)
    reaper.SetMediaTrackInfo_Value(last, 'I_FOLDERDEPTH', reaper.GetMediaTrackInfo_Value(last, 'I_FOLDERDEPTH') - open)
  end
  reaper.InsertTrackAtIndex(count, false)
  return reaper.GetTrack(0, count), count
end

-- The bridge's own cursor moves (set_cursor, punch_to) told to every module that listens: narration_transport.lua's stop
-- guard puts back a seek REAPER makes to a take's start just after a stop, and must never undo a move the app asked for
-- (docs/research/2026-10-30-booth-sub-track-recording.md, section 6b). Modules share this core, so one list serves them all;
-- each bridge start loads a fresh core (narration_ui_bridge.lua's dofile), so listeners never stack across starts.
local cursor_listeners = {}
function M.on_cursor_moved(listener)
  cursor_listeners[#cursor_listeners + 1] = listener
end
function M.cursor_moved()
  for _, listener in ipairs(cursor_listeners) do
    listener()
  end
end
-- Another feature of the bridge is about to start playback (a finding's loop, a Compare pass): a play the transport commands started
-- is over, though REAPER may never read as stopped in between.
local playback_listeners = {}
function M.on_playback_taken(listener)
  playback_listeners[#playback_listeners + 1] = listener
end
function M.playback_taken()
  for _, listener in ipairs(playback_listeners) do
    listener()
  end
end

M.SEP = SEP
M.join = join
M.encode = encode
M.decode = decode
M.split = split
M.event = event
M.batched = batched
M.debug_log = debug_log
M.command_files = command_files
M.file_exists = file_exists
M.same_path = same_path
M.dirname = dirname
M.safe_name = safe_name
M.color = color
M.pipe_fields = pipe_fields
M.marker_kind = marker_kind
M.existing_take_marker = existing_take_marker
M.undo_label = undo_label

-- The file a take plays, where its source's SECTION starts in that file (0 for a whole file) and how long the section is (nil
-- for a whole file). A take's D_STARTOFFS counts from the section's start, while a new source opened from the file counts from
-- the file's (#4558, #4557). The file name is the parent's: a section's own is empty up to REAPER 7.55. nil for a reversed
-- source, whose offsets run backwards.
function M.take_audio(take)
  local source = reaper.GetMediaItemTake_Source(take)
  local start, length = 0, nil
  if reaper.APIExists('GetMediaSourceParent') and reaper.APIExists('PCM_Source_GetSectionInfo') then
    local parent = reaper.GetMediaSourceParent(source)
    while parent do
      local _, offset, span, reverse = reaper.PCM_Source_GetSectionInfo(source)
      if reverse then
        return nil
      end
      start, length = start + (offset or 0), length or span
      source, parent = parent, reaper.GetMediaSourceParent(parent)
    end
  end
  return reaper.GetMediaSourceFileName(source, ''), start, length
end

-- The overlapping-recording settings other than "Splits existing items and creates new takes", by their autoxfade bits (4, 8), in REAPER's
-- menu wording.
local OVERLAP_SETTINGS = {
  [1] = 'Trims existing items behind new recording (tape mode)',
  [2] = 'Creates new media items in separate lanes',
  [3] = 'an unknown value',
}

-- The overlapping-recording setting: nil when it keeps the earlier audio as a take, its name when it does not, and
-- false when REAPER did not report it.
function M.overlap_refusal()
  if not reaper.APIExists('get_config_var_string') then
    return false
  end
  local ok, text = reaper.get_config_var_string('autoxfade')
  local value = ok and tonumber(text) or nil
  if not value then
    return false
  end
  local mode = math.floor(value / 4) % 4
  if mode == 0 then
    return nil
  end
  return OVERLAP_SETTINGS[mode]
end

-- A GUID in the one form two of them are compared in: braces, upper case; '' for none.
function M.normalize_guid(guid)
  local bare = tostring(guid or ''):gsub('[{}%s]', ''):upper()
  if bare == '' then
    return ''
  end
  return '{' .. bare .. '}'
end

-- The track of the project in front that has guid_text, or nil.
function M.find_track(guid_text)
  local wanted = M.normalize_guid(guid_text)
  for index = 0, reaper.CountTracks(0) - 1 do
    local track = reaper.GetTrack(0, index)
    if M.normalize_guid(reaper.GetTrackGUID(track)) == wanted then
      return track
    end
  end
  return nil
end

-- The project in front, as its pointer and path: two tabs that were never saved differ by the pointer.
function M.project_place()
  local front, path = reaper.EnumProjects(-1, '')
  return tostring(front) .. '|' .. (path or '')
end

-- Identity by GUID, one copy for every module (#3291). Items, takes and tracks are told apart by the normalized form.

-- An item's GUID, normalized.
function M.item_guid(item)
  local _, guid = reaper.GetSetMediaItemInfo_String(item, 'GUID', '', false)
  return M.normalize_guid(guid)
end

-- A take's GUID, normalized.
function M.take_guid(take)
  local _, guid = reaper.GetSetMediaItemTakeInfo_String(take, 'GUID', '', false)
  return M.normalize_guid(guid)
end

-- A track's GUID, normalized.
function M.track_guid(track)
  return M.normalize_guid(reaper.GetTrackGUID(track))
end

-- The item of the project in front that has guid, or nil. The caller normalizes guid.
function M.find_item(guid)
  for index = 0, reaper.CountMediaItems(0) - 1 do
    local item = reaper.GetMediaItem(0, index)
    if M.item_guid(item) == guid then
      return item
    end
  end
  return nil
end

-- The muted Cuts track the app moves cut audio to (narration_range.lua, narration_replace.lua, narration_takes.lua).
M.CUTS_KEY = 'P_EXT:' .. M.brand.identity.reaperExtPrefix .. 'cuts'
M.CUTS_NAME = 'Cuts'

-- The Cuts track and whether it carries the app's key, or a track only named for it (false), or nil.
function M.find_cuts()
  local named
  for index = 0, reaper.CountTracks(0) - 1 do
    local track = reaper.GetTrack(0, index)
    local has_key, value = reaper.GetSetMediaTrackInfo_String(track, M.CUTS_KEY, '', false)
    if has_key and value ~= '' then
      return track, true
    end
    if not named then
      local _, name = reaper.GetTrackName(track)
      if name == M.CUTS_NAME then
        named = track
      end
    end
  end
  return named, false
end

-- Makes track (nil: a new one) the Cuts track: keyed and muted.
function M.ensure_cuts(track, keyed)
  if not track then
    -- At the top level, never inside a folder left open at the end of the project (M.append_track).
    track = M.append_track()
    reaper.GetSetMediaTrackInfo_String(track, 'P_NAME', M.CUTS_NAME, true)
  end
  if not keyed then
    reaper.GetSetMediaTrackInfo_String(track, M.CUTS_KEY, '1', true)
  end
  if reaper.GetMediaTrackInfo_Value(track, 'B_MUTE') ~= 1 then
    reaper.SetMediaTrackInfo_Value(track, 'B_MUTE', 1)
  end
  return track
end

local MAX_ROWS = 64
local MAX_RETRY_WAIT = 256

-- A ledger of one track value the bridge set and must put back, kept in a file of REAPER's resource folder so a bridge that
-- starts after a crash puts it back too (narration_monitor.lua, narration_solo_chapter.lua). spec is { file = the file's name,
-- field = the track value ('I_RECMON'), set = what the bridge writes there, before_recover = run before the file is read, or
-- nil }. Only a value the bridge changed from 0 has a row, and it is put back only where the track still reads `set`.
--
-- The answer's state holds rows (what this bridge set), ghosts (rows whose track was not in the project in front when they
-- were tried), unsaved, wait, misses, in_tick, tick_wrote and recovered; the caller keeps its own waits there too.
function M.track_ledger(spec)
  local state = { rows = {}, ghosts = {} }

  local function ledger_path()
    return M.join(reaper.GetResourcePath(), spec.file)
  end

  -- Writes the rows (or removes the file when there are none). Answers false when the file could not be written.
  local function save(rows)
    if #rows == 0 then
      -- A file that is still there after the remove (a folder of that name, a file held open) still lists rows that were put back: not saved.
      os.remove(ledger_path())
      local left = io.open(ledger_path(), 'r')
      if left then
        left:close()
        return false
      end
      return true
    end
    local out = io.open(ledger_path(), 'w')
    if not out then
      return false
    end
    local written = true
    for _, row in ipairs(rows) do
      written = out:write(row.guid, '\t', row.was, '\n') and written
    end
    return out:close() and written and true or false
  end

  -- Puts back the rows whose track is in the project in front and still holds the value the bridge set. Answers how many were put back, how many were
  -- kept (the track reads something else now), and the rows whose track is not there. A row whose track resolves is done either way.
  local function put_back(rows)
    local restored, kept, left = 0, 0, {}
    for _, row in ipairs(rows) do
      local track = M.find_track(row.guid)
      if not track then
        left[#left + 1] = row
      elseif reaper.GetMediaTrackInfo_Value(track, spec.field) == spec.set then
        reaper.SetMediaTrackInfo_Value(track, spec.field, row.was)
        restored = restored + 1
      else
        kept = kept + 1
      end
    end
    return restored, kept, left
  end

  -- Adds rows to the ghosts, the oldest dropped past MAX_ROWS (together with the lanes this bridge holds).
  local function add_ghosts(rows)
    for _, row in ipairs(rows) do
      state.ghosts[#state.ghosts + 1] = row
    end
    while #state.ghosts > 0 and #state.rows + #state.ghosts > MAX_ROWS do
      table.remove(state.ghosts, 1)
    end
  end

  -- A write that failed is tried again on the ticks that follow, spaced out by a count of ticks that doubles up to MAX_RETRY_WAIT (256), so a ledger
  -- that stays unwritable (a full disk, a folder of that name) is not opened thirty times a second. A command that changes the rows tries at once; a
  -- write inside a tick (the recovery, a waited restore, a ghost retry) counts as a tick's, so it does not reset the spacing.
  local function persist(from_tick)
    -- A tick that already tried the ledger and failed does not open it again for a later write in the same tick: it stays pending for the next tick.
    if state.in_tick and state.tick_wrote and state.unsaved then
      return false
    end
    local all = {}
    for _, row in ipairs(state.ghosts) do
      all[#all + 1] = row
    end
    for _, row in ipairs(state.rows) do
      all[#all + 1] = row
    end
    state.unsaved = not save(all)
    if state.in_tick then
      state.tick_wrote = true
    end
    if not state.unsaved then
      state.misses, state.wait = nil, nil
    elseif from_tick or state.in_tick then
      -- The first miss on a tick is tried again on the next tick, then 1, 2, 4 ... ticks are skipped between tries (gaps of 2, 3, 5, 9 ... ticks).
      state.misses = (state.misses or 0) + 1
      state.wait = state.misses <= 1 and 0 or math.min(2 ^ (state.misses - 2), MAX_RETRY_WAIT)
    else
      state.misses, state.wait = 0, 0
    end
    return not state.unsaved
  end

  -- Once per bridge start: puts back the rows a closed or crashed REAPER left in the file. Every path that writes the file runs it first, since a
  -- write would replace the file; this bridge has written nothing yet when it runs, so every row in the file is a leftover.
  local function recover()
    if state.recovered then
      return
    end
    state.recovered = true
    if spec.before_recover then
      spec.before_recover()
    end
    local input = io.open(ledger_path(), 'r')
    if not input then
      return
    end
    local rows = {}
    -- A file that cannot be read (a folder of that name) has no rows, and only its first 64 KB is read.
    pcall(function()
      for line in (input:read(65536) or ''):gmatch('[^\n]+') do
        -- Only a 0 is something the bridge changes from, so no other value is ever written back.
        local guid = line:match('^([^\t]+)\t0$')
        if guid then
          rows[#rows + 1] = { guid = guid, was = 0 }
        end
      end
    end)
    input:close()
    if #rows > 0 then
      local _, _, left = put_back(rows)
      add_ghosts(left)
      persist()
    end
  end

  -- The row of guid if the ledger already has one, and the other rows this bridge holds. The same track can be a ghost (it was not in front when it was
  -- tried): it is the live row again, not a second one the tick would put back. Every ghost of it goes, not the first: a ledger with two rows for one
  -- GUID must not leave a second one behind.
  local function claim(guid)
    local mine, others = nil, {}
    local kept_ghosts = {}
    for _, row in ipairs(state.ghosts) do
      if row.guid == guid then
        mine = row
      else
        kept_ghosts[#kept_ghosts + 1] = row
      end
    end
    state.ghosts = kept_ghosts
    for _, row in ipairs(state.rows) do
      if row.guid == guid then
        mine = row
      else
        others[#others + 1] = row
      end
    end
    return mine, others
  end

  -- A ledger that could not be written after rows were put back would still list them: it is written again. Called once a tick.
  local function retry_unsaved()
    if state.unsaved then
      if (state.wait or 0) <= 0 then
        persist(true)
      else
        state.wait = state.wait - 1
      end
    end
  end

  -- Tries the ghosts again when the project in front or its track count has changed since they were last tried. Called once a tick.
  local function retry_ghosts()
    if #state.ghosts > 0 then
      -- The project pointer tells apart two tabs that were never saved and hold as many tracks. That tostring(ReaProject) is the same on every call
      -- is not verified in a real REAPER (reaper-verification-pass.md); if it is not, the ghosts are tried on every tick, never a wrong track.
      local place = M.project_place() .. '|' .. reaper.CountTracks(0)
      if place ~= state.tried then
        state.tried = place
        local _, _, left = put_back(state.ghosts)
        -- A record_start wait in the same tick after a save can leave a stale ghost, and the rewrite drops it.
        if #left ~= #state.ghosts then
          state.ghosts = {}
          add_ghosts(left)
          persist()
        end
      end
    end
  end

  return {
    state = state,
    path = ledger_path,
    put_back = put_back,
    add_ghosts = add_ghosts,
    persist = persist,
    recover = recover,
    claim = claim,
    retry_unsaved = retry_unsaved,
    retry_ghosts = retry_ghosts,
  }
end

return M

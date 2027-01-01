-- Brings the project the app is linked to in front, when the narrator asks the app to: open_project (docs/architecture/reaper-bridge.md).
-- A narrator with another project in front can carry on without going to REAPER (#5053).
-- Loaded by narration_ui_bridge.lua, which passes the shared helpers as the chunk argument.
--
-- open_project(run, path) answers OPENED|run|where: `front` when that project is already in front, `tab` when a tab already held it,
-- `new` when it was opened in a new tab. It never saves, closes or changes a project that is open: a project is only ever loaded into
-- the tab this command has just made and found empty. It refuses (ERROR, nothing switched):
--   * while REAPER records or plays the project in front, which switching tabs would leave running unseen;
--   * when no tab holds the file and it is not there;
--   * when REAPER did not make the new tab, or did not open the file in it.
-- A REAPER dialog raised while it loads (missing media) holds the script, so no answer comes until the narrator answers it.
--
-- Not yet run in REAPER: actions 40859 (New project tab), SelectProjectInstance and the noprompt: load into the new tab.

local core = ...
local event = core.event

local NEW_TAB = 40859 -- "New project tab"

local RECORDING = 'REAPER is recording in the other project. Stop that take first.'
local PLAYING = 'REAPER is playing the other project. Stop it, then press again.'
local CANNOT = 'This REAPER version cannot open a project from the app.'
local NO_PATH = 'The app did not say which project to open.'
local MISSING = 'The project file is not where it was.'
local NO_TAB = 'REAPER did not make a new project tab, so nothing was opened.'
local NOT_OPENED = 'REAPER did not open the project. It may have left an empty tab.'

local function open_tab(path)
  local index = 0
  while true do
    local project, held = reaper.EnumProjects(index, '')
    if not project then
      return nil
    end
    if held ~= '' and core.same_path(held, path) then
      return project
    end
    index = index + 1
  end
end

local function open_project(session_dir, run_id, expected)
  for _, name in ipairs({ 'Main_OnCommand', 'Main_openProject', 'SelectProjectInstance' }) do
    if not reaper.APIExists(name) then
      event(session_dir, 'ERROR', run_id, CANNOT)
      return
    end
  end
  if type(expected) ~= 'string' or expected == '' then
    event(session_dir, 'ERROR', run_id, NO_PATH)
    return
  end
  local front, path = reaper.EnumProjects(-1, '')
  if path and path ~= '' and core.same_path(path, expected) then
    event(session_dir, 'OPENED', run_id, 'front')
    return
  end
  -- GetPlayState's bits: 1 playing, 2 paused, 4 recording.
  local state = reaper.GetPlayState()
  if math.floor(state / 4) % 2 == 1 then
    event(session_dir, 'ERROR', run_id, RECORDING)
    return
  end
  if state % 2 == 1 then
    event(session_dir, 'ERROR', run_id, PLAYING)
    return
  end
  local tab = open_tab(expected)
  if tab then
    reaper.SelectProjectInstance(tab)
    event(session_dir, 'OPENED', run_id, 'tab')
    return
  end
  if not core.file_exists(expected) then
    event(session_dir, 'ERROR', run_id, MISSING)
    return
  end
  reaper.Main_OnCommand(NEW_TAB, 0)
  local made, made_path = reaper.EnumProjects(-1, '')
  if made == front or (made_path or '') ~= '' then
    event(session_dir, 'ERROR', run_id, NO_TAB)
    return
  end
  -- noprompt: asks nothing about the tab being replaced, which is the empty one just made.
  reaper.Main_openProject('noprompt:' .. expected)
  local _, now = reaper.EnumProjects(-1, '')
  if not now or not core.same_path(now, expected) then
    event(session_dir, 'ERROR', run_id, NOT_OPENED)
    return
  end
  event(session_dir, 'OPENED', run_id, 'new')
end

return function(registry)
  registry.register('open_project', function(ctx, args)
    open_project(ctx.session_dir, args[1] or '', args[2])
  end)
end

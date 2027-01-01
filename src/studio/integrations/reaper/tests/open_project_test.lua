-- open_project (see narration_open_project.lua): the linked project comes in front, and no open project is saved, closed or replaced.

local H = require('harness')

local function book()
  local path = H.join(host.tmpdir(), 'Book.rpp')
  local f = assert(io.open(path, 'wb'))
  f:write('<REAPER_PROJECT>')
  f:close()
  return path
end

local function called(s, name)
  local count = 0
  for _, call in ipairs(s.fake.calls) do
    if call.name == name then
      count = count + 1
    end
  end
  return count
end

H.test('open_project opens the file in a new tab and leaves the other project as it was', function()
  local path = book()
  local s = H.session({ project_path = '/other/Other.rpp' })
  s.fake.change_count = 3
  s:send('open_project', 'o1', path)
  H.eq(s:events(), { { 'OPENED', 'o1', 'new' } })
  H.eq(s.fake.project_path, path)
  H.eq(s.fake.background[1].path, '/other/Other.rpp')
  H.eq(called(s, 'Main_SaveProject'), 0)
  H.eq(#s.fake.undo, 0)
  for _, call in ipairs(s.fake.calls) do
    if call.name == 'Main_openProject' then
      H.eq(call.replaced, '')
    end
  end
end)

H.test('open_project selects the tab that already holds the file and opens nothing', function()
  local path = book()
  local s = H.session({ project_path = '/other/Other.rpp' })
  s.fake.background = { { id = {}, path = path } }
  s:send('open_project', 'o1', path)
  H.eq(s:events(), { { 'OPENED', 'o1', 'tab' } })
  H.eq(s.fake.project_path, path)
  H.eq(called(s, 'Main_openProject'), 0)
end)

H.test('open_project does nothing when the project is already in front, even while recording', function()
  local path = book()
  local s = H.session({ project_path = path })
  s.fake.play_state = 5
  s:send('open_project', 'o1', path)
  H.eq(s:events(), { { 'OPENED', 'o1', 'front' } })
  H.eq(called(s, 'Main_OnCommand'), 0)
end)

H.test('open_project refuses while REAPER records or plays, and switches nothing', function()
  for state, word in pairs({ [5] = 'recording', [1] = 'playing' }) do
    local path = book()
    local s = H.session({ project_path = '/other/Other.rpp' })
    s.fake.play_state = state
    s:send('open_project', 'o1', path)
    local event = s:events()[1]
    H.eq(event[1], 'ERROR', word)
    H.contains(event[3], word)
    H.eq(s.fake.project_path, '/other/Other.rpp', word)
    H.eq(called(s, 'Main_OnCommand'), 0, word)
  end
end)

H.test('open_project refuses a file that is not there, without making a tab', function()
  local s = H.session({ project_path = '/other/Other.rpp' })
  s:send('open_project', 'o1', H.join(host.tmpdir(), 'Gone.rpp'))
  H.contains(s:events()[1][3], 'not where it was')
  H.eq(called(s, 'Main_OnCommand'), 0)
end)

H.test('open_project never loads into a project when REAPER made no new tab', function()
  local path = book()
  local s = H.session({ project_path = '/other/Other.rpp' })
  s.fake.new_tab_fails = true
  s:send('open_project', 'o1', path)
  H.contains(s:events()[1][3], 'new project tab')
  H.eq(called(s, 'Main_openProject'), 0)
end)

H.test('open_project says so when REAPER did not open the file', function()
  local path = book()
  local s = H.session({ project_path = '/other/Other.rpp' })
  s.fake.open_fails = true
  s:send('open_project', 'o1', path)
  H.contains(s:events()[1][3], 'did not open')
end)

H.test('open_project refuses with no path, and on a REAPER without the calls', function()
  local s = H.session({ project_path = '/other/Other.rpp' })
  s:send('open_project', 'o1')
  H.eq(s:events()[1][1], 'ERROR')
  s.fake.missing_api.SelectProjectInstance = true
  s:send('open_project', 'o2', book())
  H.contains(s:events()[1][3], 'cannot open')
end)

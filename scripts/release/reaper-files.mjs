// The Lua files a release must carry in its embedded REAPER package (src/studio/integrations/reaper, top level). The installer check
// (verify-installable.mjs) requires each one; reaper-files.test.mjs fails when this list and the folder disagree, so a new
// bridge or feature file cannot be added without being required here.
import { loadBrand } from '../brand/brand.mjs';

const { identity } = loadBrand();

export const REAPER_FILES = [
  identity.reaperLauncher,
  `${identity.reaperResourceFolder}_Startup.lua`,
  'narration_brand.lua',
  'narration_bridge_core.lua',
  'narration_cleanup.lua',
  'narration_compare.lua',
  'narration_level_normalize.lua',
  'narration_levels.lua',
  'narration_meters.lua',
  'narration_line_identity.lua',
  'narration_master_render.lua',
  'narration_media_file.lua',
  'narration_monitor.lua',
  'narration_navigation.lua',
  'narration_pickups.lua',
  'narration_preroll.lua',
  'narration_project_state.lua',
  'narration_punch.lua',
  'narration_range.lua',
  'narration_replace.lua',
  'narration_regions.lua',
  'narration_render.lua',
  'narration_retake_lanes.lua',
  'narration_save_project.lua',
  'narration_open_project.lua',
  'narration_solo_chapter.lua',
  'narration_roll.lua',
  'narration_takes.lua',
  'narration_track_create.lua',
  'narration_track_select.lua',
  'narration_track_state.lua',
  'narration_tracks_read.lua',
  'narration_transport.lua',
  'narration_ui_bridge.lua',
  'narration_undo.lua',
  'narration_voice_sample_region.lua',
  'narration_workspace.lua',
  'reaper_common_core.lua',
  'reaper_common_process.lua',
];

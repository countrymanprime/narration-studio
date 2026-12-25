// The golden payloads for the workspace alignment and its REAPER navigation: which schema owns each file in
// tests/fixtures/contracts/ (see index.ts).
import type { z } from 'zod';
import {
  workspaceAlignmentResultSchema,
  workspaceFXChainsResultSchema,
  workspacePeaksResultSchema,
  workspaceTakesResultSchema,
  workspaceUseTakeResultSchema,
  workspaceProjectFxResultSchema,
} from '../schemas/workspace';
import { findingNavigationSchema } from '../schemas/findings';
import { dawResultSchema } from '../schemas/daw';

export const workspaceGoldens: Record<string, z.ZodType> = {
  'workspace-alignment-current.json': workspaceAlignmentResultSchema,
  'workspace-alignment-stale.json': workspaceAlignmentResultSchema,
  'workspace-alignment-repeat.json': workspaceAlignmentResultSchema,
  'workspace-alignment-never.json': workspaceAlignmentResultSchema,
  'workspace-alignment-needs-align-again.json': workspaceAlignmentResultSchema,
  // src/studio/desktop/internal/coverage/workspace.go: extra runs' added words (spread, and unplaced across two items) and the engine.
  'workspace-alignment-added-words.json': workspaceAlignmentResultSchema,
  // WorkspaceGoTo reuses findingNavigationSchema: the same
  // shape as FindingsGoTo, sent by src/studio/desktop/bindings_workspace.go's encodeBinding(FindingNavigation).
  'workspace-go-to.json': findingNavigationSchema,
  'workspace-navigation-no-item.json': findingNavigationSchema,
  // WorkspaceListFXChains: the narrator's FX chains by name.
  'workspace-fx-chains.json': workspaceFXChainsResultSchema,
  // WorkspaceTakes and WorkspaceUseTake: a passage's takes from each source, none, and each outcome.
  'workspace-takes.json': workspaceTakesResultSchema,
  'workspace-takes-none.json': workspaceTakesResultSchema,
  'workspace-use-take-done.json': workspaceUseTakeResultSchema,
  'workspace-use-take-started.json': workspaceUseTakeResultSchema,
  'workspace-use-take-refused.json': workspaceUseTakeResultSchema,
  'workspace-project-fx.json': workspaceProjectFxResultSchema,
  'workspace-preview-take-playing.json': dawResultSchema,
  'workspace-preview-take-refused-not-offered.json': dawResultSchema,
  // WorkspacePeaks: one item's real peaks, and one item with no usable source (a Reason).
  'workspace-peaks.json': workspacePeaksResultSchema,
  'workspace-peaks-no-source.json': workspacePeaksResultSchema,
  'workspace-peaks-past-end.json': workspacePeaksResultSchema,
  'workspace-peaks-pending.json': workspacePeaksResultSchema,
};

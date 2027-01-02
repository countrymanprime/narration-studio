import { z } from 'zod';
import {
  DAW_BACKUPS_MAX,
  DAW_KINDS,
  DAW_LEVEL_MAX,
  DAW_METER_FLOOR_DB,
  DAW_FX_RANGE_MAX_SETTINGS,
  DAW_LAST_ACTIONS,
  DAW_REFUSAL_CODES,
  DAW_RESULT_MAX_UNDO_STEPS,
} from '../contracts/daw';
import type {
  DawGapPlaces,
  AudacityLink,
  AudacityLinkAction,
  AudacityLinkState,
  AudacityLinkStep,
  AudacityOpenProject,
  DawBackup,
  DawBackupsFile,
  DawCapabilities,
  DawCapabilityLevel,
  DawChoice,
  DawChoiceSource,
  DawChoiceState,
  DawCapabilityMode,
  DawCapabilityReason,
  DawCapabilitySupport,
  DawFxRangeCompare,
  DawFxRangeChoice,
  DawChosenFx,
  DawFxRangeSettings,
  DawFxSetting,
  DawLastAction,
  DawMeters,
  DawMonitorLevel,
  DawPunchPreroll,
  DawPlace,
  DawPosition,
  DawPreviewPosition,
  DawProjectEdited,
  DawRecordEnded,
  WordTimeRow,
  WordTimeState,
  WordTimes,
  DawPlayState,
  DawProjectState,
  ChapterNewerTake,
  DawResult,
  DawTransport,
} from '../contracts/daw';
import { optionalFromNull } from './base';

const DAW_CAPABILITY_LEVELS = ['unsupported', 'not_yet_available', 'experimental', 'supported'] as const satisfies readonly DawCapabilityLevel[];
const DAW_CAPABILITY_REASONS = ['standalone', 'not_running', 'failed', 'not_yet', 'unsupported'] as const satisfies readonly DawCapabilityReason[];
const DAW_CAPABILITY_MODES = ['native', 'app', 'steps'] as const satisfies readonly DawCapabilityMode[];

export const dawCapabilitySupportSchema = z.object({
  level: z.enum(DAW_CAPABILITY_LEVELS),
  available: z.boolean(),
  reason: optionalFromNull(z.enum(DAW_CAPABILITY_REASONS)),
  message: optionalFromNull(z.string()),
  destructive: optionalFromNull(z.boolean()),
  mode: optionalFromNull(z.enum(DAW_CAPABILITY_MODES)),
}) satisfies z.ZodType<DawCapabilitySupport>;

export const dawCapabilitiesSchema = z.object({
  daw: z.enum(DAW_KINDS),
  reachable: z.boolean(),
  capabilities: z.record(z.string(), dawCapabilitySupportSchema),
}) satisfies z.ZodType<DawCapabilities>;

const DAW_CHOICE_SOURCES = ['launch', 'chosen', 'linked', 'found', 'default'] as const satisfies readonly DawChoiceSource[];
const DAW_CHOICE_STATES = ['connected', 'starting', 'not_running', 'linked', 'not_linked', 'app', 'none'] as const satisfies readonly DawChoiceState[];
const CHOOSABLE_DAWS = ['REAPER', 'Audacity', 'Built-in'] as const;

/** DawChoice, DawChoose and DawLinkFound: every key always present, file names never paths. */
export const dawChoiceSchema = z.strictObject({
  hasProject: z.boolean(),
  daw: z.enum(DAW_KINDS),
  source: z.enum(DAW_CHOICE_SOURCES),
  chosen: z.enum(CHOOSABLE_DAWS).nullable(),
  state: z.enum(DAW_CHOICE_STATES),
  reachable: z.boolean(),
  linkedFile: z.string().nullable(),
  foundFiles: z.array(z.string()),
  launcherAutoStart: z.boolean(),
  options: z.array(
    z.strictObject({
      daw: z.enum(CHOOSABLE_DAWS),
      installed: z.boolean().nullable(),
      record: dawCapabilitySupportSchema,
    }),
  ),
  starting: z.strictObject({ since: z.iso.datetime({ offset: true }) }).nullable(),
  bridge: z.strictObject({ installed: z.boolean(), startsWithReaper: z.boolean(), problem: z.string().nullable() }).nullable(),
}) satisfies z.ZodType<DawChoice>;

const AUDACITY_LINK_STATES = [
  'unsupported',
  'not_installed',
  'not_running',
  'module_off',
  'needs_restart',
  'audacity4',
  'dialog',
  'no_project',
  'answering',
] as const satisfies readonly AudacityLinkState[];
const AUDACITY_LINK_ACTIONS = ['none', 'launch', 'enable_module'] as const satisfies readonly AudacityLinkAction[];
const AUDACITY_OPEN_PROJECTS = ['unknown', 'linked', 'other', 'unlabelled'] as const satisfies readonly AudacityOpenProject[];
const AUDACITY_LINK_STEP_IDS = ['installed', 'started_once', 'scripting_on', 'answering'] as const satisfies readonly AudacityLinkStep['id'][];

/** AudacityLink and audacity_link_changed: every key always present, file names never paths, a sentence always. */
export const audacityLinkSchema = z.strictObject({
  hasProject: z.boolean(),
  chosen: z.boolean(),
  state: z.enum(AUDACITY_LINK_STATES),
  message: z.string().min(1),
  action: z.enum(AUDACITY_LINK_ACTIONS),
  steps: z.array(z.strictObject({ id: z.enum(AUDACITY_LINK_STEP_IDS), label: z.string(), done: z.boolean() })).length(4),
  installed: z.boolean(),
  running: z.boolean(),
  openProject: z.enum(AUDACITY_OPEN_PROJECTS),
  linked: z.boolean(),
  linkedFile: z.string().nullable(),
  heardSecondsAgo: z.number().int().nonnegative().nullable(),
}) satisfies z.ZodType<AudacityLink>;

/** daw_transport_changed: position is absent while stopped. */
export const dawTransportSchema = z.object({
  playing: z.boolean(),
  recording: z.boolean(),
  position: optionalFromNull(z.number()),
}) satisfies z.ZodType<DawTransport>;

/** daw_position_changed: every key always present, times in project seconds. */
export const dawPositionSchema = z.strictObject({
  playing: z.boolean(),
  recording: z.boolean(),
  playPosition: z.number().nonnegative(),
  editCursor: z.number().nonnegative(),
  sameProject: z.boolean(),
}) satisfies z.ZodType<DawPosition>;

/** daw_preview_position: every key always present, times in seconds. */
export const dawPreviewSchema = z.strictObject({
  takeId: z.string().min(1),
  elapsed: z.number().nonnegative(),
  length: z.number().nonnegative(),
  over: z.boolean(),
}) satisfies z.ZodType<DawPreviewPosition>;

const WORD_TIME_STATES = ['placed', 'not_in_project', 'not_heard'] as const satisfies readonly WordTimeState[];

const wordTimeRowSchema = z.strictObject({
  i: z.number().int().nonnegative(),
  state: z.enum(WORD_TIME_STATES),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  item: z.number().int().gte(-1),
  clipped: z.boolean(),
  misread: z.boolean(),
}) satisfies z.ZodType<WordTimeRow>;

/** WorkspaceWordTimes: every key always present, the lists never null. */
export const wordTimesSchema = z.strictObject({
  available: z.boolean(),
  version: z.string(),
  changeCount: z.number().int().nonnegative(),
  items: z.array(z.string()),
  words: z.array(wordTimeRowSchema),
}) satisfies z.ZodType<WordTimes>;

/** daw_record_ended. */
export const dawRecordEndedSchema = z.strictObject({ undoSteps: z.number().int().nonnegative() }) satisfies z.ZodType<DawRecordEnded>;

/** daw_project_edited. */
export const dawProjectEditedSchema = z.strictObject({
  changeCount: z.number().int().nonnegative(),
  projectChanged: z.boolean(),
}) satisfies z.ZodType<DawProjectEdited>;

const DAW_PLAY_STATES = ['stopped', 'playing', 'recording'] as const satisfies readonly DawPlayState[];

/** DawProjectState: every key always present, savedAt a local date-time to the minute or null. */
export const dawProjectStateSchema = z.strictObject({
  savedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .nullable(),
  unsavedChanges: z.boolean(),
  playState: z.enum(DAW_PLAY_STATES),
  playPosition: z.number().nonnegative(),
}) satisfies z.ZodType<DawProjectState>;

export const chapterNewerTakeSchema = z.strictObject({ newer: z.boolean() }) satisfies z.ZodType<ChapterNewerTake>;

/** dawport.Result: refused, code and steps are absent unless set; code is one of DAW_REFUSAL_CODES. */
export const dawResultSchema = z.object({
  ok: z.boolean(),
  changed: z.boolean(),
  message: z.string(),
  undoSteps: z.number().int().min(0).max(DAW_RESULT_MAX_UNDO_STEPS),
  refused: optionalFromNull(z.string()),
  code: optionalFromNull(z.enum(DAW_REFUSAL_CODES)),
  steps: optionalFromNull(z.array(z.string())),
}) satisfies z.ZodType<DawResult>;

/** DawMonitorLevel's answer (bindings_daw_levels.go): a level inside the slider's range, and a sentence exactly when the call was refused. */
export const dawMonitorLevelSchema = z
  .object({ ok: z.boolean(), level: z.number().int().min(0).max(DAW_LEVEL_MAX), message: z.string() })
  .refine((answer) => answer.ok === (answer.message === ''), 'a refusal carries its sentence, an answer has none') satisfies z.ZodType<DawMonitorLevel>;

/** DawPunchPreroll's answer (bindings_daw_preroll.go): a length of no measures or more and a measure of some length on an answer, and a sentence exactly
 * when the call was refused. */
export const dawPunchPrerollSchema = z
  .object({
    ok: z.boolean(),
    onRecord: z.boolean(),
    measures: z.number().min(0),
    measureSeconds: z.number().min(0),
    message: z.string(),
  })
  .refine((answer) => answer.ok === (answer.message === ''), 'a refusal carries its sentence, an answer has none')
  .refine((answer) => !answer.ok || answer.measureSeconds > 0, 'an answer has a measure of some length') satisfies z.ZodType<DawPunchPreroll>;
const meterLevel = z.number().min(DAW_METER_FLOOR_DB).max(60);

/** DawMeters' answer (bindings_daw_meters.go): levels in dBFS on an answer; nothing but the sentence and the reason on a refusal. */
export const dawMetersSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), output: meterLevel, input: meterLevel.nullable(), inputTrack: z.string(), message: z.literal(''), reason: z.literal('') }),
  z.object({
    ok: z.literal(false),
    output: z.literal(0),
    input: z.null(),
    inputTrack: z.literal(''),
    message: z.string().min(1),
    reason: z.union([z.enum(DAW_CAPABILITY_REASONS), z.literal('')]),
  }),
]) satisfies z.ZodType<DawMeters>;

/** DawPlace's answer (bindings_daw_place.go): a sentence exactly when the call was refused, and a chapter only on an answer. */
export const dawPlaceSchema = z
  .object({ ok: z.boolean(), message: z.string(), chapterId: z.string(), selected: z.number().int().min(0), cursor: z.number().min(0) })
  .refine((answer) => answer.ok === (answer.message === ''), 'a refusal carries its sentence, an answer has none')
  .refine((answer) => answer.ok || answer.chapterId === '', 'a refusal names no chapter') satisfies z.ZodType<DawPlace>;

/** dawport.LastAction, DawLastAction's answer: one of DAW_LAST_ACTIONS. */
export const dawLastActionSchema = z.enum(DAW_LAST_ACTIONS) satisfies z.ZodType<DawLastAction>;

/** dawport.FXSetting: a setting whose value lies in its range, with a step of 0 or more. */
const dawFxSettingSchema = z
  .object({
    fx: z.number().int().nonnegative(),
    fxName: z.string(),
    index: z.number().int().nonnegative(),
    name: z.string(),
    value: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number().nonnegative(),
    formatted: z.string(),
  })
  .refine((setting) => setting.min <= setting.max && setting.value >= setting.min && setting.value <= setting.max, {
    message: 'a setting value lies in its range',
  }) satisfies z.ZodType<DawFxSetting>;

/** dawport.FXRangeSettings: at most DAW_FX_RANGE_MAX_SETTINGS settings, and none on a refusal. */
export const dawFxRangeSettingsSchema = z
  .object({
    result: dawResultSchema,
    settings: z.array(dawFxSettingSchema).max(DAW_FX_RANGE_MAX_SETTINGS),
    truncated: z.boolean(),
    bypassed: z.boolean(),
  })
  .refine((answer) => answer.result.ok || answer.settings.length === 0, {
    message: 'a refused read has no settings',
    path: ['settings'],
  }) satisfies z.ZodType<DawFxRangeSettings>;

/** dawport.FXRangeCompare: a Compare adds no undo step, and plays two passes of `pass` seconds only when it started. */
export const dawFxRangeCompareSchema = z
  .object({
    result: dawResultSchema,
    pass: z.number().nonnegative(),
  })
  .refine((answer) => answer.result.undoSteps === 0, { message: 'a Compare adds no undo step', path: ['result'] })
  .refine((answer) => (answer.result.ok ? answer.pass > 0 : answer.pass === 0), {
    message: 'a started Compare plays for a time, and a refused one for none',
    path: ['pass'],
  }) satisfies z.ZodType<DawFxRangeCompare>;

/** dawport.FXRangeChoice: a read adds no undo step and a refusal has no plug-ins; the label is the plug-ins' names, never a path. */
export const dawFxRangeChoiceSchema = z
  .object({
    result: dawResultSchema,
    fx: z.array(z.object({ name: z.string(), enabled: z.boolean() }) satisfies z.ZodType<DawChosenFx>).max(64),
    label: z.string().refine((label) => !/[\\:/]/.test(label), { message: 'a chosen label has no colon, slash or backslash' }),
    chainOpen: z.boolean(),
    truncated: z.boolean(),
  })
  .refine((answer) => answer.result.undoSteps === 0, { message: 'a read adds no undo step', path: ['result'] })
  .refine((answer) => answer.result.ok || answer.fx.length === 0, { message: 'a refused read has no plug-ins', path: ['fx'] })
  .refine((answer) => (answer.fx.length === 0) === (answer.label === ''), {
    message: 'the label names the plug-ins',
    path: ['label'],
  }) satisfies z.ZodType<DawFxRangeChoice>;

/** A backup table row's text (the source track's name, the chapter id, the label): non-empty, at most 256 bytes as the host counts them, no
 * control characters (audacity.backupText). */
const backupText = z
  .string()
  .min(1)
  .refine((text) => new TextEncoder().encode(text).length <= 256, 'longer than 256 bytes')
  // eslint-disable-next-line no-control-regex
  .refine((text) => !/[\u0000-\u001f\u007f-\u009f]/.test(text), 'holds a control character');

/** One row of backups.json, as the host validates it on read (audacity.validBackup): a GUID-shaped id, a finite window that starts
 * at or after 0 and before its end, an optional label and restored time, and no other key. */
const dawBackupSchema = z
  .strictObject({
    id: z.string().regex(/^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/),
    guid: backupText,
    chapterId: backupText,
    start: z.number().nonnegative(),
    end: z.number(),
    createdAt: z.iso.datetime({ offset: true }),
    label: backupText.optional(),
    restored: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((row) => row.start < row.end, { message: 'the window ends before it starts', path: ['end'] }) satisfies z.ZodType<DawBackup>;

/** <app>/backups.json: at most DAW_BACKUPS_MAX rows with distinct ids. */
export const dawBackupsFileSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    backups: z.array(dawBackupSchema).max(DAW_BACKUPS_MAX),
  })
  .refine((file) => new Set(file.backups.map((row) => row.id)).size === file.backups.length, {
    message: 'two rows share an id',
    path: ['backups'],
  }) satisfies z.ZodType<DawBackupsFile>;

/** DawLocateGaps: where each gap asked about is now, or null. */
export const dawGapPlacesSchema = z.object({
  places: z.array(z.object({ itemId: z.string(), start: z.number().nonnegative(), end: z.number().nonnegative() }).nullable()),
  unread: z.boolean().optional(),
}) satisfies z.ZodType<DawGapPlaces>;

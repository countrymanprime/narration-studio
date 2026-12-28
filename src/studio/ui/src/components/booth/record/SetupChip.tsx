import { uncheckedSentence, type Unchecked } from '../../chapterTracks/chapterLink';
import type { DawCapabilities, DawChoice, DawProjectState } from '../../../api/contracts/daw';
import { recordsInApp } from '../../../studio/dawNames';
import { destinationFor } from '../../engine/destination';
import { EngineChipButton } from '../../engine/EngineChipButton';
import { NOT_FOLLOWED_CLAUSE, type NotFollowedWhy } from './recordCheck';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { LINK_STATE_WORDS } from '../../engine/audacityLinkText';
import type { ToolFacts } from '../../engine/useProjectTool';
import { statusTone } from '../../../kinds/statusTone';

/** The tone the header gives a link's state, as far as this chip draws it. */
const linkTone = (status: ToolFacts['status']): 'success' | 'warning' | 'neutral' => {
  const tone = statusTone(status);
  return tone === 'success' || tone === 'neutral' ? tone : 'warning';
};
const NOT_RUNNING = LINK_STATE_WORDS.not_running.toLowerCase();
const NOT_LINKED = LINK_STATE_WORDS.not_linked.toLowerCase();
const OTHER_PROJECT = LINK_STATE_WORDS.wrong_project.toLowerCase();
const UNSAVED = 'unsaved changes in the project';

/** The project's DAW and how it stands, from the host's choice payload: linked (and to which file), not linked, connected, starting,
 * not running, and the host's sentence when its bridge in the DAW has a problem. The words name the DAW only from the payload. */
function choiceDetail(choice: DawChoice): string {
  const detail = stateDetail(choice);
  return choice.bridge?.problem ? `${detail} · ${choice.bridge.problem}` : detail;
}

function stateDetail(choice: DawChoice): string {
  const { daw, state, linkedFile, foundFiles } = choice;
  const linked = linkedFile ? `${daw} linked: ${linkedFile}` : `${daw} linked`;
  switch (state) {
    case 'connected':
      return linked;
    case 'starting':
      return `${linked} · opening ${daw}, connecting on its own`;
    case 'linked':
      return `${linked} · not running · start it in the DAW`;
    case 'not_running':
      return `${linked} · not running`;
    case 'not_linked':
      return foundFiles.length === 1 ? `${daw} not linked · link ${foundFiles[0]}` : `${daw} not linked · link its project file`;
    case 'app':
      return 'Recording happens in the app';
    default:
      return 'No DAW chosen';
  }
}

/**
 * What the Booth itself knows is wrong with a DAW setup that the DAW choice payload does not say: the chip warns with these words and the
 * sentence in its tooltip, as the Booth's notices and footer do. `no_track` and `several_tracks` are the chapter's link to a track,
 * `not_connected`, `not_armed` and `recording_elsewhere` what the DAW answered about the chapter. A state in which Record still works
 * (another track armed, say) is not one of them.
 */
/** Why the Booth does not follow a take the DAW holds (`notFollowed` of the record control). */
export type { NotFollowedWhy };
const NOT_FOLLOWED = (why: NotFollowedWhy, name: string) =>
  why === 'unread'
    ? `${name} is recording a take the Booth could not match to this chapter yet`
    : why === 'no_project'
      ? `${name} is recording, and the Booth is not following it`
      : `${name} is recording ${NOT_FOLLOWED_CLAUSE[why]}`;
export type SetupProblem = 'no_track' | 'several_tracks' | 'track_missing' | 'not_connected' | 'recording_elsewhere' | 'not_armed';
const PROBLEMS: Record<Exclude<SetupProblem, 'no_track' | 'several_tracks' | 'track_missing'>, { words: string; sentence: (name: string) => string }> = {
  not_connected: { words: 'not connected', sentence: (name) => `${name} is not connected to this app` },
  recording_elsewhere: { words: 'recording elsewhere', sentence: (name) => `${name} is already recording a take this app did not start` },
  not_armed: { words: 'not armed', sentence: () => 'no track is armed to record on' },
};
/** A problem's words and sentence: the two about the chapter's link name what it is linked to from the project's layout. */
const problemOf = (issue: SetupProblem, dest: ReturnType<typeof destinationFor>, unchecked: Unchecked | null) => {
  if (issue === 'track_missing' && unchecked) return { words: unchecked.label.toLowerCase(), sentence: () => uncheckedSentence(unchecked, dest.noun) };
  if (issue === 'no_track') return { words: dest.chipNoTrack.words, sentence: () => dest.chipNoTrack.sentence };
  if (issue === 'several_tracks') return { words: dest.chipSeveral.words, sentence: () => dest.chipSeveral.sentence };
  if (issue === 'track_missing') return { words: dest.chipMissing.words, sentence: () => dest.chipMissing.sentence };
  return PROBLEMS[issue];
};

/**
 * The Booth top bar's recording-setup chip (the mock's `bsetup`): the name of what records, read from the capabilities. A setup
 * with no DAW has no name of its own to read, so the page passes the one it words. A DAW's chip is a button: like the header's engine chip it opens the Audio engine panel (`EngineChipButton`),
 * whose Recording settings link is where the project's engine is chosen. The app's own recorder's chip opens Recording settings instead. With the project's DAW choice (`choice`), the chip's text, tooltip and
 * name say whether that DAW is linked, connected or not running, and the tone warns until it is connected. When the host reports
 * that the DAW's project has changes its saved file does not have (`DawProjectState`), the chip says so in its tooltip and its name.
 * `otherProject` is the setup notice's own finding that the DAW has another project open: connected, but not ready, so the chip warns
 * and says so, as the notice and its dialog do (alignment audit R4BO2-1).
 */
export function SetupChip({
  capabilities,
  standaloneName,
  project,
  choice,
  tool,
  toolFacts,
  otherProject = false,
  problem,
  unchecked = null,
  notFollowed,
}: {
  capabilities: DawCapabilities;
  standaloneName: string;
  project?: DawProjectState | null;
  choice?: DawChoice;
  /** The project's tool by `useProjectTool`, for the name while `choice` is not read. */
  tool?: string;
  /** What is known about `tool` itself when the capability report is about another one (its link's state); absent, no state is worded. */
  toolFacts?: ToolFacts;
  otherProject?: boolean;
  /** What the Booth knows is wrong with the setup beyond the DAW choice's own state (see `SetupProblem`): connected, or so it reads, but Record will not start. */
  problem?: SetupProblem;
  /** With `track_missing`: why the track cannot be called gone (`uncheckedList`). */
  unchecked?: Unchecked | null;
  /** With `recording_elsewhere`: why the take is not followed, in the tooltip. */
  notFollowed?: NotFollowedWhy | null;
}) {
  const dest = destinationFor(useVoiceLayout());
  // A project whose tool has a link of its own (`toolFacts`) takes its state from that link's judgment, whatever the report or the choice say: the report and the
  // choice supply only the name there. For the other tools the report's, or the choice's, own state stands.
  const byTool = toolFacts !== undefined;
  const status = toolFacts?.status;
  const standalone = byTool
    ? false
    : choice
      ? choice.state === 'app' || choice.state === 'none'
      : capabilities.daw === 'none' || recordsInApp(capabilities.daw);
  // The project's tool (`useProjectTool`, the header chip's projection) names it when no choice has been read; the capability report's `daw` is its last resort.
  const name = standalone ? standaloneName : (byTool ? tool : choice?.daw) || choice?.daw || tool || capabilities.daw;
  // With no choice read, the capability report speaks for the project's tool only if it is about that tool (it names the first DAW until the project's own answers): otherwise it says nothing about it.
  const reportIsAbout = !tool || tool === capabilities.daw;
  // A tool's state is worded only from facts about that tool: its own link's, else the report's when it is about it, else nothing.
  const reachable = byTool ? status === 'linked' : reportIsAbout && capabilities.reachable;
  const knownNotAnswering = byTool ? status === 'not_running' : reportIsAbout && !capabilities.reachable;
  // The tool answers but no project is linked to it, or another one is open: not a connected setup, said as the header says it.
  const notLinked = status === 'not_linked';
  const otherProjectOpen = status === 'wrong_project';
  // The app's own recorder has no track to link, no DAW to connect or arm.
  const issue = standalone ? undefined : problem;
  const ready = !otherProject && !issue && (choice ? choice.state === 'connected' || choice.state === 'app' : reachable);
  // A project with a link of its own wears the tone the header gives that link's state (kinds/statusTone), unless something else is wrong with the setup.
  // A first read still out is not a fault: nothing is wrong yet (#3416).
  const tone =
    !otherProject && issue === 'track_missing' && unchecked?.muted
      ? 'neutral'
      : otherProject || issue
        ? 'warning'
        : toolFacts
          ? linkTone(toolFacts.status)
          : !ready
            ? 'warning'
            : standalone
              ? 'neutral'
              : 'success';
  const detail =
    choice && !byTool
      ? choiceDetail(choice)
      : notLinked
        ? `${name} ${NOT_LINKED}`
        : otherProjectOpen
          ? `${name} has a different project open`
          : knownNotAnswering
            ? ((reportIsAbout && !byTool ? capabilities.capabilities.record?.message : undefined) ?? `${name} is not answering`)
            : !reachable
              ? name
              : standalone
                ? 'Recording happens in the app'
                : `${name} linked`;
  const unsaved = reportIsAbout && capabilities.reachable && !!project?.unsavedChanges;
  // With no project file linked here the detail would say "linked"; it says what is true.
  const noProject = issue === 'recording_elsewhere' && notFollowed === 'no_project';
  // The project's DAW short of connected says how far it got in the chip itself, not only in the tooltip.
  const dawShort =
    choice && !byTool
      ? !standalone && choice.state !== 'connected'
        ? choice.state === 'linked'
          ? NOT_RUNNING
          : choice.state.replace('_', ' ')
        : ''
      : standalone
        ? ''
        : knownNotAnswering && (byTool || !reportIsAbout)
          ? NOT_RUNNING
          : notLinked
            ? NOT_LINKED
            : otherProjectOpen
              ? OTHER_PROJECT
              : '';
  const stateWords = otherProject ? OTHER_PROJECT : dawShort || (issue ? problemOf(issue, dest, unchecked).words : '');
  const wordsMayGo = !otherProject && !dawShort && issue === 'recording_elsewhere';
  const state = stateWords ? `, ${stateWords}` : '';
  const problemText = otherProject
    ? ` · ${name} has a different project open`
    : !dawShort && issue
      ? ` · ${issue === 'recording_elsewhere' && notFollowed ? NOT_FOLLOWED(notFollowed, name) : problemOf(issue, dest, unchecked).sentence(name)}`
      : '';
  const tooltip = `${noProject ? `${name} not linked` : detail}${problemText}${unsaved ? ` · ${UNSAVED}` : ''}`;
  const aria = `Recording setup: ${name}${state}${unsaved ? `, ${UNSAVED}` : ''}`;
  // The app's own recorder has no DAW to link, so, as in the header, its chip goes straight to Recording settings.
  const destination = standalone ? 'recording-settings' : 'engine-panel';
  return (
    <EngineChipButton destination={destination} tooltip={tooltip} tone={tone} label={aria}>
      {/* A take runs somewhere else: the bar's REC pill says who records, so at the narrowest the chip is the name alone and leaves the bar's room to the
          chapter's name, which is cut only after that (#4897; the picker's sizing is what keeps the one row). The words stay in the hint and the accessible name. */}
      {wordsMayGo ? (
        // One flex item of the chip, so its gap does not fall between the name and the words.
        <span>
          {name}
          <span className="max-[1180px]:hidden">{` · ${stateWords}`}</span>
        </span>
      ) : stateWords ? (
        `${name} · ${stateWords}`
      ) : (
        name
      )}
    </EngineChipButton>
  );
}

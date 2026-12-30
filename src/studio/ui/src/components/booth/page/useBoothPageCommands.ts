import { gestureKeys } from '../../../input/hints';
import type { CommandId } from '../../../input/commands.catalog';
import type { Keymap } from '../../../input/keymap';
import { usePageCommands, type PageItem } from '../../../input/pageCommands';

import { PICKUPS_NOT_READ } from '../side/SideSection';
import type { NotRead } from './useBoothStoryBible';
import { BACK_TO_TOP, GO_TO_END, NOTHING_TO_READ } from '../toastSentences';
import { NOT_WHILE_RECORDING as WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';

export interface BoothCommands {
  /** The picker's rows: the chapters, and the opening and closing credits when there are any. */
  chapters: ReadonlyArray<{ id: string; name: string }>;
  /** The picker's row in view. */
  current: string;
  /** Choosing a row of `chapters`; the page refuses it itself during a take. */
  choose: (id: string) => void;
  recording: boolean;
  /** Why a change that waits for the take to end is off while one runs; absent, "Stop the take first" (a take REAPER started says to stop it there). */
  whileRecording?: string;
  /** The chapter has text the reading can move through. */
  hasText: boolean;
  toggleTake: () => Promise<void>;
  punchAndRoll: () => void;
  movePhrase: (direction: 1 | -1) => void;
  /** To the chapter's first word, chosen as the start (#5039). */
  backToTop: () => void;
  /** To where the recording ends, with no start chosen (#5041). */
  goToEnd: () => void;
  /** Why the recording has no end to go to. */
  endOff: string | null;
  exit: () => void;
  /** A pickup session the address opened: its lines, why there are none when they were not read, and the step between them. */
  pickups: { active: boolean; lines: number; notRead?: NotRead; step: (direction: 1 | -1) => void };
  keymap: Keymap;
  /** The rows for the search showing (next, previous, clear); none when no search shows. */
  search?: () => PageItem[];
  /** Cold read (#2251 item 13): on or off, and why it cannot start now. Absent, no entry. */
  coldRead?: { on: boolean; toggle: () => void; disabledReason?: string };
}

/**
 * What the Booth offers the jump menu under "On this page": its chapters (choosing one stays in the Booth, so the global "Go to <chapter>" rows,
 * which open the Script, give way), the transport, and a pickup session's steps. Read each time the menu opens, so the take and the DAW's answer
 * are the ones it opens on; an action that cannot run now stays listed, off, with the sentence the Booth's own controls give.
 */
export function useBoothPageCommands(page: BoothCommands): void {
  usePageCommands({ id: 'booth', label: 'Booth', supersedes: ['Chapters'] }, () => {
    const {
      chapters,
      current,
      choose,
      recording,
      whileRecording = WHILE_RECORDING,
      hasText,
      toggleTake,
      punchAndRoll,
      movePhrase,
      backToTop,
      goToEnd,
      endOff,
      exit,
      pickups,
      keymap,
      search,
      coldRead,
    } = page;
    const keyOf = (id: CommandId): string | undefined => {
      const first = keymap[id]?.[0];
      return first ? gestureKeys(first).join('+') : undefined;
    };
    const noText = hasText ? undefined : NOTHING_TO_READ;
    const items: PageItem[] = [...(search?.() ?? [])];
    items.push(
      ...chapters.map((chapter): PageItem => ({
        id: `chapter.${chapter.id}`,
        label: chapter.name,
        group: 'Chapters',
        hint: chapter.id === current ? 'Open now' : undefined,
        icon: 'goToChapter',
        disabledReason: recording ? whileRecording : undefined,
        run: () => choose(chapter.id),
      })),
    );
    items.push(
      {
        id: 'transport.record',
        label: recording ? 'Stop recording' : 'Record',
        group: 'Transport',
        hint: keyOf('reading.toggle'),
        icon: recording ? 'stop' : 'record',
        // Never off: a press that cannot start a take opens the dialog that fixes it (BoothNextPage's onRecordBlocked).
        run: () => void toggleTake(),
      },
      // Before a take Record is the press that starts one (#3858), so rolling again is offered only while a take runs.
      ...(recording
        ? [
            {
              id: 'transport.roll',
              label: 'Roll again',
              group: 'Transport',
              hint: keyOf('booth.roll'),
              icon: 'retry' as const,
              run: punchAndRoll,
            },
          ]
        : []),
      {
        id: 'transport.next',
        label: 'Next phrase',
        group: 'Transport',
        hint: keyOf('booth.phrase.next'),
        icon: 'next',
        disabledReason: noText,
        run: () => movePhrase(1),
      },
      {
        id: 'transport.prev',
        label: 'Back one phrase',
        group: 'Transport',
        hint: keyOf('booth.phrase.prev'),
        icon: 'previous',
        disabledReason: noText,
        run: () => movePhrase(-1),
      },
      {
        id: 'transport.top',
        label: BACK_TO_TOP,
        group: 'Transport',
        hint: keyOf('booth.top'),
        icon: 'backToTop',
        disabledReason: recording ? whileRecording : noText,
        run: backToTop,
      },
      {
        id: 'transport.end',
        label: GO_TO_END,
        group: 'Transport',
        hint: keyOf('booth.end'),
        icon: 'recordingEnd',
        disabledReason: recording ? whileRecording : (noText ?? endOff ?? undefined),
        run: goToEnd,
      },
    );
    if (coldRead) {
      items.push({
        id: 'booth.cold-read',
        label: coldRead.on ? 'Stop cold read' : 'Start cold read',
        group: 'Transport',
        icon: coldRead.on ? 'stop' : 'microphone',
        disabledReason: coldRead.disabledReason ?? noText,
        run: coldRead.toggle,
      });
    }
    if (pickups.active) {
      const empty = pickups.lines === 0 ? 'This pickup session has no lines.' : undefined;
      const none = recording ? whileRecording : pickups.notRead ? PICKUPS_NOT_READ[pickups.notRead] : empty;
      items.push(
        {
          id: 'pickups.next',
          label: 'Next pickup',
          group: 'Pickups',
          hint: keyOf('booth.pickup.next'),
          icon: 'next',
          disabledReason: none,
          run: () => pickups.step(1),
        },
        {
          id: 'pickups.prev',
          label: 'Previous pickup',
          group: 'Pickups',
          hint: keyOf('booth.pickup.prev'),
          icon: 'previous',
          disabledReason: none,
          run: () => pickups.step(-1),
        },
      );
    }
    items.push({ id: 'booth.exit', label: 'Leave the Booth', group: 'Booth', hint: keyOf('booth.exit'), icon: 'close', run: exit });
    return items;
  });
}

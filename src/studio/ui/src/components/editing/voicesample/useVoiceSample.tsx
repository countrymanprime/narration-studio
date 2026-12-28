import { useCallback, useEffect, useRef } from 'react';
import { isolatedIfRtl } from '../../../visibleText';
import type { TrackItem } from '../../../api/contracts/tracks';
import type { VoiceSamples } from '../../../api/contracts/voiceSamples';
import type { WorkspaceAlignmentResult } from '../../../api/contracts/workspace';
import { apiErrorMessage } from '../../../api/errorMessage';
import { overlay } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import { registerSelectionAction } from '../bar/selectionActions';
import { SelectionActionButton } from '../bar/SelectionActionButton';
import { registerWordMenuSection } from '../menu/wordMenuRegistry';
import { heardWindow, summarize } from '../model';
import { useEditingPage } from '../script/EditingPageState';
import type { ExitGuard } from '../../../studio/drafts/exitGuard';
import { VoiceSampleDialog, type Audition } from './VoiceSampleDialog';
import { characterChoices, speakerOfWord } from './voiceSampleCharacters';
import { voiceSampleRange } from './voiceSampleRange';
import { returnToScript } from '../script/returnToScript';

export interface VoiceSampleOptions {
  chapterId: string;
  /** The chapter's title and subtitle, for the cast the dialog lists (the Booth reads them as its first lines). */
  heading?: { title: string; subtitle?: string };
  /** The chapter's stored alignment: the word times, the items and the recording check they came from. */
  workspace: WorkspaceAlignmentResult;
  /** The chapter's track items, for the audio file the narrator can hear before saving. */
  items: readonly TrackItem[];
  mediaUrl: (sourceFile: string) => string;
  /** Stops the page's own playback: the dialog plays a range of its own. */
  stopPlayback: () => void;
  /** The page's playback: the dialog's Play plays the words through it, so the same providers choose who plays (playback/providers.ts). Absent, the
   * dialog plays the range's file itself. */
  playback?: { playFrom: (from: number, to?: number) => void; stop: () => void } | null;
}

export interface VoiceSample {
  /** Opens the Voice sample dialog for these words (the selection when none are given), or says why it cannot. */
  open: (keys?: readonly string[]) => void;
}

const NO_SELECTION = 'Select the words first.';
const DEFAULT_LIMIT = 20;
/** How long the Saved message, and its Undo, stays: ten seconds (the PRD's flow and the approved mock). */
const UNDO_MS = 10_000;

/**
 * Mark a voice sample from the selected words (docs/prds/character-voice-samples.prd.md, phase 3): registers the selection action and the word
 * menu's "Mark as voice sample…", and answers the V key. Every way in opens the same dialog; the page sends the item, take, range and word keys
 * from the stored alignment and never a path, and the host checks the range against the saved project, the cuts and the limits when the
 * narrator saves. Saved, it says so with Undo, which removes the sample again.
 */
export function useVoiceSample({ chapterId, heading, workspace, items, mediaUrl, stopPlayback, playback }: VoiceSampleOptions): VoiceSample {
  const { doc, selected } = useEditingPage();
  const storyBible = usePort('storyBible');
  const samples = usePort('voiceSamples');
  const system = usePort('system');
  const journal = useJournalOrOwn();

  // Read from the latest render inside open(), so a page playback that changes does not rebuild the registered actions.
  const live = useRef(playback);
  live.current = playback;

  const open = useCallback(
    (keys?: readonly string[]) => {
      const picked = keys ?? selected;
      if (picked.length === 0) return overlay.toast(NO_SELECTION);
      stopPlayback();
      void (async () => {
        // What the dialog lists is read as it opens, so a character added a moment ago is there. A read that fails is said in the dialog.
        const unread: string[] = [];
        const read = <T,>(call: Promise<T>, fallback: T, what: string): Promise<T> =>
          call.catch(() => {
            unread.push(what);
            return fallback;
          });
        const [entities, types, cues, list, fields] = await Promise.all([
          read(storyBible.guideEntities(), [], "the Story Bible's characters"),
          read(storyBible.guideTypes(), [], "the Story Bible's types"),
          read(storyBible.guideDialogueCues(), [], "the Story Bible's speakers"),
          read<VoiceSamples | undefined>(samples.voiceSamplesList(), undefined, 'how many samples each character has'),
          read<Awaited<ReturnType<typeof system.settingsForScope>> | undefined>(system.settingsForScope('project'), undefined, 'where samples are kept'),
        ]);
        const kept = fields?.VoiceSamples?.find((f) => f.key === 'storage')?.effectiveValue;
        const storage = kept === 'daw' || kept === 'both' ? kept : 'project';
        const result = voiceSampleRange(workspace, picked);
        const choices = characterChoices(entities, cues, chapterId, types, workspace.paragraphs, heading);
        const counts: Record<string, number> = {};
        for (const sample of list?.samples ?? []) counts[sample.characterId] = (counts[sample.characterId] ?? 0) + 1;
        const speaker = result.ok ? speakerOfWord(cues, workspace.paragraphs, chapterId, result.range.startKey, entities, types) : undefined;
        const file = result.ok ? items.find((item) => item.guid === result.range.itemGuid)?.sourceFile : undefined;
        const words = summarize(doc, [...picked], [], (t) => t);
        const page = live.current;
        const heard = words.audible.length ? heardWindow(doc, words.audible[0].key, words.audible[words.audible.length - 1].key, words.start, words.end) : null;
        const through = page && heard ? { play: () => page.playFrom(...heard), stop: page.stop } : undefined;
        const audition: Audition | undefined =
          result.ok && file
            ? { sourceFile: file, start: result.range.sourceStart, end: result.range.sourceEnd, mediaUrl, ...(through ? { through } : {}) }
            : undefined;
        const exit: ExitGuard = { current: null };
        overlay.open({
          kind: 'dialog',
          title: 'Voice sample',
          beforeClose: () => exit.current?.() ?? true,
          dismissOnOutsidePress: false,
          returnFocus: returnToScript,
          render: ({ close }) => (
            <VoiceSampleDialog
              words={result.ok ? result.range.words : summarize(doc, [...picked], [], (t) => t).words}
              refusal={result.ok ? undefined : result.message}
              notice={unread.length ? `Couldn't read ${unread.join(' or ')}, so the list may be incomplete.` : undefined}
              seconds={result.ok ? result.range.sourceEnd - result.range.sourceStart : undefined}
              audition={audition}
              choices={choices}
              counts={counts}
              limit={list?.limits.perCharacter ?? DEFAULT_LIMIT}
              storage={storage}
              initialCharacterId={speaker ?? choices[0].id}
              onCancel={close}
              exitGuard={exit}
              onSave={async (values) => {
                if (!result.ok) return { ok: false, message: result.message };
                const { range } = result;
                const name = choices.find((c) => c.id === values.characterId)?.name ?? 'this character';
                const refuse = (code: string, reason: string) => ({ ok: false as const, refusal: { code, reason } });
                // The save is one journal entry, so Ctrl+Z and History remove the sample as the toast's Undo does.
                const done = await journal.act<string>({
                  label: `Saved a voice sample for ${isolatedIfRtl(name)}`,
                  touches: [`voiceSamples/${values.characterId}`],
                  run: async () => {
                    let answer;
                    try {
                      answer = await samples.voiceSampleMark({
                        chapterId: range.chapterId,
                        itemGuid: range.itemGuid,
                        takeGuid: range.takeGuid,
                        sourceStart: range.sourceStart,
                        sourceEnd: range.sourceEnd,
                        startKey: range.startKey,
                        endKey: range.endKey,
                        characterId: values.characterId,
                        label: values.label,
                        note: values.note,
                        makePrimary: values.makePrimary,
                        alignmentRecordId: range.alignmentRecordId,
                      });
                    } catch (error) {
                      return refuse('host_refused', apiErrorMessage(error));
                    }
                    if (answer.status === 'refused') return refuse('refused', answer.message);
                    const id = answer.sample.id;
                    // The host answers the sample that exists when the same frames are marked twice; Undo must not remove an earlier save.
                    // When the storage changed in between, the host added what the sample lacked to it: say so, with no Undo (nothing takes
                    // an addition back, and removing the sample would lose the earlier save).
                    const before = list?.samples.find((s) => s.id === id);
                    if (before) {
                      // "Kept" only when the sample reads whole: a clip or a region that is gone is not kept, whatever the row says.
                      const { clipState, daw } = answer.sample;
                      const whole = clipState === 'ok' && (daw === undefined || daw.state === 'ok' || daw.state === 'label_moved');
                      const extended = whole && (before.storage ?? 'project') !== (answer.sample.storage ?? 'project');
                      return refuse(
                        'duplicate',
                        extended
                          ? `That stretch’s voice sample for ${isolatedIfRtl(name)} is now kept in the project folder and the DAW.`
                          : `That stretch is already a voice sample for ${isolatedIfRtl(name)}.`,
                      );
                    }
                    return { ok: true as const, value: id };
                  },
                  undo: async (id) => {
                    try {
                      await samples.voiceSampleRemove(id);
                      return { ok: true as const, value: id };
                    } catch (error) {
                      return refuse('host_refused', apiErrorMessage(error));
                    }
                  },
                });
                if (!done.ok) {
                  if (done.refusal.code !== 'duplicate') return { ok: false, message: done.refusal.reason };
                  close();
                  overlay.toast(done.refusal.reason);
                  return { ok: true };
                }
                close();
                const entry = done.value.id;
                overlay.toastUndo(
                  `Saved voice sample for ${isolatedIfRtl(name)}.`,
                  async () => {
                    const undone = await journal.undo(entry);
                    return undone.ok ? { ok: true as const } : undone;
                  },
                  { durationMs: UNDO_MS, entry },
                );
                return { ok: true };
              }}
            />
          ),
        });
      })();
    },
    [selected, doc, workspace, items, mediaUrl, stopPlayback, chapterId, heading, storyBible, samples, system, journal],
  );

  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const removers = [
      registerSelectionAction({
        id: 'voice-sample',
        order: 20,
        where: 'both',
        render: ({ keys, allCut }) =>
          allCut ? null : (
            <SelectionActionButton
              icon="voiceSample"
              label="Voice sample"
              hint="Mark a voice sample"
              command="editing.voice-sample"
              onClick={() => latest.current(keys)}
            />
          ),
      }),
      registerWordMenuSection({
        // In the Mark band, with Mark as and Add note, not among the takes.
        order: 280,
        items: ({ keys, summary }) =>
          summary.items.length > 0 && summary.items.every((i) => i.cut)
            ? []
            : [{ key: 'voice-sample', label: 'Mark as voice sample…', onSelect: () => latest.current(keys) }],
      }),
    ];
    return () => removers.forEach((off) => off());
  }, []);

  return { open };
}

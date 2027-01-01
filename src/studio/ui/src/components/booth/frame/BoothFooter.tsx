import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Measured } from '../../../api/schemas/base';
import type { Keymap } from '../../../input/keymap';
import { footerHints } from '../../../input/hints';
import { useToastClearance } from '../../../hooks/useToastClearance';
import { TOAST_ERROR_MAX_CHARS, useErrorToast } from '../../../hooks/useErrorToast';
import { shortened } from '../../../visibleText';
import { IconButton } from '../../primitives/IconButton';
import { TooltipTarget } from '../../primitives/Tooltip';
import { SplitButton } from '../../primitives/SplitButton';
import { KeyHints } from '../../primitives/KeyHints';
import { useDawMeterLease } from '../../../daw/useDawSession';
import { LevelsInline, LevelsMenu, type LevelsMenuProps } from './LevelsMenu';
import { timerText } from './progressLine';
import { useLevels } from './useLevels';
import { GIVES_WAY_IN_A_SHORT_WINDOW } from './shortWindow';

/**
 * "Room −58.6 dB" (a real minus sign, one decimal), or "Room not measured yet": the mock's room tone label. A read that failed says
 * so ("Room tone unavailable"), so a broken host never passes for a room nothing has measured.
 */
function roomToneLabel(tone: Measured<number>, failed: boolean): string {
  if (tone.ok) return `Room ${tone.value.toFixed(1).replace('-', '−')} dB`;
  return failed ? 'Room tone unavailable' : 'Room not measured yet';
}

/** How often the footer reads the room tone again: a capture (a take, the Levels menu) keeps it about every five seconds. */
export const ROOM_TONE_READ_MS = 5_000;

/**
 * The room tone the host keeps for the microphone, from the measurements port (`roomTone(mic)`), as the footer shows it; "not
 * measured yet" until one is kept, or when there is none. Any capture of the microphone measures it, so it is read again every
 * ROOM_TONE_READ_MS and when the window regains focus, and the last answer stays on screen while the next one comes.
 */
export function useRoomTone(port: { roomTone(mic: string): Promise<Measured<number>> }, mic: string): { label: string; ok: boolean; hint?: string } {
  const [tone, setTone] = useState<{ mic: string; answer: Measured<number>; failed: boolean } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const look = () => setAgain((n) => n + 1);
    window.addEventListener('focus', look);
    const timer = window.setInterval(look, ROOM_TONE_READ_MS);
    return () => {
      window.removeEventListener('focus', look);
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    let live = true;
    // A port that fails has no reading to show: its reason stands in for one, and the label says the read failed.
    port.roomTone(mic).then(
      (answer) => live && setTone({ mic, answer, failed: false }),
      (reason: unknown) => live && setTone({ mic, answer: { ok: false, reason: reason instanceof Error ? reason.message : String(reason) }, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [port, mic, again]);
  const current = tone?.mic === mic ? tone : null;
  const answer: Measured<number> = current?.answer ?? { ok: false, reason: 'Not read yet.' };
  // Why there is no value and what measures one (the port's reason), as the chip's tooltip.
  const hint = !answer.ok && current ? answer.reason : undefined;
  return { label: roomToneLabel(answer, current?.failed ?? false), ok: answer.ok, ...(hint ? { hint } : {}) };
}

/** Cold read (#2251 item 13): `on` while one runs; `mode` is whether the main button reads cold (chosen in the side menu), `setMode` changes it. */
export type ColdReadToggle = { on: boolean; mode: boolean; setMode: (cold: boolean) => void; starting?: boolean; lockedReason?: string };

type Mic = Pick<LevelsMenuProps, 'engine' | 'dawName' | 'reachable' | 'offReason' | 'device' | 'onDevice' | 'listen' | 'micNote' | 'levels' | 'recorderMeter'>;

/**
 * The Booth's footer (the mock's `bfoot`): one split button (the Record control from SN-O23 as a slot, the Cold read switch and the Levels menu), the take timer and the voice control, why Record
 * is unavailable, the open meter with the room tone, and the shared key hints under them. The hints come from the catalogue
 * (`footerHints('booth', keymap)`), so Esc Exit is a reminder here and not a button on the top bar.
 */
export function BoothFooter({
  record,
  seconds,
  recording,
  why,
  quietWhy = false,
  onCheckAgain,
  checking = false,
  place,
  listenWhy,
  listenFailed = false,
  mic,
  roomTone,
  roomToneOk = false,
  roomToneHint,
  keymap,
  pickupSession = false,
  coldRead,
  voice,
  voiceFolders = false,
  narratorOff = false,
  takeInDaw = false,
  dawName,
}: {
  record: ReactNode;
  seconds: number;
  recording: boolean;
  why?: string;
  /**
   * A setup notice above says why already: the sentence stays for Record's description (`aria-describedby`) but is not drawn, so the
   * screen does not say it three times (alignment audit XBO-5).
   */
  quietWhy?: boolean;
  /** A fresh read of what stops Record, from beside the sentence (it says "Press Check again"). */
  onCheckAgain?: () => void;
  /** That read is out. */
  checking?: boolean;
  /** Where the next press of Record puts the take, when it will not simply go on (#5061). A refusal's reason stands there instead. */
  place?: string;
  /** Why the text cannot follow the voice (no microphone, the session's error); the take itself is not affected. */
  listenWhy?: string;
  /** `listenWhy` is news (the listening failed), not a standing condition: it is said as a toast too. */
  listenFailed?: boolean;
  mic: Mic;
  roomTone: string;
  roomToneOk?: boolean;
  /** Why there is no room tone and what measures one, shown as the chip's tooltip. */
  roomToneHint?: string;
  keymap: Keymap;
  pickupSession?: boolean;
  /** The main button's mode, in the Levels menu on the split button's side; absent, the footer has no Cold read. */
  coldRead?: ColdReadToggle;
  /** The voice control, after Record and the timer (a chapter linked to a folder of voices draws one; otherwise it draws nothing). */
  voice?: ReactNode;
  /** The chapter records on a folder of voices: the footer hints show the voice keys. */
  voiceFolders?: boolean;
  /** The folder's Narrator track is marked as not a voice: the Narrator hint is struck through. */
  narratorOff?: boolean;
  /** The running take was started in the DAW: Space and R cannot stop or roll it from here, so their hints are struck through. */
  takeInDaw?: boolean;
  /** What records, as `recorderName` words it: the struck hints' reasons name it. */
  dawName?: string;
}) {
  const [open, setOpen] = useState(false);
  // One reading for the menu and the inline meter, running for as long as the Booth shows: the meter beside the room tone follows the
  // microphone without the Levels menu being opened, and the DAW's own meters are read for as long as the footer is mounted too.
  useDawMeterLease();
  const { level, error } = useLevels(mic.device, { active: recording, enabled: true });
  const hints = footerHints(
    'booth',
    keymap,
    undefined,
    undefined,
    new Set([
      ...(pickupSession ? ['pickupSession' as const] : []),
      ...(voiceFolders ? ['voiceFolders' as const] : []),
      recording ? ('take' as const) : ('noTake' as const),
      ...(takeInDaw ? ['takeInDaw' as const] : []),
      ...(narratorOff ? ['narratorOff' as const] : []),
      // A cold read needs no voice, so the voice keys only explain then and their hints are struck through.
      ...(coldRead?.mode && !recording ? ['coldRead' as const] : []),
    ]),
    dawName,
  );
  // The footer is a bottom bar the shell keeps clear of messages (they stand in a strip under the page); the registration is for what is fixed over its edge.
  const bar = useRef<HTMLDivElement>(null);
  useToastClearance(bar);
  // Why the text cannot follow the voice is never drawn in the footer, where it moved the text above it: it is the Record options button's dot and
  // tooltip, and a toast when it is a failure. Record's own reason is drawn unless a setup notice says it (`quietWhy`), and only from 1024 px, where it
  // shares the controls' row: it never adds a line (#4045). Narrower, the page's toast says it.
  useErrorToast(listenFailed ? listenWhy : null);
  const shownWhy = why && !quietWhy ? why : undefined;
  return (
    <div ref={bar} className="flex flex-col">
      {/*
        One row from 768 px: Record, the timer and the voice control, what Record will do or why it cannot, and the meter at the right edge. The words
        take the room left; from 960 px they keep room for "New take, after the last audio", so a long voice name is cut first (#4379). Narrower than
        768 px the controls wrap and the meter drops under them.
      */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border)] bg-[var(--surface)] px-[var(--page-gutter)] py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 md:flex-1 md:basis-0 md:flex-nowrap">
          {/* Record and the timer come first: nothing left of Record changes width, so it never moves (#4379). The voice follows them. */}
          <SplitButton label="Recording">
            {record}
            <LevelsMenu
              {...mic}
              keymap={keymap}
              recording={recording}
              mainButton={
                coldRead
                  ? {
                      cold: coldRead.mode,
                      onChange: coldRead.setMode,
                      locked: recording || coldRead.on || Boolean(coldRead.starting),
                      reason: coldRead.lockedReason,
                    }
                  : undefined
              }
              warn={listenWhy}
              level={level}
              error={error}
              open={open}
              onOpenChange={setOpen}
            />
          </SplitButton>
          <span id="btimer" className="flex-none font-mono text-lg text-[var(--text)]">
            {timerText(seconds)}
          </span>
          <div className="flex min-w-0 empty:hidden">{voice}</div>
          {why && !shownWhy ? (
            <span id="brec-why" className="sr-only">
              {why}
            </span>
          ) : null}
          {listenWhy ? (
            <span id="blisten-why" role={listenFailed ? undefined : 'status'} className="sr-only">
              {listenWhy}
            </span>
          ) : null}
          {/* What Record will do, in the room the reason takes; part of Record's description, so it is not announced on every move of the start.
              One line, cut where the room ends. */}
          {place && !why ? (
            <TooltipTarget text={place} className="min-w-0 flex-1 basis-0 md:min-w-[5rem] min-[60rem]:min-w-[13.5rem]">
              <span id="brec-place" data-record-place="" className="block truncate text-sm text-[var(--text)]">
                {place}
              </span>
            </TooltipTarget>
          ) : null}
          {shownWhy ? (
            <div data-record-why="" className="flex min-w-0 flex-1 basis-0 items-center gap-2 text-sm max-lg:sr-only lg:min-w-[13.5rem]">
              <TooltipTarget text={shortened(shownWhy, TOAST_ERROR_MAX_CHARS)} className="min-w-0">
                <span id="brec-why" className="line-clamp-2 leading-4 text-[var(--text-muted)]">
                  {shownWhy}
                </span>
              </TooltipTarget>
              {onCheckAgain ? (
                <span className="flex-none max-lg:hidden">
                  <IconButton action="retry" label="Check again" size="sm" pending={checking} onClick={onCheckAgain} />
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="ml-auto flex-none">
          <LevelsInline level={level} roomTone={roomTone} roomToneOk={roomToneOk} roomToneHint={roomToneHint} />
        </div>
      </div>
      {/* In a short window (see shortWindow.ts) the hints are cut off at the bottom anyway, and the rows they take are what the side panel needs to be readable:
          like the shell's footer below 860 px wide, they are not drawn, though a screen reader still has them (the side panel at 320x300 was 32 px tall). */}
      <div className={GIVES_WAY_IN_A_SHORT_WINDOW}>
        <KeyHints id="bkeys" hints={hints} />
      </div>
    </div>
  );
}

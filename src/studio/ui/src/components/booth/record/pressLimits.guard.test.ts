import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEAVE_STOP_WAIT_MS } from '../leave/useBoothLeaveGuard';
import { DISK_FLOOR_BYTES_PER_S, MODEL_CATALOG_BYTES, PRESS_LIMITS_MS, PRESS_LIMIT_BASIS, recordStartLimit, type PressStage } from './pressLimits';

// #3321: a Record press never waits on a host call without a limit. Every host call the press awaits before or during the start is listed here
// with the stage that bounds it; the test finds each call in its source and requires it to sit inside `limited('<stage>', ...)`. A new await in
// the press goes in this list (and into `PRESS_LIMITS_MS`), or it hangs Record for good when the host never answers (#3221).
// A call written `void ...` is one nothing waits for (the DAW's own Record started a listening session), so it is not a wait.
// The other awaits of the press are named in OTHER_AWAITS, each with its reason.
const BOOTH = join(__dirname, '..');
const PRESS: ReadonlyArray<{ file: string; call: string; stage: PressStage }> = [
  { file: 'page/useBoothPage.ts', call: 'session.ensureModel(', stage: 'modelCheck' },
  { file: 'page/useBoothPage.ts', call: 'session.start(', stage: 'listening' },
  { file: 'page/useBoothPage.ts', call: 'voiceTracks.boothVoiceSet(', stage: 'voiceChoice' },
  { file: 'page/useBoothPage.ts', call: 'appStop(() => daw.recordStop()).catch(', stage: 'recordStop' },
  { file: 'page/useBoothPage.ts', call: 'daw.undoLast(TAKE_KIND, stopped', stage: 'undoLast' },
  { file: 'page/useBoothPage.ts', call: 'daw.roll(', stage: 'roll' },
  { file: 'page/useBoothPage.ts', call: 'appStop(() => daw.recordStop())', stage: 'recordStop' },
  { file: 'record/useRecordControl.ts', call: 'system.bootstrap()', stage: 'projectCheck' },
  { file: 'record/useRecordControl.ts', call: 'awaitingDaw.current.add(', stage: 'dawAnswer' },
  { file: 'record/useRecordControl.ts', call: 'daw.recordStart(', stage: 'recordStart' },
  { file: 'record/useRecordControl.ts', call: 'daw.recordStop()', stage: 'recordStop' },
];

// A start marked `/* adopted take */` is the page's own listening for a take it picked up from the DAW (no press awaits it; `followAdoptedTake` tracks it).
/** The functions of the press that are scanned for awaits, from the text that opens one to the text that follows it. */
const SCANNED: ReadonlyArray<readonly [file: string, from: string, to: string]> = [
  ['page/useBoothPage.ts', 'const beginOnce', '\n  // The press under way'],
  ['record/useRecordControl.ts', 'const toggle = useCallback', '\n  const settle'],
  ['roll/useRoll.ts', 'const startTake = useCallback', 'startTakeRef.current = startTake'],
];

/** Awaits in the scanned functions that are not a limited host call, by what the awaited expression starts with. */
const OTHER_AWAITS: ReadonlyArray<{ head: string; why: string }> = [
  { head: 'limited(', why: 'a limited wait: PRESS lists the call and its stage' },
  { head: '(', why: 'the listening and the Record control together (Promise.all / hearing.then): the listening is limited, control.toggle is below' },
  { head: 'clearToStart(', why: "waits only for what the DAW is recording, limited there ('dawAnswer')" },
  { head: 'control.toggle(', why: "the Record control's own waits are the limited ones in useRecordControl.ts" },
  { head: 'actionsRef.current.beginTake(', why: "the Booth's beginOnce, whose waits are limited" },
  { head: 'actionsRef.current.chooseVoice(', why: "the Booth's chooseVoice, whose host call is limited ('voiceChoice')" },
  { head: 'text', why: "the chapter's text read (settleText): nothing is asked of the DAW yet, and a second press, a chapter change or leaving ends the wait" },
  { head: 'settleAbandonedStart(', why: "a stopped press's start, limited there ('listening'), then stopAndWait, which gives up by itself" },
  { head: 'ended', why: "a cold read's stopAndWait, which gives up by itself" },
  { head: 'waiting', why: "the Booth's settleVoice, a voice choice still out, limited there ('voiceChoice')" },
  { head: 'lookUp(', why: 'the punch-target lookup, limited by LOOKUP_MS in useRoll.ts' },
  { head: 'latest.current.session.stopAndWait(', why: "a session stop in flight: the hook's own wait ends at STOP_WAIT_MS even if the host never says" },
  { head: 'ask(', why: "the narrator's own answer to a question, not a host wait" },
  { head: 'playTakeTone(', why: 'a fixed timer (TAKE_TONE_MS), not a host call' },
  { head: 'stopUnseenTake(', why: "the stop of a take nobody can see; its recordStop is limited there ('recordStop')" },
  { head: 'stoppedRef.current', why: "the Booth's own bookkeeping callback after a stop, local work" },
  { head: 'dropUnheardTake(', why: "the Booth's stop of a take whose listening failed; its recordStop and undoLast are limited ('recordStop', 'undoLast')" },
];

describe('a model check the press gave up on never opens its question', () => {
  // Record and the cold read both give up on the check at its limit; a call that is not handed `over` would open the install question afterwards and
  // close it again (#3320). So every ensureModel call in the Booth page passes the third argument.
  it('every session.ensureModel( call in useBoothPage.ts is given the over token (directly, or inside `abandoned`)', () => {
    const text = readFileSync(join(BOOTH, 'page/useBoothPage.ts'), 'utf8');
    const calls = [...text.matchAll(/session\.ensureModel\(([^)]*)\)/g)];
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const call of calls) expect(call[1], call[0]).toMatch(/\b(over|abandoned)\b/);
  });
});

describe('every host call a Record press awaits has a limit', () => {
  for (const { file, call, stage } of PRESS) {
    it(`${call} in ${file} is limited by '${stage}'`, () => {
      const lines = readFileSync(join(BOOTH, file), 'utf8').split('\n');
      const at = lines.flatMap((line, index) =>
        line.includes(call) && !line.trimStart().startsWith('//') && !line.includes('void ') && !line.includes('/* adopted take */') ? [index] : [],
      );
      expect(at.length, `${call} is not in ${file} any more: update this list`).toBeGreaterThan(0);
      for (const index of at) {
        // The `limited(` that opens the statement is on the call's own line or a few lines above it (prettier wraps the call onto its own lines).
        const around = lines.slice(Math.max(0, index - 4), index + 1).join('\n');
        expect(around, `${file}:${index + 1} awaits ${call} with no limit`).toMatch(
          stage === 'recordStart' ? /limited\(\s*recordStartLimit\(/ : new RegExp(`limited\\(\\s*'${stage}'`),
        );
      }
    });
  }

  it('has a positive limit for each stage, and each stage guards a call', () => {
    for (const [stage, ms] of Object.entries(PRESS_LIMITS_MS)) {
      expect(ms, stage).toBeGreaterThan(0);
      expect(
        PRESS.some((entry) => entry.stage === stage) || (stage === 'recordStartInApp' && PRESS.some((entry) => entry.stage === 'recordStart')),
        `${stage} guards nothing`,
      ).toBe(true);
    }
  });

  it('every other await in the press is named, with why it is not an unbounded host wait', () => {
    const unknown: string[] = [];
    for (const [file, from, to] of SCANNED) {
      const text = readFileSync(join(BOOTH, file), 'utf8');
      const start = text.indexOf(from);
      expect(start, `${from} is not in ${file} any more: update SCANNED`).toBeGreaterThan(-1);
      const body = text.slice(start, text.indexOf(to, start));
      for (const match of body.matchAll(/await ([^;\n]+)/g)) {
        const expression = match[1]!;
        if (!OTHER_AWAITS.some((entry) => expression.startsWith(entry.head))) unknown.push(`${file}: await ${expression}`);
      }
    }
    expect(unknown, 'an await in the press with no limit: wrap it in limited() and list it in PRESS, or name it in OTHER_AWAITS with its reason').toEqual([]);
  });
});

// The limits against the host's own limits, read from the Go source so a host constant that grows past its UI limit fails here.
const GO = join(__dirname, '../../../../../desktop');
const seconds = (file: string, name: string): number => {
  const match = readFileSync(join(GO, file), 'utf8').match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)\\s*\\*\\s*time\\.Second`));
  expect(match, `${name} is not in ${file} as N * time.Second: update this test`).not.toBeNull();
  return Number(match![1]) * 1000;
};

describe('each limit is above the host call it waits for', () => {
  const MARGIN_MS = 2_000;
  it('the DAW start of a DAW engine: readAloudVoiceStartTimeout, then the stop behind a start the DAW never confirmed', () => {
    expect(readFileSync(join(GO, 'bindings_readaloud_record.go'), 'utf8')).toContain(
      'const readAloudVoiceStartTimeout = tracksLiveTimeout + 3*(bridge.DefaultAnswerTimeout+bridge.LateAnswerWait)',
    );
    const command = seconds('internal/bridge/navigation.go', 'DefaultAnswerTimeout') + seconds('internal/bridge/actions.go', 'LateAnswerWait');
    const host = seconds('tracks_live.go', 'tracksLiveTimeout') + 3 * command + seconds('bindings_readaloud_record.go', 'readAloudRecordStartTimeout');
    expect(PRESS_LIMITS_MS.recordStart).toBeGreaterThanOrEqual(host + MARGIN_MS);
  });
  it("the app's own recorder start: recorderDevicesTimeout, and the wait for the last take to be saved", () => {
    expect(readFileSync(join(GO, 'internal/recording/service.go'), 'utf8')).toContain('config.SaveWait = config.Grace + 2*time.Second');
    const saveWait = seconds('internal/recording/service.go', 'Grace') + 2_000;
    expect(PRESS_LIMITS_MS.recordStartInApp).toBeGreaterThanOrEqual(seconds('bindings_recording.go', 'recorderDevicesTimeout') + saveWait + MARGIN_MS);
  });
  it("the listening start: the previous session's grace (8 s) and wait (2 s), then listeningWait", () => {
    const host = seconds('internal/teleprompter/service.go', 'defaultGrace') + 2_000 + seconds('bindings.go', 'listeningWait');
    expect(PRESS_LIMITS_MS.listening).toBeGreaterThanOrEqual(host + MARGIN_MS);
  });
  // #3752: a write the DAW has read is waited for LateAnswerWait past the usual wait, and a binding with one read before it bounds both.
  const answerWait = () => seconds('internal/bridge/navigation.go', 'DefaultAnswerTimeout');
  const lateWait = () => seconds('internal/bridge/actions.go', 'LateAnswerWait');
  const is = (file: string, name: string, value: string) =>
    expect(readFileSync(join(GO, file), 'utf8'), `${name} is not ${value} in ${file} any more: update this test`).toContain(`${name} = ${value}\n`);
  const writeCommand = () => {
    is('bindings_readaloud_record.go', 'writeCommandTimeout', '2*bridge.DefaultAnswerTimeout + bridge.LateAnswerWait');
    return 2 * answerWait() + lateWait();
  };
  it('a stop: the usual wait, then the late wait for a stop the DAW has read', () => {
    expect(PRESS_LIMITS_MS.recordStop).toBeGreaterThanOrEqual(answerWait() + lateWait() + MARGIN_MS);
  });
  it('a roll: rollTimeout', () => {
    expect(PRESS_LIMITS_MS.roll).toBeGreaterThanOrEqual(seconds('bindings_daw_roll.go', 'rollTimeout') + MARGIN_MS);
  });
  it('an undo: undoLastTimeout, which is writeCommandTimeout', () => {
    is('bindings_daw_undo_last.go', 'undoLastTimeout', 'writeCommandTimeout');
    expect(PRESS_LIMITS_MS.undoLast).toBeGreaterThanOrEqual(writeCommand() + MARGIN_MS);
  });
  it('the Booth voice choice: laneCommandTimeout (the answer wait, the late wait and two live track list reads)', () => {
    expect(PRESS_LIMITS_MS.voiceChoice).toBeGreaterThanOrEqual(
      seconds('bindings_readaloud_record.go', 'readAloudRecordStartTimeout') +
        seconds('internal/bridge/actions.go', 'LateAnswerWait') +
        2 * seconds('tracks_live.go', 'tracksLiveTimeout') +
        MARGIN_MS,
    );
  });
  it('the model check is the read of every catalog model at the disk floor (#3432)', () => {
    const bench = readFileSync(join(GO, 'internal/assets/state_bench_test.go'), 'utf8');
    const sizes = bench.match(/whisperSizes = \[\]int64\{([^}]*)\}/)?.[1];
    expect(sizes, 'whisperSizes is not in state_bench_test.go any more: update this test').toBeDefined();
    const total = sizes!.split(',').reduce((sum, size) => sum + Number(size.replace(/_/g, '').trim()), 0);
    expect(MODEL_CATALOG_BYTES).toBe(total);
    expect(PRESS_LIMITS_MS.modelCheck).toBeGreaterThanOrEqual((MODEL_CATALOG_BYTES / DISK_FLOOR_BYTES_PER_S) * 1000);
  });
  it('every limit states its basis', () => {
    for (const stage of Object.keys(PRESS_LIMITS_MS)) expect(PRESS_LIMIT_BASIS[stage as PressStage]?.length, stage).toBeGreaterThan(20);
    expect(Object.keys(PRESS_LIMIT_BASIS).sort()).toEqual(Object.keys(PRESS_LIMITS_MS).sort());
  });
  // #3697: a wait that wraps a limited call must outlast it, or it gives up on an answer the limit would have delivered, and a stop that lands after it leaves a refusal over a saved take.
  it('the leave guard waits for a stop longer than the stop limit it wraps', () => {
    expect(LEAVE_STOP_WAIT_MS).toBeGreaterThan(PRESS_LIMITS_MS.recordStop);
  });
  it('the Booth picks recordStartInApp for the app recorder and recordStart for a DAW engine', () => {
    expect(recordStartLimit(true)).toBe('recordStartInApp');
    expect(recordStartLimit(false)).toBe('recordStart');
  });
});

// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Class guard for #4076 (owner rule on #4043, "no excuse for it to not be able to play the audio if it has [the track and timestamp]"): no play path
// waits on a readiness check between a click and the play call. A path that plays asks the DAW at once, whatever the DAW's capabilities have answered
// (`playReadiness`: unknown means ask), and the app plays when the DAW refuses, saying why (a Retry only when nothing could play). So every caller of `playThrough` is listed
// here, uses `playReadiness` and never `dawReadiness` (which waits on an unanswered DAW), `CHECKING` or `wait: true`, and does not `await` a read of the
// DAW's capabilities before it plays. Each page's own test plays with the capabilities unanswered (`takeAudition.test.tsx`, `useScriptPlayback`'s,
// `HearIt.test.tsx`, `playOriginal.providers.test.tsx`). A new caller of `playThrough` fails this test until it is added to the list.
const SRC = join(__dirname, '..');
const CALLERS = [
  'components/editing/bar/useScriptPlayback.ts',
  'components/editing/takes/useTakeAudition.ts',
  'components/pickups/list/usePlayOriginal.ts',
  'components/proof/inspector/HearIt.tsx',
];

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) yield path;
  }
}
const rel = (path: string) => relative(SRC, path).split(sep).join('/');
const all = [...sources(SRC)].map((path) => ({ file: rel(path), text: readFileSync(path, 'utf8') }));

/** Callers that give `playThrough` no `deadlineMs`, and why (#4111): a DAW that never answers a play must not hold a click back with no sound and no word. */
const NO_DEADLINE: Record<string, string> = {
  'components/editing/bar/useScriptPlayback.ts':
    "the script's own limits stand in for it (a play answered up to 9 s late still counts; a stalled DAW is said at 10 s with Retry: UNWATCHED_MS in useDawTransportSync); a flat 3 s would hand a slow but working DAW's play to the app",
};

describe('no-play-path-waits-on-a-readiness-check', () => {
  it('lists every caller of playThrough', () => {
    const found = all.filter((s) => s.file !== 'playback/providers.ts' && /\bplayThrough\(/.test(s.text)).map((s) => s.file);
    expect(found.sort()).toEqual([...CALLERS].sort());
  });

  it.each(CALLERS)('%s asks the DAW at once: playReadiness, no dawReadiness, no wait, no awaited capabilities read', (file) => {
    const text = all.find((s) => s.file === file)!.text;
    expect(text).toMatch(/\bplayReadiness\(/);
    expect(text).not.toMatch(/\bdawReadiness\b/);
    expect(text).not.toMatch(/\bCHECKING\b/);
    expect(text).not.toMatch(/wait:\s*true/);
    expect(text).not.toMatch(/await\s+\w+\.capabilities\(\)/);
  });

  it('dawReadiness is used by nothing but playReadiness', () => {
    const users = all.filter((s) => s.file !== 'playback/providers.ts' && /\bdawReadiness\b/.test(s.text)).map((s) => s.file);
    expect(users).toEqual([]);
  });

  it.each(CALLERS)(
    '%s is never silent for long when the DAW does not answer: it passes deadlineMs, or is listed with the reason it keeps its own limit',
    (file) => {
      const text = all.find((s) => s.file === file)!.text;
      if (file in NO_DEADLINE) expect(text).not.toMatch(/\bdeadlineMs\b/);
      else expect(text).toMatch(/\bdeadlineMs:\s*PLAY_DEADLINE_MS\b/);
    },
  );

  // #4124 and #4139: for every pair of play paths on the Editing page, starting one stops the other. Each registers how to stop it (`onPlayStart`) and
  // says when it is about to play (`startingPlay`), in `playback/onePlay.ts`. Primitives that start a play ignore a held key's repeat (`keyRepeat.ts`).
  it.each([
    ['components/editing/bar/useScriptPlayback.ts', /onPlayStart\(halt\)/, /startingPlay\(halt\)/],
    ['components/editing/takes/useTakeAudition.ts', /onPlayStart\(stopFromOutside\)/, /startingPlay\(stopFromOutside\)/],
    ['components/voicesamples/samplePlayerStore.ts', /onPlayStart\(stopSample\)/, /startingPlay\(stopSample\)/],
    ['components/editing/effects/compareRun.ts', /onPlayStart\(stopCompare\)/, null],
    ['components/editing/effects/EffectSettings.tsx', null, /startingPlay\(\)/],
    ['components/editing/voicesample/VoiceSampleDialog.tsx', null, /startingPlay\(\)/],
    ['components/engine/useRangePlayer.ts', /onPlayStart\(stop\)/, null],
  ])('%s is wired into one-thing-plays (it stops when another starts, and says when it starts)', (file, stops, starts) => {
    const text = all.find((s) => s.file === file)!.text;
    if (stops) expect(text).toMatch(stops);
    if (starts) expect(text).toMatch(starts);
  });
  it("the editing page hands the script and a take each other's stop", () => {
    const text = all.find((s) => s.file === 'components/editing/page/EditingBody.tsx')!.text;
    expect(text).toMatch(/stopChapter:\s*playback\.stop/);
    expect(text).toMatch(/stopTake:\s*\(\)\s*=>\s*auditionRef\.current\?\.stop\(\)/);
    expect(text).toMatch(/auditionRef\.current\s*=\s*audition/);
  });
  it.each(['components/primitives/Button.tsx', 'components/primitives/IconButton.tsx'])('%s ignores a repeated Enter or Space keydown', (file) => {
    expect(all.find((s) => s.file === file)!.text).toMatch(/\bignoreKeyRepeat\(event\)/);
  });
  // A native `button` with an `onClick` whose element draws a play, stop or pause icon, or says Play, Stop, Hear, Preview, Compare or A then B,
  // passes `ignoreKeyRepeat` as its `onKeyDown`: a held Enter would otherwise press it again with every repeat (`Button` and `IconButton` do it themselves). The walk reads every
  // component's JSX by label and icon, so a play control with an unusual label, or a label held in a variable, is not seen (named in the PR). A dialog's own
  // buttons keep `holdEnter`'s rule (none of them says Play).
  it('every native button that plays passes ignoreKeyRepeat', () => {
    const PLAYS = /name="(play|stop|pause)"|\bfa(Play|Stop|Pause)\b|\b(Play|Hear|Preview|Compare|A then B)\b|Stop (voice|hearing|take|preview)|'Stop'|'Play'/;
    const missing: string[] = [];
    for (const { file, text } of all) {
      if (!file.endsWith('.tsx')) continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node): void => {
        const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
        if (opening && opening.tagName.getText() === 'button') {
          const attr = (name: string) => opening.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === name);
          if (attr('onClick') && PLAYS.test(node.getText()) && !attr('onKeyDown')?.getText().includes('ignoreKeyRepeat')) {
            missing.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(missing).toEqual([]);
  });

  // `repeats` lets a held key press an `IconButton` again with every repeat (stepping, zooming, scrolling): a control that plays, stops or pauses never takes it.
  it('no IconButton that plays carries repeats', () => {
    const PLAYS = /action="(play|stop|pause)"|\b(Play|Hear|Preview|Compare|A then B)\b/;
    const found: string[] = [];
    for (const { file, text } of all) {
      if (!file.endsWith('.tsx')) continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node): void => {
        const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
        if (
          opening &&
          opening.tagName.getText() === 'IconButton' &&
          opening.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === 'repeats')
        ) {
          if (PLAYS.test(opening.getText())) found.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(found).toEqual([]);
  });

  // #4117: a DAW that refuses a play because it records is final: the app stays quiet too, whatever the project-state read says. Each caller sets `final` from the
  // refusal's code (`final = result.code === 'recording'`; Hear it reads its findings reason; the script's hook keeps the code and the playback hook reads it).
  it.each([
    ['components/editing/bar/useScriptPlayback.ts', /final = remoteRef\.current\?\.refusedForRecording\(\) === true/],
    ['components/editing/follow/useDawTransportSync.ts', /recordingRefusal\.current = !result\.ok && result\.code === 'recording'/],
    ['components/editing/takes/useTakeAudition.ts', /final = result\.code === 'recording'/],
    ['components/pickups/list/usePlayOriginal.ts', /final = result\.code === 'recording'/],
    ['components/proof/inspector/HearIt.tsx', /answer\.reason === 'recording'\) return \{ played: false, why: [^}]*final: true/],
  ])('%s sets final from the recording refusal', (file, sets) => {
    expect(all.find((s) => s.file === file)!.text).toMatch(sets);
  });

  // #4127: a path that falls back to the app after its DAW ask failed must not leave what the DAW was playing for that page running beside it. The shared
  // owner stops the older settled play when a newer press is refused (`dawPlayOwner.test.ts`), so every path must hand it that stop when it settles.
  it.each(CALLERS)('%s settles its play with the stop that ends it (so a refused newer play stops it before the app plays)', (file) => {
    const text =
      file === 'components/editing/bar/useScriptPlayback.ts'
        ? all.find((s) => s.file === 'components/editing/follow/useDawTransportSync.ts')!.text
        : all.find((s) => s.file === file)!.text;
    const settles = [...text.matchAll(/PlayOwner\.settle\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g)];
    expect(settles.length).toBeGreaterThan(0);
    for (const m of settles) expect(m[1]).toMatch(/,\s*\S/);
  });

  // One tone for a stop that failed (#4117): every surface says it through `stopFailedToast`, an error toast (the narrator must stop the DAW by hand).
  it.each([
    'components/proof/inspector/HearIt.tsx',
    'components/editing/takes/useTakeAudition.ts',
    'components/editing/follow/useDawTransportSync.ts',
    'components/pickups/list/usePlayOriginal.ts',
  ])('%s says a failed stop with stopFailedToast', (file) => {
    expect(all.find((s) => s.file === file)!.text).toMatch(/stopAndSay\([^;]*\bstopFailedToast\b/s);
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// #3633: a stopped take must never restart by a double click on Stop (the second click lands on the Record button that takes Stop's place). The one guard
// is in `useRecordControl`'s toggle (STOP_GUARD_MS). This test keeps it the only way a take is started from a press: any other file that starts a take
// through the DAW port skips the guard, so it is listed here with its reason or it fails the build.
const SRC = join(__dirname, '..', '..', '..');

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const isProduction = (file: string) =>
  /\.(ts|tsx)$/.test(file) &&
  !/\.(test|stories|guard\.test)\.(ts|tsx)$/.test(file) &&
  !/(^|\/)(fixtures|mock|api)\//.test(relative(SRC, file)) &&
  !/Mock/.test(file);

/** Files that call `recordStart(` on the DAW port (or the host binding), with why each is not a press. */
const STARTS: Record<string, string> = {
  'components/booth/record/useRecordControl.ts': "the Record control's toggle: STOP_GUARD_MS ignores a press right after a stop",
  'ports/daw.ts': 'the port that forwards the call; it holds no press',
};

describe('every take started from a press goes through the stop guard (#3633)', () => {
  it('only the Record control and the port call recordStart', () => {
    const callers = walk(SRC)
      .filter(isProduction)
      .filter((file) => /\b(daw|client|port)\.recordStart\(|\brecordStart\(chapter|readAloudRecordStart\(/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .sort();
    const unlisted = callers.filter((file) => !(file in STARTS));
    expect(unlisted, `a new file starts a take: route it through useRecordControl's toggle or list it in STARTS with a reason: ${unlisted.join(', ')}`).toEqual(
      [],
    );
  });

  it("the toggle ignores a start pressed inside STOP_GUARD_MS of a stop, and records the stop's time only when the stop was accepted", () => {
    const source = readFileSync(join(SRC, 'components/booth/record/useRecordControl.ts'), 'utf8');
    expect(source).toMatch(/!recordingRef\.current && !how\?\.automatic && Date\.now\(\) - lastStopAt < STOP_GUARD_MS/);
    expect(source).toMatch(/stopAccepted\.current = true;\s*lastStopAt = Date\.now\(\);/);
  });
});

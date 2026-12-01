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

const isProduction = (file: string) => /\.(ts|tsx)$/.test(file) && !/\.(test|stories)\.(ts|tsx)$/.test(file) && !/\.guard\.test\.ts$/.test(file);

/** Files that call `recordStart(` on the DAW port (or the host binding), with why each is not a press. */
const STARTS: Record<string, string> = {
  'components/booth/record/useRecordControl.ts': "the Record control's toggle: STOP_GUARD_MS ignores a press right after a stop",
  'ports/daw.ts': 'the port that forwards the call; it holds no press',
  'api/boothVoiceMock.ts': 'the mock host: it stands in for the host and holds no press',
  'api/builtinBoothMock.ts': 'the mock host: it stands in for the host and holds no press',
};

describe('every take started from a press goes through the stop guard (#3633)', () => {
  it('only the Record control and the port call recordStart', () => {
    const callers = walk(SRC)
      .filter(isProduction)
      .filter((file) => /\.(recordStart|readAloudRecordStart|readAloudRecordStartAt)\(/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .sort();
    const unlisted = callers.filter((file) => !(file in STARTS));
    expect(unlisted, `a new file starts a take: route it through useRecordControl's toggle or list it in STARTS with a reason: ${unlisted.join(', ')}`).toEqual(
      [],
    );
  });

  it("the press asks the guard first, the toggle asks it again, and a stop's time is taken when a stop was accepted", () => {
    const control = readFileSync(join(SRC, 'components/booth/record/useRecordControl.ts'), 'utf8');
    expect(control).toContain('return !recordingRef.current && within(lastStopAt, STOP_GUARD_MS);');
    expect(control).toContain('if (!how?.automatic && echoesStop()) return false;');
    expect(control).toMatch(/stopAccepted\.current = true;\s*lastStopAt = now\(\);/);
    // The main button's Cold read mode asks it too: the second click of a double click on Stop lands on it.
    expect(readFileSync(join(SRC, 'components/booth/page/useBoothPage.ts'), 'utf8')).toMatch(
      /if \(control\.echoesStop\(\)\) return;\s*await toggleColdRead\(\);/,
    );
    // The press (useBoothPage's beginOnce) refuses the echo before any wait: the model check and the listening session's stop can outlast the window.
    const page = readFileSync(join(SRC, 'components/booth/page/useBoothPage.ts'), 'utf8');
    const begin = page.slice(page.indexOf('const beginOnce'));
    expect(begin.indexOf('control.echoesStop()')).toBeGreaterThan(-1);
    expect(begin.indexOf('control.echoesStop()')).toBeLessThan(begin.indexOf("limited('modelCheck'"));
  });
});

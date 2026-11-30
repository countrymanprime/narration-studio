// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import type { ProjectAttachState } from './api/contracts/system';
import { StudioProvider } from './studio/StudioProvider';
import { forgetProofMemory } from './components/proof/proofMemory';
import { holdSharedChapter, loadSharedChapter, saveSharedChapter, sharedChapterWrites } from './sharedChapter';

afterEach(() => {
  holdSharedChapter(false);
  window.localStorage.clear();
  forgetProofMemory();
});

describe('the project’s last chapter is written only for a project the app has confirmed (#4099)', () => {
  it('writes nothing while a project is attached and not yet confirmed, and counts no write', () => {
    saveSharedChapter('/a', 'c9');
    expect(loadSharedChapter('/a')).toBe('c9');
    const before = sharedChapterWrites();
    holdSharedChapter(true);
    saveSharedChapter('/a', 'c1'); // a page still on the old folder, drawn with the new project's shorter book
    expect(loadSharedChapter('/a')).toBe('c9');
    expect(sharedChapterWrites()).toBe(before);
    holdSharedChapter(false);
    saveSharedChapter('/a', 'c2');
    expect(loadSharedChapter('/a')).toBe('c2');
    expect(sharedChapterWrites()).toBe(before + 1);
  });

  it('is held by the host attaching a project, in the one provider every page sits under', () => {
    let attach: (state: ProjectAttachState) => void = () => undefined;
    const api = createMockApi({
      subscribeProjectAttach: (cb) => {
        attach = cb;
        return () => undefined;
      },
    });
    render(
      <ApiProvider api={api}>
        <StudioProvider>
          <p>page</p>
        </StudioProvider>
      </ApiProvider>,
    );
    saveSharedChapter('/a', 'c9');
    attach({ attached: true });
    saveSharedChapter('/a', 'c1');
    expect(loadSharedChapter('/a')).toBe('c9');
  });

  it('is the only writer of the key: no page writes the last chapter any other way, so none can skip the hold', () => {
    const root = __dirname;
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(root);
    const writers = files.filter((path) =>
      /PROJECT_KEY\w*\s*=\s*'proof\.lastChapter'|(?:Read|Write)ProjectStorage\(\s*'proof\.lastChapter'|projectStorageKey\(\s*'proof\.lastChapter'/i.test(
        readFileSync(path, 'utf8'),
      ),
    );
    expect(writers.map((path) => path.slice(root.length + 1))).toEqual(['sharedChapter.ts']);
  });
});

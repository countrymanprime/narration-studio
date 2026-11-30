// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import type { ProjectAttachState } from './api/contracts/system';
import { StudioProvider } from './studio/StudioProvider';
import { forgetProofMemory } from './components/proof/proofMemory';
import { bindProjectGate, forgetSharedChapter, loadSharedChapter, saveSharedChapter, sharedChapterWrites, type ProjectGate } from './sharedChapter';

afterEach(() => {
  window.localStorage.clear();
  forgetProofMemory();
  forgetSharedChapter();
  vi.restoreAllMocks();
});

/** A store as the module sees it: which project it holds, whether it is waiting to hear one, and who listens. */
function gateOf(project: string | undefined, awaiting: boolean) {
  const listeners = new Set<() => void>();
  const state = { project, awaiting };
  const gate: ProjectGate = {
    awaitingProject: () => state.awaiting,
    project: () => state.project,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { gate, state, confirm: (next: string) => ((state.project = next), (state.awaiting = false), listeners.forEach((listener) => listener())) };
}

describe('a write of the project’s last chapter', () => {
  it('of the value already kept does nothing: no write, and the count of changes does not move', () => {
    saveSharedChapter('/a', 'c5');
    const before = sharedChapterWrites('/a');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    saveSharedChapter('/a', 'c5');
    expect(setItem).not.toHaveBeenCalled();
    expect(sharedChapterWrites('/a')).toBe(before);
    saveSharedChapter('/a', 'c6');
    expect(sharedChapterWrites('/a')).toBe(before + 1);
  });

  it('is counted per project: another project’s write does not change this one’s count', () => {
    saveSharedChapter('/a', 'c1');
    const a = sharedChapterWrites('/a');
    saveSharedChapter('/v', 'c1');
    saveSharedChapter('/v', 'c2');
    expect(sharedChapterWrites('/a')).toBe(a);
    expect(sharedChapterWrites('C:\\X')).toBe(0);
  });

  it('is held in memory when the storage refuses it, so this visit still reads it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    saveSharedChapter('/a', 'c7');
    expect(loadSharedChapter('/a')).toBe('c7');
    expect(loadSharedChapter('/b')).toBe('');
  });
});

describe('a write while the project is unconfirmed (#4099)', () => {
  it('waits, and is applied when the store confirms that same project: the latest one only', () => {
    const { gate, confirm } = gateOf('/a', true);
    const unbind = bindProjectGate(gate);
    saveSharedChapter('/a', 'c1');
    saveSharedChapter('/a', 'c4');
    expect(loadSharedChapter('/a')).toBe('');
    confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c4');
    unbind();
  });

  it('is dropped when the store confirms another project, and nothing is written for the old folder', () => {
    const { gate, confirm } = gateOf('/a', true);
    const unbind = bindProjectGate(gate);
    saveSharedChapter('/a', 'c1'); // a page still on A, drawn with the new project's chapters
    confirm('/v');
    expect(loadSharedChapter('/a')).toBe('');
    expect(loadSharedChapter('/v')).toBe('');
    unbind();
  });

  it('is applied when the first project is confirmed after an attach before any bootstrap answered', () => {
    const { gate, confirm } = gateOf(undefined, true);
    const unbind = bindProjectGate(gate);
    saveSharedChapter('/a', 'c3');
    confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c3');
    unbind();
  });

  it('stays pending, and writes nothing, while a failed bootstrap never confirms', () => {
    const { gate } = gateOf('/a', true);
    const unbind = bindProjectGate(gate);
    saveSharedChapter('/a', 'c3');
    expect(loadSharedChapter('/a')).toBe('');
    unbind();
  });

  it('writes for a project the store has confirmed to be another one nothing at all', () => {
    const { gate } = gateOf('/v', false);
    const unbind = bindProjectGate(gate);
    saveSharedChapter('/a', 'c1');
    saveSharedChapter('/v', 'c2');
    expect(loadSharedChapter('/a')).toBe('');
    expect(loadSharedChapter('/v')).toBe('c2');
    unbind();
  });

  it('is waiting once the host attaches a project, in the one provider every page sits under', () => {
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
    expect(loadSharedChapter('/a')).toBe('c9');
    attach({ attached: true });
    saveSharedChapter('/a', 'c1');
    expect(loadSharedChapter('/a')).toBe('c9');
  });
});

describe('the key has one writer', () => {
  it('no other file names the key, so no page can write the last chapter past the gate', () => {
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
    const named = files.filter((path) => /['"`]proof\.lastChapter['"`]/.test(readFileSync(path, 'utf8')));
    expect(named.map((path) => path.slice(root.length + 1))).toEqual(['sharedChapter.ts']);
  });
});

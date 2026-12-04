// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import type { ProjectAttachState } from './api/contracts/system';
import { StudioProvider } from './studio/StudioProvider';
import { chooseAll, chosenAll, forgetProofMemory } from './components/proof/proofMemory';
import { bindProjectGate, forgetSharedChapter, loadSharedChapter, observeSharedChapterWrites, saveSharedChapter, sharedChapterWrites } from './sharedChapter';
import { createSlots } from './studio/slots';
import { createStudioStore } from './studio/store/createStudioStore';
import { chaptersOf } from './api/chaptersOf';
import type { ManuscriptChapter } from './types';

/** What storage holds, apart from a pick still waiting for the project. */
const stored = (project: string): string | null => window.localStorage.getItem(`narration.proof.lastChapter.${project}`);

afterEach(() => {
  window.localStorage.clear();
  forgetProofMemory();
  forgetSharedChapter();
  vi.restoreAllMocks();
});

const chapter = (id: string) => ({ id, title: id, number: 1, index: 1, wordCount: 10, status: 'not_started' }) as unknown as ManuscriptChapter;

/** The REAL store, bound as the provider binds it, over a host whose book per project is `books`. */
function realStore(books: Record<string, string[]>) {
  let current = Object.keys(books)[0]!;
  const store = createStudioStore({
    registry: createSlots({ manuscriptChapters: async () => chaptersOf((books[current] ?? []).map(chapter), current) }, { bookmarksList: async () => [] }),
    subscribe: () => () => undefined,
  });
  const unbind = bindProjectGate({
    awaitingProject: () => store.awaitingProject(),
    project: () => store.project(),
    chapterIds: () => store.getState().slots.chapters?.map((c) => c.id),
    subscribe: store.subscribe,
  });
  return {
    store,
    unbind,
    /** The host attached a project and the app has not heard which. */
    attach: () => store.reset(),
    /** The host's folder changed and `system:attached` is not out yet: the next read is stamped with the new project. */
    hostMovesTo: (project: string) => {
      current = project;
    },
    /** The bootstrap answers: the store is told the project, and its book is read. */
    confirm: async (project: string) => {
      current = project;
      store.setProject(project);
      await store.ensure('chapters', { project });
    },
  };
}

describe('a write of the project’s last chapter', () => {
  it('of the value already kept writes nothing to storage, and still counts as a choice', () => {
    saveSharedChapter('/a', 'c5');
    const before = sharedChapterWrites('/a');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    saveSharedChapter('/a', 'c5');
    expect(setItem).not.toHaveBeenCalled();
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

  it('is held in memory when the storage refuses it, and wins over an older stored value', () => {
    window.localStorage.setItem('narration.proof.lastChapter./a', 'c9');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    saveSharedChapter('/a', 'c5');
    expect(loadSharedChapter('/a')).toBe('c5');
    saveSharedChapter('/a', 'c5');
    expect(loadSharedChapter('/a')).toBe('c5');
  });

  it('is held in memory when the storage refuses it, so this visit still reads it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    saveSharedChapter('/a', 'c7');
    expect(loadSharedChapter('/a')).toBe('c7');
    expect(stored('/b')).toBeNull();
  });
});

describe('a write while the project is unconfirmed, through the real store (#4099)', () => {
  it('is applied when the same project is confirmed, with no other event to wake it: the latest pick only', async () => {
    const rig = realStore({ '/a': ['c1', 'c2', 'c4'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c1');
    saveSharedChapter('/a', 'c4');
    expect(stored('/a')).toBeNull();
    await rig.confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c4');
    rig.unbind();
  });

  it('is dropped when the store confirms another project, and nothing is written for the old folder', async () => {
    const rig = realStore({ '/a': ['c1', 'c9'], '/v': ['c1', 'c2'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c9'); // a page still on A, drawn with V's shorter book
    await rig.confirm('/v');
    expect(stored('/a')).toBeNull();
    expect(stored('/v')).toBeNull();
    rig.unbind();
  });

  it('waits while a stamped answer from an unheard project is held, and lands once the 15 s give-up lets go, with nothing else to wake it', async () => {
    vi.useFakeTimers();
    try {
      const rig = realStore({ '/a': ['c1', 'c2'], '/b': ['c1'] });
      await rig.confirm('/a');
      rig.hostMovesTo('/b');
      await rig.store.load('chapters', { project: '/a' }).catch(() => undefined); // answered from /b: the store waits for the news
      expect(rig.store.awaitingProject()).toBe(true);
      saveSharedChapter('/a', 'c2');
      expect(stored('/a')).toBeNull();
      await vi.advanceTimersByTimeAsync(14_000);
      expect(stored('/a')).toBeNull();
      await vi.advanceTimersByTimeAsync(2_000); // the bootstrap never came
      expect(stored('/a')).toBe('c2');
      rig.unbind();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is applied for the first project after an attach before any bootstrap answered', async () => {
    const rig = realStore({ '/a': ['c1', 'c3'] });
    rig.attach();
    saveSharedChapter('/a', 'c3');
    expect(stored('/a')).toBeNull();
    await rig.confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c3');
    rig.unbind();
  });

  it('is applied only if the confirmed project’s book has the chapter, and waits for the book to be read', async () => {
    const rig = realStore({ '/a': ['c1', 'c2'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c9');
    rig.store.setProject('/a'); // confirmed, the book not read yet: the pick waits for it
    expect(stored('/a')).toBeNull();
    await rig.store.ensure('chapters', { project: '/a' });
    expect(stored('/a')).toBeNull(); // the book has no c9: dropped
    saveSharedChapter('/a', 'c2');
    expect(loadSharedChapter('/a')).toBe('c2');
    rig.unbind();
  });

  it('never lands over a later choice for the same project: the later pick takes its place', async () => {
    const rig = realStore({ '/a': ['c1', 'c3', 'c5'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c3'); // a pick in the gap
    saveSharedChapter('/a', 'c5'); // and a later one: only this lands
    await rig.confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c5');
    rig.unbind();
  });

  it('is read first by the next page, while it waits', async () => {
    const rig = realStore({ '/a': ['c1', 'c3', 'c5'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c3');
    expect(loadSharedChapter('/a')).toBe('c3');
    await rig.confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c3');
    rig.unbind();
  });

  it('a queued choice that is dropped does not count against All', async () => {
    const rig = realStore({ '/a': ['c1', 'c2'], '/v': ['c1'] });
    await rig.confirm('/a');
    chooseAll('/a', true);
    rig.attach();
    saveSharedChapter('/a', 'c2'); // made while the app waits for the project
    await rig.confirm('/v'); // another project: the pick is dropped
    expect(stored('/a')).toBeNull();
    expect(chosenAll('/a')).toBe(true);
    rig.unbind();
  });

  it('reading the count is pure: a pick dropped after a plain read leaves no trace, and only an observing read keeps what it saw', async () => {
    const rig = realStore({ '/a': ['c1', 'c2'], '/v': ['c1'], '/w': ['c1'] });
    await rig.confirm('/a');
    const base = sharedChapterWrites('/a');
    rig.attach();
    saveSharedChapter('/a', 'c2');
    expect(sharedChapterWrites('/a')).toBe(base + 1); // counted while it waits
    await rig.confirm('/v'); // dropped: nobody observed the count
    expect(sharedChapterWrites('/a')).toBe(base);
    // The same with a reader that observes: it keeps what it read.
    rig.attach();
    saveSharedChapter('/a', 'c2');
    expect(observeSharedChapterWrites('/a')).toBe(base + 1);
    await rig.confirm('/w');
    expect(sharedChapterWrites('/a')).toBe(base + 1);
    rig.unbind();
  });

  it('a queued pick that is dropped keeps what a reader counted while it waited, so All chapters chosen meanwhile still holds', async () => {
    const rig = realStore({ '/a': ['c1', 'c2'], '/v': ['c1'] });
    await rig.confirm('/a');
    rig.attach();
    saveSharedChapter('/a', 'c2');
    chooseAll('/a', true); // chosen while the pick waits: it counted the pick
    await rig.confirm('/v');
    expect(chosenAll('/a')).toBe(true);
    rig.unbind();
  });

  it('All chapters chosen while a pick waits keeps the pick and holds All', async () => {
    const rig = realStore({ '/a': ['c1', 'c3', 'c5'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c3');
    saveSharedChapter('/a', 'c5');
    chooseAll('/a', true); // All is a view, not a chapter: the narrator's last pick still lands
    await rig.confirm('/a');
    expect(loadSharedChapter('/a')).toBe('c5');
    expect(chosenAll('/a')).toBe(true);
    rig.unbind();
  });

  it('applies the same rule to a direct write: a chapter the confirmed book does not have is not made the last one', async () => {
    const rig = realStore({ '/a': ['c1', 'c2'] });
    await rig.confirm('/a');
    saveSharedChapter('/a', 'gone');
    expect(stored('/a')).toBeNull();
    saveSharedChapter('/a', 'c2');
    expect(loadSharedChapter('/a')).toBe('c2');
    rig.unbind();
  });

  it('stays pending, and writes nothing, while a bootstrap never answers', () => {
    const rig = realStore({ '/a': ['c1', 'c3'] });
    rig.store.setProject('/a');
    rig.attach();
    saveSharedChapter('/a', 'c3');
    expect(stored('/a')).toBeNull();
    rig.unbind();
  });

  it('is nothing at all for a project the store has confirmed to be another one', async () => {
    const rig = realStore({ '/v': ['c1', 'c2'] });
    await rig.confirm('/v');
    saveSharedChapter('/a', 'c1');
    saveSharedChapter('/v', 'c2');
    expect(stored('/a')).toBeNull();
    expect(loadSharedChapter('/v')).toBe('c2');
    rig.unbind();
  });

  it('a later binder is not undone by an earlier one unbinding', () => {
    const first = realStore({ '/a': ['c1'] });
    const second = realStore({ '/a': ['c1'] });
    first.unbind();
    second.attach();
    saveSharedChapter('/a', 'c1');
    expect(stored('/a')).toBeNull(); // the second store's gate is still the one in force
    second.unbind();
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
    expect(stored('/a')).toBe('c9'); // c1 waits; storage still holds c9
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
    // The key by its short name, its full storage name, or built by concatenation: anything that can reach it past the gate. Comments are not code.
    const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const named = files.filter((path) =>
      /proof\.lastChapter|narration\.proof\.|['"`]proof['"`]\s*\+|['"`]lastChapter['"`]/.test(code(readFileSync(path, 'utf8'))),
    );
    expect(named.map((path) => path.slice(root.length + 1))).toEqual(['sharedChapter.ts']);
  });
});

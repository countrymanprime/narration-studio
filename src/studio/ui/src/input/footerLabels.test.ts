import { describe, expect, it } from 'vitest';
import { EDITING_FOOTER_SPEC } from '../components/editing/keys/editingKeyHints';
import { SCRIPT_FOOTER_SPEC, scriptKeyHints, WORDS_FOOTER_SPEC } from '../components/script/page/layout/scriptKeyHints';
import { FOOTER_SPECS } from './hints';
import { defaultKeymap } from './keymap';

// One footer reads like another (#4363): every hint starts with a capital, and a command keeps its word from page to page.
const SPECS = { ...FOOTER_SPECS, editing: EDITING_FOOTER_SPEC, script: SCRIPT_FOOTER_SPEC, scriptWords: WORDS_FOOTER_SPEC };

/** Commands that mean something else where they are listed, each with why. */
const OTHER_WORD: Record<string, string> = {
  'editing.chapter.prev': 'Editing has one label for both chapter arrows, so it names both ways',
  'script.prep.prev': 'with words selected the same keys move the selection by a word, not the prep state',
};

const entries = Object.values(SPECS).flatMap((spec) => spec.map(({ id, label }) => ({ id, label })));

describe('key hint footers', () => {
  it('start every label with a capital', () => {
    const drawn = [false, true].flatMap((words) => scriptKeyHints(defaultKeymap(undefined, false), words));
    const labels = [...entries, ...drawn].map(({ label }) => label);
    expect(labels.filter((label) => !/^[A-Z]/.test(String(label)))).toEqual([]);
  });

  it('give one command one label, unless it is listed with a reason', () => {
    const words = new Map<string, Set<string>>();
    for (const { id, label } of entries) words.set(id, (words.get(id) ?? new Set()).add(label));
    const differing = [...words].filter(([, labels]) => labels.size > 1).map(([id]) => id);
    expect(differing).toEqual(Object.keys(OTHER_WORD));
  });
});

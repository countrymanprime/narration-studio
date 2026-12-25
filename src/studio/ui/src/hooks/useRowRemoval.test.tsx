// @vitest-environment jsdom
// #4466: one rule for a remove button on each row of a list. The class test presses the lists whose removal is drawn at once; the source guard
// below holds every other remove button in the app to the same hook.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GuideType } from '../api/contracts/storyBible';
import { TagInput } from '../components/primitives/TagInput';
import { TooltipProvider } from '../components/primitives/Tooltip';
import { StoryBibleTypesList } from '../components/settings/page/StoryBibleTypesPanel';
import { PropertiesSection } from '../components/storybible/PropertiesSection';
import type { DraftProperty } from '../components/storybible/propertyDraft';
import { forgetEchoClicks } from '../components/primitives/echoGuard';

afterEach(() => {
  cleanup();
  forgetEchoClicks();
  vi.restoreAllMocks();
});

const NAMES = ['Age', 'Home', 'Height', 'Voice'];

function Held({ children }: { children: (names: string[], remove: (name: string) => void) => ReactNode }) {
  const [names, setNames] = useState(NAMES);
  return <TooltipProvider>{children(names, (name) => setNames((now) => now.filter((other) => other !== name)))}</TooltipProvider>;
}

const LISTS: ReadonlyArray<{ list: string; draw: (names: string[], remove: (name: string) => void) => ReactNode; focusStays?: string }> = [
  {
    list: 'Story Bible properties',
    draw: (names, remove) => {
      const rows: DraftProperty[] = names.map((name) => ({ id: name, key: name, value: '' }) as unknown as DraftProperty);
      return (
        <PropertiesSection editing saved={[]} rows={rows} onChange={(next) => names.filter((name) => !next.some((row) => row.key === name)).forEach(remove)} />
      );
    },
  },
  {
    list: 'Entry types',
    draw: (names, remove) => (
      <StoryBibleTypesList
        types={names.map((name) => ({ name, colour: 'blue', speaks: false }) as unknown as GuideType)}
        counts={{}}
        onRename={async () => true}
        onColour={() => {}}
        onSpeaks={() => {}}
        onRemove={remove}
        onAdd={async () => true}
        onRefuse={() => {}}
      />
    ),
  },
  // A tag's removal puts focus back in the input, where the narrator types the next one.
  {
    list: 'Tags',
    focusStays: 'Add a tag',
    draw: (names, remove) => (
      <TagInput
        label="Tags"
        inputLabel="Add a tag"
        tags={names}
        suggestions={[]}
        onAdd={() => {}}
        onRemove={remove}
        onAcceptSuggestion={() => {}}
        emptyText="No tags"
      />
    ),
  },
];

const removeButtons = () => [...document.querySelectorAll<HTMLButtonElement>('[data-row-remove]')];

describe.each(LISTS)('removing a row of $list', ({ draw, focusStays }) => {
  const mount = () => {
    render(<Held>{draw}</Held>);
    return userEvent.setup();
  };

  it('a double click, or a triple, removes one row', async () => {
    const user = mount();
    await user.dblClick(removeButtons()[1]!);
    expect(removeButtons()).toHaveLength(3);
    await user.tripleClick(removeButtons()[1]!);
    expect(removeButtons()).toHaveLength(2);
  });

  it('two separate clicks straight after each other remove two rows', async () => {
    const user = mount();
    await user.click(removeButtons()[2]!);
    await user.click(removeButtons()[0]!);
    expect(removeButtons()).toHaveLength(2);
  });

  it('a key removes one row, a second press at once removes nothing, and focus is on the row that took its place', async () => {
    const user = mount();
    removeButtons()[1]!.focus();
    await user.keyboard('{Enter}');
    expect(removeButtons()).toHaveLength(3);
    if (focusStays) expect(document.activeElement).toBe(screen.getByLabelText(focusStays));
    else {
      expect(document.activeElement).toBe(removeButtons()[1]);
      await user.keyboard('{Enter}');
      expect(removeButtons()).toHaveLength(3);
      expect(within(document.body).queryAllByRole('alert')).toHaveLength(0);
    }
  });
});

describe('every remove button of a list uses the one rule', () => {
  /** A remove that is not a row of a list that closes up, and why. */
  const NOT_A_ROW: Record<string, string> = {
    'components/settings/DeliveryProfilesPanel.tsx': 'asks in a dialog before anything goes',
    'components/settings/controls/DefinitionsBody.tsx': 'the one local dictionary, not a list',
    'components/settings/models/AssetRow.tsx': 'asks before it removes a download, and the row stays',
    'components/settings/analysis/ToolRow.tsx': 'the row stays',
    'components/editing/range/replace/ReplaceDialog.tsx': 'the one narrator chosen in the box, whose button stays where it is',
    'components/pickups/list/PickupsTable.tsx': 'keeps its own guard: a second click (`detail` 2) is ignored, and one removal is answered at a time',
  };
  const root = join(__dirname, '..');
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      return path.endsWith('.tsx') && !/\.(test|stories)\./.test(name) ? [path] : [];
    });
  const REMOVE = /action="(remove|delete)"|label=\{`Remove |aria-label=\{`Remove |label="Remove( relationship)?"/;

  it('passes the press through useRowRemoval, or says why it is no list', () => {
    const without = sources(join(root, 'components'))
      .filter((path) => {
        const code = readFileSync(path, 'utf8');
        return REMOVE.test(code) && !code.includes('data-row-remove');
      })
      .map((path) => path.slice(root.length + 1).replaceAll('\\', '/'))
      .sort();
    expect(without).toEqual(Object.keys(NOT_A_ROW).sort());
  });
});

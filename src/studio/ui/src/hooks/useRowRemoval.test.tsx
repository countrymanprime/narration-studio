// @vitest-environment jsdom
// #4466: one rule for a remove button on each row of a list. The class test presses the lists whose removal is drawn at once; the source guard
// below holds every other remove button in the app to the same hook.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WordFx } from '../api/contracts/wordFx';
import type { GuideType } from '../api/contracts/storyBible';
import { TagInput } from '../components/primitives/TagInput';
import { TooltipProvider } from '../components/primitives/Tooltip';
import { StoryBibleTypesList } from '../components/settings/page/StoryBibleTypesPanel';
import type { ProductionMilestone as Milestone } from '../api/contracts/production';
import { MilestoneTable } from '../components/schedule/MilestoneTable';
import { OnWords } from '../components/editing/effects/OnWords';
import { PropertiesSection } from '../components/storybible/PropertiesSection';
import type { DraftProperty } from '../components/storybible/propertyDraft';
import { forgetEchoClicks } from '../components/primitives/echoGuard';
import { useRowRemoval } from './useRowRemoval';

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
  {
    list: 'Effects on words',
    draw: (names, remove) => (
      <OnWords
        effects={names.map((name) => ({ id: name, chainName: name, text: 'word', start: 0, end: 1, stale: false }) as unknown as WordFx)}
        cuts={[]}
        onSelect={() => {}}
        onRemove={(effect) => remove(effect.id)}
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

/** The `count`th click of one gesture, on whatever button stands at `index` now: what a double click does once the rows have moved up.
 * (`user.dblClick` sends its second click to the button that has gone, so it would pass with no guard at all.) */
const clickOfGesture = (index: number, count: number) => fireEvent.click(removeButtons()[index]!, { detail: count });

describe.each(LISTS)('removing a row of $list', ({ draw, focusStays }) => {
  const mount = () => {
    render(<Held>{draw}</Held>);
    return userEvent.setup();
  };

  it('a double click, or a triple, removes one row', async () => {
    mount();
    clickOfGesture(1, 1);
    clickOfGesture(1, 2);
    expect(removeButtons()).toHaveLength(3);
    clickOfGesture(1, 3);
    expect(removeButtons()).toHaveLength(3);
  });

  it('two separate clicks straight after each other remove two rows', async () => {
    const user = mount();
    await user.click(removeButtons()[2]!);
    await user.click(removeButtons()[0]!);
    expect(removeButtons()).toHaveLength(2);
  });

  it('a held Enter removes one row', async () => {
    const user = mount();
    removeButtons()[1]!.focus();
    await user.keyboard('{Enter>4/}');
    expect(removeButtons()).toHaveLength(NAMES.length - 1);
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

// Two milestones may share a name and a date: the pressed button must still be seen to go.
describe('removing a row of Milestones that are alike', () => {
  it('a double click removes one', async () => {
    function Alike() {
      const [rows, setRows] = useState([0, 1, 2].map(() => ({ name: 'Same', dueDate: '2027-03-03', measure: 'all' }) as unknown as Milestone));
      return (
        <TooltipProvider>
          <MilestoneTable
            milestones={rows}
            chapters={[]}
            today={new Date(2027, 0, 1)}
            wph={1}
            openPickups={0}
            due={null}
            onToggleDone={() => {}}
            onEdit={() => {}}
            onRemove={(index) => setRows((now) => now.filter((_, at) => at !== index))}
            onDueChange={() => {}}
          />
        </TooltipProvider>
      );
    }
    render(<Alike />);
    clickOfGesture(0, 1);
    clickOfGesture(0, 2);
    expect(removeButtons()).toHaveLength(2);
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
  const REMOVE = /action="(remove|delete|deleteNote|deleteMessage|confirmRemove)"|label=\{`Remove |aria-label=\{`Remove |label="Remove( relationship)?"/;
  // The press goes through the hook: `remove(event, …)`, `rows.remove(event, …)`, `removal(event, …)` or `onRemoval(event, …)`.
  const THROUGH = /[Rr]emov\w*(\.remove)?\(\s*event,/;
  /** Each button element of a file, from its opening tag to the next one. */
  const buttons = (code: string) => code.split(/(?=<(?:IconButton|Button|button)\b)/).slice(1);

  it('passes every such press through useRowRemoval, or says why it is no list', () => {
    const without = sources(join(root, 'components'))
      .filter((path) =>
        buttons(readFileSync(path, 'utf8')).some((button) => REMOVE.test(button) && !(button.includes('data-row-remove') && THROUGH.test(button))),
      )
      .map((path) => path.slice(root.length + 1).replaceAll('\\', '/'))
      .sort();
    expect(without).toEqual(Object.keys(NOT_A_ROW).sort());
  });
});

// #4961: a list may say where a mouse press ends, apart from where a key does.
describe('useRowRemoval, with its own place for a mouse press', () => {
  function Rows() {
    const [names, setNames] = useState(['One', 'Two', 'Three']);
    const removal = useRowRemoval<HTMLDivElement>(undefined, 'true', undefined, undefined, (next) => next?.closest('li') ?? null);
    return (
      <div ref={removal.ref}>
        <ul>
          {names.map((name) => (
            <li key={name} tabIndex={-1} aria-label={name}>
              <button type="button" data-row-remove="true" onClick={(event) => removal.remove(event, () => setNames((now) => now.filter((n) => n !== name)))}>
                Remove {name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  it('goes to the row that took the place, then the one above, then nowhere', async () => {
    const user = userEvent.setup();
    render(<Rows />);
    await user.click(screen.getByRole('button', { name: 'Remove Two' }));
    expect(document.activeElement).toBe(screen.getByRole('listitem', { name: 'Three' }));
    await user.click(screen.getByRole('button', { name: 'Remove Three' }));
    expect(document.activeElement).toBe(screen.getByRole('listitem', { name: 'One' }));
    await user.click(screen.getByRole('button', { name: 'Remove One' }));
    expect(document.activeElement).toBe(document.body);
  });

  it('goes to the next button after a key, as before', async () => {
    const user = userEvent.setup();
    render(<Rows />);
    screen.getByRole('button', { name: 'Remove One' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove Two' }));
  });
});

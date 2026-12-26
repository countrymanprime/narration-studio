import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { KeyHint } from './KeyHint';

const meta = {
  title: 'Primitives/KeyHint',
  component: KeyHint,
  args: { keys: ['Space'], action: 'Play' },
} satisfies Meta<typeof KeyHint>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const BoothSize: Story = { args: { size: 'md' } };

export const SymbolWithSpokenLabel: Story = { args: { keys: ['⌫'], action: 'Erase', spokenLabel: 'Backspace' } };

// The booth's bottom command bar (mock 03): one KeyHint per action, in a row.
export const CommandBarRow: Story = {
  render: () => (
    <div className="flex items-center gap-6">
      <KeyHint keys={['Space']} action="Play" size="md" />
      <KeyHint keys={['R']} action="Record" size="md" />
      <KeyHint keys={['⌫']} action="Erase" spokenLabel="Backspace" size="md" />
      <KeyHint keys={['F']} action="Full screen" size="md" />
      <KeyHint keys={['P']} action="Punch" size="md" />
    </div>
  ),
};

export const IsNamedByItsKeysAndShowsTheAction: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('img', { name: 'Space' })).toBeVisible();
    await expect(canvas.getByText('Play')).toBeVisible();
  },
};

export const SpokenLabelOverridesTheCapsName: Story = {
  args: { keys: ['⌫'], action: 'Erase', spokenLabel: 'Backspace' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('img', { name: 'Backspace' })).toBeVisible();
    await expect(canvas.getByText('Erase')).toBeVisible();
  },
};

// A glyph key is drawn by KeyCap, a text key by Kbd.
export const GlyphKeys: Story = {
  render: () => (
    <div className="flex items-center gap-6">
      <KeyHint keys={['Enter']} action="Keep" />
      <KeyHint keys={['Ctrl', '←']} action="Word" />
      <KeyHint keys={['Esc']} action="Close" size="md" />
    </div>
  ),
};

// Lines that line up: each hint's caps and words are two cells of the caller's grid, and several long bindings wrap inside their own cell.
export const Columns: Story = {
  render: () => (
    <div className="grid w-80 grid-cols-[fit-content(60%)_minmax(0,1fr)] items-center gap-x-[0.625rem] gap-y-1">
      <KeyHint column keys={['Enter']} also={[['F8'], ['Ctrl', 'Shift', 'F9'], ['Alt', 'Shift', 'F7']]} action="Save, and start or stop the take" />
      <KeyHint column keys={['Shift', 'Enter']} action="New line in Note" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [first, second] = [canvas.getByText('Save, and start or stop the take'), canvas.getByText('New line in Note')];
    await expect(second).toBeVisible();
    await expect(Math.abs(first.getBoundingClientRect().left - second.getBoundingClientRect().left)).toBeLessThan(1);
    const grid = canvasElement.querySelector('.grid')!;
    await expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
  },
};

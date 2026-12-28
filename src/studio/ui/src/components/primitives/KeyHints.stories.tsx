import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { KeyHints } from './KeyHints';

const meta = {
  title: 'Primitives/KeyHints',
  component: KeyHints,
  args: {
    hints: [
      { keys: ['↑', '↓'], label: 'Notes' },
      { keys: ['←', '→'], label: 'Chapters' },
      { keys: ['Ctrl', 'Z'], label: 'Undo' },
      { keys: ['Space'], label: 'Play' },
      { keys: ['Enter'], label: 'Keep the take' },
      { keys: ['Esc'], label: 'Close' },
      { keys: ['Right-click'], label: 'Menu' },
    ],
  },
} satisfies Meta<typeof KeyHints>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const FewHints: Story = { args: { hints: [{ keys: ['P', 'E', 'W', 'D'], label: 'Pickup, edit, waive, defer' }] } };

// A hint whose keys do nothing now (the Booth's voice keys in a cold read): listed, its words struck through, with the reason as its tooltip and for a screen reader.
export const OffHint: Story = {
  args: {
    hints: [
      { keys: ['Space'], label: 'Record / stop' },
      { keys: ['Num', '-', '+'], label: 'Voice', off: true, offReason: 'A cold read needs no voice' },
      { keys: ['Esc'], label: 'Exit' },
    ],
  },
};

export const IsANoteRegion: Story = {
  play: async ({ canvasElement }) => {
    const foot = within(canvasElement).getByRole('note', { name: 'Keyboard shortcuts' });
    await expect(within(foot).getByText('Notes')).toBeVisible();
  },
};

// While a control that takes some of the page's keys has the keyboard, what it does stands in their place (the waveform's window and range handles).
export const ControlHasTheKeyboard: Story = {
  args: { hints: [{ keys: ['←', '→'], label: 'Chapter', held: { window: { keys: ['←', '→'], label: 'Window' } } }] },
  render: (args) => (
    <>
      <div tabIndex={0} data-key-strip="window" role="group" aria-label="Window">
        Window
      </div>
      <KeyHints {...args} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('group', { name: 'Window' }).focus();
    await waitFor(() => expect(within(canvas.getByRole('note')).getByText('Window')).toBeVisible());
  },
};

import { faPen, faTrash, faXmark } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { IconButton } from './IconButton';
import { TooltipTarget } from './Tooltip';

const meta = {
  title: 'Primitives/IconButton',
  component: IconButton,
  args: { label: 'Edit this entry', onClick: fn(), children: <FontAwesomeIcon icon={faPen} /> },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

// From a catalogue action: the name, the hint and the icon come from `icons.catalog.ts`, so "markDone" reads the same
// on every page. A shortcut in the row shows in the hint.
export const FromAction: Story = {
  render: () => (
    <div className="flex gap-2">
      <IconButton action="markDone" />
      <IconButton action="undo" />
      <IconButton action="delete" variant="danger" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Mark done' })).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-keyshortcuts', 'Control+Z');
    await expect(canvas.getByRole('button', { name: 'Delete' }).querySelector('svg')).toHaveAttribute('data-icon', 'trash-can');
  },
};
// A toggle that is on (`aria-pressed`) or a button whose panel is open (`aria-expanded`) draws the accent border and tint.
export const Pressed: Story = {
  render: () => (
    <div className="flex gap-2">
      <IconButton action="sidePanel" aria-pressed={true} />
      <IconButton action="sidePanel" aria-expanded={true} />
      <IconButton action="sidePanel" aria-pressed={false} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const buttons = within(canvasElement).getAllByRole('button');
    await expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    await expect(buttons[1]).toHaveAttribute('aria-expanded', 'true');
  },
};
// The pressed look with no `aria-pressed`: the button's name says which way a press goes (Proof's equals button).
export const Tinted: Story = {
  args: { label: 'Stop treating these as the same', tinted: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button')).not.toHaveAttribute('aria-pressed');
  },
};
export const Primary: Story = { args: { variant: 'primary', label: 'Save changes' } };
export const Danger: Story = { args: { variant: 'danger', label: 'Delete entry', children: <FontAwesomeIcon icon={faTrash} /> } };
// 28 px, beside a small Button in a dense row.
export const Small: Story = { args: { size: 'sm' } };
// As tall as its row and 44 px wide: the end of a lane it pages (the Editing waveform's arrows).
export const Lane: Story = {
  args: { size: 'lane' },
  render: (args) => (
    <div className="flex h-16 items-stretch gap-1">
      <IconButton {...args} />
      <div className="flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)]" />
    </div>
  ),
};
export const Disabled: Story = { args: { disabled: true, label: 'Remove relationship', children: <FontAwesomeIcon icon={faXmark} /> } };

// The action this button started is running: the icon becomes a spinner, the name stays, and a press does nothing.
export const Pending: Story = { args: { pending: true, variant: 'primary', label: 'Save changes' } };

export const PendingIsBusyAndFocusable: Story = {
  args: { pending: true, label: 'Save changes' },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Save changes' });
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).not.toBeDisabled();
    // The pointer still lands on it (#3925): a button that let it through gave the second click of a double click to what is under it, which took focus.
    const box = button.getBoundingClientRect();
    // jsdom has no layout: the hit test runs in the atlas, in a real browser.
    if (typeof document.elementFromPoint === 'function')
      await expect(button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))).toBe(true);
    await userEvent.dblClick(button);
    button.focus();
    await expect(button).toHaveFocus();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

// A hint is composed around the button, not a prop of it: the hint can say more than the label.
export const WithHint: Story = {
  render: (args) => (
    <TooltipTarget text="Discard changes and stop editing">
      <IconButton {...args} label="Cancel editing" />
    </TooltipTarget>
  ),
};

// It is a button named by its label, and pressing it, by pointer or by Enter, reports one click.
export const PressReportsClick: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Edit this entry' });
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onClick).toHaveBeenCalledTimes(2);
  },
};

export const DisabledDoesNothing: Story = {
  args: { disabled: true },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Edit this entry' });
    await expect(button).toBeDisabled();
    // A real pointer press is refused by the browser (the disabled button takes no pointer events), so click the element itself.
    button.click();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

// disabledReason keeps the button focusable and hoverable, unlike native disabled (D6, WCAG 1.4.13): pair it with
// a plain TooltipTarget whose tooltip stays reachable because the button itself carries it.
export const DisabledWithReason: Story = {
  args: { disabledReason: 'No pronunciation exists for this name yet.', label: 'Play preview' },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Play preview' });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).not.toBeDisabled();
    button.click();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

// onGatedPress answers a press of the gated button with the reason (a toast, as the button's key does); onClick stays unfired.
export const DisabledWithReasonAnsweredOnPress: Story = {
  args: { disabledReason: 'Reading tracks…', label: 'Play preview', onGatedPress: fn() },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Play preview' });
    await userEvent.click(button);
    await expect(args.onGatedPress).toHaveBeenCalledOnce();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

// In a row too narrow for its text, the button keeps its 36 px square and the text gives way (alignment audit cause H: the
// slide-over's Close and the top bar's menu button were squeezed to their icon's width).
export const HoldsItsSizeInATightRow: Story = {
  render: () => (
    <div className="flex w-40 items-center gap-2">
      <span className="min-w-0 text-sm">A slide-over title long enough to need more room than the row has</span>
      <IconButton label="Close" onClick={fn()}>
        <FontAwesomeIcon icon={faXmark} />
      </IconButton>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const close = within(canvasElement).getByRole('button', { name: 'Close' });
    if (close.getBoundingClientRect().width === 0) return;
    await expect(Math.round(close.getBoundingClientRect().width)).toBe(36);
  },
};

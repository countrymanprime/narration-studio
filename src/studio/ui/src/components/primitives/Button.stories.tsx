import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Button } from './Button';

const meta = {
  title: 'Primitives/Button',
  component: Button,
  args: { children: 'Save changes', onClick: fn() },
  argTypes: {
    variant: { control: 'radio', options: ['primary', 'secondary', 'ghost', 'danger', 'inverse', 'link'] },
    size: { control: 'radio', options: ['lg', 'md', 'sm'] },
    pending: { control: 'boolean' },
  },
} satisfies Meta<typeof Button>;

export default meta;

const isLaidOut = (element: HTMLElement) => element.getBoundingClientRect().width > 0;
type Story = StoryObj<typeof meta>;
// How far the spinner's middle is from its button's, in pixels: a button that is not the spinner's containing block leaves it over another box.
const spinnerOffCentre = (button: HTMLElement) => {
  const [box, mark] = [button, button.querySelector('svg')!].map((element) => element.getBoundingClientRect());
  return Math.max(Math.abs(mark.x + mark.width / 2 - (box.x + box.width / 2)), Math.abs(mark.y + mark.height / 2 - (box.y + box.height / 2)));
};

// The measured spec: 36 px (`md`, the default) or 32 px (`sm`), 12 px each side, Barlow Condensed at `--font-size-sm`,
// uppercase, tracked 0.06 em. Primary is filled `--accent`; secondary is outlined and filled `--surface`.
export const Primary: Story = { args: { variant: 'primary' } };
export const Secondary: Story = { args: { variant: 'secondary' } };
// Secondary without the fill, for a button on a tinted surface.
export const Ghost: Story = { args: { variant: 'ghost' } };
// For a button on an ink-coloured surface: it takes that surface's text colour and draws no border or fill.
export const Inverse: Story = {
  args: { variant: 'inverse' },
  render: (args) => (
    <div className="inline-flex rounded-lg bg-[var(--text)] p-1 text-[var(--surface)]">
      <Button {...args} />
    </div>
  ),
};
export const Danger: Story = { args: { variant: 'danger', children: 'Delete' } };

export const PrimarySmall: Story = { args: { variant: 'primary', size: 'sm', children: 'Punch & roll here' } };
export const SecondarySmall: Story = { args: { variant: 'secondary', size: 'sm', children: 'Resolve' } };
export const DangerSmall: Story = { args: { variant: 'danger', size: 'sm', children: 'Delete' } };

// The underlined text action inside a sentence: the sentence's font, size and colour, and none of the button chrome.
export const Link: Story = {
  args: { variant: 'link', children: 'Settings > Credits' },
  render: (args) => (
    <p className="text-sm">
      Two more fields are waiting in <Button {...args} />.
    </p>
  ),
};

// The mocks' header row: a secondary and a primary button side by side, 8 px apart, each 36 px tall (the mock's Round 12 size).
// The row wraps, as a header row does, so at the atlas's 390 px the buttons keep their one-line labels and their height.
export const HeaderRow: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary">Export status report</Button>
      <Button variant="primary">● Start session</Button>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const buttons = within(canvasElement).getAllByRole('button');
    // Measured in the atlas's browser; the unit run's jsdom lays nothing out.
    if (!isLaidOut(canvasElement)) return;
    for (const button of buttons) await expect(button.getBoundingClientRect().height).toBe(36);
  },
};

// The companion's row of small buttons, 32 px tall.
export const SmallRow: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" size="sm">
        ● Punch & roll here
      </Button>
      <Button variant="secondary" size="sm">
        Resolve
      </Button>
      <Button variant="secondary" size="sm">
        Waive
      </Button>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const buttons = within(canvasElement).getAllByRole('button');
    // Measured in the atlas's browser; the unit run's jsdom lays nothing out.
    if (!isLaidOut(canvasElement)) return;
    for (const button of buttons) await expect(button.getBoundingClientRect().height).toBe(32);
  },
};

export const PrimaryDisabled: Story = { args: { variant: 'primary', disabled: true } };
export const SecondaryDisabled: Story = { args: { variant: 'secondary', disabled: true } };
export const DangerDisabled: Story = { args: { variant: 'danger', children: 'Delete', disabled: true } };

// The action this button started is running: a spinner, dimmed, aria-busy, and a press does nothing. It stays focusable.
export const PrimaryPending: Story = { args: { variant: 'primary', pending: true } };
export const SecondaryPending: Story = { args: { variant: 'secondary', pending: true } };
export const DangerPending: Story = { args: { variant: 'danger', children: 'Delete', pending: true } };

// Busy and still focusable (it is not `disabled`). The pointer reaches it and a press does nothing: the handler is never called.
export const PendingIsBusyAndFocusable: Story = {
  args: { pending: true },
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

// Interaction: clicking an enabled button invokes onClick exactly once.
export const ClickInvokesHandler: Story = {
  args: { variant: 'primary' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Save changes' }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

// A disabled button is not actionable. (userEvent.click on it would throw
// because of the `pointer-events-none` class, so assert state instead.)
export const DisabledIsInert: Story = {
  args: { variant: 'danger', children: 'Delete', disabled: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Delete' })).toBeDisabled();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

// The 40 px size (`--button-height-lg`): the Inspector's decision buttons.
export const SecondaryLarge: Story = { args: { variant: 'secondary', size: 'lg', children: 'Needs pickup' } };

// Every variant and size is as wide and as tall while it works as it was before the press, so nothing beside it moves (#5192). The label
// keeps its room and its name and is not painted; the spinner stands over it.
export const PendingKeepsItsSize: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      {(['primary', 'secondary', 'ghost', 'danger', 'danger-solid', 'inverse', 'link'] as const).map((variant) => (
        <div key={variant} className={`flex flex-wrap items-center gap-2 ${variant === 'inverse' ? 'bg-[var(--text)] text-[var(--surface)]' : ''}`}>
          {(['lg', 'md', 'sm'] as const).flatMap((size) =>
            [false, true].map((pending) => (
              <span key={`${size} ${pending}`}>
                <Button variant={variant} size={size} pending={pending} data-pair={`${variant} ${size}`}>
                  <span aria-hidden="true">●</span> Trim {size}
                </Button>
              </span>
            )),
          )}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const buttons = within(canvasElement).getAllByRole('button', { name: /^Trim/ });
    for (const button of buttons.filter((one) => one.hasAttribute('aria-busy'))) await expect(button.textContent).toContain('Trim');
    // Measured in the atlas's browser; the unit run's jsdom lays nothing out.
    if (!isLaidOut(canvasElement)) return;
    for (let i = 0; i < buttons.length; i += 2) {
      const [still, busy] = [buttons[i], buttons[i + 1]].map((button) => button.getBoundingClientRect());
      await expect([busy.width, busy.height]).toEqual([still.width, still.height]);
      await expect(spinnerOffCentre(buttons[i + 1])).toBeLessThan(1);
    }
  },
};

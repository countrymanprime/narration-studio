import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SplitButton, SplitMain, SplitSide } from './SplitButton';
import { Icon } from './Icon';

const meta = { title: 'Primitives/SplitButton', component: SplitButton, args: { label: 'Recording', children: null } } satisfies Meta<typeof SplitButton>;

export default meta;
type Story = StoryObj<typeof meta>;
// How far the spinner's middle is from its button's, in pixels: a button that is not the spinner's containing block leaves it over another box.
const spinnerOffCentre = (button: HTMLElement) => {
  const [box, mark] = [button, button.querySelector('svg')!].map((element) => element.getBoundingClientRect());
  return Math.max(Math.abs(mark.x + mark.width / 2 - (box.x + box.width / 2)), Math.abs(mark.y + mark.height / 2 - (box.y + box.height / 2)));
};

const onMain = fn();
const isLaidOut = (element: HTMLElement) => element.getBoundingClientRect().width > 0;

// Record with its settings on the side: two parts, the main action and a caret that opens a menu or popover.
export const Default: Story = {
  render: () => (
    <SplitButton label="Recording">
      <SplitMain onClick={onMain}>
        <Icon name="record" />
        Record
      </SplitMain>
      <SplitSide label="Record options" aria-haspopup="dialog" />
    </SplitButton>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Record' }));
    await expect(onMain).toHaveBeenCalledOnce();
    await expect(canvas.getByRole('group', { name: 'Recording' })).toBeInTheDocument();
  },
};

// A cold read: the main button and the side take the recording colour as an outline, never the take's fill; the side's dot says listening needs attention.
export const ColdRead: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <SplitButton label="Recording">
        <SplitMain tone="cold">
          <Icon name="microphone" />
          Cold read
        </SplitMain>
        <SplitSide label="Record options" aria-haspopup="dialog" tone="cold" />
      </SplitButton>
      <SplitButton label="Recording">
        <SplitMain tone="cold">
          <Icon name="stop" />
          Stop
        </SplitMain>
        <SplitSide label="Record options" aria-haspopup="dialog" tone="cold" badge />
      </SplitButton>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Cold read' })).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  },
};

// Stop is the same button; a main that cannot start keeps `aria-disabled` so it stays focusable and can say why.
export const Stopping: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <SplitButton label="Recording">
        <SplitMain>
          <Icon name="stop" />
          Stop
        </SplitMain>
        <SplitSide label="Record options" aria-haspopup="dialog" />
      </SplitButton>
      <SplitButton label="Recording">
        <SplitMain aria-disabled>
          <Icon name="record" />
          Record
        </SplitMain>
        <SplitSide label="Record options" aria-haspopup="dialog" />
      </SplitButton>
    </div>
  ),
};

// A press that waits on the host (the lookup of a chosen start, the checks, the start tone): the spinner replaces the record mark, the label stays.
export const Pending: Story = {
  render: () => (
    <SplitButton label="Recording">
      <SplitMain pending icon={<Icon name="record" />}>
        Record
      </SplitMain>
      <SplitSide label="Record options" aria-haspopup="dialog" />
    </SplitButton>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Record' })).toHaveAttribute('aria-busy', 'true');
  },
};

/** Busy and still pressable: a second press calls the action off, as the Booth's Record does while a take is starting. */
export const PendingPressable: Story = {
  render: () => (
    <SplitButton label="Recording">
      <SplitMain pending pressableWhilePending aria-label="Record, starting. Press to call it off" icon={<Icon name="record" />}>
        Record
      </SplitMain>
      <SplitSide label="Record options" aria-haspopup="dialog" />
    </SplitButton>
  ),
};

// A part keeps its size while it works (#5192): with an icon the spinner takes the icon's place, without one it stands over the label.
export const PendingKeepsItsSize: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      {[false, true].map((pending) => (
        <div key={String(pending)} className="flex flex-col items-start gap-2">
          <SplitButton label="Recording">
            <SplitMain pending={pending} icon={<Icon name="record" />}>
              Record
            </SplitMain>
          </SplitButton>
          <SplitButton label="Reading">
            <SplitMain tone="cold" pending={pending} icon={<Icon name="microphone" />}>
              Cold read
            </SplitMain>
          </SplitButton>
          <SplitButton label="Opening">
            <SplitMain pending={pending}>Open the chapter</SplitMain>
          </SplitButton>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    // Measured in the atlas's browser; the unit run's jsdom lays nothing out.
    if (!isLaidOut(canvasElement)) return;
    const buttons = within(canvasElement).getAllByRole('button');
    const half = buttons.length / 2;
    for (let i = 0; i < half; i++) {
      const [still, busy] = [buttons[i], buttons[i + half]].map((button) => button.getBoundingClientRect());
      await expect([busy.width, busy.height]).toEqual([still.width, still.height]);
    }
    // The part with no icon draws the spinner over its label, so it stands in the part's middle.
    await expect(spinnerOffCentre(buttons[buttons.length - 1])).toBeLessThan(1);
  },
};

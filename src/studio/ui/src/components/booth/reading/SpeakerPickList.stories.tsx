import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SpeakerPickList } from './SpeakerPickList';

// The one speaker list of the Booth's chip and the Script page's chip: this chapter's characters first, then everyone else, "Confirm “X”" first for a
// suggestion with the local model's reason beneath it, and never a Narrator row.
const meta = {
  title: 'Booth/SpeakerPickList',
  component: SpeakerPickList,
  args: {
    id: 'story-speakers',
    speakers: ['Hatter', 'Alice', 'White Rabbit', 'Caterpillar', 'Queen of Hearts'],
    inChapter: new Set(['Hatter', 'Alice', 'White Rabbit']),
    speaker: 'Hatter',
    confirmed: false,
    unknown: false,
    onPick: fn(),
  },
  render: (args) => (
    <div className="inline-block rounded-[var(--radius-card)] border border-[var(--line-strong)] bg-[var(--surface)] p-4">
      <SpeakerPickList {...args} />
    </div>
  ),
} satisfies Meta<typeof SpeakerPickList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Suggested: Story = {
  play: async ({ canvasElement }) => {
    const list = within(canvasElement);
    await expect(list.getByRole('option', { name: /Confirm “Hatter”/ })).toBeTruthy();
    await expect(list.getByText('Everyone else')).toBeTruthy();
    await expect(list.queryByText('Narrator')).toBeNull();
  },
};

export const Confirmed: Story = { args: { confirmed: true } };

export const WithModelReason: Story = { args: { reason: 'Suggested by the local model: the Hatter is the last character named before the quote.' } };

export const NobodyYet: Story = { args: { speaker: '', unknown: true } };

export const Searching: Story = {
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement);
    await userEvent.type(list.getByRole('combobox', { name: 'Search speakers' }), 'cat');
    await expect(list.getAllByRole('option').map((row) => row.textContent)).toEqual(['Caterpillar']);
    await userEvent.keyboard('{Enter}');
    await expect(args.onPick).toHaveBeenCalledWith('Caterpillar');
  },
};

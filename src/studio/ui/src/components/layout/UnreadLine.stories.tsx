import type { Meta, StoryObj } from '@storybook/react-vite';
import { TooltipProvider } from '../primitives/Tooltip';
import { UnreadLine } from './UnreadLine';

const meta = {
  title: 'Layout/UnreadLine',
  component: UnreadLine,
  args: { reading: 'Reading the credits…', unread: 'No credits summary to show.', retry: () => Promise.resolve() },
  decorators: [(Story) => <TooltipProvider>{Story()}</TooltipProvider>],
} satisfies Meta<typeof UnreadLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reading: Story = { args: { failed: false } };
export const Unread: Story = { args: { failed: true } };

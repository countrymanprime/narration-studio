import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { Dialog } from '../../primitives/Dialog';
import { screen } from '../../primitives/portalScreen';
import { unstackPlanOf } from '../model/stacking';
import { StackDialog } from './StackDialog';
import { chapterLines } from './stackFixtures';
import { planStack, type StackActing } from './stackPlan';
import { STACK_TEXT } from './stackText';
import { DAW_SETUPS } from '../../../fixtures/daw';

const lines = chapterLines();
const byId = new Map(lines.map((l) => [l.id, l]));

/** The question as the overlay draws it: the Dialog primitive with the dialog's own body and buttons. */
function Question({ how }: { how: StackActing }) {
  return (
    <Dialog dismissOnOutsidePress={false} title={STACK_TEXT.unstack} onClose={fn()} actions={null}>
      <StackDialog plan={unstackPlanOf(lines)} lines={byId} how={how} canUndo onCancel={fn()} onConfirm={fn()} />
    </Dialog>
  );
}

const meta = { title: 'Editing/Stack', parameters: { layout: 'fullscreen' } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

// Un-stack names the positions the takes go back to, before anything moves. Cancel has the focus.
export const Unstack: Story = {
  render: () => <Question how={planStack(DAW_SETUPS.reaper) as StackActing} />,
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Un-stack the takes' });
    await expect(within(dialog).getByText(/one undo step/)).toBeTruthy();
    await expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  },
};

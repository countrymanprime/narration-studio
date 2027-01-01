import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ConfirmDialog } from './ConfirmDialog';
import { screen } from './portalScreen';

const meta = {
  title: 'Primitives/ConfirmDialog',
  component: ConfirmDialog,
  args: {
    title: 'Import chapter-01.md',
    body: 'MARKDOWN · 214 paragraphs · 12 proposed chapters.',
    confirmLabel: 'Import',
    confirm: fn(),
    cancel: fn(),
  },
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

// The confirmed action is running: the confirm button is busy, Cancel is off, and neither Escape nor the header button leaves.
export const Pending: Story = {
  args: {
    title: 'Delete entry',
    body: 'Delete "Alice" and its aliases, evidence, and relationships? This cannot be undone.',
    confirmLabel: 'Delete entry',
    confirmVariant: 'danger',
    pending: true,
  },
  play: async ({ args }) => {
    const confirm = await screen.findByRole('button', { name: 'Delete entry' });
    await expect(confirm).toHaveAttribute('aria-busy', 'true');
    await expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(args.confirm).not.toHaveBeenCalled();
  },
};

// Overwriting existing work is spelled out in the body and the confirm label, and the confirm button is red.
export const DestructiveConfirm: Story = {
  args: {
    title: 'Clear derived project data?',
    body: 'This permanently removes the imported manuscript and stored source, Story Bible and proofing data, reader notes/bookmarks, and saved comparison results for this project. Settings will remain.',
    confirmLabel: 'Clear project data',
    confirmVariant: 'danger',
  },
};

// The body may be richer than a string.
export const RichBody: Story = {
  args: {
    title: 'Merge entries',
    body: (
      <span>
        Merge <b>“Cheshire Cat”</b> into <b>“Hatter”</b>? The source entry will be deleted.
      </span>
    ),
    confirmLabel: 'Merge & delete source',
    confirmVariant: 'danger',
  },
};

// The optional third action sits in the grouped side, next to the confirm button.
export const WithDangerAction: Story = {
  args: {
    title: 'Unsaved changes',
    body: 'Save or discard changes before leaving?',
    confirmLabel: 'Save & continue',
    dangerLabel: 'Discard & continue',
    danger: fn(),
  },
};

// The unsaved-drafts question when everything held can be saved: the way to stay (Keep editing) has the focus and draws its ring whenever it is focused, since script focus
// is not always :focus-visible and a keyboard user must see which button Enter presses (`data-stay-button`, #3400).
export const StayButtonHasTheFocusAndItsRing: Story = {
  args: {
    title: 'Unsaved changes',
    body: 'Save or discard your changes to Alice before leaving?',
    confirmLabel: 'Save & continue',
    dangerLabel: 'Discard & continue',
    danger: fn(),
    cancelLabel: 'Keep editing',
    focusCancel: true,
  },
  play: async () => {
    const stay = await screen.findByRole('button', { name: 'Keep editing' });
    await expect(stay).toHaveAttribute('data-stay-button');
    await expect(stay).toHaveFocus();
  },
};

// The same question when something held cannot be saved from it: no Save, the way to stay reads Keep editing, and Discard is the only way on.
export const NothingToSaveFromHere: Story = {
  args: {
    title: 'Unsaved changes',
    body: 'A relationship you started still needs an entry chosen under To. Discard your entry edit and a relationship before leaving?',
    confirmLabel: 'Discard & continue',
    confirmVariant: 'danger',
    cancelLabel: 'Keep editing',
    focusCancel: true,
  },
  play: async () => {
    await expect(await screen.findByRole('button', { name: 'Keep editing' })).toHaveFocus();
  },
};

// A quieter way forward beside the confirm: the Story Bible asks to download a language model and offers to build without one this once.
export const WithASecondaryChoice: Story = {
  args: {
    title: 'Download local language model?',
    body: 'The Story Bible reads your manuscript with a language model. It is not bundled with the app.',
    confirmLabel: 'Download model',
    secondaryLabel: 'Build with rules-only',
    secondary: fn(),
  },
  play: async ({ args }) => {
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Build with rules-only' }));
    await expect(args.secondary).toHaveBeenCalledOnce();
    await expect(args.confirm).not.toHaveBeenCalled();
  },
};

export const WithChildren: Story = {
  args: {
    children: (
      <label className="mt-4 flex items-center gap-2 text-sm">
        Markdown chapter heading level
        <select defaultValue="1" className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
          <option value="1">Heading 1</option>
          <option value="2">Heading 2</option>
        </select>
      </label>
    ),
  },
};

// The room between the last thing `find` names and the bottom of the body, which is the body's own padding when nothing else is kept there.
async function roomUnder(find: () => Element): Promise<number> {
  await screen.findByRole('alertdialog');
  const content = document.querySelector('[data-dialog-content]')!;
  // Measured in the atlas's browser; jsdom (stories.test.tsx) lays nothing out, so there is nothing to measure there.
  if (content.getBoundingClientRect().height === 0) return 0;
  const room = content.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom) - find().getBoundingClientRect().bottom;
  return Math.round(room) || 0;
}

// #5014: the empty status line kept the description's bottom margin, 12 px of nothing above the buttons.
export const NoRoomKeptUnderAQuestion: Story = {
  play: async () => {
    await expect(await roomUnder(() => screen.getByText('MARKDOWN · 214 paragraphs · 12 proposed chapters.'))).toBe(0);
  },
};

export const NoRoomKeptUnderAQuestionsChildren: Story = {
  args: { children: <p className="text-sm">Settings will remain.</p> },
  play: async () => {
    await expect(await roomUnder(() => screen.getByText('Settings will remain.'))).toBe(0);
  },
};

// The line that says why Import is off sits 12 px under the description.
export const WhatIsSaidLaterSitsBelow: Story = {
  args: { blocked: 'Choose a heading level first.' },
  play: async () => {
    const line = await screen.findByText('Choose a heading level first.', { selector: 'p' });
    const description = screen.getByText('MARKDOWN · 214 paragraphs · 12 proposed chapters.');
    if (line.getBoundingClientRect().height > 0)
      await expect(Math.round(line.getBoundingClientRect().top - description.getBoundingClientRect().bottom)).toBe(12);
    await expect(await roomUnder(() => line)).toBe(0);
  },
};

// docs/design/design-system.md#primitive-components: a long unbroken token in the body must wrap, not scroll sideways.
export const LongUnbrokenBody: Story = {
  args: {
    title: 'Import manuscript',
    body: 'C:/Users/author/Documents/Manuscripts/The_Very_Long_Running_Series/Book_Three_The_Reckoning/Drafts/Final/chapter_twenty_seven_the_long_way_home_revised_v14_reviewed_by_editor_FINAL.docx',
    confirmLabel: 'Import',
  },
};

// docs/design/design-system.md#primitive-components: tall children scroll inside the dialog; Cancel and Import stay reachable.
export const LongScrollingChildren: Story = {
  args: {
    title: 'Import manuscript',
    body: 'Review the imported structure.',
    children: (
      <div>
        {Array.from({ length: 60 }, (_, index) => (
          <p key={index} className="text-sm">
            Suggested character {index + 1}
          </p>
        ))}
      </div>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole('button', { name: 'Import' })).toBeVisible();
    await expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible();
  },
};

// A confirm is an alertdialog: it interrupts, and its body is the accessible description.
export const IsAnAlertDialogDescribedByItsBody: Story = {
  play: async () => {
    const dialog = await screen.findByRole('alertdialog', { name: 'Import chapter-01.md' });
    await expect(dialog).toHaveAccessibleDescription('MARKDOWN · 214 paragraphs · 12 proposed chapters.');
  },
};

export const ConfirmInvokesHandler: Story = {
  play: async ({ args }) => {
    const dialog = await screen.findByRole('alertdialog', { name: 'Import chapter-01.md' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await expect(args.confirm).toHaveBeenCalledOnce();
    await expect(args.cancel).not.toHaveBeenCalled();
  },
};

// Both the Cancel button and the header close button dismiss via the same `cancel` handler.
export const CancelAndCloseInvokeCancel: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(args.cancel).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await expect(args.cancel).toHaveBeenCalledTimes(2);
    await expect(args.confirm).not.toHaveBeenCalled();
  },
};

// Escape declines, exactly like Cancel; a press on the backdrop does nothing.
export const EscapeDeclinesButBackdropDoesNot: Story = {
  play: async ({ args }) => {
    await screen.findByRole('alertdialog', { name: 'Import chapter-01.md' });
    await userEvent.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    await expect(args.cancel).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect(args.cancel).toHaveBeenCalledOnce();
    await expect(args.confirm).not.toHaveBeenCalled();
  },
};

export const DangerInvokesOnlyDanger: Story = {
  args: {
    title: 'Unsaved changes',
    body: 'Save or discard changes before leaving?',
    confirmLabel: 'Save & continue',
    dangerLabel: 'Discard & continue',
    danger: fn(),
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('button', { name: 'Discard & continue' }));
    await expect(args.danger).toHaveBeenCalledOnce();
    await expect(args.confirm).not.toHaveBeenCalled();
    await expect(args.cancel).not.toHaveBeenCalled();
  },
};

// A confirm that has turned into a running download does not decline on Escape (that would abort the download);
// Cancel and the header button still do.
export const EscapeIsIgnoredWhileWorkRuns: Story = {
  args: { title: 'Downloading Whisper model', body: 'Downloading… 40%', confirmLabel: 'Downloading…', escapeCancels: false },
  play: async ({ args }) => {
    await screen.findByRole('alertdialog', { name: 'Downloading Whisper model' });
    await userEvent.keyboard('{Escape}');
    await expect(args.cancel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(args.cancel).toHaveBeenCalledOnce();
  },
};

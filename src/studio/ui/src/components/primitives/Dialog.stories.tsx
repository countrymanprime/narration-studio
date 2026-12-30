import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from './Button';
import { outwaitEcho } from './outwaitEcho';
import { Dialog, DialogActions } from './Dialog';
import { Field } from './Field';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './Table';
import { insidePortal, screen } from './portalScreen';

const meta = {
  title: 'Primitives/Dialog',
  component: Dialog,
  args: {
    title: 'Add note',
    onClose: fn(),
    dismissOnOutsidePress: false,
    actions: (
      <>
        <Button variant="secondary">Cancel</Button>
        <Button variant="primary">Add note</Button>
      </>
    ),
    children: <p className="text-sm">Note for: &ldquo;It was a bright cold day in April.&rdquo;</p>,
  },
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

// docs/design/design-system.md#primitive-components: every action sits together at the right; none alone at the left (#5047).
const actionsSitAtTheRight: NonNullable<Story['play']> = async () => {
  const dialog = await screen.findByRole('dialog');
  const row = dialog.querySelector<HTMLElement>('[data-dialog-actions]')!;
  const boxes = [...row.querySelectorAll('button')].map((button) => button.getBoundingClientRect());
  // The stories also run under jsdom, which lays nothing out: there the class is all there is to read. The atlas measures.
  await expect(row.className).not.toContain('mr-auto');
  if (!boxes[0].width) return;
  const style = getComputedStyle(row);
  const edge = row.getBoundingClientRect().right - parseFloat(style.paddingRight) - (row.offsetWidth - row.clientWidth);
  await expect(Math.abs(boxes[boxes.length - 1].right - edge)).toBeLessThanOrEqual(1);
  for (const [i, box] of boxes.slice(1).entries()) await expect(box.left - boxes[i].right).toBeLessThanOrEqual(parseFloat(style.columnGap) + 1);
};

export const Actions: Story = { play: actionsSitAtTheRight };

export const LoneAction: Story = { args: { title: 'Import complete', actions: <Button variant="primary">Close</Button> }, play: actionsSitAtTheRight };

// Affirmative actions grouped in their own flex wrapper sit beside Cancel.
export const ActionsWithGroup: Story = {
  args: {
    title: 'Unsaved changes',
    actions: (
      <>
        <Button variant="secondary">Cancel</Button>
        <div className="flex gap-2">
          <Button variant="danger">Discard</Button>
          <Button variant="primary">Save</Button>
        </div>
      </>
    ),
  },
  play: actionsSitAtTheRight,
};

// Without onClose the header has no close button; the actions row is the only exit.
export const WithoutCloseButton: Story = { args: { onClose: undefined } };

// docs/design/design-system.md#primitive-components: a long unbroken token (a file path) must wrap inside the body
// instead of forcing a horizontal scrollbar.
export const LongUnbrokenToken: Story = {
  args: {
    title: 'Import manuscript',
    children: (
      <p className="text-sm">
        C:/Users/author/Documents/Manuscripts/The_Very_Long_Running_Series/Book_Three_The_Reckoning/Drafts/Final/chapter_twenty_seven_the_long_way_home_revised_v14_reviewed_by_editor_FINAL.docx
      </p>
    ),
  },
  play: async () => {
    // The body is the scrolling container that wraps the children.
    const body = (await screen.findByText(/chapter_twenty_seven/)).parentElement as HTMLElement;
    await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
  },
};

// docs/design/design-system.md#primitive-components: tall content scrolls inside the body (capped at 80dvh) while the
// header and action row stay put.
export const LongScrollingContent: Story = {
  args: {
    title: 'Import manuscript',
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
    const dialog = await screen.findByRole('dialog', { name: 'Import manuscript' });
    await expect(within(dialog).getByRole('button', { name: 'Add note' })).toBeVisible();
    await expect(within(dialog).getByRole('button', { name: 'Close' })).toBeVisible();
  },
};

// A long table in the body keeps its column heads in view: `TableHead sticky` sticks at the body's top edge, right under the header's divider, with no
// row showing above it (alignment audit ENX-23).
export const StickyTableHead: Story = {
  args: {
    title: 'Link chapters to REAPER',
    size: 'wide',
    children: (
      <Table label="Chapter links">
        <TableHead sticky>
          <TableRow>
            <TableHeader>Chapter</TableHeader>
            <TableHeader>Track</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {Array.from({ length: 40 }, (_, index) => (
            <TableRow key={index}>
              <TableCell>Chapter {index + 1}</TableCell>
              <TableCell>Track {index + 1}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    ),
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Link chapters to REAPER' });
    const head = within(dialog).getByRole('columnheader', { name: 'Chapter' });
    const body = head.closest('[data-dialog-content]')!.parentElement as HTMLElement;
    body.scrollTop = body.scrollHeight;
    await waitFor(() => expect(Math.round(head.getBoundingClientRect().top)).toBe(Math.round(body.getBoundingClientRect().top)));
  },
};

// The dialog is a labelled modal (named by its visible title) and its close button reports back exactly once.
export const CloseButtonInvokesOnClose: Story = {
  play: async ({ args }) => {
    const dialog = await screen.findByRole('dialog', { name: 'Add note' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

// Modality: the page behind the dialog is hidden from assistive technology while it is open.
export const HidesThePageBehindIt: Story = {
  play: async ({ canvasElement }) => {
    await expect(await screen.findByRole('dialog', { name: 'Add note' })).toBeVisible();
    await expect(canvasElement.closest('[aria-hidden="true"]')).not.toBeNull();
  },
};

// Focus starts on the body region so a screen reader reads the message before any control.
export const FocusStartsOnTheBody: Story = {
  play: async () => {
    await screen.findByRole('dialog', { name: 'Add note' });
    const body = screen.getByText(/Note for:/).closest('[data-dialog-content]')!.parentElement as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(body));
  },
};

// Escape closes a dialog that has an onClose.
export const EscapeInvokesOnClose: Story = {
  play: async ({ args }) => {
    await screen.findByRole('dialog', { name: 'Add note' });
    await userEvent.keyboard('{Escape}');
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

// Without onClose (a job that is still running) there is nowhere to go, so Escape does nothing.
export const EscapeIsIgnoredWithoutOnClose: Story = {
  args: { onClose: undefined },
  play: async () => {
    await screen.findByRole('dialog', { name: 'Add note' });
    await userEvent.keyboard('{Escape}');
    await expect(screen.getByRole('dialog', { name: 'Add note' })).toBeVisible();
  },
};

// `dismissOnOutsidePress: false` (a confirm, a form, a job): an accidental click on the scrim must not discard it.
export const BackdropPressDoesNotClose: Story = {
  play: async ({ args }) => {
    await screen.findByRole('dialog', { name: 'Add note' });
    await userEvent.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    await expect(args.onClose).not.toHaveBeenCalled();
    await expect(screen.getByRole('dialog', { name: 'Add note' })).toBeVisible();
  },
};

// `dismissOnOutsidePress: true` (a reference sheet, a detail view, a picker that applies each choice at once): a press on the scrim closes it (issue 1706).
export const BackdropPressCloses: Story = {
  args: { dismissOnOutsidePress: true, title: 'Keyboard shortcuts', actions: null },
  play: async ({ args }) => {
    await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    // A press in the first half second is the echo of the click that opened it, not a dismissal.
    await outwaitEcho();
    await userEvent.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

// Tab and Shift+Tab loop inside the dialog; the page behind is never reached.
export const TabStaysInsideTheDialog: Story = {
  play: async ({ canvasElement }) => {
    await screen.findByRole('dialog', { name: 'Add note' });
    for (let press = 0; press < 10; press += 1) {
      await userEvent.tab({ shift: press % 3 === 2 });
      await waitFor(() => expect(insidePortal(document.activeElement)).toBe(true));
      await expect(canvasElement.contains(document.activeElement)).toBe(false);
    }
  },
};

function WithOpener() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button className="rounded border px-3 py-1 text-sm" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      {open && (
        <Dialog dismissOnOutsidePress={false} title="Add note" onClose={() => setOpen(false)} actions={<Button variant="secondary">Cancel</Button>}>
          <p className="text-sm">Note body</p>
        </Dialog>
      )}
    </div>
  );
}

// The dialog is mounted on demand, like every consumer's, and gives focus back to the button that opened it.
export const ReturnsFocusToTheOpener: Story = {
  render: () => <WithOpener />,
  play: async ({ canvasElement }) => {
    const opener = within(canvasElement).getByRole('button', { name: 'Open dialog' });
    await userEvent.click(opener);
    await screen.findByRole('dialog', { name: 'Add note' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  },
};

// An autoFocus child (the note field) wins over the body region.
export const AutoFocusChildWins: Story = {
  args: { children: <Field label="Note" textarea autoFocus value="" onChange={() => undefined} /> },
  play: async () => {
    const note = await screen.findByRole('textbox', { name: 'Note' });
    await waitFor(() => expect(document.activeElement).toBe(note));
  },
};

// `size="full"` fills the viewport with a 1rem margin and scrolls
// its body; modality (Tab loop, Escape) is the one shell every size shares, so this story reuses the same
// Tab/Escape assertions as the default size instead of writing new ones.
export const FullSize: Story = {
  args: {
    title: 'Read aloud',
    size: 'full',
    children: (
      <div>
        {Array.from({ length: 40 }, (_, index) => (
          <p key={index} className="text-sm">
            Line {index + 1} of the chapter.
          </p>
        ))}
      </div>
    ),
  },
  play: async ({ args, canvasElement }) => {
    const dialog = await screen.findByRole('dialog', { name: 'Read aloud' });
    await expect(dialog).toBeVisible();
    for (let press = 0; press < 10; press += 1) {
      await userEvent.tab({ shift: press % 3 === 2 });
      await waitFor(() => expect(insidePortal(document.activeElement)).toBe(true));
      await expect(canvasElement.contains(document.activeElement)).toBe(false);
    }
    await userEvent.keyboard('{Escape}');
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

// Amending src/studio/ui/src/components/primitives/Dialog.tsx: a `footer` region between the body and `actions` that never
// scrolls with the body - the read-aloud dialog's control bar (the old Booth's control bar) renders here so Play/Stop and the
// microphone stay visible while the chapter text scrolls.
export const WithFooter: Story = {
  args: {
    title: 'Read aloud',
    size: 'full',
    actions: null,
    footer: (
      <div className="flex items-center justify-between px-4 py-2.5 text-sm" role="toolbar" aria-label="Reading controls">
        <Button variant="primary">Play</Button>
        <span>Ready</span>
      </div>
    ),
    children: (
      <div>
        {Array.from({ length: 40 }, (_, index) => (
          <p key={index} className="text-sm">
            Line {index + 1} of the chapter.
          </p>
        ))}
      </div>
    ),
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Read aloud' });
    const bar = within(dialog).getByRole('toolbar', { name: 'Reading controls' });
    await expect(bar).toBeVisible();
    // The footer sits outside the scrolling body: scrolling the body leaves the bar in place.
    const body = dialog.querySelector('[data-dialog-content]')!.parentElement as HTMLElement;
    body.scrollTop = body.scrollHeight;
    await expect(bar).toBeVisible();
  },
};

// No header row and no Close button (the jump menu, D98): the title names the dialog, visually hidden.
export const Headerless: Story = {
  args: {
    title: 'Jump menu',
    headerless: true,
    actions: null,
    children: <input aria-label="Search" className="w-full p-3" placeholder="Search, or jump to a page" />,
  },
  play: async () => {
    await expect(await screen.findByRole('dialog', { name: 'Jump menu' })).toBeInTheDocument();
    await expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  },
};

// Content that holds the state its buttons read fills the action row from the body (`DialogActions`): the row stays put while the body scrolls.
export const ActionsFromTheBody: Story = {
  args: {
    actions: null,
    children: (
      <>
        {Array.from({ length: 40 }, (_, index) => (
          <p key={index} className="text-sm">
            Line {index + 1} of the chapter.
          </p>
        ))}
        <DialogActions>
          <Button variant="secondary" autoFocus>
            Cancel
          </Button>
          <Button variant="primary">Delete</Button>
        </DialogActions>
      </>
    ),
  },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Add note' });
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    await expect(cancel.closest('[data-dialog-actions]')).not.toBeNull();
    await expect(cancel.getBoundingClientRect().bottom).toBeLessThanOrEqual(dialog.getBoundingClientRect().bottom);
  },
};

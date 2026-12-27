// @vitest-environment jsdom
// Every dialog that holds something typed or changed asks before Escape, Back, its close button or its own Cancel drops it, and closes at once with nothing entered
// (#4826). The replace-audio dialog, which the overlay service opens, has the same tests in useReplaceAudio.test.tsx.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { createMockApi } from '../../api/mockApi';
import { castOf } from '../../components/booth/voices/whoIsIn';
import { WhoIsInDialog } from '../../components/booth/voices/WhoIsInDialog';
import { ChapterTagsDialog } from '../../components/engine/ChapterTagsDialog';
import { RenderConfigDialog } from '../../components/engine/RenderConfigDialog';
import { MasteringApprovalDialog } from '../../components/master/MasteringApprovalDialog';
import { MarksDialog } from '../../components/script/page/tools/select/MarksDialog';
import { Host } from '../../components/script/page/tools/select/harness';
import { closeLayerForBack } from '../../input/takeKeys';
import { OverlayHost } from '../../overlay/OverlayHost';
import { overlay } from '../../overlay/overlayService';

afterEach(() => {
  act(() => overlay.dismissDialogs());
  cleanup();
});

type Case = {
  name: string;
  field: string;
  question: string;
  leaveButton?: string;
  ready?: (box: HTMLInputElement) => void;
  dialog: (onClose: () => void) => ReactElement;
};

const api = createMockApi({}, { chapterTags: 'ready' });
const saveMarkTypes = vi.fn(async (types) => types);
const cases: Case[] = [
  {
    name: 'Who is in this chapter',
    field: 'Track name',
    question: 'Discard your choices?',
    leaveButton: 'Cancel',
    dialog: (onClose) => (
      <WhoIsInDialog
        ask={{ kind: 'key', key: 5 }}
        voices={[]}
        cast={castOf({ inThisChapter: [{ id: 'king', name: 'King of Hearts' }], characters: [], lines: new Map(), voices: [] })}
        onAdd={async () => true}
        onUse={async () => true}
        onNarrator={() => {}}
        onClose={onClose}
      />
    ),
  },
  {
    name: 'Embed chapter tags',
    field: 'Combined book MP3 to add chapters to',
    question: 'Discard what you entered?',
    leaveButton: 'Cancel',
    dialog: (onClose) => <ChapterTagsDialog onClose={onClose} />,
  },
  {
    name: 'Prepare chapter render',
    field: 'Output folder',
    question: 'Discard your change to the output folder?',
    leaveButton: 'Close',
    ready: (box) => expect(box.value).not.toBe(''),
    dialog: (onClose) => <RenderConfigDialog onClose={onClose} />,
  },
  {
    name: 'Approve this render?',
    field: 'Macro',
    question: 'Discard the macro name?',
    leaveButton: 'Cancel',
    dialog: (onClose) => (
      <MasteringApprovalDialog
        plan={{
          label: "Audacity's effect macro",
          provider: 'audacity',
          master: true,
          items: [],
          needsApproval: true,
          needsMacro: true,
          chain: [],
          chainDigest: '',
        }}
        pending={false}
        onApprove={async () => true}
        onCancel={onClose}
      />
    ),
  },
  {
    name: 'Define how you mark up',
    field: 'Mark name',
    question: 'Unsaved changes',
    dialog: (onClose) => <MarksDialog saveMarkTypes={saveMarkTypes} onClose={onClose} />,
  },
];

async function open({ dialog, field, name, ready }: Case) {
  const onClose = vi.fn();
  render(
    <Host api={api}>
      {dialog(onClose)}
      <OverlayHost />
    </Host>,
  );
  const box = async () => (await screen.findAllByLabelText(field))[0] as HTMLInputElement;
  await box();
  await waitFor(async () => (ready ?? (() => {}))(await box()));
  await act(async () => {});
  return { onClose, box, layer: () => screen.getByRole(/render\?$/.test(name) ? 'alertdialog' : 'dialog') };
}

const back = async () => act(async () => void closeLayerForBack());
const escape = () => userEvent.keyboard('{Escape}');

describe.each(cases)('$name asks before it drops what was entered (#4826)', (each) => {
  it.each([
    ['Escape', escape],
    ['Back', back],
  ])('%s over typed text asks, Keep editing keeps it, and Discard closes', async (_way, leave) => {
    const { onClose, box } = await open(each);
    await userEvent.type(await box(), 'zz');
    const typed = (await box()).value;
    await leave();
    const question = await screen.findByRole('alertdialog', { name: each.question });
    const keep = within(question).getByRole('button', { name: 'Keep editing' });
    await waitFor(() => expect(document.activeElement).toBe(keep));
    // Another Back is no answer.
    await back();
    expect(screen.getByRole('alertdialog', { name: each.question })).toBeTruthy();
    await userEvent.click(keep);
    await waitFor(() => expect(screen.queryByRole('alertdialog', { name: each.question })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect((await box()).value).toBe(typed);
    // The box may have lost and taken back the keyboard; it still holds the text and still asks.
    await waitFor(async () => expect(document.activeElement).toBe(await box()));
    await leave();
    await userEvent.click(within(await screen.findByRole('alertdialog', { name: each.question })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(saveMarkTypes).not.toHaveBeenCalled();
  });

  it.each([
    ['Escape', escape],
    ['Back', back],
  ])('%s closes at once with nothing changed', async (_way, leave) => {
    const { onClose } = await open(each);
    await leave();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alertdialog', { name: each.question })).toBeNull();
  });

  it('text put back as it was closes at once', async () => {
    const { onClose, box } = await open(each);
    await userEvent.type(await box(), 'z{Backspace}');
    await escape();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  const { leaveButton } = each;
  if (leaveButton)
    it('its close button and its own way out ask too', async () => {
      const { onClose, box, layer } = await open(each);
      await userEvent.type(await box(), 'zz');
      for (const button of [layer().querySelector<HTMLElement>('[data-dialog-close]')!, layer().querySelector<HTMLElement>('[data-dialog-actions] button')!]) {
        await userEvent.click(button);
        await userEvent.click(within(await screen.findByRole('alertdialog', { name: each.question })).getByRole('button', { name: 'Keep editing' }));
        await waitFor(() => expect(screen.queryByRole('alertdialog', { name: each.question })).toBeNull());
      }
      expect(onClose).not.toHaveBeenCalled();
    });
});

it('a tick or a choice changed in Who is in this chapter asks as typed text does, and one put back does not', async () => {
  const { onClose } = await open(cases[0]!);
  const tick = screen.getByRole('checkbox');
  await userEvent.click(tick);
  await escape();
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await userEvent.click(tick);
  await escape();
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

it('a track name given with the question and retyped to the default is a change (#4826)', async () => {
  const each = {
    ...cases[0]!,
    dialog: (onClose: () => void) => (
      <WhoIsInDialog
        ask={{ kind: 'key', key: 5, name: 'Extras' }}
        voices={[]}
        cast={castOf({ inThisChapter: [], characters: [], lines: new Map(), voices: [] })}
        onAdd={async () => true}
        onUse={async () => true}
        onNarrator={() => {}}
        onClose={onClose}
      />
    ),
  };
  const { onClose, box } = await open(each);
  await userEvent.clear(await box());
  await userEvent.type(await box(), 'Extras 2');
  await escape();
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Keep editing' }));
  expect(onClose).not.toHaveBeenCalled();
});

it('an approval with nothing to type is a question: Back leaves it (#4771)', async () => {
  const onCancel = vi.fn();
  render(
    <MasteringApprovalDialog
      plan={{ label: "Your DAW's FX chain", provider: 'daw', master: true, items: [], needsApproval: true, needsMacro: false, chain: [], chainDigest: '' }}
      pending={false}
      onApprove={async () => true}
      onCancel={onCancel}
    />,
  );
  await back();
  await act(async () => {});
  expect(onCancel).not.toHaveBeenCalled();
});

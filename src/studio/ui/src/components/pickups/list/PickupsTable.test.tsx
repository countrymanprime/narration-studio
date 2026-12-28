// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi, onTestFinished } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import * as checkRecordings from '../../recordingcheck/openCheckRecordings';
import { contextItemsFor } from '../../../registries/context';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService, overlay } from '../../../overlay/overlayService';
import * as echoGuard from '../../primitives/echoGuard';
import { TooltipProvider } from '../../primitives/Tooltip';
import { AUDIO, BY_HAND, CHAPTERS, DONE, EXTRA, MIXED, NO_SCORE, PROOF, SPEECH } from './pickupFixtures';
import { PickupsTable } from './PickupsTable';

afterEach(cleanup);

type Props = Parameters<typeof PickupsTable>[0];

function setup(over: Partial<Props> = {}, dawSetup: 'reaper' | 'reaper-off' = 'reaper') {
  const service = createOverlayService();
  const host = createMockApi();
  const goTo = vi.spyOn(host, 'findingsGoTo').mockResolvedValue({ outcome: 'navigated', projectTime: 221 });
  const daw = createMockDawClient(DAW_SETUPS[dawSetup], { chapterIds: [], candidateIds: [], findingIds: [] });
  const fns = {
    onScope: vi.fn(),
    onStep: vi.fn(),
    onAdd: vi.fn().mockResolvedValue(undefined),
    onSetIncluded: vi.fn().mockResolvedValue(undefined),
    onSetDone: vi.fn().mockResolvedValue(undefined),
    onRemove: vi.fn().mockResolvedValue(undefined),
    onOpenInBooth: vi.fn(),
    onOpenInScript: vi.fn(),
    onGoToProof: vi.fn(),
    onReload: vi.fn(),
  };
  const tree = (scope?: string, read?: Props['read']) => (
    <ApiProvider api={host}>
      <PortOverrides clients={{ daw }}>
        <TooltipProvider>
          <OverlayProvider service={service}>
            <PickupsTable
              pickups={MIXED}
              read={{ kind: 'ready', readAt: 0 }}
              chapters={CHAPTERS}
              scope="all"
              currentChapterId="c1"
              chaptersToCheck={['c2', 'c3']}
              {...fns}
              {...over}
              {...(scope ? { scope } : {})}
              {...(read ? { read } : {})}
            />
          </OverlayProvider>
        </TooltipProvider>
      </PortOverrides>
    </ApiProvider>
  );
  const { rerender } = render(tree());
  const showScope = (scope: string, read?: Props['read']) => rerender(tree(scope, read));
  const toasts = () => service.getSnapshot().toasts;
  return { ...fns, goTo, service, toasts, showScope, user: userEvent.setup() };
}

/** The source under a row's type chip: its name and, on the line under it, a speech check's score, read as one ("Speech · 0.91"). */
const source = (text: string): HTMLElement =>
  screen.getByText((_, element) => element?.hasAttribute('data-pickup-source') === true && element.textContent === text);

const rowOf = (time: string): HTMLElement => screen.getByText(time, { selector: 'td' }).closest('tr')!;

// Issue 1718: a narrow window scrolls the table sideways inside its panel instead of cutting Status and the row buttons off.
describe('show-where-and-fine-as-read-on-a-selected-line', () => {
  const select = async (user: ReturnType<typeof userEvent.setup>, time: string) => user.click(within(rowOf(time)).getAllByRole('cell')[1]!);

  it('a selected line shows where it is, with Fine, not a pickup and Go to the note in Proof', async () => {
    const where = vi.fn((p: { id: string }) => <p>where {p.id}</p>);
    const { user, onGoToProof } = setup({ where, onFine: vi.fn().mockResolvedValue(undefined) });
    expect(screen.queryByRole('region', { name: /^Where 00:00:12/ })).toBeNull();
    await select(user, '00:00:12');
    const detail = screen.getByRole('region', { name: 'Where 00:00:12 is' });
    expect(within(detail).getByText(`where ${PROOF.id}`)).toBeTruthy();
    await user.click(within(detail).getByRole('button', { name: 'Go to the note in Proof' }));
    expect(onGoToProof).toHaveBeenCalledWith('f9');
  });

  it('Fine, not a pickup calls the page, says what happened and offers Undo', async () => {
    const undo = vi.fn().mockResolvedValue({ ok: true });
    const onFine = vi.fn().mockResolvedValue({ undo, entry: 7 });
    const { user, toasts } = setup({ onFine, where: () => null });
    await select(user, '00:00:12');
    await user.click(within(screen.getByRole('region', { name: 'Where 00:00:12 is' })).getByRole('button', { name: 'Fine, not a pickup' }));
    expect(onFine).toHaveBeenCalledWith(PROOF);
    await waitFor(() => expect(toasts().map((t) => t.text)).toContain('00:00:12 is fine as read: its note on Proof is cleared and it is off the list.'));
  });

  it('a line from no note has both buttons off, with the reason', async () => {
    const { user } = setup({ onFine: vi.fn(), where: () => null });
    await select(user, '00:00:44');
    const detail = screen.getByRole('region', { name: 'Where 00:00:44 is' });
    for (const name of ['Fine, not a pickup', 'Go to the note in Proof']) {
      const button = within(detail).getByRole('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      // Each says why itself (#4386): no sentence beside them.
      await user.hover(button);
      expect((await screen.findByRole('tooltip')).textContent).toContain('This line did not come from a note in Proof.');
      await user.unhover(button);
    }
  });

  it('keeps the selected line over a chapter change that lists it, and selects nothing when it is not listed (#4386)', async () => {
    const { user, showScope } = setup({ where: () => null });
    await select(user, '00:00:44');
    showScope('c2');
    showScope('all');
    expect(screen.queryByRole('region', { name: 'Where 00:00:44 is' })).toBeNull();
    await select(user, '00:00:44');
    showScope('c3');
    showScope('all');
    expect(screen.getByRole('region', { name: 'Where 00:00:44 is' })).toBeTruthy();
  });

  it('scrolls up to a list above the view when a chapter change drops the selection, and not as the list first arrives (#4386)', async () => {
    // jsdom lays nothing out: the list's top is put above the view here.
    const scrolled = vi.fn();
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, this.getAttribute('aria-label') === 'Pickups' ? -500 : 0, 0, 0);
    });
    onTestFinished(() => {
      Element.prototype.scrollIntoView = before;
      box.mockRestore();
    });
    const { showScope } = setup({ read: { kind: 'loading' }, pickups: MIXED, where: () => null });
    showScope('c2', { kind: 'ready', readAt: 0 });
    expect(scrolled).not.toHaveBeenCalled();
    showScope('c1', { kind: 'ready', readAt: 0 });
    expect(scrolled).toHaveBeenCalledWith({ block: 'start' });
  });

  it('opens the line Space selects after a closed one was dropped by a chapter change (#4386)', async () => {
    const { user, showScope } = setup({ where: () => null });
    await select(user, '00:00:44');
    await user.click(screen.getByText('00:00:44', { selector: 'td' }));
    showScope('c2');
    showScope('all');
    const row = rowOf('00:00:44');
    row.focus();
    await user.keyboard(' ');
    expect(screen.getByRole('region', { name: 'Where 00:00:44 is' })).toBeTruthy();
  });

  it('leaves a line open after a double click on it (#4386)', () => {
    setup({ where: () => null });
    // The two clicks of a double click, without the word it selects (which alone would keep the line open).
    for (const detail of [1, 2]) fireEvent.click(screen.getByText('00:00:44', { selector: 'td' }), { detail });
    expect(screen.getByRole('region', { name: 'Where 00:00:44 is' })).toBeTruthy();
    expect(rowOf('00:00:44').getAttribute('aria-current')).toBe('true');
  });

  it('closes the open line on a second press, and opens it on a third (#4386)', async () => {
    const { user } = setup({ where: () => null });
    await select(user, '00:00:44');
    expect(screen.getByRole('region', { name: 'Where 00:00:44 is' })).toBeTruthy();
    await user.click(screen.getByText('00:00:44', { selector: 'td' }));
    expect(screen.queryByRole('region', { name: 'Where 00:00:44 is' })).toBeNull();
    expect(rowOf('00:00:44').getAttribute('aria-current')).toBe(null);
    await user.click(screen.getByText('00:00:44', { selector: 'td' }));
    expect(screen.getByRole('region', { name: 'Where 00:00:44 is' })).toBeTruthy();
  });

  it('a refused Fine, not a pickup is a toast in the host’s words', async () => {
    const onFine = vi.fn().mockRejectedValue(new Error('The evidence for this note changed.'));
    const { user, toasts } = setup({ onFine, where: () => null });
    await select(user, '00:00:12');
    await user.click(within(screen.getByRole('region', { name: 'Where 00:00:12 is' })).getByRole('button', { name: 'Fine, not a pickup' }));
    await waitFor(() =>
      expect(
        toasts()
          .map((t) => t.text)
          .join(' '),
      ).toMatch(/The evidence for this note changed/),
    );
  });
});

describe('the-pickups-table-scrolls-instead-of-clipping', () => {
  it('keeps a width of its own inside a scroll region the keyboard can reach', () => {
    setup();
    const region = screen.getByRole('group', { name: 'Pickups scroll area' });
    expect(region.tabIndex).toBe(0);
    expect(region.className).toContain('overflow-x-auto');
    // Fixed columns (XPK-3): one width per column, the line's the rest, so no state moves a heading.
    const cols = [...within(region).getByRole('table', { name: 'Pickups' }).querySelectorAll('col')].map((col) => col.style.width || 'auto');
    expect(cols).toEqual(['2.25rem', '4.75rem', '7rem', 'auto', '7.25rem', '12rem']);
  });
});

describe('PickupsTable', () => {
  it('rows-group-by-chapter-with-open-count', () => {
    setup();
    const cells = screen.getAllByRole('cell', { name: /open$/ });
    expect(cells.map((c) => c.textContent)).toEqual(['Chapter 1 · The Orchard · 2 open', 'Chapter 2 · Low Tide · 2 open', 'Chapter 3 · Salt · 2 open']);
  });

  it('scopes to one chapter from the stepper value', () => {
    setup({ scope: 'c2' });
    expect(screen.getAllByRole('cell', { name: /open$/ })).toHaveLength(1);
    expect(screen.getByRole('cell', { name: /Low Tide/ })).toBeTruthy();
    expect(screen.queryByRole('cell', { name: /Orchard/ })).toBeNull();
  });

  it('columns-show-the-source-honestly', () => {
    setup();
    expect(source('Speech · 0.91')).toBeTruthy();
    expect(source('Speech · no score').getAttribute('title')).toBe(NO_SCORE.confReason);
    expect(screen.getByText('Audio')).toBeTruthy();
    expect(screen.getByText('Proof note')).toBeTruthy();
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getAllByText('Left out')).toHaveLength(1);
    expect(screen.getByText('Extra words')).toBeTruthy();
    // <b> and <i> render, no other tag does.
    expect(screen.getByText('orchard', { selector: 'b' })).toBeTruthy();
    expect(screen.getByText('out', { selector: 'i' })).toBeTruthy();
  });

  it('a line with another tag shows it as text', () => {
    setup({ pickups: [{ ...SPEECH, script: 'a <u>b</u> <script>x</script>' }] });
    expect(screen.getByText('a <u>b</u> <script>x</script>')).toBeTruthy();
  });

  it('include-checkbox-and-keys: the checkbox is per open row and disabled when recorded', async () => {
    const { onSetIncluded, user } = setup();
    const box = within(rowOf('00:05:12')).getByRole('checkbox', { name: 'Include 00:05:12 in the session' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    await user.click(box);
    expect(onSetIncluded).toHaveBeenCalledWith(SPEECH.id, false);
    const recorded = within(rowOf('00:08:20')).getByRole('checkbox');
    expect(recorded.hasAttribute('disabled') || recorded.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(recorded.getAttribute('aria-checked')).toBe('false');
  });

  it('include-checkbox-and-keys: Up and Down move, Space toggles, Enter opens the Booth, one row is a tab stop', async () => {
    const { onSetIncluded, onOpenInBooth, user } = setup();
    const rows = [...document.querySelectorAll<HTMLElement>('tr[data-pk]')];
    expect(rows.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    rows[0].focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[1]);
    expect(rows[1].getAttribute('aria-current')).toBe('true');
    expect(rows[0].getAttribute('aria-current')).toBe(null);
    expect(rows.filter((r) => r.tabIndex === 0)).toEqual([rows[1]]);
    await user.keyboard(' ');
    expect(onSetIncluded).toHaveBeenCalledWith(NO_SCORE.id, false);
    await user.keyboard('{Enter}');
    expect(onOpenInBooth).toHaveBeenCalledWith([NO_SCORE]);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(rows[0]);
  });

  it('the line keys move between lines from a row’s buttons and box too, and Enter and Space stay the control’s (#4395)', async () => {
    const user = userEvent.setup();
    const { onOpenInBooth } = setup();
    const first = document.querySelector<HTMLTableRowElement>('tr[data-window-key^="pickup:"]')!;
    within(first)
      .getByRole('button', { name: /^Mark recorded/ })
      .focus();
    await user.keyboard('{ArrowDown}');
    const rows = () => [...document.querySelectorAll<HTMLTableRowElement>('tr[data-window-key^="pickup:"]')];
    expect(document.activeElement).toBe(rows()[1]);
    within(rows()[1]!).getByRole('checkbox').focus();
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(rows()[0]);
    within(rows()[0]!)
      .getByRole('button', { name: /^Open in Booth/ })
      .focus();
    await user.keyboard('{Enter}');
    expect(onOpenInBooth).toHaveBeenCalledTimes(1);
  });

  it('a key press on a Remove that is out of sight shows it first, and the next removes (#4395)', async () => {
    const user = userEvent.setup();
    const { onRemove, service } = setup();
    const announce = vi.spyOn(service, 'announce');
    const button = screen.getAllByRole('button', { name: /^Remove from pickups/ })[0]!;
    const shown = vi.fn();
    button.scrollIntoView = shown;
    const away = vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ top: 2000, bottom: 2036 } as DOMRect);
    button.focus();
    await user.keyboard('{Enter}');
    expect(onRemove).not.toHaveBeenCalled();
    expect(shown).toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(expect.stringMatching(/ is in view now\. Press Remove again to take it off the list\.$/));
    away.mockRestore();
    // The second of a double press comes before the narrator can have seen the line.
    const at = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(at + 90);
    await user.keyboard('{Enter}');
    expect(onRemove).not.toHaveBeenCalled();
    clock.mockReturnValue(at + 600);
    await user.keyboard('{Enter}');
    expect(onRemove).toHaveBeenCalledTimes(1);
    clock.mockRestore();
  });

  it('a pointer press on a Remove removes at once, whatever the box measures (#4395)', async () => {
    const user = userEvent.setup();
    const { onRemove } = setup();
    const button = screen.getAllByRole('button', { name: /^Remove from pickups/ })[0]!;
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ top: 2000, bottom: 2036 } as DOMRect);
    await user.click(button);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('a second press made before a late page showed the line removes nothing (#4395)', async () => {
    const user = userEvent.setup();
    const { onRemove } = setup();
    const button = screen.getAllByRole('button', { name: /^Remove from pickups/ })[0]!;
    button.scrollIntoView = vi.fn();
    const away = vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ top: 2000, bottom: 2036 } as DOMRect);
    button.focus();
    const at = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(at + 1500);
    const age = vi.spyOn(echoGuard, 'pressAgeMs').mockReturnValue(1500);
    // The first press, made at `at`, is handled 1.5 s late.
    await user.keyboard('{Enter}');
    away.mockRestore();
    // The second was made 700 ms after the first, while the line was still out of sight.
    age.mockReturnValue(800);
    await user.keyboard('{Enter}');
    expect(onRemove).not.toHaveBeenCalled();
    clock.mockReturnValue(at + 2100);
    age.mockReturnValue(0);
    await user.keyboard('{Enter}');
    expect(onRemove).toHaveBeenCalledTimes(1);
    clock.mockRestore();
    age.mockRestore();
  });

  it('a repeat of a held Enter on a line opens nothing', () => {
    const { onOpenInBooth } = setup();
    const row = document.querySelector<HTMLTableRowElement>('tr[data-window-key^="pickup:"]')!;
    fireEvent.keyDown(row, { key: 'Enter', repeat: true });
    expect(onOpenInBooth).not.toHaveBeenCalled();
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onOpenInBooth).toHaveBeenCalledTimes(1);
  });

  it('Space on a recorded row does nothing', async () => {
    const { onSetIncluded, user } = setup({ pickups: [DONE] });
    document.querySelector<HTMLElement>('tr[data-pk]')!.focus();
    await user.keyboard(' ');
    expect(onSetIncluded).not.toHaveBeenCalled();
  });

  it('a row leads with Play, draws the type as a chip and the status as a pill, and shows the whole line', () => {
    const long =
      'The first question of course was, how to get dry again: they had a consultation about this, and after a few minutes it seemed quite natural to Alice.';
    setup({ pickups: [{ ...SPEECH, script: long }, DONE] });
    const row = rowOf('00:05:12');
    const buttons = within(row)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    // Each says which line it acts on: the time and the first words (#4395).
    expect(buttons.slice(0, 2)).toEqual([
      'Hear the original in context: 00:05:12 The first question of course…',
      'Open in Booth at this line: 00:05:12 The first question of course…',
    ]);
    expect(buttons[2]).toMatch(/^Show in .+: 00:05:12 The first question of course…$/);
    // A chip is the badge primitive: the type a tag (capitals), the status a pill (fully rounded).
    expect(within(row).getByText('Misread').className).toContain('uppercase');
    expect(within(row).getByText('Open').className).toContain('rounded-full');
    expect(within(row).getByText(long)).toBeTruthy();
  });

  it('Play says why it is off rather than doing nothing', () => {
    setup();
    const play = within(rowOf('00:05:12')).getByRole('button', { name: /^Hear the original in context:/ });
    expect(play.getAttribute('aria-disabled') === 'true' || (play as HTMLButtonElement).disabled).toBe(true);
  });

  it('Play calls the page player and a pressed line offers Stop', async () => {
    const play = vi.fn();
    const original = { playingId: 'speech:c1:g1', play, unavailable: () => undefined };
    const { user } = setup({ original });
    const row = within(rowOf('00:05:12'));
    await user.click(row.getByRole('button', { name: /^Stop the original:/ }));
    expect(play).toHaveBeenCalledTimes(1);
    expect(within(rowOf('00:05:41')).getByRole('button', { name: /^Hear the original in context:/ })).toBeTruthy();
  });

  it('a line with no place in the recording gives Play its reason', () => {
    setup({ original: { playingId: null, play: vi.fn(), unavailable: () => 'This line has no place in the recording yet.' } });
    const play = within(rowOf('00:05:12')).getByRole('button', { name: /^Hear the original in context:/ });
    expect(play.getAttribute('aria-disabled')).toBe('true');
  });

  it('a double click on Remove removes one line, not the line that moves up under the pointer', async () => {
    const { onRemove, user } = setup();
    const first = within(rowOf('00:05:12')).getByRole('button', { name: /^Remove from pickups:/ });
    await user.dblClick(first);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('describes an off Play with its reason for a screen reader', () => {
    setup();
    const play = within(rowOf('00:05:12')).getByRole('button', { name: /^Hear the original in context:/ });
    const ids = (play.getAttribute('aria-describedby') ?? '').split(' ');
    expect(document.getElementById(ids[0])?.textContent).toMatch(/not available here/);
  });

  it('announces Mark recorded and Mark open again, since only the row changes', async () => {
    const { user, service } = setup();
    await user.click(within(rowOf('00:05:12')).getByRole('button', { name: /^Mark recorded:/ }));
    await waitFor(() => expect(service.getSnapshot().announcement).toBe('00:05:12 marked recorded. It leaves the session.'));
  });

  it('status-is-a-word-and-a-shape: Recorded and Open, and Mark recorded calls onSetDone', async () => {
    const { onSetDone, user } = setup();
    expect(within(rowOf('00:05:12')).getByText('Open')).toBeTruthy();
    expect(within(rowOf('00:08:20')).getByText('Recorded')).toBeTruthy();
    await user.click(within(rowOf('00:05:12')).getByRole('button', { name: /^Mark recorded:/ }));
    expect(onSetDone).toHaveBeenCalledWith(SPEECH.id, true);
    await user.click(within(rowOf('00:08:20')).getByRole('button', { name: /^Mark open again:/ }));
    expect(onSetDone).toHaveBeenCalledWith(DONE.id, false);
  });

  it('a refusal from the host is a toast in the host’s words', async () => {
    const { onSetDone, user, toasts } = setup();
    onSetDone.mockRejectedValueOnce(new Error('Stale: that marker has moved.'));
    await user.click(within(rowOf('00:05:12')).getByRole('button', { name: /^Mark recorded:/ }));
    await waitFor(() => expect(toasts().map((t) => t.text)).toEqual(['Stale: that marker has moved.']));
    expect(toasts()[0].tone).toBe('error');
  });

  it('remove-is-one-undoable-step', async () => {
    const undo = vi.fn().mockResolvedValue({ ok: true });
    const { onRemove, user, toasts } = setup();
    onRemove.mockResolvedValueOnce({ undo, entry: 4 });
    await user.click(within(rowOf('00:05:12')).getByRole('button', { name: /^Remove from pickups:/ }));
    expect(onRemove).toHaveBeenCalledWith(SPEECH.id);
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].text).toBe('Removed 00:05:12 from pickups.');
    expect(toasts()[0].action?.label).toBe('Undo');
    expect(toasts()[0].undo?.entry).toBe(4);
    act(() => toasts()[0].action?.onAction());
    expect(undo).toHaveBeenCalledOnce();
  });

  it('removing a line that cannot be put back still says it was removed, and focus moves to the next line', async () => {
    const { onRemove, user, toasts } = setup();
    onRemove.mockResolvedValueOnce(undefined);
    await user.click(within(rowOf('00:05:12')).getByRole('button', { name: /^Remove from pickups:/ }));
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].text).toMatch(/^Removed 00:05:12 from pickups\. .*no Undo\.$/);
    expect(toasts()[0].action).toBeUndefined();
    await waitFor(() => expect(document.activeElement?.hasAttribute('data-pk')).toBe(true));
  });

  const displayed = () => [...document.querySelectorAll<HTMLElement>('tr[data-pk]')];
  const removeRow = async (user: ReturnType<typeof userEvent.setup>, row: HTMLElement) =>
    user.click(within(row).getByRole('button', { name: /^Remove from pickups:/ }));

  it('after a removal, focus goes to the next line as drawn, or the previous one when the last is removed', async () => {
    const { onRemove, user } = setup();
    onRemove.mockResolvedValue(undefined);
    const rows = displayed();
    expect(rows.length).toBeGreaterThan(2);
    await removeRow(user, rows[0]);
    await waitFor(() => expect(document.activeElement).toBe(rows[1]));
    await removeRow(user, rows[rows.length - 1]);
    await waitFor(() => expect(document.activeElement).toBe(rows[rows.length - 2]));
    await removeRow(user, rows[1]);
    await waitFor(() => expect(document.activeElement).toBe(rows[2]));
  });

  it('after the only line is removed, focus lands on the Pickups region, not the page', async () => {
    const { onRemove, user } = setup({ pickups: [SPEECH] });
    onRemove.mockResolvedValue(undefined);
    await removeRow(user, displayed()[0]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Pickups' })));
  });

  it('a refused removal says why and nothing else', async () => {
    const { onRemove, user, toasts } = setup();
    onRemove.mockRejectedValueOnce(new Error('That line is not in the list.'));
    await user.click(within(rowOf('00:05:12')).getByRole('button', { name: /^Remove from pickups:/ }));
    await waitFor(() => expect(toasts().map((t) => t.text)).toEqual(['That line is not in the list.']));
  });

  // #2826: the shared Show in {DAW} button, over the note the pickup came from.
  it('Show in REAPER goes to the pickup’s note in the DAW', async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => '' as never);
    const { user, goTo } = setup();
    await user.click(await within(rowOf('00:00:12')).findByRole('button', { name: /^Show in REAPER:/ }));
    expect(goTo).toHaveBeenCalledWith('f9');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Moved to 00:03:41 in REAPER.'));
    toast.mockRestore();
  });

  it('Show in REAPER is off for a line with no note, and asks the DAW nothing', async () => {
    const { user, goTo } = setup();
    const row = within(rowOf('00:00:44'));
    const button = await row.findByRole('button', { name: /^Show in REAPER:/ });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await user.click(button);
    expect(goTo).not.toHaveBeenCalled();
  });

  it('Open in Booth at this line passes that pickup', async () => {
    const { onOpenInBooth, user } = setup();
    await user.click(within(rowOf('00:01:35')).getByRole('button', { name: /^Open in Booth at this line:/ }));
    expect(onOpenInBooth).toHaveBeenCalledWith([AUDIO]);
  });

  it('empty-states-and-chapter-scope: nothing queued points to Proof', async () => {
    const { onGoToProof, user } = setup({ pickups: [] });
    expect(screen.getByText('No pickups queued')).toBeTruthy();
    expect(screen.getByText('Mark a proof note “Needs pickup” and it appears here.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Go to Proof' }));
    expect(onGoToProof).toHaveBeenCalledWith();
  });

  it('empty-states-and-chapter-scope: none in this chapter says so', () => {
    setup({ pickups: [SPEECH], scope: 'c3' });
    expect(screen.getByText('No pickups for this chapter')).toBeTruthy();
    expect(screen.queryByText('No pickups queued')).toBeNull();
  });

  // The head's Check recordings is the shared button (#2833): it opens the one dialog with the chapters whose check is not current, off for the DAW's reason.
  it('empty-states-and-chapter-scope: Check recordings opens the dialog with the chapters whose check is not current', async () => {
    const open = vi.spyOn(checkRecordings, 'openCheckRecordings').mockReturnValue(() => {});
    const { user } = setup();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Check recordings' }));
    expect(open).toHaveBeenCalledWith(['c2', 'c3'], expect.anything());
  });

  it('empty-states-and-chapter-scope: Check recordings is off without the DAW, saying why', async () => {
    const open = vi.spyOn(checkRecordings, 'openCheckRecordings').mockReturnValue(() => {});
    const { user } = setup({}, 'reaper-off');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check recordings' }).getAttribute('aria-disabled')).toBe('true'));
    const check = screen.getByRole('button', { name: 'Check recordings' });
    await user.click(check);
    expect(open).not.toHaveBeenCalled();
    await user.unhover(check);
    await user.hover(check);
    expect(await screen.findByText(DAW_SETUPS['reaper-off'].capabilities.review!.message!)).toBeTruthy();
  });

  it('the stepper’s changes are reported', async () => {
    const { onStep, user } = setup({ scope: 'c2' });
    await user.click(screen.getByRole('button', { name: 'Next chapter' }));
    expect(onStep).toHaveBeenCalledWith(1);
  });

  it('context-menu-rows: the provider offers the row actions and runs them', async () => {
    const onFine = vi.fn().mockResolvedValue(undefined);
    const { onSetIncluded, onOpenInBooth, onOpenInScript, onSetDone, onRemove, onGoToProof } = setup({ onFine });
    const items = contextItemsFor(rowOf('00:00:12'))!;
    expect(items.map((i) => i.label)).toEqual([
      'Leave out of the session',
      'Open in Booth at this line',
      'Open this chapter in Script',
      'Mark recorded',
      'Remove from pickups',
      'Fine, not a pickup',
      'Go to the note in Proof',
    ]);
    expect(items.every((i) => !i.unavailable)).toBe(true);
    // A change to a line that is still being answered is ignored (rapid-double-fire below), so each action is let to settle.
    for (const item of items) {
      item.onSelect();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(onSetIncluded).toHaveBeenCalledWith(PROOF.id, false);
    expect(onOpenInBooth).toHaveBeenCalledWith([PROOF]);
    expect(onOpenInScript).toHaveBeenCalledWith('c3');
    expect(onSetDone).toHaveBeenCalledWith(PROOF.id, true);
    await waitFor(() => expect(onRemove).toHaveBeenCalledWith(PROOF.id));
    expect(onGoToProof).toHaveBeenCalledWith('f9');
    await waitFor(() => expect(onFine).toHaveBeenCalledWith(PROOF));
  });

  it('context-menu-rows: Fine, not a pickup is offered only for a line that came from a note', () => {
    setup({ onFine: vi.fn() });
    expect(contextItemsFor(rowOf('00:00:44'))!.find((i) => i.label === 'Fine, not a pickup')?.unavailable).toMatch(/did not come from a note/);
  });

  it('rapid-double-fire: a second Remove, Mark recorded or include on a line still being answered is ignored', async () => {
    let answer: () => void = () => {};
    const held = new Promise<undefined>((resolve) => (answer = () => resolve(undefined)));
    const onRemove = vi.fn().mockReturnValue(held);
    const onSetDone = vi.fn().mockReturnValue(held);
    const { user } = setup({ onRemove, onSetDone });
    const row = within(rowOf('00:00:12'));
    await user.dblClick(row.getByRole('button', { name: /^Remove from pickups:/ }));
    await user.dblClick(row.getByRole('button', { name: /^Mark recorded:/ }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onSetDone).not.toHaveBeenCalled();
    answer();
    await waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1));
  });

  it('context-menu-rows: a pickup with no note cannot go to Proof, and a recorded one cannot be included', () => {
    setup();
    const byHand = contextItemsFor(rowOf('00:00:44'))!;
    expect(byHand.find((i) => i.label === 'Go to the note in Proof')?.unavailable).toBeTruthy();
    const recorded = contextItemsFor(rowOf('00:08:20'))!;
    expect(recorded.map((i) => i.label)).toContain('Mark open again');
    expect(recorded[0].unavailable).toBeTruthy();
    expect(contextItemsFor(document.body)).toBeNull();
    expect(BY_HAND.findingId).toBeUndefined();
    expect(EXTRA.findingId).toBeUndefined();
  });

  it('opens the add form from the head icon', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Add a pickup by hand' }));
    expect(await screen.findByRole('textbox', { name: 'Time in the recording' })).toBeTruthy();
    /* Every chapter is showing, so the line's chapter is the narrator's to pick; it starts on the chapter the page is on. */
    const chapter = screen.getByRole('combobox', { name: 'Chapter' }) as HTMLSelectElement;
    expect(chapter.selectedOptions[0].textContent).toBe('Chapter 1 · The Orchard');
  });
});

describe('pickups after a line is added, and from Show where (#4395)', () => {
  it('says which chapter the line went to and puts the keyboard on the new line', async () => {
    const { onAdd, user, toasts } = setup();
    onAdd.mockResolvedValue(AUDIO.id);
    await user.click(screen.getByRole('button', { name: 'Add a pickup by hand' }));
    await user.type(await screen.findByRole('textbox', { name: 'Time in the recording' }), '1:35');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line{Enter}');
    await waitFor(() => expect(toasts().map((t) => t.text)).toEqual(['Added to Chapter 1 · The Orchard.']));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-pk')).toBe(AUDIO.id));
    expect(document.activeElement?.getAttribute('aria-current')).toBe('true');
  });

  const fill = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Add a pickup by hand' }));
    await user.type(await screen.findByRole('textbox', { name: 'Time in the recording' }), '1:35');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line{Enter}');
  };
  const frames = () =>
    act(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  const current = () => document.querySelector('tr[aria-current="true"]')?.getAttribute('data-pk');

  it('an answer that comes after the form was closed moves nothing', async () => {
    const { onAdd, user, toasts } = setup();
    let answer: (id: string) => void = () => {};
    onAdd.mockImplementation(() => new Promise<string>((resolve) => (answer = resolve)));
    await fill(user);
    await user.keyboard('{Escape}');
    const line = document.querySelector<HTMLTableRowElement>('tr[data-pk]')!;
    await user.click(line);
    await act(async () => answer(AUDIO.id));
    await frames();
    expect(toasts()).toHaveLength(1);
    expect(current()).toBe(line.getAttribute('data-pk'));
    expect(document.activeElement).toBe(line);
  });

  it('a line this view does not list leaves the selected line as it was', async () => {
    const { onAdd, user } = setup();
    onAdd.mockResolvedValue('you:not-in-view');
    const line = document.querySelector<HTMLTableRowElement>('tr[data-pk]')!;
    await user.click(line);
    await fill(user);
    await frames();
    expect(current()).toBe(line.getAttribute('data-pk'));
  });

  it('a refused add says nothing was added and moves nothing', async () => {
    const { onAdd, user, toasts } = setup();
    onAdd.mockRejectedValue(new Error('That line is already in this chapter’s list.'));
    await fill(user);
    await frames();
    expect(toasts().map((t) => t.text)).toEqual(['That line is already in this chapter’s list.']);
    expect(current()).toBeUndefined();
  });

  it('a line key on a Show where button moves between lines', async () => {
    const { user } = setup();
    const rows = () => [...document.querySelectorAll<HTMLTableRowElement>('tr[data-pk]')];
    await user.click(rows()[0]!);
    const show = document.querySelector<HTMLElement>('[data-show-where]')!;
    within(show).getAllByRole('button')[0]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows()[1]);
  });
});

// Alignment audit (#2251), Pickups: what the DOM can show of the table's fixes; the geometry is measured in the real app
// (tests/visual/pickups-alignment.spec.ts).
describe('pickups-table-alignment', () => {
  it('removals in a row with no Undo are one toast that counts them, not a stack of the same sentence (R3PK-2, XPK-11)', async () => {
    const { onRemove, user, toasts } = setup();
    onRemove.mockResolvedValue(undefined);
    for (const time of ['00:05:12', '00:05:41', '00:01:01']) {
      await user.click(within(rowOf(time)).getByRole('button', { name: /^Remove from pickups:/ }));
      await waitFor(() => expect(toasts().at(-1)?.text).toMatch(/^Removed/));
    }
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].text).toBe('Removed 3 lines from pickups. A line from a check or a note stays off the list, so there is no Undo.');
  });

  it('a line left out of the session is drawn muted, an included one is not (R3PK-7)', () => {
    setup({ pickups: [{ ...SPEECH, included: false }, AUDIO] });
    const out = rowOf('00:05:12');
    expect(out.hasAttribute('data-left-out')).toBe(true);
    expect(within(out).getByText('00:05:12').className).toContain('text-[var(--text-muted)]');
    expect(rowOf('00:01:35').hasAttribute('data-left-out')).toBe(false);
  });

  it('every cell of a row starts at its top, so the controls sit on the first line of a tall line (XPK-1)', () => {
    setup();
    for (const cell of within(rowOf('00:05:12')).getAllByRole('cell')) expect(cell.className).toContain('align-top');
  });

  it('the table runs to the card edges: the scroll box zeroes the panel padding (R3PK-1, XPK-13)', () => {
    setup();
    expect(screen.getByRole('group', { name: 'Pickups scroll area' }).className).toContain('[--panel-pad:0px]');
  });

  it('the chapter band counts in the page face, not monospace (XPK-12)', () => {
    setup();
    const count = screen.getAllByText(/· \d+ open$/)[0]!;
    expect(count.className).not.toMatch(/Mono/);
  });

  it('the empty list offers a labelled Go to Proof (XPK-10)', async () => {
    const { user, onGoToProof } = setup({ pickups: [] });
    const go = screen.getByRole('button', { name: 'Go to Proof' });
    expect(go.textContent).toBe('Go to Proof');
    await user.click(go);
    expect(onGoToProof).toHaveBeenCalled();
  });

  it('while the list is read, Add is off and the blocks are shaped as the table rows (XPK-15)', () => {
    setup({ read: { kind: 'loading' } });
    expect(screen.getByRole('button', { name: 'Add a pickup by hand' }).getAttribute('aria-disabled')).toBe('true');
    const rows = screen.getByRole('group', { name: 'Loading the pickups' }).querySelectorAll('.h-\\[71px\\]');
    expect(rows).toHaveLength(3);
  });

  it('Remove is set apart from the three actions before it (XPK-16)', () => {
    setup();
    const remove = within(rowOf('00:05:12')).getByRole('button', { name: /^Remove from pickups:/ });
    const rule = remove.parentElement?.previousElementSibling ?? remove.previousElementSibling;
    expect(rule?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('PickupsTable names its lines (#4395)', () => {
  it('a recorded line’s box is off and says why', () => {
    setup({ pickups: [DONE] });
    const box = screen.getByRole('checkbox', { name: /^Include .* in the session$/ });
    expect(box.getAttribute('aria-disabled') ?? box.getAttribute('data-disabled')).not.toBeNull();
    const why = document.getElementById(box.getAttribute('aria-describedby')!);
    expect(why?.textContent).toMatch(/^\d\d:\d\d:\d\d is recorded, so it is not in a session\. Mark it open again to include it\.$/);
  });

  it('a row button says which line it acts on, and its hint the action alone', async () => {
    const { user } = setup({ pickups: [{ ...SPEECH, script: 'Alice was beginning to get very tired of sitting.' }] });
    const remove = screen.getByRole('button', { name: /^Remove from pickups: \d\d:\d\d:\d\d Alice was beginning to get…$/ });
    await user.hover(remove);
    expect(await screen.findByRole('tooltip', { name: 'Remove from pickups' })).toBeTruthy();
  });

  it('a name is the line as read: no script markup, and text with no spaces is cut', () => {
    setup({ pickups: [{ ...SPEECH, script: 'She walked past the <b>orchard</b> wall' }] });
    expect(screen.getByRole('button', { name: /^Remove from pickups: \S+ She walked past the orchard…$/ })).toBeTruthy();
    cleanup();
    setup({ pickups: [{ ...SPEECH, script: '語'.repeat(300) }] });
    expect(screen.getByRole('button', { name: /^Remove from pickups: \S+ 語{40}…$/ })).toBeTruthy();
  });
});

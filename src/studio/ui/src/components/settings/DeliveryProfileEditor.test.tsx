// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOCK_ACX } from '../../api/deliveryProfilesMock';
import { overlay } from '../../overlay/overlayService';
import { DeliveryProfileEditor } from './DeliveryProfileEditor';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DeliveryProfileEditor', () => {
  it("keeps the rules table's column headers in view while the dialog body scrolls (alignment audit ENX-23)", () => {
    render(<DeliveryProfileEditor profile={{ ...MOCK_ACX, builtIn: false }} base={MOCK_ACX} pending={false} onCancel={vi.fn()} onSave={vi.fn()} />);
    const table = screen.getByRole('table', { name: 'Rules of this profile' });
    expect(table.querySelector('thead')?.className).toContain('sticky');
  });

  const mount = () => {
    const onCancel = vi.fn();
    render(<DeliveryProfileEditor profile={{ ...MOCK_ACX, builtIn: false }} base={MOCK_ACX} pending={false} onCancel={onCancel} onSave={vi.fn()} />);
    return onCancel;
  };

  it('Escape and the close button ask once the name is changed; the Discard changes button does not (#3400)', async () => {
    const onCancel = mount();
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My profile' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Discard your profile edit?', cancelLabel: 'Keep editing' })));
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('with nothing changed Escape and the close button leave at once', async () => {
    const onCancel = mount();
    const confirm = vi.spyOn(overlay, 'confirm');
    // The header's close button and the footer's button, which says Close (not Discard changes) while nothing is changed.
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull();
    const [header, footer] = screen.getAllByRole('button', { name: 'Close' });
    fireEvent.click(header!);
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    fireEvent.click(footer!);
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('while a save is out Escape, the close button and Discard changes do nothing, and no question is asked (#3461 round 6 B3)', async () => {
    const onCancel = vi.fn();
    render(<DeliveryProfileEditor profile={{ ...MOCK_ACX, builtIn: false }} base={MOCK_ACX} pending onCancel={onCancel} onSave={vi.fn()} />);
    const confirm = vi.spyOn(overlay, 'confirm');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My profile' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(confirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('Enter in a field of the profile (#3495)', () => {
  it('saves from the name and from a limit, as Save profile does, and not while the profile is wrong', () => {
    const onSave = vi.fn();
    render(<DeliveryProfileEditor profile={{ ...MOCK_ACX, builtIn: false }} base={MOCK_ACX} pending={false} onCancel={vi.fn()} onSave={onSave} />);
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: '' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: 'Mine' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    fireEvent.keyDown(screen.getAllByRole('textbox', { name: /lowest/ })[0]!, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});

describe('A refused save of the profile', () => {
  it('is brought into view at the bottom of the scrolling dialog, each time it is refused', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const editor = (pending: boolean, error?: string) => (
      <DeliveryProfileEditor profile={{ ...MOCK_ACX, builtIn: false }} base={MOCK_ACX} pending={pending} error={error} onCancel={vi.fn()} onSave={vi.fn()} />
    );
    const refused = 'The profile was not saved: read-only.';
    const view = render(editor(false));
    view.rerender(editor(false, refused));
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    view.rerender(editor(true, refused));
    view.rerender(editor(false, refused));
    expect(scroll).toHaveBeenCalledTimes(2);
  });
});

describe('the controls of a rule (#3682)', () => {
  const profile = { ...MOCK_ACX, builtIn: false };

  it('turns a rule on or off with a checkbox, as nothing applies before Save profile', () => {
    const onSave = vi.fn();
    render(<DeliveryProfileEditor profile={profile} base={MOCK_ACX} pending={false} onCancel={vi.fn()} onSave={onSave} />);
    expect(screen.queryByRole('switch')).toBeNull();
    const first = screen.getAllByRole('checkbox')[0]!;
    fireEvent.click(first);
    expect(first.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(onSave.mock.calls[0]![0].rules.find((rule: { off: boolean }) => rule.off)).toBeTruthy();
  });

  it('keeps text that is not a number in a limit and says so, and saves a negative decimal as typed', () => {
    const onSave = vi.fn();
    render(<DeliveryProfileEditor profile={profile} base={MOCK_ACX} pending={false} onCancel={vi.fn()} onSave={onSave} />);
    const lowest = screen.getAllByRole('textbox', { name: /lowest/ })[0] as HTMLInputElement;
    fireEvent.change(lowest, { target: { value: 'quiet' } });
    fireEvent.blur(lowest);
    expect(lowest.value).toBe('quiet');
    expect(screen.getByRole('alert').textContent).toContain('enter a number');
    fireEvent.change(lowest, { target: { value: '-23.5' } });
    fireEvent.keyDown(lowest, { key: 'Enter' });
    expect(onSave.mock.calls[0]![0].rules.some((rule: { min: number | null }) => rule.min === -23.5)).toBe(true);
  });
});

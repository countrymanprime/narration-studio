// @vitest-environment jsdom
// The Editing page's list of outputs (#4044): a webview that gives no output names still gives a usable list, and a refusal is a toast, not red text.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../../overlay/overlayService';
import { OutputSelect } from './OutputSelect';
import { useOutputDevices } from './useOutputDevices';

type Device = { kind: string; deviceId: string; label: string };
let devices: Device[] = [];
const enumerate = vi.fn(async () => devices);

beforeEach(() => {
  (HTMLMediaElement.prototype as unknown as { setSinkId: unknown }).setSinkId = () => Promise.resolve();
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: { enumerateDevices: enumerate, addEventListener: vi.fn(), removeEventListener: vi.fn() } });
});
afterEach(() => {
  cleanup();
  delete (HTMLMediaElement.prototype as unknown as { setSinkId?: unknown }).setSinkId;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  enumerate.mockReset();
  enumerate.mockImplementation(async () => devices);
});

function Row() {
  return <OutputSelect listing={useOutputDevices()} label="Output device" value="" onChange={() => {}} />;
}

describe('the Editing page output list', () => {
  it('outputs with blank names are offered as Output 1 and Output 2, with no toast and no alert', async () => {
    devices = [
      { kind: 'audiooutput', deviceId: 'default', label: '' },
      { kind: 'audiooutput', deviceId: 'a1', label: '' },
      { kind: 'audiooutput', deviceId: 'b2', label: '' },
    ];
    const toast = vi.spyOn(overlay, 'toast');
    render(<Row />);
    const select = await screen.findByRole('combobox', { name: 'Output device' });
    await waitFor(() =>
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['System default', 'Output 1', 'Output 2']),
    );
    expect((select as HTMLInputElement).disabled).toBe(false);
    expect(toast).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

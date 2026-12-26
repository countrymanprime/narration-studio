// @vitest-environment jsdom
// Back and Forward with something over the page (#4771): they close the top layer and stay, a question stays up, and one press is one step.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import { CommandRouter } from './input/router';
import { forgetSteps, layerStepped, STEP_GAP_MS, tooSoon } from './input/stepGap';
import { overlay } from './overlay/overlayService';
import { ThemeProvider } from './theme/ThemeContext';

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => {
  cleanup();
  overlay.dismissDialogs();
  forgetSteps();
  vi.restoreAllMocks();
});

const onScript = async () => {
  render(
    <ThemeProvider>
      <ApiProvider api={createMockApi()}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Production' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Script' })[0]!);
  await screen.findByRole('heading', { name: 'Script' });
  await act(async () => {});
};
const back = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
const forward = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
const mouseBack = () => fireEvent.mouseUp(document, { button: 3 });
const later = () => {
  const at = performance.now() + STEP_GAP_MS;
  vi.spyOn(performance, 'now').mockReturnValue(at);
};
const openForm = () =>
  act(() => {
    overlay.open({ kind: 'dialog', title: 'A form', dismissOnOutsidePress: false, render: () => <p>Words</p> });
  });

describe('Back over a layer (#4771)', () => {
  it.each([
    ['Alt+Left', back],
    ['Alt+Right', forward],
    ['the mouse back button', mouseBack],
  ])('%s closes a dialog and stays on the page', async (_name, press) => {
    await onScript();
    openForm();
    await screen.findByRole('dialog', { name: 'A form' });
    press();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.pathname).toBe('/script');
  });

  it('leaves a question as it is, however often it is pressed', async () => {
    await onScript();
    const answered = vi.fn();
    act(() => void overlay.confirm({ title: 'Unsaved changes', body: 'Keep them?', confirmLabel: 'Discard' }).then(answered));
    await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
    back();
    later();
    mouseBack();
    await act(async () => {});
    expect(screen.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeTruthy();
    expect(answered).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/script');
  });

  it('takes a second press within half a second as nothing, and one after it as the next step', async () => {
    await onScript();
    openForm();
    await screen.findByRole('dialog', { name: 'A form' });
    back();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    back();
    await act(async () => {});
    expect(window.location.pathname).toBe('/script');
    later();
    back();
    await waitFor(() => expect(window.location.pathname).toBe('/'));
  });

  it('with nothing over the page, two quick presses are two steps', async () => {
    await onScript();
    back();
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    forward();
    await waitFor(() => expect(window.location.pathname).toBe('/script'));
  });

  it('leaves a form that would drop typed text open (`backStays`)', async () => {
    await onScript();
    act(() => {
      overlay.open({ kind: 'dialog', title: 'A form', dismissOnOutsidePress: false, backStays: true, render: () => <p>Words</p> });
    });
    await screen.findByRole('dialog', { name: 'A form' });
    mouseBack();
    later();
    back();
    await act(async () => {});
    expect(screen.getByRole('dialog', { name: 'A form' })).toBeTruthy();
    expect(window.location.pathname).toBe('/script');
  });

  it('counts the half second from a press that found something over the page', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    expect(tooSoon()).toBe(false);
    layerStepped();
    now.mockReturnValue(1000 + STEP_GAP_MS - 1);
    expect(tooSoon()).toBe(true);
    now.mockReturnValue(1000 + STEP_GAP_MS);
    expect(tooSoon()).toBe(false);
  });
});

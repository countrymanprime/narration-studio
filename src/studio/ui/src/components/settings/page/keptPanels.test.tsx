// @vitest-environment jsdom
import { findQuestion, questions, clearQuestions } from '../../../fixtures/toasts';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import type { NarrationApi } from '../../../types';
import { ClearProjectData } from './ProjectDataPanel';
import { ScopedFieldsPanel } from './ScopedFieldsPanel';
import { SettingsFormsProvider } from '../data/settingsForms';

afterEach(cleanup);

function withForms(api: NarrationApi, children: React.ReactNode) {
  return render(
    <ApiProvider api={api}>
      <SettingsFormsProvider onDirtyChange={vi.fn()} registerActions={vi.fn()}>
        {children}
      </SettingsFormsProvider>
    </ApiProvider>,
  );
}

describe('ClearProjectData', () => {
  it('clears only after the confirm, once, and hands over to the app when done', async () => {
    const api = createMockApi();
    let finish: () => void = () => undefined;
    const clear = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    api.clearProjectData = clear;
    const cleared = vi.fn(async () => undefined);
    withForms(api, <ClearProjectData notify={vi.fn()} onProjectDataCleared={cleared} label="Clear derived project data…" />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear derived project data…' }));
    expect(clear).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('button', { name: 'Clear project data' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(clear).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(cleared).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear project data' })).toBeNull());
  });
});

describe('ScopedFieldsPanel save', () => {
  it('asks nothing about a save that fails once the panel is gone (#5046)', async () => {
    const api = createMockApi();
    let refuse: (reason: Error) => void = () => undefined;
    const saveSettings = vi.fn(() => new Promise<never>((_, reject) => (refuse = reject)));
    api.saveSettings = saveSettings;
    const view = withForms(api, <ScopedFieldsPanel id="cleanup" title="Silence cleanup" tool="Cleanup" scopes={['global']} notify={vi.fn()} />);
    const field = (await screen.findAllByRole('textbox'))[0] ?? (await screen.findAllByRole('spinbutton'))[0];
    fireEvent.change(field!, { target: { value: '0.7' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    view.unmount();
    await act(async () => refuse(new Error('The settings file is read-only.')));
    expect(questions()).toBe(0);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it('asks about a save that fails twice, and Retry saves the same edit', async () => {
    const api = createMockApi();
    const real = api.saveSettings;
    let refused = true;
    const saveSettings = vi.fn(async (...args: Parameters<typeof real>) => {
      if (refused) throw new Error('The settings file is read-only.');
      return real(...args);
    });
    api.saveSettings = saveSettings;
    withForms(api, <ScopedFieldsPanel id="cleanup" title="Silence cleanup" tool="Cleanup" scopes={['global']} notify={vi.fn()} />);
    const field = (await screen.findAllByRole('textbox'))[0] ?? (await screen.findAllByRole('spinbutton'))[0];
    fireEvent.change(field!, { target: { value: '0.7' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    const question = await findQuestion('The settings were not saved');
    expect(saveSettings).toHaveBeenCalledTimes(2);
    refused = false;
    await act(async () => question.answer(true));
    expect(saveSettings).toHaveBeenCalledTimes(3);
    expect(saveSettings.mock.calls[2]).toEqual(saveSettings.mock.calls[0]);
    expect(questions()).toBe(0);
    clearQuestions();
  });
});

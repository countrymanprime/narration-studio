// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { clearToasts, failTwiceMore, fakeClock, toastTexts } from '../../../fixtures/toasts';
import { SettingsFormsProvider, useSettingsForms } from './settingsForms';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.useRealTimers();
});

describe('settings already read that cannot be read again', () => {
  it('are read again by the app itself, and said once it has tried', async () => {
    fakeClock();
    const api = createMockApi();
    const answer = api.settingsForScope.bind(api);
    let failing = false;
    const read = vi.fn(async (scope: 'global' | 'project') => {
      if (failing) throw new Error('the settings file is locked');
      return answer(scope);
    });
    api.settingsForScope = read;
    let forms!: ReturnType<typeof useSettingsForms>;
    const Probe = () => {
      forms = useSettingsForms();
      return null;
    };
    render(
      <ApiProvider api={api}>
        <SettingsFormsProvider onDirtyChange={vi.fn()} registerActions={vi.fn()}>
          <Probe />
        </SettingsFormsProvider>
      </ApiProvider>,
    );
    await act(() => forms.load('global'));
    failing = true;
    await act(() => forms.load('global'));
    await failTwiceMore();
    expect(toastTexts()).toEqual(['Your settings could not be read. The app keeps trying. Reason: the settings file is locked']);
    failing = false;
    const reads = read.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(read.mock.calls.length).toBe(reads + 1);
    expect(toastTexts()).toEqual([]);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../../overlay/overlayService';
import { NoAudioMark } from './NoAudioMark';

const props = { chapterName: 'One', daw: 'REAPER', onReread: () => {} };
const UNREAD = { kind: 'unreadable', reason: 'The tracks could not be read.' } as const;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('NoAudioMark', () => {
  it('says an unreadable reason no toast said in one with no button, and keeps a mark whose dialog has Read again', () => {
    const toast = vi.spyOn(overlay, 'toast');
    const onReread = vi.fn();
    render(<NoAudioMark {...props} onReread={onReread} audio={UNREAD} />);
    expect(toast).toHaveBeenCalledExactlyOnceWith(UNREAD.reason, expect.objectContaining({ tone: 'error' }));
    expect(toast.mock.calls[0]![1]).not.toHaveProperty('action');
    fireEvent.click(screen.getByRole('button', { name: 'Audio not read. Show details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(onReread).toHaveBeenCalledOnce();
  });

  it('says a failed Read again once more, and takes its message away once there is audio', () => {
    const toast = vi.spyOn(overlay, 'toast');
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    const view = render(<NoAudioMark {...props} audio={UNREAD} />);
    view.rerender(<NoAudioMark {...props} audio={UNREAD} rereading />);
    view.rerender(<NoAudioMark {...props} audio={UNREAD} />);
    expect(toast).toHaveBeenCalledTimes(2);
    dismiss.mockClear();
    view.rerender(<NoAudioMark {...props} audio={{ kind: 'ready' }} />);
    expect(dismiss).toHaveBeenCalled();
    expect(view.container.firstChild).toBeNull();
  });

  it('shows nothing and says nothing for a reason a toast already said', () => {
    const toast = vi.spyOn(overlay, 'toast');
    const { container } = render(<NoAudioMark {...props} audio={{ ...UNREAD, told: true }} />);
    expect(container.firstChild).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  it('a mark that comes back is closed', () => {
    const view = render(<NoAudioMark {...props} audio={{ kind: 'empty' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'No audio. Show details' }));
    expect(screen.getByRole('dialog', { name: 'No audio to edit' })).toBeTruthy();
    view.rerender(<NoAudioMark {...props} audio={{ kind: 'ready' }} />);
    view.rerender(<NoAudioMark {...props} audio={{ kind: 'empty' }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

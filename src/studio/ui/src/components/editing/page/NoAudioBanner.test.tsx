// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NoAudioBanner } from './NoAudioBanner';

const props = { chapterName: 'One', daw: 'REAPER', onReread: () => {} };

describe('NoAudioBanner', () => {
  it('shows an unreadable reason no toast said, with Read again', () => {
    const { container } = render(<NoAudioBanner {...props} audio={{ kind: 'unreadable', reason: 'The tracks could not be read.' }} />);
    expect(container.querySelector('#noaudio')).not.toBeNull();
  });

  it('shows nothing for a reason a toast already said, so the title does not move', () => {
    const { container } = render(
      <NoAudioBanner {...props} audio={{ kind: 'unreadable', reason: 'The chapters’ track links could not be read.', told: true }} />,
    );
    expect(container.firstChild).toBeNull();
  });
});

// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditingPageProvider, useEditingPage } from './EditingPageState';
import { marksDoc } from './scriptFixtures';

afterEach(cleanup);

// The range the narrator drew on the waveform stays when the chapter's items arrive (the document only stops saying its tracks are read), and goes when the words moved.
describe('EditingPageProvider keeps a drawn range across the document that only stops reading', () => {
  it('keeps it for the same words, drops it for a document whose words changed', () => {
    const doc = { ...marksDoc(), reading: true };
    const [a, b] = doc.items.map((item) => item.key);
    let page: ReturnType<typeof useEditingPage> | undefined;
    const Probe = () => {
      page = useEditingPage();
      return null;
    };
    const tree = (value: typeof doc) => (
      <EditingPageProvider doc={value}>
        <Probe />
      </EditingPageProvider>
    );
    const view = render(tree(doc));
    act(() => page!.dispatch({ type: 'selectSpan', span: { t0: 1, t1: 2 } as never, anchor: a!, head: b! }));
    expect(page!.state.span).not.toBeNull();
    view.rerender(tree({ ...doc, reading: false }));
    expect(page!.state.span).not.toBeNull();
    view.rerender(tree({ ...doc, reading: false, aligned: !doc.aligned }));
    expect(page!.state.span).toBeNull();
    expect(page!.state.sel).not.toBeNull();
  });

  it('drops it when one item’s time changes, keeps it when only reading changes, and serialises nothing', () => {
    const doc = { ...marksDoc(), reading: true };
    const [a, b] = doc.items.map((item) => item.key);
    const stringify = vi.spyOn(JSON, 'stringify');
    let page: ReturnType<typeof useEditingPage> | undefined;
    const Probe = () => {
      page = useEditingPage();
      return null;
    };
    const tree = (value: typeof doc) => (
      <EditingPageProvider doc={value}>
        <Probe />
      </EditingPageProvider>
    );
    const view = render(tree(doc));
    act(() => page!.dispatch({ type: 'selectSpan', span: { t0: 1, t1: 2 } as never, anchor: a!, head: b! }));
    view.rerender(tree({ ...doc, reading: false }));
    expect(page!.state.span).not.toBeNull();
    const moved = doc.items.map((item, i) => (i === 0 ? { ...item, t0: (item.t0 ?? 0) + 0.5 } : item));
    view.rerender(tree({ ...doc, reading: false, items: moved }));
    expect(page!.state.span).toBeNull();
    expect(stringify).not.toHaveBeenCalled();
    stringify.mockRestore();
  });
});

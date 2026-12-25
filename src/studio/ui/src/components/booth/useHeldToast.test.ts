// #4355: a message held while a start is out comes back after a passing one on its topic, and goes when the start is answered.
import { describe, expect, it } from 'vitest';
import { createOverlayService } from '../../overlay/overlayService';
import { PRESS_NOTE_TOPIC as topic } from './record/pressLimits';
import { VOICE_KEY_START_OUT } from './toastSentences';
import { createHeldToast } from './useHeldToast';

const HELD = 'Waiting for REAPER to start the take.';
const setup = () => {
  const overlay = createOverlayService();
  const held = createHeldToast(overlay);
  const texts = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
  const passes = () => overlay.dismissTopic(topic);
  return { overlay, held, texts, passes };
};

describe('a held message', () => {
  it('is replaced by a newer one on its topic and comes back when that one goes', () => {
    const { overlay, held, texts, passes } = setup();
    held.toast(HELD, { topic, returns: true });
    overlay.toast(VOICE_KEY_START_OUT, { topic });
    expect(texts()).toEqual([VOICE_KEY_START_OUT]);
    passes();
    expect(texts()).toEqual([HELD]);
  });

  it('is not brought back once the narrator dismissed it', () => {
    const { overlay, held, texts, passes } = setup();
    held.toast(HELD, { topic, returns: true });
    passes();
    overlay.toast('Another.', { topic });
    passes();
    expect(texts()).toEqual([]);
  });

  it('follows a message it is told to let be read first', () => {
    const { overlay, held, texts, passes } = setup();
    overlay.toast(VOICE_KEY_START_OUT, { topic });
    held.toast(HELD, { topic, returns: true, after: VOICE_KEY_START_OUT });
    expect(texts()).toEqual([VOICE_KEY_START_OUT]);
    passes();
    expect(texts()).toEqual([HELD]);
  });

  it('released, leaves the message that answered it and takes the ones named with it', () => {
    const { overlay, held, texts } = setup();
    held.toast(HELD, { topic, returns: true });
    overlay.toast('The take you called off did not start.', { topic });
    held.release(topic, [VOICE_KEY_START_OUT]);
    expect(texts()).toEqual(['The take you called off did not start.']);
    held.toast(HELD, { topic, returns: true });
    overlay.toast(VOICE_KEY_START_OUT, { topic });
    held.release(topic, [VOICE_KEY_START_OUT]);
    expect(texts()).toEqual([]);
  });
});

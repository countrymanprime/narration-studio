import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useSharedSave, useUnsavedDraft } from '../../../studio/drafts/unsavedDrafts';
import { usePort } from '../../../ports/usePort';
import { Button } from '../../primitives/Button';
import { HelpButton } from '../../primitives/HelpButton';
import { Field } from '../../primitives/Field';
import { UnreadLine } from '../../layout/UnreadLine';
import { askFocus, type AskedFocus } from '../../../hooks/focusIsLost';
import { overlay } from '../../../overlay/overlayService';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { StatusBadge } from '../../primitives/StatusBadge';
import { useSettingsHost } from '../row/SettingsHost';
import { announceKeyChanged, useMwKeyStatus, useNetwork } from './mwKeyStatus';

const FAILED = {
  save: 'The key was not saved',
  remove: 'The key was not removed',
  test: 'The key could not be tested',
  signup: 'The sign-up page did not open',
};

const ACTION_TOPIC = 'mw-key-action';

/**
 * The body of "Merriam-Webster key": the narrator's own key for online lookups. It goes to the host once and never comes back; this only ever
 * knows whether one is saved, so a saved key shows as dots with Test key and Remove key. Test key asks the host for one plain word. What a
 * lookup sends is said here in plain words.
 */
export function MwKeyBody() {
  const port = usePort('pronunciationOnline');
  const { notify } = useSettingsHost();
  const network = useNetwork();
  const { status, error: readError, reload } = useMwKeyStatus();
  const [draft, setDraft] = useState('');
  // A refused save marks the box until the key is changed.
  const [refused, setRefused] = useState(false);
  const sayUnread = useErrorToast(!status && readError ? `The key’s state could not be read: ${readError}` : '', () => void reload());
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState<'save' | 'remove' | 'test' | 'signup'>();

  // Save key and Remove key replace the controls they were pressed on: the keyboard goes to the first of what came in.
  const box = useRef<HTMLDivElement>(null);
  const swap = useRef<{ ask: AskedFocus; present: boolean }>(undefined);
  const endSwap = () => {
    swap.current?.ask.cancel();
    swap.current = undefined;
  };
  const askForSwap = (present: boolean) => {
    endSwap();
    swap.current = { ask: askFocus(), present };
  };
  useEffect(() => {
    if (busy !== undefined || !swap.current || status?.present !== swap.current.present) return;
    swap.current.ask.give(() => box.current?.querySelector<HTMLElement>('input, button'));
    endSwap();
  }, [status?.present, busy]);
  useEffect(() => endSwap, []);

  const run = async (what: NonNullable<typeof busy>, action: () => Promise<void>): Promise<boolean> => {
    setBusy(what);
    overlay.dismissTopic(ACTION_TOPIC);
    setRefused(false);
    try {
      await action();
      return true;
    } catch (failure) {
      setRefused(what === 'save');
      endSwap();
      // Raised here and not by the page, so a refusal that lands after the narrator left is still told.
      overlay.toast(`${FAILED[what]}: ${apiErrorMessage(failure)}`, { tone: 'error', topic: ACTION_TOPIC });
      return false;
    } finally {
      setBusy(undefined);
    }
  };
  const saveNow = () =>
    run('save', async () => {
      await port.pronunciationOnlineKeySet(draft);
      setDraft('');
      setResult('Key saved.');
      notify('Merriam-Webster key saved.');
      announceKeyChanged();
    });
  const save = useSharedSave(saveNow);
  // A key entered and not yet saved is held text: leaving the page asks first (#3400).
  useUnsavedDraft('mw-key', { dirty: draft.trim() !== '', label: 'the key you entered', save, discard: () => setDraft('') });
  const remove = () =>
    run('remove', async () => {
      await port.pronunciationOnlineKeyClear();
      setResult('');
      notify('Merriam-Webster key removed.');
      announceKeyChanged();
    });
  const test = () =>
    run('test', async () => {
      if (!network) return setResult('Offline: cannot test the key.');
      const answer = await port.pronunciationOnlineLookup('test');
      setResult(answer.cached ? 'The key is saved. This word was answered from this computer, so nothing was sent.' : 'The key works.');
    });

  if (!status) {
    return (
      <UnreadLine
        failed={Boolean(readError)}
        reading="Reading the key’s state…"
        unread="The key’s state is not known."
        retry={() => reload().then(sayUnread)}
      />
    );
  }
  return (
    <div ref={box} className="flex max-w-[60ch] flex-col gap-2">
      {status.present ? (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="success" label="Key saved" />
          <span aria-hidden="true" className="text-[var(--text-muted)]">
            ••••••••••••
          </span>
          <Button variant="secondary" size="sm" pending={busy === 'test'} disabled={busy !== undefined} onClick={() => void test()}>
            Test key
          </Button>
          <Button
            variant="secondary"
            size="sm"
            pending={busy === 'remove'}
            disabled={busy !== undefined}
            onClick={() => {
              askForSwap(false);
              void remove();
            }}
          >
            Remove key
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[14rem] flex-1">
            <Field
              label="Merriam-Webster key"
              value={draft}
              onChange={(value) => {
                setDraft(value);
                setRefused(false);
              }}
              secret
              onEnter={() => {
                // As the Save key button: off with an empty box, and here it says why.
                if (draft.trim() === '') notify('Type or paste your key first.');
                else if (busy === undefined) {
                  askForSwap(true);
                  void save();
                }
              }}
              placeholder="Paste your key here"
              invalid={refused}
              readOnly={busy !== undefined}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            pending={busy === 'save'}
            disabled={draft.trim() === '' || busy !== undefined}
            onClick={() => {
              askForSwap(true);
              void save();
            }}
          >
            Save key
          </Button>
          <Button
            variant="link"
            size="sm"
            pending={busy === 'signup'}
            disabled={busy !== undefined}
            onClick={() => void run('signup', () => port.pronunciationOnlineSignUpOpen())}
          >
            Get a free key
          </Button>
        </div>
      )}
      <span className="flex items-center gap-2">
        <span role="status" className="text-[0.8125rem] text-[var(--text-muted)]">
          {result}
        </span>
        <HelpButton label="About online lookups">
          {`When no dictionary on this computer knows a name, Look up online asks Merriam-Webster. Only the one word you look up is sent, never your text, file names or project. Answers are kept on this computer, so a word is never sent twice.${status.protectedAtRest ? '' : ' On this system the key is kept in a file only your account can read, not in a protected credential store.'}`}
        </HelpButton>
      </span>
    </div>
  );
}

import { useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useSharedSave, useUnsavedDraft } from '../../../studio/drafts/unsavedDrafts';
import { usePort } from '../../../ports/usePort';
import { Button } from '../../primitives/Button';
import { HelpButton } from '../../primitives/HelpButton';
import { Field } from '../../primitives/Field';
import { IconButton } from '../../primitives/IconButton';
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
  // What the last try answered when it failed: the toast says it, and a refused save also marks the box.
  const [error, setError] = useState<{ what: NonNullable<typeof busy>; message: string }>();
  const sayAgain = useErrorToast(error?.message);
  const sayUnread = useErrorToast(!status && readError ? `The key’s state could not be read: ${readError}` : '', () => void reload());
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState<'save' | 'remove' | 'test' | 'signup'>();

  const run = async (what: NonNullable<typeof busy>, action: () => Promise<void>): Promise<boolean> => {
    setBusy(what);
    setError(undefined);
    try {
      await action();
      return true;
    } catch (failure) {
      setError({ what, message: `${FAILED[what]}: ${apiErrorMessage(failure)}` });
      sayAgain();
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
      // As tall as the Retry button whether it is there or not, so a failed read moves nothing.
      <div className="flex min-h-8 items-center gap-2">
        <span className="text-[0.8125rem] text-[var(--text-muted)]">{readError ? 'The key’s state is not known.' : 'Reading the key’s state…'}</span>
        {readError && <IconButton action="retry" size="sm" onClick={() => void reload().then(sayUnread)} />}
      </div>
    );
  }
  return (
    <div className="flex max-w-[60ch] flex-col gap-2">
      {status.present ? (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="success" label="Key saved" />
          <span aria-hidden="true" className="text-[var(--text-muted)]">
            ••••••••••••
          </span>
          <Button variant="secondary" size="sm" pending={busy === 'test'} disabled={busy !== undefined} onClick={() => void test()}>
            Test key
          </Button>
          <Button variant="secondary" size="sm" pending={busy === 'remove'} disabled={busy !== undefined} onClick={() => void remove()}>
            Remove key
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[14rem] flex-1">
            <Field
              label="Merriam-Webster key"
              value={draft}
              onChange={setDraft}
              secret
              onEnter={() => {
                // As the Save key button: off with an empty box, and here it says why.
                if (draft.trim() === '') notify('Type or paste your key first.');
                else if (busy === undefined) void save();
              }}
              placeholder="Paste your key here"
              invalid={error?.what === 'save'}
              readOnly={busy !== undefined}
            />
          </div>
          <Button variant="secondary" size="sm" pending={busy === 'save'} disabled={draft.trim() === '' || busy !== undefined} onClick={() => void save()}>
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

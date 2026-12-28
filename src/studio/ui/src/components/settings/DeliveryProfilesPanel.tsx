import { isolatedIfRtl } from '../../visibleText';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import type { DeliveryProfile, DeliveryProfileEdit, DeliveryProfileRef, DeliveryProfilesState } from '../../types';
import { Button } from '../primitives/Button';
import { IconButton } from '../primitives/IconButton';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { Select } from '../primitives/Select';
import { type Notify, retryAction } from '../primitives/Toast';
import { StatusBadge } from '../primitives/StatusBadge';
import { HelpButton } from '../primitives/HelpButton';
import { useErrorToast } from '../../hooks/useErrorToast';
import { overlay } from '../../overlay/overlayService';
import { deliveryProfileKey, deliveryProfileTitle } from '../master/deliveryProfile';
import { DeliveryProfileEditor } from './DeliveryProfileEditor';
import { handFocusAfterPress, isSecondClick } from '../primitives/echoGuard';
import { UnreadLine } from '../layout/UnreadLine';
import { plural } from '../../plural';
import { SaveTimeout, withinSaveLimit } from '../../studio/drafts/unsavedDrafts';
import { useCloseWhenEnded, useRequestOut } from '../../hooks/useRequestOut';

/** A select option's value: a built-in at its version, a custom profile by its id alone (it always judges with its latest revision). */
export const optionValue = (ref: DeliveryProfileRef | DeliveryProfile) =>
  'builtIn' in ref ? (ref.builtIn ? `${ref.id}@${ref.version}` : ref.id) : ref.version ? `${ref.id}@${ref.version}` : ref.id;

/** How many of a custom profile's numbers differ from the built-in it is based on, and how many rules are off. */
function differences(profile: DeliveryProfile, base?: DeliveryProfile) {
  let numbers = 0;
  for (const rule of profile.rules) {
    const original = base?.rules.find((candidate) => candidate.id === rule.id);
    if (!original) continue;
    if (original.min !== rule.min) numbers += 1;
    if (original.max !== rule.max) numbers += 1;
  }
  return { numbers, off: profile.rules.filter((rule) => rule.off).length };
}

function describe(profile: DeliveryProfile, base?: DeliveryProfile): string {
  if (profile.builtIn) {
    const host = profile.source.url ? ` · from ${new URL(profile.source.url).host}, read ${profile.source.readOn}` : '';
    return `Built in · read-only · ${plural(profile.rules.length, 'rule')}${host}`;
  }
  const { numbers, off } = differences(profile, base);
  return [
    'Custom',
    profile.note ? profile.note.replace(/\.$/, '').replace(/^Moved/, 'moved') : '',
    base ? `based on ${deliveryProfileTitle(base)}` : '',
    `revision ${profile.revision}`,
    numbers > 0 ? `${plural(numbers, 'number')} changed` : '',
    off > 0 ? `${plural(off, 'rule')} off` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export const DELIVERY_PROFILES_CHANGED = 'narration:delivery-profiles-changed';
const CHANGED = DELIVERY_PROFILES_CHANGED;

// Several rows of Settings read the profiles at once, so one topic says a failed read once, whichever of them asked; it goes with the last of them.
const READ_TOPIC = 'delivery-profiles-read';
// A refused action's message goes once an action succeeds.
const ACTION_TOPIC = 'delivery-profiles-action';
let readers = 0;
// Every row's read, so a Retry in one row reads again for all of them.
const loaders = new Set<() => Promise<void>>();
const readAll = () => Promise.all([...loaders].map((load) => load()));
const sayUnread = (why: string) =>
  overlay.toast(`The delivery profiles could not be read: ${why}`, {
    tone: 'error',
    topic: READ_TOPIC,
    action: retryAction(() => window.dispatchEvent(new Event(CHANGED))),
  });

/**
 * The delivery profiles as the host answers them, and every action on them: choose the Global default, duplicate, edit, delete. Each action
 * answers with the profiles again and tells the other users of this hook on the page (the project's choice, the default, the list are separate
 * rows of Settings) to read again. The editor and the delete question are state here, drawn by `ProfileDialogs`.
 */
export function useDeliveryProfiles(notify: Notify) {
  const api = useApi();
  const requests = useRequestOut(api);
  const [state, setState] = useState<DeliveryProfilesState>();
  const [loadError, setLoadError] = useState<string>();
  // What is running: the key of the profile being copied, so its button keeps the keyboard, or '' for every other action.
  const [running, setRunning] = useState<string>();
  const busy = running !== undefined;
  const [editing, setEditing] = useState<DeliveryProfile>();
  const [editError, setEditError] = useState<string>();
  const [deleting, setDeleting] = useState<DeliveryProfile>();

  // Each read of the profiles takes a number, and only the latest read's answer is drawn: a slow read that is overtaken (or one that began before a save landed) would put a row back
  // at an older revision (#3461 round 10 P2).
  const reads = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    readers += 1;
    return () => {
      mounted.current = false;
      readers -= 1;
      if (readers === 0) overlay.dismissTopic(READ_TOPIC);
    };
  }, []);
  /** The read failed: the toast has Retry while there is something here for it to fill. */
  const failed = useCallback((why: string) => {
    setLoadError(why);
    if (mounted.current) sayUnread(why);
  }, []);
  const load = useCallback((): Promise<void> => {
    const mine = ++reads.current;
    return api
      .deliveryProfiles()
      .then((next) => {
        if (mine !== reads.current) return;
        setState(next);
        setLoadError(undefined);
        overlay.dismissTopic(READ_TOPIC);
      })
      .catch((error) => {
        if (mine === reads.current) failed(apiErrorMessage(error));
      });
  }, [api, failed]);
  useEffect(() => {
    void load();
    window.addEventListener(CHANGED, load);
    loaders.add(load);
    return () => {
      window.removeEventListener(CHANGED, load);
      loaders.delete(load);
    };
  }, [load]);

  /** Runs an action that changed the profiles: tells the other users of this hook to read again, and shows a refusal as a toast. */
  const run = async (refusal: string, action: () => Promise<void>, key = '') => {
    setRunning(key);
    try {
      await action();
      overlay.dismissTopic(ACTION_TOPIC);
      window.dispatchEvent(new Event(CHANGED));
    } catch (error) {
      notify(`${refusal}: ${apiErrorMessage(error)}`, 'error', undefined, undefined, undefined, ACTION_TOPIC);
    } finally {
      setRunning(undefined);
    }
  };

  const byKey = (key?: string) => state?.profiles.find((profile) => deliveryProfileKey(profile) === key);
  const baseOf = (profile: DeliveryProfile) => (profile.basedOn ? byKey(profile.basedOn) : undefined);
  const usedBy = (profile: DeliveryProfile) => {
    if (!state) return [];
    const globalProfile = state.profiles.find((candidate) => optionValue(candidate) === optionValue(state.globalDefault));
    return [
      globalProfile && deliveryProfileKey(globalProfile) === deliveryProfileKey(profile) ? 'Global default' : '',
      state.hasProject && state.projectChoice && optionValue(state.projectChoice) === optionValue(profile) ? 'This project' : '',
    ].filter(Boolean);
  };

  const chooseDefault = (value: string) =>
    run('The default profile was not changed', async () => {
      const profile = state?.profiles.find((candidate) => optionValue(candidate) === value);
      if (!profile) return;
      setState(await api.deliverySelectProfile('global', profile.id, profile.builtIn ? profile.version : ''));
      notify(`The Global default is now ${isolatedIfRtl(deliveryProfileTitle(profile), 'ltr')}.`);
    });
  /** The project's own choice (the Delivery page's profile card saves it the same way). */
  const chooseProject = (profile: DeliveryProfile) =>
    run('The delivery profile was not changed', async () => {
      setState(await api.deliverySelectProfile('project', profile.id, profile.builtIn ? profile.version : ''));
    });
  /** Copies a profile; `edit` opens the copy in the editor at once. */
  const duplicate = (profile: DeliveryProfile, edit = true) =>
    run(
      'The profile was not duplicated',
      async () => {
        const copy = await api.deliveryDuplicateProfile(profile.id, profile.builtIn ? profile.version : '');
        // The copy was made: a list that cannot be read now is the read's own failure, said by the reread that follows.
        await api.deliveryProfiles().then(setState, () => undefined);
        // The profile name field is a plain input (left to right), so the toast draws the name the same way (#4129).
        notify(`Duplicated as "${isolatedIfRtl(copy.name, 'ltr')}".`);
        if (edit) {
          setEditError(undefined);
          setEditing(copy);
        }
      },
      deliveryProfileKey(profile),
    );
  const edit = (profile: DeliveryProfile) => {
    setEditError(undefined);
    setEditing(profile);
  };
  // A save that went past the limit with no answer is still out, kept by the profile it was for: pressing Save again for that profile sends nothing, and when the first one lands late it
  // is adopted. Another profile's Save is not held by it (#3461 round 7 BR3, round 9).
  const lateSaves = useRef(new Map<string, Promise<DeliveryProfile>>());
  /** A save that took: the list is read again in the background (the save is done, so a slow read must not hold the editor), and the editor is told which profile it now is. */
  const saved = (profile: DeliveryProfile) => {
    setEditError(undefined);
    // The editor closes itself when nothing was typed since the save was sent, and stays open on what is there when something was (#3461 round 7 BR1).
    setEditing((current) => (current?.id === profile.id ? profile : current));
    notify(`Saved "${isolatedIfRtl(profile.name, 'ltr')}", revision ${profile.revision}.`);
    // The row shows the profile as saved at once, so a read that fails cannot leave it at the old revision.
    setState((current) => current && { ...current, profiles: current.profiles.map((row) => (row.id === profile.id ? profile : row)) });
    // The other users of this hook read again first (this one too: its read is then overtaken by the read below, which is the one that says when it fails).
    window.dispatchEvent(new Event(CHANGED));
    const mine = ++reads.current;
    void withinSaveLimit(api.deliveryProfiles())
      .then((next) => {
        if (mine !== reads.current) return;
        setState(next);
        setLoadError(undefined);
        overlay.dismissTopic(READ_TOPIC);
      })
      .catch((error) => {
        if (mine !== reads.current) return;
        failed(error instanceof SaveTimeout ? 'the host did not answer' : apiErrorMessage(error));
      });
  };
  const save = (change: DeliveryProfileEdit) => {
    if (lateSaves.current.has(change.id)) {
      notify('Your first save of this profile is still waiting for an answer. The editor updates when it lands.');
      return false;
    }
    void (async () => {
      setRunning('');
      const call = api.deliverySaveProfile(change);
      try {
        // A save the host never answers gives the editor back at the limit, with the typed numbers kept: the editor ignores every way out while a save is out (#3461 round 7 BR2).
        saved(await withinSaveLimit(call));
      } catch (error) {
        if (error instanceof SaveTimeout) {
          lateSaves.current.set(change.id, call);
          call.then(
            (profile) => {
              if (lateSaves.current.get(change.id) !== call) return;
              lateSaves.current.delete(change.id);
              saved(profile);
            },
            () => {
              if (lateSaves.current.get(change.id) === call) lateSaves.current.delete(change.id);
            },
          );
          setEditError('The save did not finish. What you typed is still here.');
        } else setEditError(`The profile was not saved: ${apiErrorMessage(error)}`);
      } finally {
        setRunning(undefined);
      }
    })();
    return true;
  };
  const remove = (profile: DeliveryProfile) =>
    run('The profile was not deleted', async () => {
      setState(await requests.during(`profile-delete:${profile.id}`, () => api.deliveryDeleteProfile(profile.id)));
      setDeleting(undefined);
      notify(`Deleted "${isolatedIfRtl(profile.name, 'ltr')}".`);
    });

  return {
    state,
    loadError,
    load,
    busy,
    running,
    /** Whether a delete of this profile is still out, sent by this panel or one drawn before it (#4972). */
    requests,
    editing,
    setEditing,
    editError,
    deleting,
    setDeleting,
    byKey,
    baseOf,
    usedBy,
    chooseDefault,
    chooseProject,
    duplicate,
    edit,
    save,
    remove,
  };
}
export type DeliveryProfilesController = ReturnType<typeof useDeliveryProfiles>;

/** What stands in for the profiles while they are read or could not be, or `null` once there is a state to draw. The failure itself is a toast. */
export function ProfilesGate({ ctl }: { ctl: DeliveryProfilesController }) {
  if (ctl.state) return null;
  return <UnreadLine failed={Boolean(ctl.loadError)} reading="Reading the delivery profiles…" unread="No delivery profiles to show." retry={readAll} />;
}

/** The profile editor and the delete question, when one is open. */
function ProfileDialogs({ ctl, afterDelete }: { ctl: DeliveryProfilesController; afterDelete: () => HTMLElement | null }) {
  const { editing, deleting } = ctl;
  const held = deleting && !ctl.busy ? [`profile-delete:${deleting.id}`].filter(ctl.requests.isOut) : [];
  useCloseWhenEnded(ctl.requests, held, () => ctl.setDeleting(undefined));
  return (
    <>
      {editing && (
        <DeliveryProfileEditor
          profile={editing}
          base={ctl.baseOf(editing)}
          pending={ctl.busy}
          error={ctl.editError}
          onCancel={() => ctl.setEditing(undefined)}
          onSave={ctl.save}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete "${deleting.name}"?`}
          body="A project that chose it is judged against the Global default from then on. This cannot be undone."
          confirmLabel="Delete profile"
          confirmVariant="danger"
          pending={ctl.busy}
          blocked={held.length > 0 ? 'This profile is still being deleted.' : ''}
          returnFocus={afterDelete}
          confirm={() => void ctl.remove(deleting)}
          cancel={() => ctl.setDeleting(undefined)}
        />
      )}
    </>
  );
}

/** The select for the Global default profile, every project that has not chosen its own is judged against it. */
export function DefaultProfileSelect({ ctl, label = 'Default delivery profile' }: { ctl: DeliveryProfilesController; label?: string }) {
  const { state } = ctl;
  useErrorToast(state?.notice);
  if (!state) return <ProfilesGate ctl={ctl} />;
  const options = state.profiles.map((profile) => ({
    value: optionValue(profile),
    label: `${deliveryProfileTitle(profile)} · ${profile.builtIn ? 'built in' : 'custom'}`,
  }));
  return (
    // What the host could not read lasts, so a badge beside the select keeps it after the toast has gone.
    // The badge goes under the select where there is no room beside it, so the select keeps its width.
    <div className="flex w-full flex-wrap items-center gap-2">
      <div className="w-full max-w-md min-w-0">
        <Select
          label={label}
          value={optionValue(state.globalDefault)}
          onChange={(value) => void ctl.chooseDefault(value)}
          options={options}
          disabled={ctl.busy}
          fullWidth
        />
      </div>
      {state.notice && (
        <span className="flex items-center gap-2">
          <StatusBadge tone="warning" label="Profile problem" />
          <HelpButton label="What is wrong with the delivery profiles">{state.notice}</HelpButton>
        </span>
      )}
    </div>
  );
}

/**
 * The custom profiles as a short list (the built-ins are the ones to copy from): each with what it is based on and what uses it, and Duplicate,
 * Edit and Delete as icon buttons. A built-in is copied with "Duplicate <name>" below the list.
 */
export function CustomProfileList({ ctl }: { ctl: DeliveryProfilesController }) {
  const { state, busy } = ctl;
  const box = useRef<HTMLDivElement>(null);
  // The row whose Delete was pressed: once it has gone, the Delete of the row in its place, else the one above, else the first Duplicate.
  const deletedAt = useRef(0);
  const afterDelete = () => {
    const rows = box.current?.querySelectorAll<HTMLElement>('[data-profile-delete]');
    return rows?.[deletedAt.current] ?? rows?.[deletedAt.current - 1] ?? box.current?.querySelector<HTMLElement>('[data-profile-duplicate]') ?? null;
  };
  // Duplicate keeps the keyboard while it works, so the second press of a double press would make a second copy.
  const duplicateOnce = (event: MouseEvent<HTMLButtonElement>, profile: DeliveryProfile) => {
    if (isSecondClick(event)) return;
    handFocusAfterPress(event.currentTarget);
    void ctl.duplicate(profile, false);
  };
  if (!state) return <ProfilesGate ctl={ctl} />;
  const custom = state.profiles.filter((profile) => !profile.builtIn);
  const builtIns = state.profiles.filter((profile) => profile.builtIn);
  return (
    <div ref={box} className="flex w-full flex-col gap-2">
      {custom.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {custom.map((profile, index) => {
            const users = ctl.usedBy(profile);
            return (
              // The name and its description on the left, the three buttons as one group at the top right, never split across lines (XSE1-9).
              <li key={profile.id} data-profile={profile.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <b>{profile.name}</b>
                  <span className="text-[0.8125rem] text-[var(--text-muted)]">
                    {describe(profile, ctl.baseOf(profile))}
                    {users.length > 0 ? ` · used by ${users.join(' and ').toLowerCase()}` : ''}
                  </span>
                </span>
                <span className="flex flex-none items-center gap-2">
                  <IconButton
                    action="copy"
                    label={`Duplicate ${profile.name}`}
                    size="sm"
                    pending={ctl.running === deliveryProfileKey(profile)}
                    disabled={busy}
                    onClick={(event) => duplicateOnce(event, profile)}
                  />
                  <IconButton action="edit" label={`Edit ${profile.name}`} size="sm" disabled={busy} onClick={() => ctl.edit(profile)} />
                  <IconButton
                    action="delete"
                    label={`Delete ${profile.name}`}
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    data-profile-delete
                    onClick={() => {
                      deletedAt.current = index;
                      ctl.setDeleting(profile);
                    }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="text-[0.8125rem] text-[var(--text-muted)]">No custom profiles. Duplicate a built-in profile to make one.</span>
      )}
      <div className="flex flex-wrap gap-2">
        {builtIns.map((profile) => (
          <Button
            key={profile.id}
            data-profile-duplicate
            variant="secondary"
            size="sm"
            pending={ctl.running === deliveryProfileKey(profile)}
            disabled={busy}
            onClick={(event) => duplicateOnce(event, profile)}
          >
            Duplicate {profile.name}
          </Button>
        ))}
      </div>
      <ProfileDialogs ctl={ctl} afterDelete={afterDelete} />
    </div>
  );
}

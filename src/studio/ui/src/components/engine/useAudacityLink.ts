import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudacityLink, DawKind } from '../../api/contracts/daw';
import { useDawKind } from '../../useDawKind';
import { readableFailure } from '../../api/errorMessage';
import { usePort } from '../../ports/usePort';
import { onEngineChanged } from '../settings/data/engineSignal';
import { useProjectDaw, useProjectDawChoice } from '../settings/data/useProjectDaw';

export type AudacityLinkView = {
  /** The host's last answer; undefined until the first read, or when it failed. */
  link?: AudacityLink;
  /** Why the state could not be read, in a sentence. */
  error?: string;
  /** When the answer arrived: the clock "last heard N s ago" counts from, so a quiet host shows its age instead of a stale fact. */
  receivedAt?: number;
  /** Asks Audacity now (the Check again button) and resolves once the answer is in. */
  /** Asks Audacity now; resolves true when it was read, false when the read failed (the failure is in `error`). */
  check: () => Promise<boolean>;
  /** Adopts an answer a binding returned (a link or an unlink), without another read. */
  adopt: (next: AudacityLink) => void;
};

/**
 * The Audacity link state: read once on mount, pushed by the host's audacity_link_changed event, and read again when the window gets focus
 * back, when "Record with" is changed (`chosen` follows the project's choice at once, not at the host's next poll) and when another project
 * is attached. The host asks Audacity every 2 s while the project records with it; nothing here polls. A project that does not record with
 * Audacity answers `chosen: false` and nothing else is read from Audacity. Not `enabled` (a page that reads it only once a menu opens), it reads and
 * listens to nothing.
 */
export function useAudacityLink(enabled = true): AudacityLinkView {
  const port = usePort('audacityLink');
  const system = usePort('system');
  const [link, setLink] = useState<AudacityLink>();
  const [error, setError] = useState<string>();
  const [receivedAt, setReceivedAt] = useState<number>();
  const live = useRef(true);
  // The newest answer wins: a read that answers after a newer read, a pushed state or a Check again is ignored, whether it answers or fails.
  const newest = useRef(0);

  const apply = useCallback((next: AudacityLink) => {
    if (!live.current) return;
    setLink(next);
    setError(undefined);
    setReceivedAt(Date.now());
  }, []);
  // An answer from outside a read (the host's push, a link, an unlink) is newer than any read still on its way.
  const adopt = useCallback(
    (next: AudacityLink) => {
      newest.current += 1;
      apply(next);
    },
    [apply],
  );
  const fail = useCallback((failure: unknown) => {
    if (live.current) setError(`How Audacity is doing could not be read: ${readableFailure(failure, 'no reason was given')}`);
  }, []);

  const read = useCallback(() => {
    const mine = ++newest.current;
    return port.audacityLink().then(
      (next) => mine === newest.current && apply(next),
      (failure: unknown) => mine === newest.current && fail(failure),
    );
  }, [port, apply, fail]);
  const check = useCallback(() => {
    const mine = ++newest.current;
    return port.audacityLinkCheck().then(
      (next) => {
        if (mine === newest.current) apply(next);
        return true;
      },
      (failure: unknown) => {
        if (mine === newest.current) fail(failure);
        return false;
      },
    );
  }, [port, apply, fail]);

  useEffect(() => {
    if (!enabled) return;
    live.current = true;
    void read();
    const unsubscribe = port.subscribeAudacityLink(adopt);
    const onFocus = () => void read();
    window.addEventListener('focus', onFocus);
    const stopEngine = onEngineChanged(() => void read());
    // Another project: the last project's link (its `chosen` above all) is not kept for it, so a re-read that fails leaves the failure and no old state.
    const stopAttach = system.subscribeProjectAttach(() => {
      newest.current += 1;
      setLink(undefined);
      setReceivedAt(undefined);
      void read();
    });
    return () => {
      live.current = false;
      unsubscribe();
      stopEngine();
      stopAttach();
      window.removeEventListener('focus', onFocus);
    };
  }, [port, system, read, adopt, enabled]);

  return { link, error, receivedAt, check, adopt };
}

/**
 * Whether this project records with Audacity, and whether that is known yet. The tool is the project's choice (the one holder behind the header chip,
 * the Booth and Settings), never the link's `chosen` alone: a link read that failed or is late must not turn an Audacity project into REAPER's panel.
 * The link stands in only when no choice has been read (or no project is open). `known` is false until the choice or the link has answered (or failed),
 * so a panel does not ask REAPER for tracks of a project it cannot yet tell is Audacity's.
 */
export function useAudacityProject(view: AudacityLinkView): { forAudacity: boolean; known: boolean } {
  const choice = useProjectDawChoice();
  return { forAudacity: useProjectTool(view) === 'Audacity', known: choice !== undefined || view.link !== undefined || view.error !== undefined };
}

/**
 * The tool this project records with: the one projection the header chip, the chapter-sync dialog, the engine panel and the tools menu all use.
 * The project's choice (the one holder) names it; until a read has succeeded, or with no project open, the Audacity link's `chosen` (the host's
 * own project kind) stands in, and then the capability report's tool. So no two screens can call one project different tools.
 */
export function useProjectTool(view: AudacityLinkView): DawKind | '' {
  const dawKind = useDawKind();
  return useProjectDaw((view.link?.chosen ? 'Audacity' : dawKind) ?? '') as DawKind | '';
}

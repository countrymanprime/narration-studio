import { useEffect, useRef } from 'react';
import type { CommandId } from './commands.catalog';
import { useCommandRegistry, type CommandClaims, type CommandHandlerEvent } from './router';

/**
 * Attaches behaviour to a catalog command (Solution Detail, docs/architecture/studio-shell-and-registries.md): a feature calls this instead of
 * adding its own `keydown` listener. `enabled` mirrors the old per-listener conditions (`playPauseDisabled`, and so
 * on) without the feature ever touching the event itself. Throws for an id its `<CommandRouter>` does not carry - a
 * typo here is a bug, not a shortcut that silently never fires. Checked against the enclosing router's own catalog
 * (not a fixed import), so `main.tsx`'s real `<CommandRouter>` checks against `COMMAND_CATALOG` while a test's
 * `<CommandRouter catalog={...}>` checks against its own fixture.
 *
 * `claims` is for a command whose catalogue row says `beatsFocus` (`takeKeys.ts`): it answers, for a gesture as the capture phase sees it, whether the command takes the key before
 * any focused control has acted on it. Any other command's `claims` is never asked.
 */
export function useCommand(id: CommandId, handler: (event: CommandHandlerEvent) => void, enabled = true, claims?: CommandClaims): void {
  const registry = useCommandRegistry();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const claimsRef = useRef(claims);
  claimsRef.current = claims;
  const hasClaims = claims !== undefined;
  const known = registry.catalog.some((command) => command.id === id);
  useEffect(() => {
    if (!enabled || !known) return undefined;
    return registry.register(id, (event) => handlerRef.current(event), hasClaims ? (event) => claimsRef.current?.(event) ?? null : undefined);
  }, [registry, id, enabled, known, hasClaims]);
  if (!known) throw new Error(`useCommand("${id}"): no such command in commands.catalog.ts.`);
}

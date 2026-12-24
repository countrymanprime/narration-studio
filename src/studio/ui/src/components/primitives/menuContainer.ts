import { useCallback, useState } from 'react';

// Where a menu's popup is portalled (#4374): into the <main> its trigger is in, so it sits inside a landmark, as `ContextMenu`'s
// does. A menu in a dialog or a slide-over has no <main> around it and stays in <body>, outside what a modal hides.
// Looked up as it opens: the trigger need not be in the document when the menu is first drawn.
export function useMenuContainer() {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [container, setContainer] = useState<HTMLElement>();
  const place = useCallback(() => setContainer(trigger?.closest('main') ?? undefined), [trigger]);
  return { triggerRef: setTrigger, container, place };
}

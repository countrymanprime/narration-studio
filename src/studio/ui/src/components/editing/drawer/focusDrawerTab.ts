/** The drawer's selected tab. */
export const drawerTab = (): HTMLElement | null => document.querySelector<HTMLElement>('#drawer [role="tab"][aria-selected="true"]');

/** Focuses the drawer's selected tab: a control of the drawer's sections that takes no page key, for a press whose own control has gone. */
export function focusDrawerTab(): void {
  drawerTab()?.focus();
}

/** Ctrl+Enter (Cmd+Enter on a Mac) in a note's box saves it; Enter alone stays a new line. A held key saves once. */
export function savesOnCtrlEnter(
  event: { key: string; ctrlKey: boolean; metaKey: boolean; repeat: boolean; preventDefault: () => void },
  save: () => void,
): void {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  if (!event.repeat) save();
}

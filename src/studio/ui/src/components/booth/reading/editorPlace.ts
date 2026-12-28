import { restAt } from './useBrowseView';

/**
 * Where a text editor over the Booth's text may stand (#4742): never above the top of the text's box, and while a take or cold read runs, above the
 * line the word being read rests on, over text already read.
 */
export function editorPlace(reading: boolean): { top: number; above?: number } {
  const box = document.querySelector<HTMLElement>('[data-booth-text]');
  if (!box) return { top: 0 };
  const view = box.getBoundingClientRect();
  if (!reading) return { top: view.top };
  const word = box.querySelector<HTMLElement>('[data-current]');
  const rest = view.top + restAt(box.clientHeight, word?.offsetHeight ?? 0);
  const at = word?.getBoundingClientRect().top;
  // At the start of a chapter the word can stand higher than where it will rest.
  return { top: view.top, above: at !== undefined && at > view.top && at < rest ? at : rest };
}

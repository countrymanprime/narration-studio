/** A level match still out, for `useRequestOut`: by project too, because chapter ids are the same in every project. */
export const levelMatchKey = (project: string | null, chapterId: string): string => `level-match:${project ?? ''}:${chapterId}`;

export const LEVELS_STILL_OUT = 'This chapter’s levels are still being matched.';

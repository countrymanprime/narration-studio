/** Where a "fix the credits" link lands: the Narrator name row when the name is the only thing missing (it is filled there, not in the credits editor), else Credits. */
export const creditsFixAnchor = (unresolved: readonly string[]): 'narrator' | 'credits' =>
  unresolved.length > 0 && unresolved.every((token) => token === 'Narrator') ? 'narrator' : 'credits';

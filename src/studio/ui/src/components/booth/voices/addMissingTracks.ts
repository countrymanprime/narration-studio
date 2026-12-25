/**
 * Adds the tracks a chapter's characters lack, one after another: a Narrator first when the folder has none, then one per character, stopping
 * at the first the host refuses (`add` answers nothing). The Booth's "Create tracks" and the Voices card's "No track" row both do it (#4228).
 */
export async function addMissingTracks<T>(
  people: ReadonlyArray<{ id: string; name: string }>,
  hasNarrator: boolean,
  add: (name: string, characterIds: string[]) => Promise<T | undefined>,
): Promise<{ made: Array<{ name: string; answer: T }>; failed?: string }> {
  const wanted = [...(hasNarrator ? [] : [{ name: 'Narrator', ids: [] }]), ...people.map((person) => ({ name: person.name, ids: [person.id] }))];
  const made: Array<{ name: string; answer: T }> = [];
  for (const { name, ids } of wanted) {
    const answer = await add(name, ids);
    if (answer === undefined) return { made, failed: name };
    made.push({ name, answer });
  }
  return { made };
}

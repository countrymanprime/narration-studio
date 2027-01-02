import { suggestUnknownSpeakers, type SpeakerFallbackSetting } from './speakerFallbackFake';
// The mock host (mockApi.ts): the Story Bible.
import type { MergeEvents } from './mergeEvents';
import { parseWireJson } from '../wire/parseWire';
import { guidePropertiesSchema } from '../schemas/storyBible';
import { NARRATION_PICK } from '../contracts/storyBible';
import type { CueSpeaker, GuideEntity, GuidePronunciation, GuideProperty, GuideType, NarrationApi } from '../../types';
import { GUIDE_TYPE_COLOURS } from '../contracts/storyBible';
import { wireClone } from '../mockFixtures';
import { type MockApiSeed, type MockState, wireContext } from './state';
import { type AssetsMock, MOCK_ASSET_ROOT } from './assets';

/** What the sidecar does with the `properties` value of an edit: a JSON list of pairs, a name on every one and no name twice (whatever its case). */
function parseMockProperties(text: string): GuideProperty[] {
  const seen = new Set<string>();
  return parseWireJson(guidePropertiesSchema, text, wireContext('mock properties')).map((row, index) => {
    const key = row.key.trim();
    if (!key) throw new Error(`Property ${index + 1} has no name.`);
    if (seen.has(key.toLowerCase())) throw new Error(`There are two properties named '${key}'; give each a different name.`);
    seen.add(key.toLowerCase());
    return { key, value: row.value.trim() };
  });
}

/**
 * A real 22.05 kHz mono WAV. The Story Bible preview hook rejects an empty payload (the host never sends one), so the mock must send audio.
 * A 1.2 s quiet tone, long enough that the button shows "playing" (Pause) before it ends: a 5 ms clip made Play preview look like it did nothing (#3339). */
function previewWavBase64(): string {
  const rate = 22050;
  const count = Math.round(rate * 1.2);
  const bytes = new Uint8Array(44 + count * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((char, k) => view.setUint8(at + k, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, count * 2, true);
  for (let k = 0; k < count; k += 1)
    view.setInt16(44 + k * 2, Math.round(Math.sin((2 * Math.PI * 330 * k) / rate) * 1500 * Math.min(1, k / 800, (count - k) / 800)), true);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
}
export const MOCK_PREVIEW_WAV_BASE64 = previewWavBase64();

// A pronunciation the narrator typed: `manual`, or `user` in a file written before it.
const isUser = (value: { source?: string }) => value.source === 'user' || value.source === 'manual';

function setPronunciation(prior: GuidePronunciation, next: GuidePronunciation): GuidePronunciation {
  const value: GuidePronunciation = { ipa: next.ipa, source: next.source, confidence: next.confidence, chosen: next.chosen };
  if (prior.status) value.status = prior.status === 'author_confirmed' && prior.ipa !== next.ipa ? 'researched' : prior.status;
  if (prior.note) value.note = prior.note;
  if (prior.ipa && isUser(prior) !== isUser(next)) value.alternate = { ipa: prior.ipa, source: prior.source, confidence: prior.confidence };
  else if (prior.alternate) value.alternate = prior.alternate;
  return value;
}

/** The types of a Story Bible without a list of its own (manuscript_guide.py DEFAULT_TYPES). */
const MOCK_DEFAULT_TYPES: GuideType[] = [
  { name: 'Character', colour: 'green', speaks: true },
  { name: 'Place', colour: 'blue', speaks: false },
  { name: 'Organization', colour: 'violet', speaks: false },
  { name: 'Lore', colour: 'amber', speaks: false },
  { name: 'Item', colour: 'teal', speaks: false },
  { name: 'Event', colour: 'rose', speaks: false },
];

/** The sidecar's check of a type's name (manuscript_guide.py _type_name and _refuse_taken). */
function mockTypeName(types: GuideType[], value: string, keep?: GuideType): string {
  const name = value.trim();
  if (!name || name.length > 40 || /[\r\n\0]/.test(name)) throw new Error("A type's name is one line of 1 to 40 characters.");
  if (name === 'Needs Review' || name === 'Draft') throw new Error(`${name} is kept for the Story Bible's own use; give the type another name.`);
  if (types.some((row) => row !== keep && row.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`There is a type named '${name}' already; give the type a new name.`);
  return name;
}

export function createStoryBibleMock(
  s: MockState,
  initial: MockApiSeed,
  manuscriptReady: Promise<void>,
  { ttsInstalled, mockVoiceIdentity, mockVoice }: Pick<AssetsMock, 'ttsInstalled' | 'mockVoiceIdentity' | 'mockVoice'>,
  merges?: MergeEvents,
  /** The narrator's settings for the local model, read at each run; absent, no model is asked. */
  speakerFallback?: () => SpeakerFallbackSetting,
) {
  // The sidecar's rules (manuscript_guide.py set_pronunciation): the narrator's own and a dictionary's pronunciation sit
  // side by side, the one not in use kept as the alternate; an author confirmation is withdrawn when the IPA in use changes.
  const changePronunciation = (id: string, aliasIndex: number | undefined, change: (prior: GuidePronunciation) => GuidePronunciation) => {
    const entity = s.entities.find((row) => row.id === id);
    if (!entity) throw new Error('Entity not found.');
    if (entity.locked) throw new Error('This entity is locked. Unlock it before editing.');
    if (aliasIndex !== undefined && !entity.aliases[aliasIndex]) throw new Error('Alias index out of range.');
    const prior = aliasIndex === undefined ? entity.pronunciation : entity.aliases[aliasIndex].pronunciation;
    const value = change(prior);
    updateEntity(id, (row) =>
      aliasIndex === undefined
        ? { ...row, pronunciation: value }
        : { ...row, aliases: row.aliases.map((alias, index) => (index === aliasIndex ? { ...alias, pronunciation: value } : alias)) },
    );
  };
  let mergeCount = 0;
  let mergeUndo: Array<{ undoId: string; sourceId: string; targetId: string; before: GuideEntity[]; after: GuideEntity[] }> = [];
  // Like the host (`guide.Service.RemoveAlias`): each removed name is kept with its place until it is put back.
  const removedNames = new Map<string, { id: string; index: number; alias: GuideEntity['aliases'][number] }>();
  let removedCount = 0;
  const updateEntity = (id: string, change: (entity: GuideEntity) => GuideEntity) => {
    s.entities = s.entities.map((entity) => (entity.id === id ? change(entity) : entity));
  };
  // The review flags and speaker colour calls (SNB-3b, SNB-4b), refused on a locked entry like every edit.
  const editableEntity = (id: string): GuideEntity => {
    const entity = s.entities.find((row) => row.id === id);
    if (!entity) throw new Error('Entity not found.');
    if (entity.locked) throw new Error('This entity is locked. Unlock it before editing.');
    return entity;
  };
  let types: GuideType[] = MOCK_DEFAULT_TYPES.map((row) => ({ ...row }));
  const typeNamed = (name: string): GuideType => {
    const row = types.find((value) => value.name === name);
    if (!row) throw new Error(`There is no type named '${name}'.`);
    return row;
  };
  // The types removed, by name, for the Undo of a removal.
  const removedTypes = new Map<string, { row: GuideType; index: number }>();
  const changeType = (name: string, change: Partial<GuideType>) => {
    const row = typeNamed(name);
    types = types.map((value) => (value === row ? { ...value, ...change } : value));
  };
  const reviewOf = (entity: GuideEntity) => entity.review ?? { entry: entity.review_state === 'needs review', aliases: [] };
  const aliasTextAt = (entity: GuideEntity, aliasIndex: number | undefined): string | undefined => {
    if (aliasIndex === undefined) return undefined;
    const alias = entity.aliases[aliasIndex];
    if (!alias) throw new Error('Alias index out of range.');
    return alias.text;
  };
  const bindings = {
    clearProjectData: async () => {},
    guideEntities: async () => {
      await manuscriptReady;
      return wireClone(s.entities);
    },
    guideEdit: async (id, values) => {
      // A Python process that has not answered yet: the Save button stays busy, so its look can be seen (`?mockHoldEdits=1`).
      if (initial.holdEdits) await new Promise<void>(() => {});
      return updateEntity(id, (entity) => ({
        ...entity,
        canonical_name: values.canonical_name ?? entity.canonical_name,
        category: values.category ?? entity.category,
        description: values.description === undefined ? entity.description : { text: values.description, evidence: {} },
        personality_notes: values.personality === undefined ? entity.personality_notes : values.personality ? [{ text: values.personality, evidence: {} }] : [],
        context: values.context ?? entity.context,
        properties: values.properties === undefined ? entity.properties : parseMockProperties(values.properties),
        aliases:
          values.aliases === undefined
            ? entity.aliases
            : values.aliases
                .split(';')
                .map((text) => text.trim())
                .filter(Boolean)
                .map(
                  (text) =>
                    entity.aliases.find((alias) => alias.text === text) ?? {
                      text,
                      pronunciation: { ipa: '', source: 'Piper', confidence: 'pending' },
                      occurrences: [],
                    },
                ),
      }));
    },
    guideAliasRemove: async (id, text) => {
      const entity = s.entities.find((row) => row.id === id);
      const index = entity?.aliases.findIndex((alias) => alias.text.toLowerCase() === text.toLowerCase()) ?? -1;
      if (!entity || index < 0) throw new Error('Alias not found.');
      if (entity.locked) throw new Error('the entry is locked. Unlock it and try again.');
      const undoId = (++removedCount).toString(16).padStart(16, '0');
      removedNames.set(undoId, { id, index, alias: entity.aliases[index]! });
      updateEntity(id, (row) => ({ ...row, aliases: row.aliases.filter((_, at) => at !== index) }));
      return { undoId };
    },
    guideAliasRestore: async (id, undoId) => {
      const kept = removedNames.get(undoId);
      const entity = s.entities.find((row) => row.id === id);
      if (!kept) throw new Error('that removal is not kept any more');
      if (!entity) throw new Error('the entry is no longer in the Story Bible.');
      if (entity.locked) throw new Error('the entry is locked. Unlock it and undo again.');
      const wanted = kept.alias.text.toLowerCase();
      const is = (text: string) => text.toLowerCase() === wanted;
      if (entity.aliases.some((alias) => is(alias.text))) throw new Error('it is already in the list');
      if (is(entity.canonical_name)) throw new Error("it is this entry's own name now");
      const holder = s.entities.find((other) => other.id !== id && (is(other.canonical_name) || other.aliases.some((alias) => is(alias.text))));
      if (holder) throw new Error(`“${holder.canonical_name}” has that name now.`);
      updateEntity(id, (row) => ({ ...row, aliases: [...row.aliases.slice(0, kept.index), kept.alias, ...row.aliases.slice(kept.index)] }));
      removedNames.delete(undoId);
    },
    guideSetLocked: async (id, locked) => updateEntity(id, (entity) => ({ ...entity, locked })),
    guideRescan: async (id) =>
      updateEntity(id, (entity) => ({
        ...entity,
        aliases: entity.aliases.map((alias) =>
          alias.occurrences.length
            ? alias
            : {
                ...alias,
                pronunciation: { ipa: '/generated/', source: 'Piper', confidence: 'generated' },
                occurrences: [{ chapter: 'Chapter 2', paragraph: 1, sourceLine: 17, excerpt: `Found a mention of ${alias.text} while scanning Chapter 2.` }],
              },
        ),
        occurrence_count: entity.occurrences.length + entity.aliases.reduce((sum, alias) => sum + (alias.occurrences.length || 1), 0),
      })),
    guideCreate: async (name, category, aliases) => {
      const id = `new-${s.nextId++}`;
      s.entities = [
        ...s.entities,
        {
          id,
          canonical_name: name || 'New entity',
          category: category || 'Draft',
          locked: false,
          review_state: 'draft',
          pronunciation: { ipa: '', source: 'Piper', confidence: 'pending' },
          description: { text: '', evidence: {} },
          personality_notes: [],
          properties: [],
          context: '',
          aliases: aliases.map((text) => ({ text, pronunciation: { ipa: '', source: 'Piper', confidence: 'pending' }, occurrences: [] })),
          relationships: [],
          occurrences: [],
          occurrence_count: 0,
        },
      ];
      return id;
    },
    guideMerge: async (sourceId, targetId) => {
      if (sourceId === targetId) throw new Error('Cannot merge an entity into itself.');
      const source = s.entities.find((entity) => entity.id === sourceId);
      const target = s.entities.find((entity) => entity.id === targetId);
      if (!source || !target) throw new Error('Entity not found.');
      if (source.locked) throw new Error('Cannot merge a locked entity. Unlock it first.');
      const before = wireClone(s.entities);
      const names = [{ text: source.canonical_name, pronunciation: source.pronunciation, occurrences: source.occurrences }, ...source.aliases];
      const aliases = [...target.aliases];
      names.forEach((candidate) => {
        if (
          candidate.text.toLowerCase() !== target.canonical_name.toLowerCase() &&
          !aliases.some((alias) => alias.text.toLowerCase() === candidate.text.toLowerCase())
        )
          aliases.push(candidate);
      });
      updateEntity(targetId, (entity) => ({
        ...entity,
        aliases,
        occurrences: [...entity.occurrences, ...source.occurrences],
        relationships: [...entity.relationships, ...source.relationships.filter((relationship) => relationship.id !== targetId)],
      }));
      s.entities = s.entities
        .filter((entity) => entity.id !== sourceId)
        .map((entity) => ({
          ...entity,
          relationships: entity.relationships
            .map((relationship) => (relationship.id === sourceId ? { ...relationship, id: targetId, name: target.canonical_name } : relationship))
            .filter((relationship, index, rows) => rows.findIndex((item) => item.id === relationship.id && item.label === relationship.label) === index),
        }));
      // As the sidecar: the undo keeps the entries as they were and as the merge left them (the newest ten merges).
      const undoId = (++mergeCount).toString(16).padStart(16, '0');
      mergeUndo = [...mergeUndo, { undoId, sourceId, targetId, before, after: wireClone(s.entities) }].slice(-10);
      merges?.merged(undoId, sourceId, targetId);
      return { undoId };
    },
    guideUnmerge: async (undoId) => {
      const record = mergeUndo.find((row) => row.undoId === undoId);
      if (!record) throw new Error('That merge can no longer be undone.');
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const byId = (rows: GuideEntity[], id: string) => rows.find((entity) => entity.id === id);
      const target = byId(record.before, record.targetId)!;
      const source = byId(record.before, record.sourceId)!;
      const current = byId(s.entities, record.targetId);
      if (!current) throw new Error(`${target.canonical_name} is no longer in the Story Bible, so the merge cannot be undone.`);
      if (!same(current, byId(record.after, record.targetId))) throw new Error(`${target.canonical_name} changed after the merge, so it cannot be undone.`);
      if (byId(s.entities, record.sourceId))
        throw new Error(`An entry named ${source.canonical_name} is in the Story Bible again, so the merge cannot be undone.`);
      const repointed = record.before.filter((entity) => !same(entity.relationships, byId(record.after, entity.id)?.relationships ?? entity.relationships));
      for (const entity of repointed) {
        if (entity.id === record.targetId) continue;
        if (!same(byId(s.entities, entity.id)?.relationships, byId(record.after, entity.id)?.relationships))
          throw new Error(`${entity.canonical_name}'s relationships changed after the merge, so it cannot be undone.`);
      }
      const restored = s.entities.map((entity) => {
        if (entity.id === record.targetId) return target;
        const old = repointed.find((row) => row.id === entity.id);
        return old ? { ...entity, relationships: old.relationships } : entity;
      });
      restored.splice(Math.min(record.before.indexOf(source), restored.length), 0, source);
      s.entities = restored;
      mergeUndo = mergeUndo.filter((row) => row !== record);
      merges?.unmerged(undoId);
    },
    guideDelete: async (id) => {
      s.entities = s.entities
        .filter((entity) => entity.id !== id)
        .map((entity) => ({ ...entity, relationships: entity.relationships.filter((relationship) => relationship.id !== id) }));
    },
    // The Story Bible half of Delete Story Bible data; mockApi.ts adds the suggestions. The voice samples and references stay, as on the host.
    guideDeleteAll: async () => {
      if (initial.holdEdits) await new Promise<void>(() => {});
      const entries = s.entities.length;
      s.entities = [];
      s.dialogueCues = [];
      types = MOCK_DEFAULT_TYPES.map((row) => ({ ...row }));
      mergeUndo = [];
      return { entries, suggestions: 0 };
    },
    guideRelate: async (id, otherId, label) =>
      updateEntity(id, (entity) => ({
        ...entity,
        relationships: entity.relationships.some((relationship) => relationship.id === otherId && relationship.label === label)
          ? entity.relationships
          : [...entity.relationships, { id: otherId, name: s.entities.find((row) => row.id === otherId)?.canonical_name ?? otherId, label }],
      })),
    guideUnrelate: async (id, otherId, label) =>
      updateEntity(id, (entity) => ({
        ...entity,
        relationships: entity.relationships.filter((relationship) => !(relationship.id === otherId && relationship.label === label)),
      })),
    guidePreview: async () => {
      if (!ttsInstalled()) {
        return {
          status: 'asset_required' as const,
          voice: mockVoiceIdentity,
          installState: 'not_installed' as const,
          downloadSize: mockVoice.downloadSize,
          diskSize: mockVoice.downloadSize,
          installPath: MOCK_ASSET_ROOT + '/tts/piper/en_US-ljspeech-high',
        };
      }
      // The failing seam behind ?mockPreviewError=<text>, so a real host failure can be seen without a host.
      if (initial.previewError) throw new Error(initial.previewError);
      return { status: 'ready' as const, audioBase64: MOCK_PREVIEW_WAV_BASE64, mimeType: 'audio/wav' };
    },
    guidePronounce: async (id, source, aliasIndex) => {
      const entity = s.entities.find((row) => row.id === id);
      if (!entity) throw new Error('Entity not found.');
      if (entity.locked) throw new Error('This entity is locked. Unlock it before editing.');
      // The mock always succeeds; the real chain can refuse a name a given engine has nothing for.
      const value: GuidePronunciation =
        source === 'cmu'
          ? { ipa: '/mɒk kjuː ɛm juː/', source: 'CMU dictionary', confidence: 'medium', chosen: true }
          : source === 'wiktextract'
            ? { ipa: '/mɒk wɪkʃənɛri/', source: 'Wiktionary (via Wiktextract)', confidence: 'high', chosen: true }
            : { ipa: '/mɒk iː spiːk/', source: 'eSpeak NG', confidence: 'low', chosen: true };
      changePronunciation(id, aliasIndex, (prior) => setPronunciation(prior, value));
    },
    guidePronounceUser: async (id, ipa, aliasIndex) => {
      const text = ipa.trim();
      if (!text) throw new Error('type a pronunciation first');
      changePronunciation(id, aliasIndex, (prior) => setPronunciation(prior, { ipa: text, source: 'manual', confidence: 'narrator', chosen: true }));
    },
    guidePronunciationUseAlternate: async (id, aliasIndex) => {
      changePronunciation(id, aliasIndex, (prior) => {
        if (!prior.alternate) throw new Error('There is no other pronunciation to switch to.');
        return setPronunciation(prior, { ...prior.alternate, chosen: true });
      });
    },
    guidePronunciationRestore: async (id, value, aliasIndex) => {
      changePronunciation(id, aliasIndex, () => wireClone(value));
    },
    guideDialogueCues: async () => {
      // The cues are placed in the loaded text: a read before it is in waits for it, as the host reads cues of the manuscript it has.
      await manuscriptReady;
      return wireClone(s.dialogueCues);
    },
    guideDialogueCuesIn: async (chapterIds) => {
      await manuscriptReady;
      return wireClone(s.dialogueCues.filter((cue) => chapterIds.includes(cue.chapterId)));
    },
    guideAttributeSpeakers: async () => {
      // The tag names the speaker, as the host's attribution reads it; a confirmed or edited line is never touched.
      const named = (tag: string) =>
        s.entities.find((row) =>
          [row.canonical_name, ...row.aliases.map((alias) => alias.text)].some((name) => name && tag.toLowerCase().includes(name.toLowerCase())),
        );
      const previous: CueSpeaker[] = [];
      let filled = 0;
      let changed = 0;
      s.dialogueCues = s.dialogueCues.map((cue) => {
        if (cue.corrected || cue.speaker_source === 'correction') return cue;
        const found = cue.evidence.tag ? named(cue.evidence.tag) : undefined;
        const speaker = found?.id ?? null;
        // As the host's refresh: a model's suggestion stays while the rules find no speaker for the line; a speaker they find replaces it.
        // As the host too: only while its entry is still one that speaks.
        const stillSpeaks = s.entities.some((row) => row.id === cue.speaker_entity_id && types.some((type) => type.name === row.category && type.speaks));
        if (cue.speaker_source === 'local-model' && speaker === null && stillSpeaks) return cue;
        if (speaker === cue.speaker_entity_id && cue.speaker_source !== 'local-model') return cue;
        previous.push({ cueId: cue.id, speakerEntityId: cue.speaker_entity_id, speakerSource: cue.speaker_source });
        if (cue.speaker_entity_id === null) filled += 1;
        else changed += 1;
        const evidence = { ...cue.evidence };
        delete evidence.reason;
        return { ...cue, evidence, speaker_entity_id: speaker, speaker_source: speaker ? 'tag' : 'unknown' };
      });
      // Then the local model's stand-in, when Settings turned it on: the lines the rules left unknown take its suggestion.
      const speaking = new Set(types.filter((type) => type.speaks).map((type) => type.name));
      const run = suggestUnknownSpeakers(
        s.dialogueCues,
        s.entities.filter((entity) => speaking.has(entity.category)),
        speakerFallback?.() ?? { on: false, maxLines: 0 },
      );
      for (const cue of run.cues) {
        const before = s.dialogueCues.find((row) => row.id === cue.id);
        if (!before || before.speaker_source === cue.speaker_source || cue.speaker_source !== 'local-model') continue;
        // A line the rules had just blanked is already in `previous`; a line that was unknown before the run is new to it.
        if (!previous.some((row) => row.cueId === cue.id)) {
          previous.push({ cueId: cue.id, speakerEntityId: null, speakerSource: 'unknown' });
          filled += 1;
        }
      }
      s.dialogueCues = run.cues;
      return {
        cues: s.dialogueCues.length,
        attributed: s.dialogueCues.filter((cue) => cue.speaker_entity_id !== null).length,
        filled,
        changed,
        keptConfirmed: s.dialogueCues.filter((cue) => cue.corrected || cue.speaker_source === 'correction').length,
        previous,
        modelFilled: run.filled,
        modelNote: run.note,
      };
    },
    guideRestoreSpeakers: async (previous) => {
      let restored = 0;
      s.dialogueCues = s.dialogueCues.map((cue) => {
        const row = previous.find((item) => item.cueId === cue.id);
        if (!row || cue.corrected || cue.speaker_source === 'correction') return cue;
        restored += 1;
        // As the host: a model's reason goes with its suggestion, and is not kept for undo, so a line that had a model's
        // suggestion before the run goes back to unknown.
        const evidence = { ...cue.evidence };
        delete evidence.reason;
        const model = row.speakerSource === 'local-model';
        return { ...cue, evidence, speaker_entity_id: model ? null : row.speakerEntityId, speaker_source: model ? 'unknown' : row.speakerSource };
      });
      return restored;
    },
    guideMarkReviewed: async (id, aliasIndex) => {
      const entity = editableEntity(id);
      const review = reviewOf(entity);
      const alias = aliasTextAt(entity, aliasIndex);
      const aliases = alias === undefined ? [] : review.aliases.filter((text) => text !== alias);
      const entry = alias === undefined ? false : review.entry;
      updateEntity(id, (row) => ({
        ...row,
        review: { entry, aliases },
        review_state: !entry && !aliases.length ? 'reviewed' : row.review_state,
      }));
    },
    guideFlagReview: async (id, aliasIndex) => {
      const entity = editableEntity(id);
      const review = reviewOf(entity);
      const alias = aliasTextAt(entity, aliasIndex);
      if (alias === undefined) updateEntity(id, (row) => ({ ...row, review: { ...review, entry: true }, review_state: 'needs review' }));
      else if (!review.aliases.includes(alias)) updateEntity(id, (row) => ({ ...row, review: { ...review, aliases: [...review.aliases, alias] } }));
    },
    guideSetSpeakerColor: async (id, index) => {
      const value = index ?? 0;
      if (!Number.isInteger(value) || value < 0 || value > 7) throw new Error('A speaker colour is 1 to 7, or 0 for automatic.');
      const entity = editableEntity(id);
      if (!types.some((row) => row.speaks && row.name === entity.category)) throw new Error('Only an entry whose type can speak has a speaker colour.');
      updateEntity(id, (row) => {
        const next: GuideEntity = { ...row, speaker_color: value };
        if (!value) delete next.speaker_color;
        return next;
      });
    },
    guideCorrectCue: async (cueId, speakerEntityId) => {
      const cue = s.dialogueCues.find((row) => row.id === cueId);
      if (!cue) throw new Error('Cue not found.');
      const value = speakerEntityId.trim();
      const narration = value === NARRATION_PICK;
      const speaker = narration || value === '' || value.toLowerCase() === 'unknown' ? null : value;
      s.dialogueCues = s.dialogueCues.map((row) => {
        if (row.id !== cueId) return row;
        // As the host: a model's reason was for its own suggestion, not for the narrator's choice.
        const evidence = { ...row.evidence };
        delete evidence.reason;
        return { ...row, evidence, speaker_entity_id: speaker, speaker_source: narration ? 'narration' : 'correction', corrected: true };
      });
    },
    guideRestoreCue: async (cueId, state) => {
      if (!s.dialogueCues.some((row) => row.id === cueId)) throw new Error('Cue not found.');
      s.dialogueCues = s.dialogueCues.map((row) => {
        if (row.id !== cueId) return row;
        const evidence = { ...row.evidence };
        if (state.reason) evidence.reason = state.reason;
        else delete evidence.reason;
        return { ...row, evidence, speaker_entity_id: state.speakerEntityId, speaker_source: state.speakerSource, corrected: state.corrected };
      });
    },
    guideTypes: async () => wireClone(types),
    guideTypesChanged: async () =>
      types.length !== MOCK_DEFAULT_TYPES.length || types.some((row, index) => JSON.stringify(row) !== JSON.stringify(MOCK_DEFAULT_TYPES[index])),
    guideTypeAdd: async (name) => {
      const value = mockTypeName(types, name);
      types = [...types, { name: value, colour: GUIDE_TYPE_COLOURS[types.length % GUIDE_TYPE_COLOURS.length], speaks: false }];
    },
    guideTypeRename: async (name, to) => {
      const row = typeNamed(name);
      const value = mockTypeName(types, to, row);
      s.entities = s.entities.map((entity) => (entity.category === row.name ? { ...entity, category: value } : entity));
      changeType(name, { name: value });
    },
    guideTypeSetColour: async (name, colour) => {
      if (!GUIDE_TYPE_COLOURS.includes(colour)) throw new Error(`A type's colour is one of ${GUIDE_TYPE_COLOURS.join(', ')}.`);
      changeType(name, { colour });
    },
    guideTypeSetSpeaks: async (name, speaks) => changeType(name, { speaks }),
    guideTypeRemove: async (name) => {
      const row = typeNamed(name);
      if (s.entities.some((entity) => entity.category === row.name)) throw new Error(`${row.name} is in use; give its entries another type first.`);
      if (types.length < 2) throw new Error('The last type cannot be removed.');
      removedTypes.set(name, { row, index: types.indexOf(row) });
      types = types.filter((value) => value !== row);
    },
    guideTypeRestore: async (name) => {
      const removed = removedTypes.get(name);
      if (!removed) throw new Error(`The type '${name}' can no longer be put back.`);
      if (types.some((row) => row.name.toLowerCase() === name.toLowerCase()))
        throw new Error(`${name} was not put back: there is a type with that name already.`);
      types = [...types.slice(0, removed.index), removed.row, ...types.slice(removed.index)];
      removedTypes.delete(name);
    },
  } satisfies Partial<NarrationApi>;
  return { bindings };
}

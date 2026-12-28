import { IconButton } from '../../primitives/IconButton';
import type { GuideEntity } from '../../../api/contracts/storyBible';
import type { EntityColour } from '../../../kinds/entityColour';
import { KindChip } from '../../primitives/KindChip';
import { voiceNote } from './nearby';
import type { BoothReference } from './sections';
import { DIM_CLASS, ROW_CLASS, SIDE_LABEL_CLASS, SideSection } from './SideSection';

const FIELD = SIDE_LABEL_CLASS;

function Entry({
  entry,
  character,
  colour,
  onOpenEntry,
}: {
  entry: GuideEntity;
  character: boolean;
  colour?: EntityColour;
  onOpenEntry: (id: string) => void;
}) {
  const summary = entry.description.text.trim();
  const voice = voiceNote(entry);
  const names = [
    { text: entry.canonical_name, ipa: entry.pronunciation.ipa },
    ...entry.aliases.map((alias) => ({ text: alias.text, ipa: alias.pronunciation.ipa })),
  ];
  return (
    <div className="flex flex-col gap-2" data-ref="entry">
      <div className="flex items-center gap-2">
        <b>{entry.canonical_name}</b>
        <KindChip kind="entity" label={entry.category} colour={colour} />
        <span className="flex-1" />
        <IconButton action="openInStoryBible" size="sm" onClick={() => onOpenEntry(entry.id)} />
      </div>
      <div className={`whitespace-pre-wrap ${summary ? '' : 'text-[var(--text-muted)]'}`}>{summary || '—'}</div>
      {character ? (
        <div className="flex flex-col gap-0.5">
          <span className={FIELD}>How they talk</span>
          <div className={`whitespace-pre-wrap ${voice ? '' : 'text-[var(--text-muted)]'}`}>{voice || '—'}</div>
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <span className={FIELD}>Names</span>
        {names.map((name) => (
          <div className={ROW_CLASS} key={name.text}>
            <span className="flex-1">{name.text}</span>
            <span className="font-mono text-xs">{name.ipa || '—'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** What was clicked in the text: the Story Bible entry and/or the notes on a marked word. Read-only; the entry opens in the Story Bible. */
export function Reference({ reference, onOpenEntry }: { reference: BoothReference | null; onOpenEntry: (id: string) => void }) {
  if (!reference || (!reference.entry && !reference.notes?.length)) return null;
  const { entry, notes = [] } = reference;
  return (
    <SideSection title="Reference" id="booth-reference">
      {/* The entry and each mark stand 12 px apart, and 6 px inside one, so they do not run together (#4907). */}
      <div className="flex flex-col gap-3">
        {entry ? <Entry entry={entry} character={reference.character ?? false} colour={reference.colour} onOpenEntry={onOpenEntry} /> : null}
        {notes.map((note, i) => (
          <div key={i} className="flex flex-col gap-1.5" data-ref="note">
            <div className="flex items-baseline gap-2">
              <b>{note.name}</b>
              <span className={DIM_CLASS}>“{note.quote}”</span>
            </div>
            {note.messages.map((message, index) => (
              <div key={index}>
                {message.who ? <span className={DIM_CLASS}>{message.who}: </span> : null}
                {message.text}
              </div>
            ))}
          </div>
        ))}
      </div>
    </SideSection>
  );
}

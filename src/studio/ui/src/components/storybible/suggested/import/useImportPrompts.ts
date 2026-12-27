import { useEffect, useState } from 'react';
import { IMPORT_FORMATS, type ExtractionImportPrompt, type ImportFormat } from '../../../../api/contracts/extraction';
import { usePort } from '../../../../ports/usePort';
import { useReadsMessage, useToldRead, type ReadAgain } from '../../useToldRead';

export type ImportPrompts = Partial<Record<ImportFormat, ExtractionImportPrompt>>;

/** The host's prompt and example for each format, read once when the dialog opens. `maxBytes` is what a chosen file is checked against. */
export function useImportPrompts(): { prompts: ImportPrompts; again: ReadAgain } {
  const port = usePort('extraction');
  const [prompts, setPrompts] = useState<ImportPrompts>({});
  const { read, again } = useToldRead({
    what: 'The prompt and the example',
    ask: () => Promise.all(IMPORT_FORMATS.map((format) => port.extractionImportPrompt(format))),
    show: (all) => setPrompts(Object.fromEntries(all.map((p) => [p.format, p]))),
  });
  const run = useReadsMessage([again], 'the import');
  useEffect(() => void read(), [read]);
  return { prompts, again: { ...again, run } };
}

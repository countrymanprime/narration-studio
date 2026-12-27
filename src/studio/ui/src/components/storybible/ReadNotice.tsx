import { Button } from '../primitives/Button';

/**
 * A read the page could not complete, said in a sentence (the definition of done: a failed host call is never silent). The page keeps working on
 * what it has. Its Retry reads once more; without `checkAgain` the card has one Retry for all it could not read.
 */
export function ReadNotice({ what, effect, checkAgain }: { what: string; effect: string; checkAgain?: () => void }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded px-3 py-1.5 text-xs"
      style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}
    >
      <span>
        Could not read {what}. {effect}
      </span>
      {checkAgain && (
        <Button variant="secondary" size="sm" onClick={checkAgain}>
          Retry
        </Button>
      )}
    </div>
  );
}

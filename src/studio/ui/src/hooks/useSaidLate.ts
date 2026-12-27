import { useEffect, useState } from 'react';

/** How long a read is waited on before the page says it is reading. */
const SAY_READING_MS = 150;

/** True once `reading` has lasted `after` ms (by default a moment, so the words of a read that answers at once do not flash past). A new `of` starts the wait again. */
export function useSaidLate(reading: boolean, of: string, after = SAY_READING_MS): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!reading) return;
    const wait = setTimeout(() => setLate(true), after);
    return () => clearTimeout(wait);
  }, [reading, of, after]);
  return reading && late;
}

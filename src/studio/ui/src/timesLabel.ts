/** A multiple written as "1×", "1.25×", "3×", "0.94×": a playback rate or a work-hours-per-finished-hour ratio, to three significant figures (so 0.1 + 0.2 reads "0.3×"); a value that is not a number reads "—". The one formatter every "N×" goes through. */
export const timesLabel = (multiple: number): string => (Number.isFinite(multiple) ? `${Number(multiple.toPrecision(3))}×` : '—');

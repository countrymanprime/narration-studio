/** A multiple written as "1×", "1.25×", "3×", "0.94×": a playback rate or a work-hours-per-finished-hour ratio. The one formatter every "N×" goes through. */
export const timesLabel = (multiple: number): string => `${multiple}×`;

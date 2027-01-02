// The first-time guides (#5144): one for each page that shows its keys where they act. A guide shows once per narrator, and `tipsStore.ts`
// keeps which were closed in the host's settings (Tips.seen), so "Show tips again" and the shortcut sheet can bring it back.
//
// To show a page's guide again after it changes, give it a new id: an id the narrator has not closed is new to them.

export const TIPS = {
  'guide.booth': { page: '/booth' },
  'guide.editing': { page: '/editing' },
  'guide.proof': { page: '/proof' },
  'guide.script': { page: '/script' },
} as const satisfies Record<string, { page: string }>;

export type TipId = keyof typeof TIPS;

/** The guide of a page, by the path `pageOfPath` gives; `undefined` for a page with none. */
export const guideOf = (page: string): TipId | undefined => (Object.keys(TIPS) as TipId[]).find((id) => TIPS[id].page === page);

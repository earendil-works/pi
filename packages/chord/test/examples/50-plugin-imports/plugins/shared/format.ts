// A file of the repository outside any plugin: a plugin imports it by its path and gets its own copy, rebuilt when it
// changes. Files of a facet's kind need no name of their own: `contract.web.ts` and this file are plain files.

/** A count as the plugins of this repository write it. */
export function counted(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

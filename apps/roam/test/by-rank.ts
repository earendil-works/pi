// The order a mention list shows one group's items in, for the tests of the plugins whose items it orders.

/** The higher score first, then by label. */
export function byRank(
	a: { readonly score: number; readonly label: string },
	b: { readonly score: number; readonly label: string },
): number {
	return b.score - a.score || a.label.localeCompare(b.label);
}

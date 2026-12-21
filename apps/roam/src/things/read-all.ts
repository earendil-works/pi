// Reading a named query whole, page after page: what the store's checks and reads use where a set is read in full
// (a set that decides something is never cut).

import type { Context, NamedQuery } from "@earendil-works/pi-roam/v1";

/** How many rows one page of a whole read takes. */
const PAGE = 1000;

/** Every item of `named` for `args`, page after page. */
export async function readAll<T, A>(named: NamedQuery<T, A>, args: A, context: Context): Promise<T[]> {
	const items: T[] = [];
	let after: string | undefined;
	do {
		const page = await named.page(args, PAGE, context, after === undefined ? {} : { after });
		items.push(...page.items);
		after = page.next;
	} while (after !== undefined);
	return items;
}

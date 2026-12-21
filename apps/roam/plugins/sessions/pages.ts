// Reading a named query a page at a time (`pages`): what the start pass and the facts' start pass walk every row of, a
// batch of rows per read and nothing kept between pages.

import type { Context } from "@earendil-works/pi-roam/v1";

/** A named query as `pages` reads it: a page of rows after a cursor. */
type Paged<A, T> = {
	page(args: A, n: number, context: Context, options?: { after?: string }): Promise<{ items: T[]; next?: string }>;
};

/** How many rows one read takes: a batch, every row visited. */
const PAGE = 500;

/** Every row `query` answers for `args`, one page per read, each page as it comes. */
export async function* pages<A, T>(query: Paged<A, T>, args: A, context: Context): AsyncGenerator<readonly T[]> {
	let after: string | undefined;
	do {
		const page = await query.page(args, PAGE, context, { after });
		yield page.items;
		after = page.next;
	} while (after !== undefined);
}

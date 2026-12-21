// Lists and values the things tools read for one call (target §6): a member or a list followed for one look and let
// go (one is sent only while followed), and a page of a paged list (the archive list, the agents picker) after a number
// of rows, its window grown with the list's `more` until it holds them; nothing stays followed after the call.

import { type Ctx, type PiRoamPrincipal, until, type Watchable } from "@earendil-works/pi-roam/v1";

/** A member's value as it is now: followed for one look, then let go (a followed member is sent only while followed). */
export async function valueOnce<T>(member: Watchable<T>, ctx: Ctx<PiRoamPrincipal>): Promise<T> {
	const watched = await member.watch(ctx);
	const value = watched.value;
	await watched.stop();
	return value;
}

/** A whole list's rows as they are now: followed for one look, then let go. */
export async function readOnce<R>(
	list: Watchable<{ readonly rows: readonly R[] }>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly R[]> {
	return (await valueOnce(list, ctx)).rows;
}

/** A paged list's reference as a page of it reads it: its window and the call growing it. */
export type PagedList<R> = {
	readonly list: Watchable<{ readonly rows: readonly R[]; readonly moreAfter: boolean }>;
	more(ctx: Ctx<PiRoamPrincipal>): Promise<null>;
};

/** A page of a paged list: its rows, and where the next page starts while rows follow. */
export type Page<R> = { readonly rows: readonly R[]; readonly next: number | undefined };

/**
 * The `size` rows of `paged` after its first `after` (its window grown with `more` until it holds them, or the list
 * ends), and where the next page starts while more rows follow; followed for the call, then let go. `before` runs once
 * the list is followed, before the page is read (a search: the window starts again).
 */
export async function pageOf<R>(
	paged: PagedList<R>,
	after: number,
	size: number,
	ctx: Ctx<PiRoamPrincipal>,
	before?: () => Promise<void>,
): Promise<Page<R>> {
	const listed = await paged.list.watch(ctx);
	try {
		await before?.();
		let value = paged.list.value;
		while (value.rows.length < after + size && value.moreAfter) {
			const shown = value;
			await paged.more(ctx);
			value = await until(paged.list, (now) => now !== shown, ctx);
		}
		const more = value.rows.length > after + size || value.moreAfter;
		return { rows: value.rows.slice(after, after + size), next: more ? after + size : undefined };
	} finally {
		await listed.stop();
	}
}

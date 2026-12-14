// The HTML pages plugin on the server: the HTML pages' store (`store.ts`) and the kind (`thingServer`). The things layer makes,
// links, admits and deletes pages; this file says what a page is for one caller: its newest version, its newest
// version's errors, a version read whole, and the writes. A make's first version is written before the commit that
// makes the page (`making`); its versions go when the thing goes (`deleted`).

import {
	defineFacet,
	NO_TIME,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { HtmlPagesKind, type PageErrors, type PageId, type PageVersionRow } from "./contract.ts";
import { HtmlPagesStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, HtmlPagesKind, {
		implement: ({ thing, self }) => {
			const store = self.get(HtmlPagesStore, {});
			const newest = newestOf(self, store, thing);
			return {
				newest: () => newest,
				errors: () => errorsOf(self, store, thing, newest),
				readVersion: ({ version }, ctx) =>
					store.read({ page: thing, ...(version === undefined ? {} : { version }) }, ctx),
				report: ({ version, errors }, ctx) => store.report({ page: thing, version, errors }, ctx),
				writeVersion: ({ html }, ctx) => store.write({ page: thing, html }, ctx),
				edit: ({ edits }, ctx) => store.edit({ page: thing, edits }, ctx),
			};
		},
		/** A new page: its first version, before the commit that makes the thing. */
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(HtmlPagesStore, {})).write({ page: thing, html: input.html }, ctx);
		},
		/** Its versions and errors go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(HtmlPagesStore, {})).clear({ page: thing }, ctx);
		},
	});
});

/**
 * No version: what `newest` shows for a page whose versions are gone (its `deleted` ran); a make writes the first
 * before the page exists.
 */
const NO_VERSION: PageVersionRow = { version: 1, writtenAt: NO_TIME };

/** The page's newest version: the key's last row. */
function newestOf(
	self: Self<P4Principal>,
	store: Reference<typeof HtmlPagesStore>,
	page: PageId,
): Watchable<PageVersionRow> {
	const rows = self.liveQuery(store.versions.ofPage, { page }, { first: 1 });
	return self.derive([rows], ([{ rows }]) => rows[0] ?? NO_VERSION);
}

/** What the newest version reported: its stored row while it is the newest's, else none for the newest. */
function errorsOf(
	self: Self<P4Principal>,
	store: Reference<typeof HtmlPagesStore>,
	page: PageId,
	newest: Watchable<PageVersionRow>,
): Watchable<PageErrors> {
	const rows = self.liveQuery(store.errors.ofPage, { page }, { first: 1 });
	return self.derive([rows, newest], ([{ rows }, { version }]) => {
		const kept = rows[0];
		return kept !== undefined && kept.version === version ? kept : { version, errors: [] };
	});
}

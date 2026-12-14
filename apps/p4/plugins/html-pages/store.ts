// The HTML pages store on the server (`HtmlPagesStore`): every page's versions, each written once and never changed,
// and what its newest version reported going wrong, keyed by the page's thing id (the thing itself, its name and where
// it lives are the things layer's), their named queries, and every write. A page's versions and errors live as long as
// its thing: the kind's `deleted` clears them. Server code of this plugin only: it checks no caller (the things layer
// admits them).

import {
	arr,
	bool,
	Caller,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	PAGE_BYTES_MAX,
	PAGE_ERROR_MAX,
	PAGE_ERRORS_MAX,
	type PageEdit,
	PageEdits,
	PageError,
	PageErrors,
	PageHtml,
	PageId,
	PageRead,
	type PageReport,
	PageReports,
	PageVersion,
	PageVersionRow,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { htmlPagesPlugin } from "./plugin.ts";

/** Every page's versions and errors, keyed by the page's thing id; its named queries and every write. */
export const HtmlPagesStore = htmlPagesPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Page `page`'s versions, the newest first. */
		versions: queries(PageVersionRow, { ofPage: obj({ page: PageId }) }),
		/** What page `page`'s newest version reported; no row while it reported nothing. */
		errors: queries(PageErrors, { ofPage: obj({ page: PageId }) }),
		/** Writes page `page`'s next version (its first for a new page); answers its number. */
		write: method(obj({ page: PageId, html: PageHtml }), PageVersion),
		/** Writes page `page`'s next version as its newest with `edits` applied; answers its number. */
		edit: method(obj({ page: PageId, edits: PageEdits }), PageVersion),
		/** Version `version` of page `page` (its newest when left out). Refused for a version it doesn't have. */
		read: method(obj({ page: PageId, version: opt(PageVersion) }), PageRead),
		/** Keeps what version `version` of page `page` hit, while it is the newest (`HtmlPagesKind.report`). */
		report: method(
			obj({ page: PageId, version: PageVersion, errors: PageReports, by: Caller, name: str(), writes: bool() }),
		),
		/** Removes a page's versions and errors. Safe to repeat. */
		clear: method(obj({ page: PageId })),
	},
});

/** One row per version, never changed once written. The key orders a page's versions. */
const Versions = htmlPagesPlugin.table("versions", {
	version: 1,
	columns: { page: PageId, version: int(), html: str(), writtenAt: EpochMs },
	key: ["page", "version"],
});

/** Version 1 of `Errors`: each error its text and when it first came (`{ text, at }`). */
export const ErrorsV1 = htmlPagesPlugin.table("errors", {
	version: 1,
	columns: {
		page: PageId,
		version: int(),
		errors: json(arr(obj({ text: str({ max: PAGE_ERROR_MAX }), at: EpochMs })), { version: 1 }),
	},
	key: ["page"],
});

/**
 * One row per page whose newest version reported something; a new version removes it. Version 2: each error says its
 * kind and who reported it (`PageError`). Version 1's errors are dropped when read: they name no reporter, and any
 * reader could send any text, so giving them one (the server's, trusted) would tell the agent untrusted text came
 * from trusted code; they are only the newest version's diagnostics, which the page reports again, with its reporter,
 * the next time it is open.
 */
const Errors = evolveTable(ErrorsV1, (t) =>
	t.json("errors", json(arr(PageError), { version: 2, migrate: (): PageError[] => [] })),
);

/** Serves `HtmlPagesStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(HtmlPagesStore, (_params, self) => {
		const versions = self.table(Versions);
		const errors = self.table(Errors);
		/** Page `page`'s newest version as stored, read in `tx` (the key's last row). */
		const newestIn = async (tx: Tx, page: PageId) => (await tx.page(versions, newestFirst(page), 1)).items[0];
		/** Writes `html` as page `page`'s next version after `newest`, its errors dropped; answers its number. */
		const next = (tx: Tx, page: PageId, newest: number, html: string): number => {
			checkSize(html);
			const version = newest + 1;
			tx.put(versions, { page, version, html, writtenAt: epochNow() });
			tx.delete(errors, { page });
			return version;
		};
		return {
			versions: self.queries(
				versions,
				{
					map: ({ version, writtenAt }) => ({ version, writtenAt }),
					reads: ["version", "writtenAt"],
				},
				// The key: the page fixed, its versions the newest first.
				{ ofPage: ({ page }: { page: PageId }) => newestFirst(page) },
			),
			errors: self.queries(
				errors,
				{ map: ({ version, errors }) => ({ version, errors }), reads: ["version", "errors"] },
				// The key.
				{ ofPage: ({ page }: { page: PageId }) => query(Errors).where((row) => eq(row.page, page)) },
			),
			write: ({ page, html }, ctx) =>
				self.tx(async (tx) => next(tx, page, (await newestIn(tx, page))?.version ?? 0, html), ctx),
			edit: ({ page, edits }, ctx) =>
				self.tx(async (tx) => {
					const newest = await newestIn(tx, page);
					if (newest === undefined) throw noVersion(page, undefined);
					return next(tx, page, newest.version, edited(newest.html, edits));
				}, ctx),
			read: ({ page, version }, ctx) =>
				self.tx(async (tx) => {
					const row = version === undefined ? await newestIn(tx, page) : await tx.get(versions, { page, version });
					if (row === undefined) throw noVersion(page, version);
					return { version: row.version, writtenAt: row.writtenAt, html: row.html };
				}, ctx),
			report: ({ page, version, errors: reports, by, name, writes }, ctx) =>
				self.tx(async (tx) => {
					// Only the newest version's errors are kept: a page open on an older one says nothing about the newest.
					if ((await newestIn(tx, page))?.version !== version) return null;
					const kept = await tx.get(errors, { page });
					const known = kept?.version === version ? kept.errors : [];
					const merged = mergedErrors(known, reports, { by, name, writes });
					if (merged === known) return null;
					tx.put(errors, { page, version, errors: merged });
					return null;
				}, ctx),
			clear: ({ page }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(versions, (row) => eq(row.page, page));
					tx.delete(errors, { page });
					return null;
				}, ctx),
		};
	});
}

/** Page `page`'s versions, the newest first: the key, the page fixed. */
function newestFirst(page: PageId) {
	return query(Versions)
		.where((row) => eq(row.page, page))
		.orderBy((row) => row.version, "desc");
}

/** Refuses `html` past `PAGE_BYTES_MAX` of UTF-8, saying its size. */
function checkSize(html: string): void {
	const bytes = Buffer.byteLength(html, "utf8");
	if (bytes <= PAGE_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `html-pages: the page is ${mib} MiB (${bytes} bytes of UTF-8); at most 2 MiB`, {
		message: messages.message("tooLarge"),
	});
}

/** `html` with `edits` applied in order, each `old` exactly once in the text it applies to; refused otherwise. */
function edited(html: string, edits: readonly PageEdit[]): string {
	let text = html;
	for (const { old, new: replacement } of edits) {
		const at = text.indexOf(old);
		if (at < 0) throw editRefused(`a replacement's old text is not in the page: ${preview(old)}`, "editNotFound");
		if (text.indexOf(old, at + 1) >= 0) {
			throw editRefused(
				`a replacement's old text is in the page more than once (give more of it): ${preview(old)}`,
				"editNotUnique",
			);
		}
		text = text.slice(0, at) + replacement + text.slice(at + old.length);
	}
	return text;
}

/**
 * `known` with each report of `reports` whose text isn't in it yet, at the time it came and by `reporter`, up to
 * `PAGE_ERRORS_MAX`; `known` itself when nothing new came, so a page that keeps reporting the same error writes
 * nothing.
 */
function mergedErrors(
	known: PageError[],
	reports: readonly PageReport[],
	reporter: Pick<PageError, "by" | "name" | "writes">,
): PageError[] {
	const seen = new Set(known.map(({ text }) => text));
	const added: PageError[] = [];
	const at = epochNow();
	for (const { kind, text } of reports) {
		if (known.length + added.length === PAGE_ERRORS_MAX) break;
		if (seen.has(text)) continue;
		seen.add(text);
		added.push({ kind, text, at, ...reporter });
	}
	return added.length === 0 ? known : [...known, ...added];
}

/** The start of `text` for a refusal: enough to find it. */
function preview(text: string): string {
	return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

/** The refusal of an edit that doesn't apply (`detail` for agents and logs, `key` the message people read). */
function editRefused(detail: string, key: "editNotFound" | "editNotUnique") {
	return invalid("args", `html-pages: ${detail}`, { message: messages.message(key) });
}

/** The refusal of a version the page doesn't have (`undefined`: it has none). */
function noVersion(page: PageId, version: number | undefined) {
	const which = version === undefined ? "no version" : `no version ${version}`;
	return invalid("args", `html-pages: ${page} has ${which}`, { message: messages.message("noVersion") });
}

// The Markdown documents plugin's version before the live text, kept as it shipped: old-store.test.ts makes its old
// documents with it. This file below is that version's, unchanged.
//
// The documents store on the server (`DocumentsStore`): each document's versions, keyed by its thing id. Versions are
// written once, never changed. They live as long as the thing (the kind's `deleted` clears them). It checks no caller:
// the things layer admits them.

import {
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import {
	DOCUMENT_BYTES_MAX,
	type DocumentEdit,
	DocumentEdits,
	DocumentId,
	DocumentMarkdown,
	DocumentVersion,
	VersionRead,
	VersionRow,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { markdownDocumentsPlugin } from "./plugin.ts";

/** Every document's versions, keyed by the document's thing id; its named query and every write. */
export const DocumentsStore = markdownDocumentsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Document `document`'s versions, the newest first. */
		versions: queries(VersionRow, { ofDocument: obj({ document: DocumentId }) }),
		/**
		 * Writes document `document`'s next version (its first for a new document); answers its number. With `base`,
		 * refused unless `base` is the newest: every write but a make's first version has one (`writeVersion` requires
		 * it).
		 */
		write: method(
			obj({ document: DocumentId, markdown: DocumentMarkdown, base: opt(DocumentVersion) }),
			DocumentVersion,
		),
		/** Writes document `document`'s next version as its newest with `edits` applied; answers its number. */
		edit: method(obj({ document: DocumentId, edits: DocumentEdits }), DocumentVersion),
		/** Version `version` of document `document` (its newest when left out). Refused for a version it doesn't have. */
		read: method(obj({ document: DocumentId, version: opt(DocumentVersion) }), VersionRead),
		/** Removes a document's versions. Safe to repeat. */
		clear: method(obj({ document: DocumentId })),
	},
});

/** One row per version, never changed once written. The key orders a document's versions. */
const Versions = markdownDocumentsPlugin.table("versions", {
	version: 1,
	columns: { document: DocumentId, version: int(), markdown: str(), writtenAt: EpochMs },
	key: ["document", "version"],
});

/** Serves `DocumentsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DocumentsStore, (_params, self) => {
		const versions = self.table(Versions);
		/** Document `document`'s newest version as stored, read in `tx` (the key's last row). */
		const newestIn = async (tx: Tx, document: DocumentId) =>
			(await tx.page(versions, newestFirst(document), 1)).items[0];
		/**
		 * Writes `markdown` as document `document`'s next version after `newest`, its line breaks as `\n`; answers its
		 * number. One kind of line break: the page's Markdown renderer reads `\r\n` as `\n`, and the places of a person's
		 * comments are offsets in the text it read.
		 */
		const next = (tx: Tx, document: DocumentId, newest: number, markdown: string): number => {
			const text = markdown.replace(/\r\n?/g, "\n");
			checkSize(text);
			const version = newest + 1;
			tx.put(versions, { document, version, markdown: text, writtenAt: epochNow() });
			return version;
		};
		return {
			versions: self.queries(
				versions,
				{ map: ({ version, writtenAt }) => ({ version, writtenAt }), reads: ["version", "writtenAt"] },
				// The key: the document fixed, its versions the newest first.
				{ ofDocument: ({ document }: { document: DocumentId }) => newestFirst(document) },
			),
			write: ({ document, markdown, base }, ctx) =>
				self.tx(async (tx) => {
					const newest = (await newestIn(tx, document))?.version ?? 0;
					// Checked in the write's own transaction: a version committed meanwhile can't slip between the check and
					// the write.
					if (base !== undefined && base !== newest) throw notNewest(document, base, newest);
					return next(tx, document, newest, markdown);
				}, ctx),
			edit: ({ document, edits }, ctx) =>
				self.tx(async (tx) => {
					const newest = await newestIn(tx, document);
					if (newest === undefined) throw noVersion(document, undefined);
					return next(tx, document, newest.version, edited(newest.markdown, edits));
				}, ctx),
			read: ({ document, version }, ctx) =>
				self.tx(async (tx) => {
					const row =
						version === undefined ? await newestIn(tx, document) : await tx.get(versions, { document, version });
					if (row === undefined) throw noVersion(document, version);
					return { version: row.version, writtenAt: row.writtenAt, markdown: row.markdown };
				}, ctx),
			clear: ({ document }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(versions, (row) => eq(row.document, document));
					return null;
				}, ctx),
		};
	});
}

/** Document `document`'s versions, the newest first: the key, the document fixed. */
function newestFirst(document: DocumentId) {
	return query(Versions)
		.where((row) => eq(row.document, document))
		.orderBy((row) => row.version, "desc");
}

/** Refuses `markdown` past `DOCUMENT_BYTES_MAX` of UTF-8, saying its size. */
function checkSize(markdown: string): void {
	const bytes = Buffer.byteLength(markdown, "utf8");
	if (bytes <= DOCUMENT_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `markdown-documents: the document is ${mib} MiB (${bytes} bytes of UTF-8); at most 2 MiB`, {
		message: messages.message("tooLarge"),
	});
}

/** `markdown` with `edits` applied in order, each `old` exactly once in the text it applies to; refused otherwise. */
function edited(markdown: string, edits: readonly DocumentEdit[]): string {
	let text = markdown;
	for (const { old, new: replacement } of edits) {
		const at = text.indexOf(old);
		if (at < 0) throw editRefused(`a replacement's old text is not in the document: ${preview(old)}`, "editNotFound");
		if (text.indexOf(old, at + 1) >= 0) {
			throw editRefused(
				`a replacement's old text is in the document more than once (give more of it): ${preview(old)}`,
				"editNotUnique",
			);
		}
		text = text.slice(0, at) + replacement + text.slice(at + old.length);
	}
	return text;
}

/** The start of `text` for a refusal: enough to find it. */
function preview(text: string): string {
	return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

/** The refusal of an edit that doesn't apply (`detail` for agents and logs, `key` the message people read). */
function editRefused(detail: string, key: "editNotFound" | "editNotUnique") {
	return invalid("args", `markdown-documents: ${detail}`, { message: messages.message(key) });
}

/** The refusal of a whole write that started from version `base` while `newest` is the newest. */
function notNewest(document: DocumentId, base: number, newest: number) {
	return invalid(
		"args",
		`markdown-documents: ${document}'s newest version is ${newest}, not ${base}: read it again and write from it`,
		{ message: messages.message("notNewest") },
	);
}

/** The refusal of a version the document doesn't have (`undefined`: it has none). */
function noVersion(document: DocumentId, version: number | undefined) {
	const which = version === undefined ? "no version" : `no version ${version}`;
	return invalid("args", `markdown-documents: ${document} has ${which}`, { message: messages.message("noVersion") });
}

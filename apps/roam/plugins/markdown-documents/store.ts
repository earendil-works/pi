// The versions documents kept before each became one live text (`DocumentsStore`): read once per document, by its text's
// first open, which starts from the newest (`server.ts`), and cleared when the document goes. Nothing writes a version;
// the table goes with the first release's reset of stored names (ERNDL-1192). It checks no caller: the
// things layer admits them.

import {
	EpochMs,
	eq,
	type FacetHost,
	int,
	method,
	nullable,
	obj,
	type PiRoamPrincipal,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { DocumentId } from "./contract.ts";
import { markdownDocumentsPlugin } from "./plugin.ts";

/**
 * Every document's old versions, keyed by the document's thing id. Version 2: version 1 wrote, edited and listed
 * versions; a contract's version is the wire's, nothing stored changes with it.
 */
export const DocumentsStore = markdownDocumentsPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		/** Document `document`'s newest version's Markdown; `null` for a document that has none. */
		newest: method(obj({ document: DocumentId }), nullable(str())),
		/** Removes a document's versions. Safe to repeat. */
		clear: method(obj({ document: DocumentId })),
	},
});

/** One row per version, written before documents had a live text, never changed. The key orders a document's versions. */
export const Versions = markdownDocumentsPlugin.table("versions", {
	version: 1,
	columns: { document: DocumentId, version: int(), markdown: str(), writtenAt: EpochMs },
	key: ["document", "version"],
});

/** Serves `DocumentsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DocumentsStore, (_params, self) => {
		const versions = self.table(Versions);
		return {
			newest: ({ document }, ctx) =>
				self.tx(async (tx) => {
					// The key's last row of the document: one indexed read.
					const newest = query(Versions)
						.where((row) => eq(row.document, document))
						.orderBy((row) => row.version, "desc");
					return (await tx.page(versions, newest, 1)).items[0]?.markdown ?? null;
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

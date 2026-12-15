// The documents plugin on the server: the kind, over the store (`store.ts`) and the send (`sends.ts`). The things layer
// makes, links, admits and deletes documents. A make's first version is written before the commit that makes the
// document (`making`); its versions go when the thing goes (`deleted`).

import {
	callerKeyOf,
	defineFacet,
	NO_TIME,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { Gives, ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/p4/v1/server";
import { type DocumentId, DocumentKind, type VersionRow } from "./contract.ts";
import { sent } from "./sends.ts";
import { DocumentsStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, DocumentKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(DocumentsStore, {});
			// What the caller gets where they see the document (where it lives, its name) and that place's kind: for
			// `send`.
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			return {
				newest: () => newestOf(self, store, thing),
				readVersion: ({ version }, ctx) =>
					store.read({ document: thing, ...(version === undefined ? {} : { version }) }, ctx),
				writeVersion: ({ markdown, base }, ctx) =>
					store.write({ document: thing, markdown, ...(base === undefined ? {} : { base }) }, ctx),
				edit: ({ edits }, ctx) => store.edit({ document: thing, edits }, ctx),
				send: (args, ctx) =>
					sent({ host: runtime.value.host, workspace, document: thing, store, given, place }, args, ctx),
			};
		},
		/** A new document: its first version (empty when the make gave none), before the commit that makes the thing. */
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(DocumentsStore, {})).write({ document: thing, markdown: input.markdown ?? "" }, ctx);
		},
		/** Its versions go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(DocumentsStore, {})).clear({ document: thing }, ctx);
		},
	});
});

/**
 * No version: what `newest` shows for a document whose versions are gone (its `deleted` ran); a make writes the first
 * before the document exists.
 */
const NO_VERSION: VersionRow = { version: 1, writtenAt: NO_TIME };

/** The document's newest version: the key's last row. */
function newestOf(
	self: Self<P4Principal>,
	store: Reference<typeof DocumentsStore>,
	document: DocumentId,
): Watchable<VersionRow> {
	const rows = self.liveQuery(store.versions.ofDocument, { document }, { first: 1 });
	return self.derive([rows], ([{ rows }]) => rows[0] ?? NO_VERSION);
}

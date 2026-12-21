// The Markdown documents plugin's version before the live text, kept as it shipped: old-store.test.ts makes its old
// documents with it. This file below is that version's, unchanged.
//
// The Markdown documents plugin on the server: the kind, over the store (`store.ts`), the send (`sends.ts`) and the
// save route a person's page writes a version through (`save.ts`). The things layer makes, links, admits and deletes
// documents. A make's first version is written before the commit that makes the document (`making`); its versions go
// when the thing goes (`deleted`). Version 1 of the kind (an optional `base`) is accepted from no holder.

import {
	type Ctx,
	callerKeyOf,
	defineFacet,
	forbidden,
	NO_TIME,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { Gives, ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type DocumentId, DocumentKind, type VersionRow } from "./contract.ts";
import { messages } from "./messages.ts";
import { savePath, serveSave } from "./save.ts";
import { sent } from "./sends.ts";
import { DocumentsStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveSave(host);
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
				writeVersion: ({ markdown, base }, ctx) => store.write({ document: thing, markdown, base }, ctx),
				// The sign-ins asked at the call: a save is a person's, and a kind's object starts without the sign-in
				// plugin.
				saveUrl: async ({ base }, ctx) => ({
					url: await signedUrl(ctx.principal, savePath(workspace, thing, base), ctx),
				}),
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
	self: Self<PiRoamPrincipal>,
	store: Reference<typeof DocumentsStore>,
	document: DocumentId,
): Watchable<VersionRow> {
	const rows = self.liveQuery(store.versions.ofDocument, { document }, { first: 1 });
	return self.derive([rows], ([{ rows }]) => rows[0] ?? NO_VERSION);
}

/**
 * Address `path` signed in as `principal`'s sign-in for one request (the page asks again for each save), refused for a
 * caller signed in otherwise (an agent, a bearer token): a link carries no bearer token.
 */
async function signedUrl(
	principal: PiRoamPrincipal | undefined,
	path: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string> {
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("markdown-documents: saving through the page needs a person's sign-in", {
			message: messages.message("noSignIn"),
		});
	}
	return (await (await ctx.get(SignIns, {})).urlToken({ signIn: principal.signIn, path }, ctx)).url;
}

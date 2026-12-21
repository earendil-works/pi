// The Markdown documents plugin on the server: the kind over its live text (`DocumentText`, kept by the base: one per
// document, persisted as it changes, retired with the document) and the send (`sends.ts`). The things layer makes,
// links, admits and deletes documents. A make's first text is the text's before the commit that makes the document
// (`making`). A document made before documents had a live text starts, at its text's first open, from its newest
// version (`store.ts`); its old versions go when it goes (`deleted`). Versions 1 and 2 of the kind are accepted from no
// holder.

import { type Ctx, callerKeyOf, defineFacet, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { documentSource, Gives, ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { DOCUMENT_BYTES_MAX, type DocumentId, DocumentKind, DocumentText } from "./contract.ts";
import { messages } from "./messages.ts";
import { markdownDocumentsPlugin } from "./plugin.ts";
import { sent } from "./sends.ts";
import { DocumentsStore, serveStore } from "./store.ts";

/**
 * Every document's live text: a person's typing bounded by `DOCUMENT_BYTES_MAX` UTF-16 code units, a server edit (the
 * agents', a make's) by as many bytes of UTF-8, checked before anything is written; its first open starts from the
 * document's newest old version, if it has one.
 */
const Text = markdownDocumentsPlugin.textServer(DocumentKind, DocumentText, {
	maxLength: DOCUMENT_BYTES_MAX,
	check: checkSize,
	source: ({ thing, store }) => documentSource(store, { seed: (ctx) => newestVersion(thing, ctx) }),
});

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, DocumentKind, {
		texts: [Text],
		implement: ({ thing, workspace, caller, self }) => {
			const text = Text.at(self, thing, caller);
			// What the caller gets where they see the document (where it lives, its name) and that place's kind: for
			// `send`.
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			return {
				...text.members,
				readText: async (_args, ctx) => ({ markdown: (await text.read(ctx)).text }),
				writeText: async ({ markdown }, ctx) => {
					await text.setText(markdown, ctx);
					return null;
				},
				edit: async ({ edits }, ctx) => {
					await text.replace(edits, ctx);
					return null;
				},
				send: (args, ctx) =>
					sent({ host: runtime.value.host, workspace, document: thing, text, given, place }, args, ctx),
			};
		},
		/**
		 * A new document's first text (empty when the make gave none), before the commit that makes it: every read finds
		 * it from then on, and only documents made before the live text read their old versions.
		 */
		making: async ({ thing, input }, ctx) => {
			await Text.start(thing, input.markdown ?? "", ctx);
		},
		/** Its old versions go with it (its text goes with it too, the base's). `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(DocumentsStore, {})).clear({ document: thing }, ctx);
		},
	});
});

/** Document `document`'s newest old version; empty for a document that has none. */
async function newestVersion(document: DocumentId, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const store = await ctx.get(DocumentsStore, {});
	try {
		return (await store.newest({ document }, ctx)) ?? "";
	} finally {
		store.release();
	}
}

/** Refuses a text past `DOCUMENT_BYTES_MAX` of UTF-8, saying its size. */
function checkSize(text: string): void {
	const bytes = Buffer.byteLength(text, "utf8");
	if (bytes <= DOCUMENT_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `markdown-documents: the document is ${mib} MiB (${bytes} bytes of UTF-8); at most 2 MiB`, {
		message: messages.message("tooLarge"),
	});
}

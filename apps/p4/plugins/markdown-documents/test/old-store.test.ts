// A store written before documents had a live text, opened by the plugin now (data.md, "The test every change needs"):
// a document whose versions version 1 of the documents store wrote, and whose text was never opened, starts from its
// newest version; the text written since is kept across a restart; and the document's removal clears its old versions.
// Each run is a host on the same store file (`world`'s `at`), stopped before the next opens it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	EpochMs,
	int,
	method,
	obj,
	type P4Principal,
	type PluginFacet,
	str,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { thingsStore } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { type DocumentId, DocumentKind } from "../contract.ts";
import { markdownDocumentsPlugin } from "../plugin.ts";
import documentsServer from "../server.ts";
import { DocumentsStore, Versions } from "../store.ts";

/** The plugin as it is now. */
const DOCUMENTS: PluginFacet<P4Principal> = { name: "pi.markdown-documents", facet: documentsServer };

/**
 * Version 1 of the documents store, as far as writing versions goes: an object of the store's own name, so its table is
 * the one the plugin reads now.
 */
const OldStore = markdownDocumentsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ document: str<DocumentId>(), version: int({ min: 1 }), markdown: str(), writtenAt: EpochMs })),
	},
});

/** The plugin as version 1 of its store wrote versions. */
const OLD: PluginFacet<P4Principal> = {
	name: "pi.markdown-documents",
	facet: defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const versions = self.table(Versions);
			return {
				put: (row, ctx) =>
					self.tx(async (tx) => {
						tx.put(versions, row);
						return null;
					}, ctx),
			};
		});
	}),
};

describe("a store written before documents had a live text", () => {
	it("opens a document on its newest version, keeps what is written since across a restart, and clears the versions with it", async () => {
		// The document made without a first text: nothing of its text stored. The first host's directory holds the file.
		const first = await world(context, [DOCUMENTS]);
		try {
			await first.stop(context);
			await opened(first.path);
		} finally {
			await first.close(context);
		}
	});
});

/** The case's runs on the store file at `path` (see the file's head). */
async function opened(path: string): Promise<void> {
	const { pi, document } = await run(path, [DOCUMENTS], async (w) => {
		const pi = (await thingsStore(w.host, context)).pi;
		const { thing } = await w.host.root(
			async (ctx) =>
				makeThing(await ctx.get(Things, {}), DocumentKind, { workspace: pi, name: "Plan", input: {}, by: BY }, ctx),
			context,
		);
		return { pi, document: thing };
	});
	// Its versions, as version 1 of the store wrote them.
	await run(path, [OLD], async (w) => {
		await w.host.root(async (ctx) => {
			const old = await ctx.get(OldStore, {});
			await old.put({ document, version: 1, markdown: "# One", writtenAt: 1 as EpochMs }, ctx);
			await old.put({ document, version: 2, markdown: "# Two\n\nThe newest.", writtenAt: 2 as EpochMs }, ctx);
		}, context);
	});
	// The plugin now: the text starts from version 2, and a person's edit is kept.
	await run(path, [DOCUMENTS], async (w) => {
		assert.equal(await textIn(w, pi, document), "# Two\n\nThe newest.");
		await w.host.root(async (ctx) => {
			const ref = await ctx.get(DocumentKind.contract, { workspace: pi, thing: document });
			await ref.edit!({ edits: [{ old: "The newest.", new: "Edited live." }] }, ctx);
		}, context);
	});
	// After a restart: the edited text, not version 2 again.
	await run(path, [DOCUMENTS], async (w) => {
		assert.equal(await textIn(w, pi, document), "# Two\n\nEdited live.");
		// Removed, its old versions go with it.
		await (await thingsStore(w.host, context)).remove({ workspace: pi, thing: document }, context);
		const store = await w.host.get(DocumentsStore, {}, context);
		await eventually(
			() => store.newest({ document }, context),
			(newest) => newest === null,
		);
	});
}

/** A host on the store file at `path` with `plugins` loaded, for `work`; stopped after it, the file kept. */
async function run<T>(path: string, plugins: readonly PluginFacet<P4Principal>[], work: (w: World) => Promise<T>) {
	const w = await world(context, plugins, { at: path });
	try {
		return await work(w);
	} finally {
		await w.stop(context);
	}
}

/** Document `document`'s text now, read as the server. */
async function textIn(w: World, pi: WorkspaceId, document: DocumentId): Promise<string> {
	return w.host.root(
		async (ctx) =>
			(await (await ctx.get(DocumentKind.contract, { workspace: pi, thing: document })).readText!({}, ctx)).markdown,
		context,
	);
}

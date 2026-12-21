// A store the plugin's version before the live text wrote (`old-plugin/`, that version's code as it shipped), opened by
// the plugin now (data.md, "The test every change needs"): a document that version made and wrote a second version of
// starts its text from the newest version; what is typed since is kept across a restart, never the newest version again;
// and the document's removal clears its old versions. Each run is a host on the same store file, stopped before the
// next opens it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type PluginFacet,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { kindServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { type DocumentId, DocumentKind } from "../contract.ts";
import documentsServer from "../server.ts";
import { DocumentsStore } from "../store.ts";
import { DocumentKind as OldDocumentKind } from "./old-plugin/contract.ts";
import oldServer from "./old-plugin/server.ts";

/** The plugin's name, the same in both versions. */
const NAME = "pi.markdown-documents";

/** The plugin as it is now. */
const DOCUMENTS: PluginFacet<PiRoamPrincipal> = { name: NAME, facet: documentsServer };

describe("a store the plugin's version before the live text wrote", () => {
	it("opens a document on its newest version, keeps what is typed since across a restart, and clears the versions with it", async () => {
		// The old plugin makes the document ("one") and Ann writes its version 2 ("two").
		const old = await kindServer({ name: NAME, root: "", server: oldServer }, OldDocumentKind, context);
		try {
			const document = await old.thingIn(old.pi, "Plan", { markdown: "one" });
			const ann = await old.person("Ann");
			await old.holding(ann, old.pi, document, async (ref, ctx) => {
				assert.equal(await ref.writeVersion!({ markdown: "two", base: 1 }, ctx), 2);
			});
			await old.world.stop(context);
			// The kind keeps its name across versions: the old kind's id is the new kind's.
			await reopened(old.world.path, old.pi, document as string as DocumentId);
		} finally {
			await old.close();
		}
	});
});

/** The runs of the plugin now on the store file at `path`, where the old plugin made `document` in `pi`. */
async function reopened(path: string, pi: WorkspaceId, document: DocumentId): Promise<void> {
	// The text starts from version 2, and an edit is kept.
	await run(path, async (w) => {
		assert.equal(await textIn(w, pi, document), "two");
		await w.host.root(async (ctx) => {
			const ref = await ctx.get(DocumentKind.contract, { workspace: pi, thing: document });
			await ref.edit!({ edits: [{ old: "two", new: "two, edited live" }] }, ctx);
		}, context);
	});
	// After a restart: the edited text, not version 2 again; removed, its old versions go with it.
	await run(path, async (w) => {
		assert.equal(await textIn(w, pi, document), "two, edited live");
		await (await thingsStore(w.host, context)).remove({ workspace: pi, thing: document }, context);
		const store = await w.host.get(DocumentsStore, {}, context);
		await eventually(
			() => store.newest({ document }, context),
			(newest) => newest === null,
		);
	});
}

/** A host with the plugin now on the store file at `path`, for `work`; stopped after it, the file kept. */
async function run(path: string, work: (w: World) => Promise<void>): Promise<void> {
	const w = await world(context, [DOCUMENTS], { at: path });
	try {
		await work(w);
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

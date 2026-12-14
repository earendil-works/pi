// The docs object on the server (`server.ts`): a session's worker lists the docs of the plugins the server found,
// Pi Roam's own and the identity plugin's README among them, with the built-in root, and reads one; a person and the
// server itself are refused.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type P4Principal } from "@earendil-works/p4/v1";
import { ids, person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { type DocId, Docs } from "../own.ts";

let t: TestServer;

before(async () => {
	t = await testServer({ plugins: [] }, context);
});

after(() => t?.close(context));

/** A session's worker, as the agents' tools call. */
const WORKER: P4Principal = { kind: "worker", session: ids.session("s1") };

describe("pi.identity.docs", () => {
	it("lists the found plugins' docs for a session's worker, and reads one", async () => {
		const { list, read } = await t.host.root(
			async (ctx) => {
				const docs = await ctx.get(Docs, {});
				return {
					list: await docs.list({}, ctx),
					read: await docs.read({ doc: "identity:pi-roam" as DocId }, ctx),
				};
			},
			context,
			{ principal: WORKER },
		);
		const found = new Set(list.docs.map(({ doc }) => doc));
		assert.ok(found.has("identity" as DocId) && found.has("identity:pi-roam" as DocId), [...found].join(", "));
		assert.equal(list.roots.own, t.userRoot, "the owner's root, where a new plugin goes");
		assert.equal(read.title, "Pi Roam");
		assert.match(read.text, /Earendil Inc\./);
	});

	it("refuses a person and the server", async () => {
		const leo = await person(t, { name: "Leo" }, context);
		for (const principal of [leo, { kind: "server" } as const])
			await assert.rejects(
				t.host.root((ctx) => ctx.get(Docs, {}), context, { principal }),
				(error) => isChordError(error) && error.code === "forbidden",
				principal.kind,
			);
	});
});

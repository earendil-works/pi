// The docs object on the server (`server.ts`, `docs-found.ts`): a session's worker lists the base's shipped docs in
// their reading order, each with its title, summary and size, and reads one; a person and the server are refused. Paths
// on This device go only to a session whose agents hold Work there, asked at each call (This device hidden in the
// session: no Work, no path). A section-only doc is refused whole and read by section; an unknown id is refused naming
// a near one; an outline answers the headings.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, isChordError, type P4Principal } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing, SHIPPED_DOCS } from "@earendil-works/p4/v1/server";
import {
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { type DocId, Docs, type DocsList } from "../own.ts";

let t: TestServer;
let h: TestHarness;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	// A real session, whose agents hold Work on This device while it is shown there.
	h = await testHarness(t, { plugins: [] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's worker, as the agents' tools call. */
const worker = (): P4Principal => ({ kind: "worker", session: h.session });

/** Runs `call` as the session's worker. */
function asWorker<T>(call: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return t.host.root(call, context, { principal: worker() });
}

/** `Docs.list` as the session's worker. */
const list = () => asWorker(async (ctx) => (await ctx.get(Docs, {})).list({}, ctx));

/** `Docs.read` as the session's worker. */
const read = (args: { doc: string; section?: string; part?: number }) =>
	asWorker(async (ctx) => (await ctx.get(Docs, {})).read({ ...args, doc: args.doc as DocId }, ctx));

/** `Docs.outline` as the session's worker. */
const outline = (doc: string) => asWorker(async (ctx) => (await ctx.get(Docs, {})).outline({ doc: doc as DocId }, ctx));

/** Shows or hides This device in the session: hidden, the session's agents hold no Work on it. */
async function showDevice(shown: boolean): Promise<void> {
	const store = await thingsStore(t.host, context);
	const device = await t.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	await store.setSwitch({ workspace: h.workspace, item: { kind: "thing", thing: device }, shown }, context);
}

/** A doc of p4's `docs/`. */
const file = (name: string) => readFile(new URL(`../../../docs/${name}.md`, import.meta.url), "utf8");

/** The listed paths, none when the rows carry none. */
const paths = (list: DocsList) =>
	list.base.flatMap((row) => (row.kind === "doc" && row.path !== undefined ? [row.path] : []));

describe("pi.docs.docs", () => {
	it("lists the shipped docs in reading order with title, summary and size", async () => {
		const listed = await list();
		assert.deepEqual(
			listed.base.map(({ doc }) => doc),
			SHIPPED_DOCS.map(({ topic }) => `pi:${topic}`),
		);
		const overview = listed.base[0]!;
		assert.ok(overview.kind === "doc");
		assert.equal(overview.title, "Pi Roam");
		assert.match(overview.summary, /^What Pi and Pi Roam are/);
		assert.equal(overview.tokens, Math.ceil(Buffer.byteLength(await file("pi-roam")) / 3.5));
		assert.ok(overview.whole);
		const reference = listed.base.find(({ doc }) => doc === "pi:target-api")!;
		assert.ok(reference.kind === "doc" && !reference.whole);
	});

	it("refuses a person and the server", async () => {
		const leo = await person(t, { name: "Leo" }, context);
		for (const principal of [leo, { kind: "server" } as const])
			await assert.rejects(
				t.host.root((ctx) => ctx.get(Docs, {}), context, { principal }),
				(error) => isChordError(error, "forbidden"),
				principal.kind,
			);
	});

	it("shows paths only while the session's agents hold Work on This device, asked at each call", async () => {
		const withWork = await list();
		assert.equal(paths(withWork).length, SHIPPED_DOCS.length);
		assert.ok(paths(withWork)[0]!.endsWith("docs/pi-roam.md"));
		const whole = await read({ doc: "pi:pi-roam" });
		assert.ok(whole.path?.endsWith("docs/pi-roam.md"));
		await showDevice(false);
		try {
			assert.deepEqual(paths(await list()), []);
			assert.equal((await read({ doc: "pi:pi-roam" })).path, undefined);
		} finally {
			await showDevice(true);
		}
	});

	it("reads a doc whole, a section-only doc by section only, and a part", async () => {
		const whole = await read({ doc: "pi:pi-roam" });
		const text = await file("pi-roam");
		assert.deepEqual(
			{ ...whole, path: undefined },
			{
				kind: "text",
				doc: "pi:pi-roam",
				title: "Pi Roam",
				chars: text.length,
				part: 0,
				parts: 1,
				text,
				path: undefined,
			},
		);
		await assert.rejects(
			read({ doc: "pi:target-api" }),
			(error) => isChordError(error, "invalid") && /pi:target-api is read by section/.test(error.message),
		);
		const section = await read({ doc: "pi:target-api", section: "h2" });
		assert.equal(section.section, "h2");
		assert.ok(section.text.startsWith("#") && section.chars === section.text.length);
		const recipes = await file("recipes");
		const part = await read({ doc: "pi:recipes", part: 2 });
		assert.equal(part.chars, recipes.length);
		assert.ok(part.parts > 1 && part.part === 2 && recipes.includes(part.text));
	});

	it("refuses an unknown id, naming a near one", async () => {
		for (const [doc, near] of [
			["pi.recipes", ' (did you mean "pi:recipes"?)'],
			["pi:process", ""],
			["../docs/process", ""],
		] as const)
			await assert.rejects(
				read({ doc }),
				(error) =>
					isChordError(error, "invalid") &&
					error.message === `docs: no doc "${doc}"${near}: docs__list lists the docs`,
				doc,
			);
	});

	it("answers an outline's page: the headings with their keys and sizes", async () => {
		const page = await outline("pi:names");
		assert.equal(page.page, 1);
		assert.equal(page.headings[0]!.key, "h1");
		assert.equal(
			page.headings.reduce((sum, { own }) => sum + own, 0),
			(await file("names")).length,
		);
	});
});

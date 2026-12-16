// The notes plugin end to end (`kindE2E`: p4's real server on a copy of the built-in plugins, clients over `/chord`
// signed in as persons): Ann and Ben are put into Pi, a notebook is made there, Ben's Write withheld; both hold it
// open, Ann writes and Ben sees her note live, named, with no writing members of his own (`withTicks(ref, "write")` is
// `undefined`). A reload of the notes plugin (a real edit of its server facet, applied as `p4 apply` does, restarting
// both callers' objects) while both hold it keeps the notes and both holds: Ann writes again and Ben sees it; a second
// edit reloads again. A rename of the notebook keeps its holder bound (no re-bind: the name is no part of the
// admission) and every row object of its list, and a call sent right before it answers. The agent's tools are the
// worker test's (`giving`).
// p4-test: heavy (launches a copy of p4 or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference, until, withTicks } from "@earendil-works/p4/v1";
import { thingsStore, within } from "@earendil-works/p4/v1/testing";
import { type KindE2E, kindE2E, restarted } from "../../../test/things/kind-e2e.ts";
import { NotesKind } from "../contract.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: its reload edits and applies the plugin: 4 s alone, up to 110 s
 * in the gates (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

let running: KindE2E | undefined;

afterEach(async () => {
	await running?.close();
	running = undefined;
});

/** Waits until `notes` shows `text` first, written by `name`. */
async function shows(notes: Reference<typeof NotesKind.contract>, text: string, name: string): Promise<void> {
	await until(
		notes.list!,
		({ rows: [first] }) => first?.text === text && first.author.kind === "person" && first.author.name === name,
		within(`"${text}" by ${name}`, context),
	);
}

describe("the notes end to end", () => {
	it(
		"shows a writer's note in a reader's open notebook live, also across a reload of the plugin",
		BUILDS,
		async () => {
			const e = await kindE2E(["notes"], context);
			running = e;
			const [ann, ben] = [await e.person("Ann"), await e.person("Ben")];
			const thing = await e.thingIn(NotesKind.name, "Plan");
			await e.role(thing, { kind: "person", person: ben.person }, "viewer"); // a reader: below Write
			const notebook = { workspace: e.pi, thing };
			const anns = await (await e.client(ann)).get(NotesKind.contract, notebook, context);
			const bens = await (await e.client(ben)).get(NotesKind.contract, notebook, context);
			// Ben's page shows the list: it follows it for the whole test (a `listOf` member runs while followed).
			(await bens.list!.watch(context)).start(async () => {});
			assert.equal(anns.name.value, "Plan");
			assert.notEqual(withTicks(anns, "read", "write"), undefined);
			assert.equal(bens.name.value, "Plan");
			assert.equal(withTicks(bens, "write"), undefined);
			assert.notEqual(withTicks(bens, "read"), undefined);
			await withTicks(anns, "write")!.add({ text: "before the reload" }, context);
			await shows(bens, "before the reload", "Ann");
			const applied = await e.reload("notes");
			assert.deepEqual(restarted(applied, NotesKind.name), { changed: ["notes"], restarted: 2 });
			await until(
				anns.state,
				(state) => state.kind === "live" && withTicks(anns, "write") !== undefined,
				within("Ann live", context),
			);
			await withTicks(anns, "write")!.add({ text: "after the reload" }, context);
			await shows(bens, "after the reload", "Ann");
			// A second edit of the same file reloads again.
			const again = await e.reload("notes");
			assert.deepEqual(restarted(again, NotesKind.name), { changed: ["notes"], restarted: 2 });
			await until(
				anns.state,
				(state) => state.kind === "live" && withTicks(anns, "write") !== undefined,
				within("Ann live again", context),
			);
			assert.deepEqual(
				bens.list!.value.rows.map(({ text }) => text),
				["after the reload", "before the reload"],
			);
			assert.deepEqual(e.t.errors, []);
		},
	);
});

describe("a notebook renamed", () => {
	it("keeps its holder bound and its list's row objects, and a call sent right before it answers", async () => {
		const e = await kindE2E([], context);
		running = e;
		const ann = await e.person("Ann");
		const thing = await e.thingIn(NotesKind.name, "Plan");
		const anns = await (await e.client(ann)).get(NotesKind.contract, { workspace: e.pi, thing }, context);
		(await anns.list!.watch(context)).start(async () => {});
		const write = withTicks(anns, "write")!;
		for (const text of ["one", "two", "three"]) await write.add({ text }, context);
		await until(anns.list!, (list) => list.rows.length === 3, within("three notes", context));
		const rows = anns.list!.value.rows;
		const states: string[] = [];
		(await anns.state.watch(context)).start(async (call) => {
			if (call.kind === "value") states.push(call.value.kind);
		});
		const added = write.add({ text: "four" }, context);
		const store = await thingsStore(e.t.host, context);
		await store.rename({ thing, name: "Plan B" }, context);
		await until(anns.name, (name) => name === "Plan B", within("the new name", context));
		// A rebuilt object re-binds its holders: its new name would come with a fresh snapshot, after a `loading`.
		assert.deepEqual(
			states.filter((kind) => kind !== "live"),
			[],
			"no re-bind",
		);
		const now = anns.list!.value.rows;
		assert.ok(
			rows.every((row) => now.includes(row)),
			"every row object kept",
		);
		await added;
		assert.equal(withTicks(anns, "write"), write);
		assert.deepEqual(e.t.errors, []);
	});
});

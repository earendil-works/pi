// The notes plugin end to end (`kindE2E`: p4's real server on a copy of the built-in plugins, clients over `/chord`
// signed in as persons): Ann and Ben are put into Pi, a notebook is made there, Ben's Write withheld; both hold it
// open, Ann writes and Ben sees her note live, named, with no writing members of his own (`withTicks(ref, "write")` is
// `undefined`). A reload of the notes plugin (a real edit of its server facet, applied as `p4 apply` does, restarting
// both callers' objects) while both hold it keeps the notes and both holds: Ann writes again and Ben sees it; a second
// edit reloads again. The agent's tools are the worker test's (`giving`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NotesKind, type Reference, until, withTicks } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { type KindE2E, kindE2E, restarted } from "../../things/test/kind-e2e.ts";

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
			const e = await kindE2E(context);
			running = e;
			const [ann, ben] = [await e.person("Ann"), await e.person("Ben")];
			const thing = await e.thingIn(NotesKind.name, "Plan");
			await e.ticks(thing, { kind: "person", person: ben.person }, ["write"], false);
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
			const applied = await e.reload("notes", "@earendil-works/p4-notes");
			assert.deepEqual(restarted(applied, NotesKind.name), { changed: ["@earendil-works/p4-notes"], restarted: 2 });
			await until(
				anns.state,
				(state) => state.kind === "live" && withTicks(anns, "write") !== undefined,
				within("Ann live", context),
			);
			await withTicks(anns, "write")!.add({ text: "after the reload" }, context);
			await shows(bens, "after the reload", "Ann");
			// A second edit of the same file reloads again.
			const again = await e.reload("notes", "@earendil-works/p4-notes");
			assert.deepEqual(restarted(again, NotesKind.name), { changed: ["@earendil-works/p4-notes"], restarted: 2 });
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

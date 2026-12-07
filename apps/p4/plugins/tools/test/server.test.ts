// The coding tools on the server (`server.ts`, target §3, §4): the seeded one in Pi with every tool on; a made one's
// switches from its input; `setDisabled` storing them for an Editor, written and read in the kind's order, each once;
// `switchTool` flipping one in its commit, the others as stored then (two at once both hold)
// (the row in SQLite too; an older row naming a tool the kind no longer knows read without it; a Viewer may only read
// them); a name the kind doesn't know refused (so two lists naming the same tools are one spelling); the row gone with
// its thing once its delete ran, and removing again is safe.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { refused } from "../../things/test/kind-server.ts";
import { CodingToolsStore } from "../server.ts";
import { seeded, stored, switchOff, type ToolsWorld, toolsWorld } from "./tools-world.ts";

let n: ToolsWorld;

beforeEach(async () => {
	n = await toolsWorld();
});

afterEach(async () => {
	await n.close();
});

describe("the coding tools on the server", () => {
	it("seeds Pi's with every tool on; a made one's switches come from its input, in the kind's order, each once", async () => {
		assert.deepEqual(await stored(n, await seeded(n)), []);
		const s1 = await n.workspace(ids.session("s1"));
		const own = await n.thingIn(s1, "Own", { disabled: ["bash", "edit", "bash"] });
		assert.deepEqual(await stored(n, own), ["edit", "bash"], "the input's switches, each once, in order");
	});

	it("stores setDisabled for an Editor in the kind's order, each once; a Viewer reads them and can't switch", async () => {
		const tools = await seeded(n);
		await switchOff(n, tools, ["bash", "write", "bash"]);
		assert.deepEqual(await stored(n, tools), ["write", "bash"], "the switches set, each once, in order");
		const leo = await n.person("Leo");
		await n.role(n.pi, n.pi, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, tools, async (ref) => {
			assert.deepEqual(withTicks(ref, "read")?.disabled.value, ["write", "bash"]);
			assert.equal(withTicks(ref, "edit"), undefined);
		});
	});

	it("flips one switch in its commit, the others as stored then: two at once both hold; each answers what it wrote", async () => {
		const tools = await seeded(n);
		const kim = await n.person("Kim");
		const answers = await n.holding(kim, n.pi, tools, (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			return Promise.all([
				edit.switchTool({ tool: "bash", on: false }, ctx),
				edit.switchTool({ tool: "read", on: false }, ctx),
			]);
		});
		// Each answers its own switch, the one committed last both.
		assert.deepEqual(
			[
				await stored(n, tools),
				answers[0].includes("bash"),
				answers[1].includes("read"),
				answers.some((disabled) => disabled.length === 2),
			],
			[["read", "bash"], true, true, true],
		);
		const on = await n.holding(kim, n.pi, tools, (ref, ctx) =>
			withTicks(ref, "edit")!.switchTool({ tool: "bash", on: true }, ctx),
		);
		assert.deepEqual([await stored(n, tools), on], [["read"], ["read"]]);
	});

	// Astra, recheck: the read deduplicated, the row kept every name it was given.
	it("writes the row itself in the kind's order, each once", async () => {
		const tools = await seeded(n);
		await switchOff(n, tools, ["bash", "write", "bash"]);
		const db = new DatabaseSync(n.world.path, { readOnly: true });
		try {
			const row = db
				.prepare('select disabled from "p4.tools.coding-store:p4.tools.coding" where codingTools = ?')
				.get(tools);
			// A JSON column, stored as its text.
			assert.deepEqual(JSON.parse(String(row?.disabled)), ["write", "bash"], "the row as written");
		} finally {
			db.close();
		}
	});

	it("reads a row an older kind version wrote as the tools the kind knows, in its order, each once", async () => {
		const tools = await seeded(n);
		const db = new DatabaseSync(n.world.path);
		try {
			// A tool a later Durable dropped, and names out of order: what only a row written before can hold.
			db.prepare('update "p4.tools.coding-store:p4.tools.coding" set disabled = ? where codingTools = ?').run(
				JSON.stringify(["legacy", "bash", "write", "bash"]),
				tools,
			);
		} finally {
			db.close();
		}
		assert.deepEqual(await stored(n, tools), ["write", "bash"], "an older row read each once, in order");
	});

	// Astra, review round 1: `["read,write"]` and `["read", "write"]` were one decision; a name no tool has was a change.
	for (const name of ["read,write", "legacy"]) {
		it(`refuses a switch the kind doesn't know: ${name}`, async () => {
			const tools = await seeded(n);
			const kim = await n.person("Kim");
			await refused(
				n.holding(kim, n.pi, tools, (ref, ctx) => withTicks(ref, "edit")!.setDisabled([name as never], ctx)),
				"invalid",
			);
			assert.deepEqual(await stored(n, tools), []);
		});
	}

	it("clears a thing's switches once its delete ran, and clearing again is safe", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const own = await n.thingIn(s1, "Own", { disabled: ["bash"] });
		await n.things.remove({ workspace: s1, thing: own }, context);
		// The `deleted` hook runs after the removal's commit, in the things store's retire job.
		await eventually(
			() => n.world.runs("p4.things.retire"),
			(runs) => runs === 0,
		);
		assert.equal(await stored(n, own), undefined, "the switches gone with the thing");
		const store = await n.host.get(CodingToolsStore, {}, context);
		await store.remove({ codingTools: own }, context);
		assert.equal(await stored(n, own), undefined);
	});
});

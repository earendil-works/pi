// The coding tools on the server (`server.ts`, target §3, §4): the seeded one in Pi with every tool on; a made one's
// switches from its input; `switchTool` flipping one in its commit for an Editor, the others as stored then (two at
// once both hold), written and read in the kind's order, each once (the row in SQLite too; an older row naming a tool
// the kind no longer knows read without it; a Viewer may only read them); a name the kind doesn't know refused (so two
// lists naming the same tools are one spelling); the row gone with its thing once its delete ran, and removing again is
// safe. Pi's switches from the files (`policy.value`): read as stored, a file's list converted to the kind's order
// (each once), one that failed the compile's check left out with its reason, a write answered per field; a lock from
// the Pi's own pi.json bound to the converted list before the push, which the store's checked write takes, in force
// (server code's divergent switch then refused); a reload of the plugin while an Editor holds Pi's coding tools gates
// the new registration and puts it in force again, the holder reading the locked list without Edit, the checked write
// still refusing. `manage` is a switch beside the tools, read and written last; a holder of version 1 reads and is
// answered the tools alone. A person's switch queued for its commit when their call was cancelled never commits; one
// whose caller stays does.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, Server, until, withCancel, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, PolicySnapshots, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { lockedOn, valueHooksOf } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { CodingToolsKind, CodingToolsKindV1 } from "../contract.ts";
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
		const own = await n.thingIn(s1, "Own", { disabled: ["manage", "bash", "edit", "bash"] });
		assert.deepEqual(await stored(n, own), ["edit", "bash", "manage"], "the input's switches, each once, in order");
	});

	it("stores an Editor's switches in the kind's order, each once; a Viewer reads them and can't switch", async () => {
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

	it("flips one switch in its commit, the rest as stored: two at once both hold, each answering its write", async () => {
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
	it("writes the row itself in the kind's order, each once, a switch flipped and a whole list set alike", async () => {
		const tools = await seeded(n);
		await switchOff(n, tools, ["bash", "write", "bash"]);
		const s1 = await n.workspace(ids.session("s1"));
		const own = await n.thingIn(s1, "Own", { disabled: ["bash", "edit", "bash"] });
		const db = new DatabaseSync(n.world.path, { readOnly: true });
		try {
			const query = db.prepare('select disabled from "pi.tools.coding-store:pi.tools.coding" where codingTools = ?');
			// A JSON column, stored as its text.
			const row = (thing: string) => JSON.parse(String(query.get(thing)?.disabled));
			assert.deepEqual(
				[row(tools), row(own)],
				[
					["write", "bash"],
					["edit", "bash"],
				],
				"the row as written",
			);
		} finally {
			db.close();
		}
	});

	it("reads a row an older kind version wrote as the tools the kind knows, in its order, each once", async () => {
		const tools = await seeded(n);
		const db = new DatabaseSync(n.world.path);
		try {
			// A tool a later Durable dropped, and names out of order: what only a row written before can hold.
			db.prepare('update "pi.tools.coding-store:pi.tools.coding" set disabled = ? where codingTools = ?').run(
				JSON.stringify(["legacy", "bash", "write", "bash"]),
				tools,
			);
		} finally {
			db.close();
		}
		assert.deepEqual(await stored(n, tools), ["write", "bash"], "an older row read each once, in order");
	});

	// Astra, review round 1: `["read,write"]` and `["read", "write"]` were one decision; a name no tool has was a
	// change.
	for (const name of ["read,write", "legacy"]) {
		it(`refuses a switch the kind doesn't know: ${name}`, async () => {
			const tools = await seeded(n);
			const kim = await n.person("Kim");
			await refused(
				n.holding(kim, n.pi, tools, (ref, ctx) =>
					withTicks(ref, "edit")!.switchTool({ tool: name as never, on: false }, ctx),
				),
				"invalid",
			);
			assert.deepEqual(await stored(n, tools), []);
		});
	}

	it("keeps manage last among the switches, and gives a holder of version 1 the tools alone", async () => {
		const tools = await seeded(n);
		await switchOff(n, tools, ["manage", "bash"]);
		assert.deepEqual(await stored(n, tools), ["bash", "manage"], "manage written last");
		const ann = await n.person("Ann");
		const v1 = await n.host.root(
			async (ctx) => {
				const ref = withTicks(
					await ctx.get(CodingToolsKindV1.contract, { workspace: n.pi, thing: tools }),
					"edit",
				)!;
				return { read: ref.disabled.value, answer: await ref.switchTool({ tool: "write", on: false }, ctx) };
			},
			context,
			{ principal: ann },
		);
		assert.deepEqual(v1, { read: ["bash"], answer: ["write", "bash"] }, "version 1's switches without manage");
		assert.deepEqual(await stored(n, tools), ["write", "bash", "manage"], "manage kept by version 1's switch");
	});

	it("clears a thing's switches once its delete ran, and clearing again is safe", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const own = await n.thingIn(s1, "Own", { disabled: ["bash"] });
		await n.things.remove({ workspace: s1, thing: own }, context);
		// The `deleted` hook runs after the removal's commit, in the things store's retire job.
		await eventually(
			() => n.world.runs("pi.things.retire"),
			(runs) => runs === 0,
		);
		assert.equal(await stored(n, own), undefined, "the switches gone with the thing");
		const store = await n.host.get(CodingToolsStore, {}, context);
		await store.remove({ codingTools: own }, context);
		assert.equal(await stored(n, own), undefined);
	});
});

describe("a switch whose call was cancelled before its commit", () => {
	for (const cancelled of [true, false]) {
		it(`${cancelled ? "never commits, queued when its caller went" : "commits, queued, when its caller stays"}`, async () => {
			const tools = await seeded(n);
			const kim = await n.person("Kim");
			await n.holding(kim, n.pi, tools, async (ref, ctx) => {
				// The store's commit queue held (an export reads it): Kim's switch is queued behind it.
				const exported = n.host.exportHostData(Server(), context);
				await exported.next();
				const { context: call, cancel } = withCancel(ctx);
				const switched = withTicks(ref, "edit")!
					.switchTool({ tool: "bash", on: false }, call)
					.then(
						() => "switched",
						(error: unknown) => String(error),
					);
				await turn();
				if (cancelled) cancel(new Error("test: Kim's page went"));
				for await (const _part of exported);
				// Every earlier commit settled once another export takes the queue: Kim's among them.
				for await (const _part of n.host.exportHostData(Server(), context));
				assert.equal((await switched) === "switched", !cancelled);
				assert.deepEqual(
					await stored(n, tools),
					cancelled ? [] : ["bash"],
					cancelled ? "a cancelled person's queued switch never lands" : "an uncancelled one lands",
				);
			});
		});
	}
});

describe("Pi's coding tools from the files", () => {
	it("read as stored, convert a file's list to the kind's order, and write per field", async () => {
		const tools = await seeded(n);
		const hooks = await valueHooksOf(n.host, CodingToolsKind.name);
		assert.deepEqual(await hooks.read(tools), { disabled: [] });
		const why = { namespace: "pi.things", key: "policyFieldInvalid", params: [] };
		assert.deepEqual(
			await hooks.convert(tools, { disabled: { kind: "given", value: ["bash", "write", "bash"], recorded: false } }),
			{ disabled: { kind: "converted", value: ["write", "bash"] } },
			"the kind's order, each once",
		);
		assert.deepEqual(await hooks.convert(tools, { disabled: { kind: "invalid", why } }), {
			disabled: { kind: "leftOut", why },
		});
		assert.deepEqual(await hooks.convert(tools, {}), {});
		assert.deepEqual(await hooks.apply(tools, { disabled: ["write", "bash"] }), { disabled: { kind: "written" } });
		assert.deepEqual(await hooks.read(tools), { disabled: ["write", "bash"] });
	});
});

describe("Pi's coding tools locked from the files", () => {
	let admin: string;
	let locked: ToolsWorld;
	beforeEach(async () => {
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-tools-admin-")));
		locked = await toolsWorld(admin);
	});
	afterEach(async () => {
		await locked.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("bind the lock to the file's list in the kind's order before the push, which the store's checked write takes", async () => {
		const tools = await seeded(locked);
		const kinds = { [CodingToolsKind.name]: { value: { disabled: ["bash", "write", "bash"] }, lock: true } };
		await writeFile(join(locked.world.configDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
		await lockedOn(locked.host, CodingToolsKind.name, "the lock in force");
		const snapshot = await locked.host.registry(PolicySnapshots, context);
		assert.deepEqual(
			snapshot.value?.locked.get(CodingToolsKind.name)?.fields.get("disabled"),
			{ kind: "value", value: ["write", "bash"] },
			"the converted list bound, each once",
		);
		assert.deepEqual(await stored(locked, tools), ["write", "bash"]);
		const store = await locked.host.get(CodingToolsStore, {}, context);
		await refused(store.switchTool({ codingTools: tools, tool: "write", on: true }, context));
	});

	it("stay locked across a reload of the plugin while an Editor holds Pi's coding tools", async () => {
		const tools = await seeded(locked);
		const kinds = { [CodingToolsKind.name]: { value: { disabled: ["bash"] }, lock: true } };
		await writeFile(join(locked.world.configDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
		await lockedOn(locked.host, CodingToolsKind.name, "the lock in force");
		const snapshot = await locked.host.registry(PolicySnapshots, context);
		const before = snapshot.value!.locked.get(CodingToolsKind.name)!.registration;
		const kim = await locked.person("Kim");
		await locked.holding(kim, locked.pi, tools, async (ref, ctx) => {
			assert.equal(withTicks(ref, "edit"), undefined, "Edit withheld in force");
			await locked.reload();
			await until(
				snapshot,
				(now) => {
					const entry = now?.locked.get(CodingToolsKind.name);
					return entry !== undefined && entry.registration !== before;
				},
				within("the new registration in force", ctx),
			);
			await until(ref.disabled!, (disabled) => disabled.join() === "bash", within("the holder reads the list", ctx));
			assert.equal(withTicks(ref, "edit"), undefined, "Edit still withheld");
		});
		const store = await locked.host.get(CodingToolsStore, {}, context);
		await refused(store.switchTool({ codingTools: tools, tool: "bash", on: true }, context));
		assert.deepEqual(await stored(locked, tools), ["bash"]);
		assert.deepEqual(locked.world.errors, []);
	});
});

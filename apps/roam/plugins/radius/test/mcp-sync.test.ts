// Radius's MCP server the plugin keeps in Pi (`mcp-sync.ts`), on a real server against a stand-in Radius, signed in
// through the real plugin: one is made at a sign-in with the switch on (named "radius", by the plugin, at the gateway's
// `/mcp`, signed in through the plugin's source), none with it off; turning it off deletes it and on makes it again
// under the same id;
// deleted by hand it stays deleted and the switch reads off; signed out it stays; nobody else makes a server with the
// source, nor changes its address; the switch is an owner's. Device policy is told which switch keeps the server and
// the models while locked on (`LockedKeeps`). Under device policy (a folder of the test's own): set off from pi.json
// the server goes; locked on, the owner's switch is refused, the server's removal and its workspace's archive and
// removal are refused, and removed with its workspace by server code both kept things are made again under their keys,
// the switches kept on; held closed, no server is made and the plugin's sign-in source gives no address and no token,
// until it is in force; locked off with its server in an archived workspace, the refused removal leaves the server made,
// the switch off. A lock coming in while the owner's switch-off removes the server (the removal held in a copy of the
// plugin) keeps the server made and tells the owner why, also when another pass was under way as the owner turned it
// (and an archived place's refusal as well). A stop between two of the plugin's writes: `mcp-sync-stops.test.ts`.

import assert from "node:assert/strict";
import type { EventEmitter } from "node:events";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	sourceKey,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type McpServerId, McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { LockedKeeps, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { McpSignInSources } from "@earendil-works/pi-roam/v1/server/mcp";
import { ids, person, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { heldClosedOn, lockedOn } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccess } from "../contract.server.ts";
import { RadiusAccount, RadiusModels } from "../contract.ts";
import { MCP_KEY, McpSync } from "../mcp-sync.ts";
import { radiusPlugin } from "../plugin.ts";
import { MODELS_KEY } from "../provider-sync.ts";
import { keptMcpIn, type McpInPi, mcpServersIn, type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;

beforeEach(async () => {
	w = await radiusWorld();
});

afterEach(async () => {
	const errors = [...(w?.t.errors ?? [])];
	await w?.close();
	assert.deepEqual(errors, []);
});

/** An MCP server in Pi: its id and name. */
type Server = McpInPi;

/** The MCP servers living in Pi. */
function servers(): Promise<readonly Server[]> {
	return mcpServersIn(w.t.host, w.pi);
}

/** Waits until the MCP servers in Pi pass `done`. */
function serversUntil(done: (now: readonly Server[]) => boolean): Promise<readonly Server[]> {
	return eventually(servers, done);
}

/** Turns the switch as the owner, answered once Pi follows it. */
function setTools(on: boolean): Promise<null> {
	return w.managing((account, ctx) => account.setTools({ on }, ctx));
}

/** A pass of the MCP sync, waited for: the switch set again to what it is. */
async function settle(): Promise<void> {
	const sync = await w.t.host.get(McpSync, {}, context);
	await sync.setOn({ on: sync.on.value }, context);
}

/** MCP server `thing`'s transport and sign-in source, as the owner (Edit) reads them on the thing. */
function serverAsOwner(thing: ThingId) {
	return w.t.host.root(
		async (ctx) => {
			const ref = await ctx.get(McpServerKind.contract, { workspace: w.pi, thing: thing as McpServerId });
			try {
				const edit = withTicks(ref, "edit")!;
				return {
					transport: await until(edit.transport, () => true, ctx),
					source: await until(edit.source, () => true, ctx),
				};
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: w.owner },
	);
}

/** Deletes thing `thing` in Pi by hand, as the owner. */
function removeByHand(thing: ThingId): Promise<null> {
	return w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing }, ctx));
}

/** The message key `promise` was refused with, else its code, else `made`. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "made";
	} catch (error) {
		if (!isChordError(error)) throw error;
		return (error.details as { message?: { key?: string } } | undefined)?.message?.key ?? error.code;
	}
}

describe("Radius's MCP server kept in Pi", () => {
	it("is made at sign-in with the switch on, named radius, by the plugin, at the gateway's /mcp, through its source", async () => {
		assert.deepEqual(await servers(), [], "none while signed out");
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		assert.equal(made?.name, "radius");
		const row = await w.t.host.root(async (ctx) => {
			const store = await thingsStore(w.t.host, ctx);
			return await store.thing(made!.thing, ctx);
		}, context);
		assert.equal(
			sourceKey(row!.madeBy),
			sourceKey({ kind: "plugin", plugin: radiusPlugin.name }),
			"made by the plugin",
		);
		const access = (await w.t.host.registry(RadiusAccess, context)).value!;
		const held = await serverAsOwner(made!.thing);
		assert.deepEqual(held.transport, { kind: "http", url: `${access.gateway.replace(/\/+$/, "")}/mcp` });
		assert.notEqual(held.source, null, "reached through the plugin's sign-in source");
		await settle();
		assert.equal((await servers()).length, 1, "exactly one");
	});

	it("is not made with the switch off", async () => {
		await setTools(false);
		await w.signIn();
		await settle();
		assert.deepEqual(await servers(), [], "none with the switch off");
	});

	it("is deleted when the switch is turned off, and made again under the same id when it is turned on", async () => {
		await w.signIn();
		const [first] = await serversUntil((now) => now.length === 1);
		await setTools(false);
		assert.deepEqual(await servers(), [], "deleted when turned off");
		await setTools(true);
		const [again] = await serversUntil((now) => now.length === 1);
		assert.equal(again?.thing, first?.thing, "made again under the same id");
		assert.equal(first?.thing, thingIdFor(w.pi, McpServerKind, MCP_KEY), "its id derives from its key");
	});

	it("stays deleted once deleted by hand, and the switch reads off", async () => {
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		await removeByHand(made!.thing);
		await w.managing((account, ctx) => until(account.tools, (on) => !on, within("the switch off", ctx)));
		await settle();
		assert.deepEqual(await servers(), [], "not made again");
	});

	it("stays while signed out", async () => {
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		await until(
			await w.t.host.registry(RadiusAccess, context),
			(now) => now === undefined,
			within("signed out", context),
		);
		await settle();
		assert.deepEqual(await servers(), [made], "the server stays");
	});

	it("is the plugin's alone: nobody else makes one with its source, nor changes its address", async () => {
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		const url = (await serverAsOwner(made!.thing)).transport;
		const input = { transport: url!, source: "pi.radius" };
		const byOwner = w.ownerAtPi(async (pi, ctx) =>
			withTicks(pi, "make")!.makeThing({ kind: McpServerKind.name, name: "mine", input }, ctx),
		);
		assert.equal(await refusal(byOwner), "sourceFixed", "not even the owner, by hand");
		const elsewhere = { kind: "http" as const, url: "https://elsewhere.example/mcp" };
		const moved = w.t.host.root(
			async (ctx) => {
				const server = await ctx.get(McpServerKind.contract, { workspace: w.pi, thing: made!.thing });
				return withTicks(server, "edit")!.setTransport({ transport: elsewhere }, ctx);
			},
			context,
			{ principal: w.owner },
		);
		assert.equal(await refusal(moved), "sourceFixed", "its address stays the source's");
	});
});

describe("device policy's locked keeps", () => {
	it("name the MCP server and the models, each under the account switch that keeps it while locked on", async () => {
		const keeps = (await w.t.host.registry(LockedKeeps, context)).value;
		assert.deepEqual(
			[...keeps]
				.filter(({ lock }) => lock.kind === RadiusAccount.name)
				.sort((a, b) => (a.lock.field < b.lock.field ? -1 : 1)),
			[
				{ kind: RadiusModels.name, key: MODELS_KEY, lock: { kind: RadiusAccount.name, field: "models" } },
				{ kind: McpServerKind.name, key: MCP_KEY, lock: { kind: RadiusAccount.name, field: "tools" } },
			],
		);
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		assert.equal(made?.thing, thingIdFor(w.pi, McpServerKind, MCP_KEY), "the kept server is the one its key names");
	});
});

describe("the tools switch under device policy", () => {
	let admin: string;
	/** Writes device policy's pi.json with the Radius account's entry `entry`. */
	const policy = (entry: object) =>
		writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: { [RadiusAccount.name]: entry } }), { mode: 0o600 });

	beforeEach(async () => {
		// This describe's own world: the one the file's hook made has no device policy folder.
		await w.close();
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-admin-")));
		w = await radiusWorld({ admin: { folder: admin } });
	});

	afterEach(() => rm(admin, { recursive: true, force: true }));

	/** The switch as the owner's Manage reads it, once it reads `on`. */
	const toolsReads = (on: boolean, what: string) =>
		w.managing((account, ctx) => until(account.tools, (now) => now === on, within(what, ctx)));

	it("is set from pi.json: turned off there, the server goes", async () => {
		await w.signIn();
		await serversUntil((now) => now.length === 1);
		await policy({ value: { tools: false } });
		await toolsReads(false, "turned off by pi.json");
		await serversUntil((now) => now.length === 0);
	});

	it("locked on, keeps its server: the owner's switch refused, its removal and its workspace's refused", async () => {
		await policy({ value: { tools: true }, lock: true });
		await w.signIn();
		const [kept] = await serversUntil((now) => now.length === 1);
		await eventually(async () => {
			const key = await refusal(setTools(false));
			if (key !== "policyLocked") throw new Error(`the owner's switch refused while locked: ${key}`);
		});
		assert.equal(await refusal(removeByHand(kept!.thing)), "policyKept", "its removal refused");
		const store = await thingsStore(w.t.host, context);
		const area = await w.workspace(ids.session("area"));
		// Moved, it stays kept where it is.
		await store.move({ workspace: area, from: w.pi, thing: kept!.thing }, context);
		assert.equal(
			await refusal(
				w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.archiveWorkspace({ workspace: area, archived: true }, ctx)),
			),
			"policyKeptInside",
			"its workspace's archive refused",
		);
		assert.equal(
			await refusal(w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeWorkspace({ workspace: area }, ctx))),
			"policyKeptInside",
			"its workspace's removal refused",
		);
	});

	it("held closed, keeps no server and its source gives no address; in force, the server is made", async () => {
		await policy({ value: { tools: "yes" }, lock: true });
		await heldClosedOn(w.t.host, RadiusAccount.name, "held closed");
		await w.signIn();
		// A pass now: it makes nothing, nor tries to (a make while closed is refused by the source it can't use).
		const passed = await settle().then(
			() => "nothing tried",
			(error: unknown) => `a make tried: ${String(error)}`,
		);
		assert.equal(passed, "nothing tried", "no server made or tried while the lock can't be applied");
		assert.deepEqual(await servers(), [], "none made while the lock can't be applied");
		const source = (await w.t.host.registry(McpSignInSources, context)).value.get("pi.radius")!;
		assert.equal(source.url(), undefined, "no address while closed");
		assert.equal(await source.token(context), undefined, "no token while closed");
		await policy({ value: { tools: true }, lock: true });
		await lockedOn(w.t.host, RadiusAccount.name, "in force");
		await serversUntil((now) => now.length === 1);
		assert.notEqual(source.url(), undefined, "its address once in force");
	});

	it("locked on, makes its server and models again once removed with their archived workspace by server code", async () => {
		const store = await thingsStore(w.t.host, context);
		const workspace = await w.workspace(ids.session("area"));
		const models = thingIdFor(w.pi, RadiusModels, MODELS_KEY);
		const tools = thingIdFor(w.pi, McpServerKind, MCP_KEY);
		await w.signIn();
		/** Waits until both kept things live in Pi (`what`: the wait's name). */
		const inPi = (what: string) =>
			eventually(async () => {
				const rows = await store.placesIn(w.pi, context);
				if (![models, tools].every((id) => rows.some(({ thing }) => thing === id))) throw new Error(what);
			});
		await inPi("both made at the sign-in");
		// Moved into a workspace archived before the lock: a caller can't remove it then, server code may.
		for (const thing of [models, tools]) await store.move({ workspace, from: w.pi, thing }, context);
		await store.setArchived({ parent: w.pi, workspace, archived: true }, context);
		await policy({ value: { tools: true, models: true }, lock: true });
		await lockedOn(w.t.host, RadiusAccount.name, "the account's switches locked");
		assert.equal(
			await refusal(w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeWorkspace({ workspace }, ctx))),
			"policyKeptInside",
			"the owner's removal of its workspace refused",
		);
		await store.setArchived({ parent: w.pi, workspace, archived: false }, context);
		// Its kept things retired with it: each `gone` falls back on the lock's refusal (else it fails, retried for good).
		await store.removeWorkspace({ workspace, parent: w.pi }, context);
		await inPi("both made again under their keys");
		// Its deletion's hook (`gone`) fell back on the lock's refusal, failing nothing.
		assert.deepEqual(
			[...w.t.errors],
			[],
			"told it was deleted while locked on, the plugin clears its place and makes it again",
		);
		assert.deepEqual(await w.managing(async (account) => [account.tools.value, account.models.value]), [true, true]);
	});

	it("locked off with its server in an archived workspace, keeps the server made, its switch off", async () => {
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		const store = await thingsStore(w.t.host, context);
		const area = await w.workspace(ids.session("area"));
		await store.move({ workspace: area, from: w.pi, thing: made!.thing }, context);
		await store.setArchived({ parent: w.pi, workspace: area, archived: true }, context);
		// Turned off by the lock: the removal is refused (its place archived), so the place is made again, the switch
		// as the lock keeps it.
		await policy({ value: { tools: false }, lock: true });
		await lockedOn(w.t.host, RadiusAccount.name, "the tools switch locked off");
		await toolsReads(false, "turned off by the lock");
		await eventually(
			async () => keptMcpIn(w.t.dataDir),
			(kept) => !kept.on && kept.place.kind === "made" && kept.place.thing === made!.thing,
		);
	});
});

describe("a lock coming in while the owner's switch-off removes the server", () => {
	/** The built-in plugins. */
	const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));
	/** The event that lets the held removal go on, on the process the server shares with the test. */
	const HOLD = "roam-test-radius-removal";
	/** A pass reading its thing's name holds there while armed (a listener of `ARM`), until `NAME`. */
	const ARM = "roam-test-radius-arm";
	const NAME = "roam-test-radius-name";
	/** Told each time a job joins the line of passes. */
	const QUEUED = "roam-test-radius-queued";
	const events: EventEmitter = process;
	let admin: string;
	let copy: string;

	beforeEach(async () => {
		// This describe's own world: a device policy folder of the test's own, and a copy of the built-in plugins whose
		// Radius plugin holds each removal of its kept thing until the test lets it go on, and, armed, a pass reading the
		// thing's name.
		await w.close();
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-admin-")));
		copy = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-built-in-")));
		await cp(PLUGINS, copy, {
			recursive: true,
			filter: (source) => !relative(PLUGINS, source).split(sep).includes("test"),
		});
		const path = join(copy, "radius", "kept-thing.ts");
		const source = await readFile(path, "utf8");
		const removal = "await things.remove({ thing }, ctx);";
		const reading = "if ((await things.nameOf({ thing: place.thing }, ctx)) !== null) {";
		const queuing = "const inLine = <T>(job: () => Promise<T>): Promise<T> => {";
		for (const at of [removal, reading, queuing]) assert.equal(source.split(at).length, 2, "one place to hold");
		const held = source
			.replace(removal, `await new Promise((go) => process.once("${HOLD}", go)); ${removal}`)
			.replace(
				reading,
				`if (process.emit("${ARM}")) await new Promise((go) => process.once("${NAME}", go)); ${reading}`,
			)
			.replace(queuing, `${queuing} process.emit("${QUEUED}");`);
		await writeFile(path, held);
		w = await radiusWorld({ admin: { folder: admin }, builtIn: copy });
	});

	afterEach(async () => {
		events.emit(NAME);
		events.emit(HOLD);
		await rm(admin, { recursive: true, force: true });
		await rm(copy, { recursive: true, force: true });
	});

	it("keeps it made and tells the owner the lock kept it", async () => {
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		const answer = refusal(setTools(false));
		await eventually(
			async () => events.listenerCount(HOLD),
			(held) => held === 1,
		);
		assert.deepEqual(keptMcpIn(w.t.dataDir), { on: false, place: { kind: "going", thing: made!.thing } });
		const lock = { kinds: { [RadiusAccount.name]: { value: { tools: true }, lock: true } } };
		await writeFile(join(admin, "pi.json"), JSON.stringify(lock), { mode: 0o600 });
		await lockedOn(w.t.host, RadiusAccount.name, "locked on before the removal");
		events.emit(HOLD);
		assert.equal(await answer, "policyKept", "the owner learns why turning tools off didn't remove the server");
		assert.deepEqual(keptMcpIn(w.t.dataDir), { on: true, place: { kind: "made", thing: made!.thing } });
		assert.deepEqual(await servers(), [made], "the server kept");
	});

	for (const why of ["locked", "archived"] as const)
		it(`tells the owner how the switch-off went though another pass was under way (${why})`, async () => {
			await w.signIn();
			const [made] = await serversUntil((now) => now.length === 1);
			if (why === "archived") {
				const store = await thingsStore(w.t.host, context);
				const area = await w.workspace(ids.session("area"));
				await store.move({ workspace: area, from: w.pi, thing: made!.thing }, context);
				await store.setArchived({ parent: w.pi, workspace: area, archived: true }, context);
			}
			// Another pass under way (a store-only switch write's, as a pi.json push makes), held as it reads the name.
			events.once(ARM, () => {});
			const sync = await w.t.host.get(McpSync, {}, context);
			await sync.writeSwitch({ on: true }, context);
			await eventually(
				async () => events.listenerCount(NAME),
				(held) => held === 1,
			);
			// The owner's switch-off: the held pass goes on once the owner's job joined the line (whatever the owner wrote
			// by then, it may see).
			let queued = 0;
			const count = () => queued++;
			events.on(QUEUED, count);
			const answer = refusal(setTools(false));
			await eventually(
				async () => queued,
				(jobs) => jobs > 0,
			);
			events.off(QUEUED, count);
			events.emit(NAME);
			// The owner's own pass carries out the switch-off: its removal held.
			await eventually(
				async () => events.listenerCount(HOLD),
				(held) => held === 1,
			);
			assert.deepEqual(keptMcpIn(w.t.dataDir), { on: false, place: { kind: "going", thing: made!.thing } });
			if (why === "locked") {
				const lock = { kinds: { [RadiusAccount.name]: { value: { tools: true }, lock: true } } };
				await writeFile(join(admin, "pi.json"), JSON.stringify(lock), { mode: 0o600 });
				await lockedOn(w.t.host, RadiusAccount.name, "locked on before the removal");
			}
			events.emit(HOLD);
			const told = await answer;
			assert.deepEqual(keptMcpIn(w.t.dataDir), { on: true, place: { kind: "made", thing: made!.thing } });
			const expected = why === "locked" ? "policyKept" : "notHere";
			assert.equal(told, expected, `the owner learns the ${why === "locked" ? "lock" : "archived place"} kept it`);
		});
});

describe("who may turn the tools switch", () => {
	it("is an owner: an Admin who is no owner reads it and is refused turning it", async () => {
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		await assert.rejects(
			w.managing((account, ctx) => account.setTools({ on: false }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnlyTools",
			"the tools switch is an owner's",
		);
		assert.equal(await w.managing(async (account) => account.tools.value, admin), true, "an Admin reads it");
	});
});

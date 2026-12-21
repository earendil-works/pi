// The subagent tools on the server (`server.ts`, target §3, §4): the seeded one in Pi on, never written; a made one's
// switches from its input, on when it leaves them out; `set` by an Editor switching it in its commit, a Viewer reading
// it and unable to switch; `manage` flipped alone by `switchTool`, a flip of each at once both holding; the switches
// gone with their thing once its delete ran, and clearing again is safe. Pi's switch from the files (`policy.value`):
// read as stored, written per field; a holder of version 1 served (the agent tools interface maps it); with the Pi's
// own pi.json locking it, Edit withheld from the owner and a server write of another value refused at its commit. A
// switch stored by version 1 of the switches document (`{ enabled }`) reads with `disabled: []`.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	isChordError,
	keyed,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OneThing, openNodeSqliteDatabase, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, testPlugin, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { kindServerOn, lockedOn, valueHooksOf } from "../../../test/things/kind-server.ts";
import { RUNTIME, THINGS } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { SubagentToolsId, SubagentToolsKind } from "../contract.ts";
import { subagentsPlugin } from "../plugin.ts";
import subagentsServer, { SubagentToolsStore } from "../server.ts";

/** The subagents plugin's folder. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The subagents plugin's server facet and the things plugin's on a test host. */
type World = Awaited<ReturnType<typeof world>>;

/** Starts the subagents plugin's server facet beside the things plugin's, its stored jobs read. */
function world() {
	return kindServerOn(
		{ name: "pi.subagents", root: ROOT, server: subagentsServer },
		SubagentToolsKind,
		context,
		[],
		"recorded",
	);
}

/** Pi's seeded subagent tools on `host`, once made. */
async function seeded({ host }: Pick<World, "host">): Promise<SubagentToolsId> {
	const one = await host.get(OneThing, { kind: SubagentToolsKind.name }, context);
	try {
		const thing = await until(one.thing, (id) => id !== "", within("the seeded subagent tools", context));
		return ids.thing(thing, SubagentToolsKind);
	} finally {
		one.release();
	}
}

/** Subagent tools `thing`'s switch as stored in `n` (`undefined`: never written). */
async function stored(n: Pick<World, "host">, thing: SubagentToolsId): Promise<boolean | undefined> {
	return (await storedSwitches(n, thing))?.enabled;
}

/** Subagent tools `thing`'s switches as stored in `n` (`undefined`: never written). */
async function storedSwitches(n: Pick<World, "host">, thing: SubagentToolsId) {
	const store = await n.host.get(SubagentToolsStore, {}, context);
	return store.switches.get(thing, context);
}

describe("the subagent tools on the server", () => {
	let n: World;

	beforeEach(async () => {
		n = await world();
	});

	afterEach(async () => {
		await n.close();
	});

	it("seeds Pi's on and never written; a made one's switch comes from its input, on when left out", async () => {
		const pi = await seeded(n);
		assert.equal(await stored(n, pi), undefined, "Pi's never written");
		const kim = await n.person("Kim");
		assert.equal(await n.holding(kim, n.pi, pi, async (ref) => withTicks(ref, "read")?.enabled.value), true);
		const s1 = await n.workspace(ids.session("s1"));
		const s2 = await n.workspace(ids.session("s2"));
		const off = await n.thingIn(s1, "Off", { enabled: false });
		const left = await n.thingIn(s2, "Left", {});
		const s3 = await n.workspace(ids.session("s3"));
		const unmanaged = await n.thingIn(s3, "Unmanaged", { disabled: ["manage", "manage"] });
		assert.deepEqual(
			[await storedSwitches(n, off), await stored(n, left), await storedSwitches(n, unmanaged)],
			[{ enabled: false, disabled: [] }, undefined, { enabled: true, disabled: ["manage"] }],
		);
	});

	it("flips manage alone in an Editor's switchTool, answering the switches off; a flip of each at once both hold", async () => {
		const pi = await seeded(n);
		const kim = await n.person("Kim");
		await n.holding(kim, n.pi, pi, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			assert.deepEqual(await edit.switchTool({ tool: "manage", on: false }, ctx), ["manage"]);
			await until(edit.disabled, (off) => off.includes("manage"), within("manage off", ctx));
			assert.equal(edit.enabled.value, true, "the subagent switch left alone");
			assert.deepEqual(await edit.switchTool({ tool: "manage", on: true }, ctx), []);
			await Promise.all([edit.set({ enabled: false }, ctx), edit.switchTool({ tool: "manage", on: false }, ctx)]);
		});
		assert.deepEqual(await storedSwitches(n, pi), { enabled: false, disabled: ["manage"] });
	});

	it("switches in an Editor's set and reads it live; a Viewer reads it and can't switch", async () => {
		const pi = await seeded(n);
		const kim = await n.person("Kim");
		await n.holding(kim, n.pi, pi, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await edit.set({ enabled: false }, ctx);
			await until(edit.enabled, (on) => !on, within("switched off", ctx));
		});
		assert.equal(await stored(n, pi), false);
		const leo = await n.person("Leo");
		await n.role(n.pi, n.pi, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, pi, async (ref) => {
			assert.equal(withTicks(ref, "read")?.enabled.value, false);
			assert.equal(withTicks(ref, "edit"), undefined);
		});
	});

	it("clears a thing's switch once its delete ran, and clearing again is safe", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const own = await n.thingIn(s1, "Own", { enabled: false });
		await n.things.remove({ workspace: s1, thing: own }, context);
		// The `deleted` hook runs after the removal's commit, in the things store's retire job.
		await eventually(
			() => n.world.runs("pi.things.retire"),
			(runs) => runs === 0,
		);
		assert.equal(await stored(n, own), undefined, "the switch gone with the thing");
		const store = await n.host.get(SubagentToolsStore, {}, context);
		await store.clear({ subagentTools: own }, context);
		assert.equal(await stored(n, own), undefined);
	});

	it("serves a holder of version 1 through the agent tools interface: code from before the switch, until it reloads", async () => {
		const pi = await seeded(n);
		const V1 = SubagentToolsKind.info.versions[0]!.contract;
		const kim = await n.person("Kim");
		// Read within the call's scope: its reference ends with it.
		const state = await n.host.root(
			async (ctx) => (await ctx.get(V1, { workspace: n.pi, thing: pi })).state.value.kind,
			context,
			{ principal: kim },
		);
		assert.equal(state, "live");
	});

	it("reads Pi's switch as stored for the files, and writes it per field", async () => {
		const pi = await seeded(n);
		const hooks = await valueHooksOf(n.host, SubagentToolsKind.name);
		assert.deepEqual(await hooks.read(pi), { enabled: true });
		assert.deepEqual(await hooks.apply(pi, {}), {});
		assert.deepEqual(await hooks.apply(pi, { enabled: false }), { enabled: { kind: "written" } });
		assert.deepEqual([await hooks.read(pi), await stored(n, pi)], [{ enabled: false }, false]);
	});
});

/** The switches document as version 1 declared it (frozen here: the server's own is the current one's). */
const SwitchV1 = obj({ enabled: bool() });
const SwitchesV1 = subagentsPlugin.document("switches", {
	schema: SwitchV1,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ enabled: true }),
	checkpointWhen: () => true,
});

/** Version 1's store, of the store's own name, writing a switch as version 1 did. */
const OldStore = subagentsPlugin.local("switches-store", {
	version: 1,
	params: {},
	members: { switches: keyed(SwitchV1), set: method(obj({ subagentTools: SubagentToolsId, enabled: bool() })) },
});

/** Version 1's store facet. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const switches = self.document(SwitchesV1);
		return {
			switches,
			set: async ({ subagentTools, enabled }, ctx) => {
				await switches.change(subagentTools, (draft) => Object.assign(draft, { enabled }), ctx);
				return null;
			},
		};
	});
});

describe("a switches document of version 1", () => {
	it("reads with every switch besides `enabled` on: `disabled: []`", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-subagents-store-"));
		try {
			const path = join(dir, "store.db");
			const thing = ids.thing("off", SubagentToolsKind);
			await on(path, oldFacet, async (host) => {
				await (await host.get(OldStore, {}, context)).set({ subagentTools: thing, enabled: false }, context);
			});
			await on(path, subagentsServer, async (host) => {
				const store = await host.get(SubagentToolsStore, {}, context);
				assert.deepEqual(await store.switches.get(thing, context), { enabled: false, disabled: [] });
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** Runs `work` on a host over the store at `path`, the things layer and `facet` (as the subagents plugin) loaded. */
async function on(
	path: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([RUNTIME, THINGS, { name: subagentsPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

describe("Pi's subagent tools locked by the files", () => {
	it("withholds Edit from the owner and refuses a server write of another value at its commit", async () => {
		const t = await testPlugin(ROOT, { kind: "server" }, context);
		try {
			const { person, name } = await owner(t, context);
			const pi = await seeded(t);
			const { dataDir } = (await t.host.registry(ServerRuntime, context)).value;
			const kinds = { [SubagentToolsKind.name]: { value: { enabled: false }, lock: true } };
			await writeFile(join(dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(t.host, SubagentToolsKind.name, "the lock in force");
			assert.equal(await stored(t, pi), false, "the files' value pushed");
			const principal: PiRoamPrincipal = { kind: "person", person, name };
			const { pi: piWorkspace } = await thingsStore(t.host, context);
			const edit = await t.host.root(
				async (ctx) =>
					withTicks(await ctx.get(SubagentToolsKind.contract, { workspace: piWorkspace, thing: pi }), "edit"),
				context,
				{ principal },
			);
			assert.equal(edit, undefined, "Edit withheld");
			const store = await t.host.get(SubagentToolsStore, {}, context);
			const written = await store.set({ subagentTools: pi, enabled: true }, context).then(
				() => "written",
				(error: unknown) => (isChordError(error) ? error.code : String(error)),
			);
			assert.deepEqual([written, await stored(t, pi)], ["forbidden", false]);
		} finally {
			await t.close(context);
		}
	});
});

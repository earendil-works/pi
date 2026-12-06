// The session workspace kind (target §9; ERNDL-1250 test 10): a session made through `makeWorkspace` comes with its
// agent thing, fixed, in its own commit, with what `making` resolved as A's input, and lists it marked fixed; a field
// the form left out comes from the nearest session defaults (read as the server), an explicit `null` stays; a model the
// new session's agents aren't offered refuses the make, and the agent thing's `making` is undone (its `deleted` ran);
// where it starts follows R41's five rows (the machine rule judged in the parent); a private session hides people from
// above and its agent thing has no Everyone's Read and Send; the defaults kind's ticks (Read, Use for the agents, Edit
// including Read) and its one thing in Pi, fixed there.

import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type MachineId,
	MachineV1,
	ModelProviderV1,
	type SessionId,
	sessionOf,
	ThingsList,
	ThisDevice,
	ticksOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids, testModelProvider } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { TestBox } from "../../environments/test/test-machine.ts";
import { NO_KIND } from "../../things/contract.ts";
import { BY, refused } from "../../things/test/kind-server.ts";
import { type SessionDefaults, SessionDefaultsKind, SessionWorkspace } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES, WITH_MODELS } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [...WITH_MACHINES, ...WITH_MODELS]);
});

afterEach(() => s.close());

/** Sets Pi's one "Defaults" thing to `defaults`. */
async function piDefaults(defaults: SessionDefaults): Promise<void> {
	const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
	// The one thing of the defaults kind.
	const sessionDefaults = ids.thing(thing, SessionDefaultsKind);
	await (await s.n.host.get(DefaultsStore, {}, context)).set({ sessionDefaults, defaults }, context);
}

/** Session `session`'s agent thing's row. */
async function rowOf(session: SessionId) {
	return (await s.store.agents.ofSession.page({ session }, 1, context)).items[0];
}

describe("making a session", () => {
	it("makes its agent thing, fixed and linked in it only, in the session's own commit", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const [thing] = s.n.world.rows("things").filter((row) => row.thing === agent);
		assert.deepEqual([thing?.kind, thing?.fixed, thing?.linkCount], ["@earendil-works/p4-sessions.agent", 1, 1]);
		const links = s.n.world.rows("links").filter((row) => row.thing === agent);
		assert.deepEqual(
			links.map((row) => row.workspace),
			[session],
		);
	});

	it("lists its agent thing in the session's things list marked fixed", async () => {
		const ann = await s.n.person("Ann");
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const rows = await s.n.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: session, kind: NO_KIND, from: "here" });
				return (await until(list.list, (value) => value !== undefined, within("the list", ctx))).rows;
			},
			context,
			{ principal: ann },
		);
		assert.deepEqual(
			rows.map(({ thing, fixed }) => [thing, fixed]),
			[[agent, true]],
		);
	});

	it("takes what the form left out from the nearest defaults; an explicit null stays", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProviderV1,
		);
		const MODEL = { provider, model: ids.model("faux-1"), thinking: "medium" } as const;
		await piDefaults({ model: MODEL, location: null, shared: true, opensWith: null });
		const inherited = await s.session("Inherited");
		assert.deepEqual((await rowOf(inherited))?.model, MODEL);
		const none = await s.session("None", { model: null });
		assert.equal((await rowOf(none))?.model, null);
	});

	it("takes the nearest defaults from the things list: a nearer one wins; hidden where made, none", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProviderV1,
		);
		const far = { provider, model: ids.model("faux-1"), thinking: "medium" } as const;
		const near = { provider, model: ids.model("faux-thinking"), thinking: "low" } as const;
		await piDefaults({ model: far, location: null, shared: true, opensWith: null });
		assert.deepEqual((await rowOf(await s.session("In Pi")))?.model, far);
		const plain = (parent: WorkspaceId, name: string) =>
			s.n.things.makeWorkspace(
				{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
				context,
			);
		const project = await plain(s.n.pi, "Project");
		const defaults = { model: near, location: null, shared: true, opensWith: null };
		const nearer = await s.n.things.make(
			{ kind: SessionDefaultsKind.name, workspace: project, name: "Defaults", input: { defaults }, by: BY },
			context,
		);
		assert.deepEqual((await rowOf(await s.session("Near", {}, project)))?.model, near);
		const below = await plain(project, "Below");
		// Hidden there it doesn't come down, and Pi's stays dropped below the nearer one (a kind stacking `nearest`).
		await s.n.things.setSwitch({ workspace: below, item: { kind: "thing", thing: nearer }, shown: false }, context);
		assert.equal((await rowOf(await s.session("Hidden", {}, below)))?.model, null);
	});

	it("refuses a model the new session's agents aren't offered there, its agent thing's making undone", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProviderV1,
		);
		const rows = async () => (await s.store.agents.all.page({}, 100, context)).items.length;
		const before = await rows();
		await refused(
			s.session("Refused", { model: { provider, model: ids.model("no-such-model"), thinking: "off" } }),
			"forbidden",
			"modelNotOffered",
		);
		// The agent thing's `deleted` runs once the make is refused (the things layer's job).
		await eventually(rows, (count) => count === before);
		await s.session("Made", { model: { provider, model: ids.model("faux-1"), thinking: "off" } });
		assert.equal(await rows(), before + 1);
	});

	it("makes a private session: people from above hidden, its agent thing without Everyone's Read and Send", async () => {
		await piDefaults({ model: null, location: null, shared: false, opensWith: null });
		const ann = await s.n.person("Ann");
		const secret = await s.session("Secret");
		const [line] = s.n.world.rows("workspaces").filter((row) => row.workspace === secret);
		assert.equal(line?.showsPeople, 0);
		await assert.rejects(s.n.granted(ann, secret, await s.agentOf(secret)));
		const shared = await s.session("Shared", { shared: true });
		assert.deepEqual(await s.n.granted(ann, shared, await s.agentOf(shared)), ["read", "send"]);
	});
});

describe("where a session starts (R41)", () => {
	/** Ann (present in Pi, seeing `box` without Use through its Edit), a box in Pi, This device. */
	async function machines() {
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		// A box is a machine.
		const box = ids.thing(
			await s.n.things.make({ kind: TestBox.name, workspace: s.n.pi, name: "Box", input: {}, by: BY }, context),
			MachineV1,
		);
		await s.n.tick(s.n.pi, box, person, "edit", true);
		const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
		const device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), MachineV1);
		/** Session `name` made by Ann with `input`; its id. */
		const byAnn = async (name: string, input: object) =>
			sessionOf(
				await s.n.things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: s.n.pi, name, input, by: person },
					context,
				),
			);
		/** Ann's Use on `machine` given or withheld. */
		const use = (machine: MachineId, gives: boolean) => s.n.tick(s.n.pi, machine, person, "use", gives);
		return { box, device, byAnn, use };
	}

	/** Session `session`'s own folder: `<workRoot>/<Pi's id>/<session>`. */
	const ownFolder = (session: SessionId) => join(s.workRoot, s.n.pi, session);

	it("an asked location: there when the maker may use its machine; else the make is refused", async () => {
		const { box, byAnn, use } = await machines();
		const at = { machine: box, folder: ids.folder("/x") };
		assert.deepEqual((await rowOf(await byAnn("Asked", { location: at })))?.location, at);
		await use(box, false);
		await refused(byAnn("Refused", { location: at }), "forbidden", "noUse");
	});

	it("null: its own folder on This device when the maker may use it, else nowhere", async () => {
		const { device, byAnn, use } = await machines();
		const own = await byAnn("Own", { location: null });
		assert.deepEqual((await rowOf(own))?.location, { machine: device, folder: ownFolder(own) });
		await use(device, false);
		assert.equal((await rowOf(await byAnn("Nowhere", { location: null })))?.location, null);
	});

	it("left out: the defaults' preset with a folder on a machine the maker may use", async () => {
		const { box, byAnn } = await machines();
		const preset = { machine: box, folder: ids.folder("/preset") };
		await piDefaults({ model: null, location: preset, shared: true, opensWith: null });
		assert.deepEqual((await rowOf(await byAnn("Preset", {})))?.location, preset);
	});

	it("left out otherwise (no preset, or one on a machine the maker may not use): its own folder", async () => {
		const { box, device, byAnn, use } = await machines();
		const none = await byAnn("None", {});
		assert.deepEqual((await rowOf(none))?.location, { machine: device, folder: ownFolder(none) });
		await piDefaults({
			model: null,
			location: { machine: box, folder: ids.folder("/preset") },
			shared: true,
			opensWith: null,
		});
		await use(box, false);
		const unusable = await byAnn("Unusable", {});
		assert.deepEqual((await rowOf(unusable))?.location, { machine: device, folder: ownFolder(unusable) });
	});

	it("server code: the given location as it is; else the preset if its machine still exists; else its own folder", async () => {
		const { box, device } = await machines();
		const given = { machine: ids.thing("elsewhere", MachineV1), folder: ids.folder("/given") };
		assert.deepEqual((await rowOf(await s.session("Given", { location: given })))?.location, given);
		const preset = { machine: box, folder: ids.folder("/preset") };
		await piDefaults({ model: null, location: preset, shared: true, opensWith: null });
		assert.deepEqual((await rowOf(await s.session("Preset")))?.location, preset);
		await piDefaults({
			model: null,
			location: { machine: ids.thing("gone", MachineV1), folder: ids.folder("/preset") },
			shared: true,
			opensWith: null,
		});
		const own = await s.session("Own");
		assert.deepEqual((await rowOf(own))?.location, { machine: device, folder: ownFolder(own) });
	});
});

describe("the defaults kind", () => {
	it("has Read, Use for the agents and Edit including Read, and its one thing in Pi", async () => {
		const ticks = Object.fromEntries(
			ticksOf(SessionDefaultsKind.contract).map(({ name, gives }) => [name, [...gives].sort()]),
		);
		assert.deepEqual(ticks, { read: ["defaults"], use: ["defaults"], edit: ["read", "set"] });
		const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
		const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
		const links = s.n.world.rows("links").filter((row) => row.thing === thing);
		assert.deepEqual(
			links.map((row) => row.workspace),
			[s.n.pi],
		);
	});

	it("keeps Pi's Defaults fixed in Pi: removed, moved or linked elsewhere by nobody", async () => {
		const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
		const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
		const project = await s.n.workspace(ids.session("s0"));
		await refused(s.n.things.unlink({ workspace: s.n.pi, thing }, context), "invalid", "fixedStays");
		await refused(s.n.things.move({ workspace: project, from: s.n.pi, thing }, context), "invalid", "fixedStays");
		await refused(s.n.things.link({ workspace: project, thing }, context), "invalid", "fixedHereOnly");
		assert.equal(s.n.world.rows("things").find((row) => row.thing === thing)?.fixed, 1);
	});
});

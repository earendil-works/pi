// The project workspace kind (ERNDL-1275 tests 1 and 3): a project made anywhere; a new project has one
// fixed Defaults in its own commit with its folder, machine and model, the fields left out copied from the nearest
// defaults above; a session made in it starts in that folder; its Edit holder changes the folder and the next session
// starts there (each folder placed on the machine: a typed spelling stored as the machine's); the Defaults can't be
// removed; a maker who may not use the machine is refused; the Defaults is the one thing a new project comes with, the
// instructions kind installed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	builtInPlugin,
	ids,
	owner as machineOwner,
	Place,
	pluginFacet,
	refused,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type SessionsServer, sessionsServer, withMachines, withModels } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { Project } from "../contract.ts";
import codingServer from "../server.ts";

/** The coding plugin's server facet beside the sessions plugin's. */
const CODING = { name: "pi.coding", facet: codingServer };

let s: SessionsServer;

beforeEach(async () => {
	// The tools plugin: Pi's seeded coding tools are its kind. The prompt plugin: its instructions kind is installed, and
	// a new project still comes with none.
	const [tools, prompt] = await Promise.all(
		["tools", "prompt"].map((name) => pluginFacet(builtInPlugin(name), "server", context)),
	);
	s = await sessionsServer(context, [
		...(await withMachines(context)),
		...(await withModels(context)),
		tools!,
		prompt!,
		CODING,
	]);
});

afterEach(() => s.close());

/** Makes workspace `name` of `kind` below `parent` with `input`, by `by` (the test by default); its id. */
function make(
	kind: KindName,
	parent: WorkspaceId,
	name: string,
	input: object,
	by: Parameters<typeof s.n.things.makeWorkspace>[0]["by"] = BY,
) {
	return s.n.things.makeWorkspace({ kind, workspace: parent, name, input, by }, context);
}

/** This device's machine. */
async function device(): Promise<MachineId> {
	const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
	// `OneThing` answers any kind's id: this one is This device's.
	return ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), ThisDevice);
}

/** The things living in project `project`: each thing's row, in place order. */
function thingsOf(project: WorkspaceId) {
	return s.n.world
		.rows("places")
		.filter((row) => row.workspace === project)
		.map((place) => s.n.world.rows("things").find((row) => row.thing === place.thing));
}

/** Project `project`'s one Defaults: its row and its values. */
async function defaultsOf(project: WorkspaceId) {
	const rows = thingsOf(project).filter((row) => row?.kind === SessionDefaultsKind.name);
	assert.equal(rows.length, 1);
	const [row] = rows;
	const thing = ids.thing(String(row?.thing), SessionDefaultsKind);
	const values = await asOwner(async (ctx) => {
		const ref = await ctx.get(SessionDefaultsKind.contract, { workspace: project, thing });
		return until(withTicks(ref, "read")!.defaults, () => true, ctx);
	});
	return { thing, row, values };
}

/** Session `session`'s agent thing's start location. */
async function locationOf(session: SessionId) {
	const thing = await s.agentOf(session);
	return asOwner(async (ctx) => {
		const ref = await ctx.get(AgentKind.contract, { workspace: session, thing });
		return until(ref.location, (location) => location !== undefined, ctx);
	});
}

/** Runs `fn` as the machine's owner (Admin at Pi). */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const { person, name } = await machineOwner(s.n, context);
	return s.n.host.root(fn, context, { principal: { kind: "person", person, name } });
}

describe("the project kind", () => {
	it("is made anywhere workspaces are (no place of its own: the making spec's row 11)", async () => {
		const family = await make(Place.name, s.n.pi, "Family", {});
		await make(Project.name, s.n.pi, "p3", { folder: await s.folder("/p3") });
		await make(Project.name, family, "Stray", { folder: await s.folder("/stray") });
	});

	it("comes with one fixed Defaults: its folder, this device, the model; the rest from the nearest defaults", async () => {
		const ann = await s.n.person("Ann");
		const provider = await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "medium" } as const;
		// Typed with a trailing `/.`: the project's making places it (the machine's spelling is what its Defaults hold).
		const typed = `${await s.folder("/home/anna/p3-things")}/.`;
		const p3 = await make(Project.name, s.n.pi, "p3", { folder: typed, model });
		const { row, values } = await defaultsOf(p3);
		assert.deepEqual([row?.kind, row?.name, row?.fixed], ["pi.sessions.defaults", "Session defaults", 1]);
		assert.deepEqual(values, {
			model,
			location: {
				kind: "folder",
				location: { machine: await device(), folder: await s.folder("/home/anna/p3-things") },
			},
			shared: true,
			opensWith: null,
		});
		// Left out, the model, shared and opensWith are the nearest defaults' (Pi's).
		const pi = await until(
			(await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context)).thing,
			(id) => id !== "",
			within("Pi's defaults", context),
		);
		const above = {
			model,
			location: null,
			shared: false,
			opensWith: ids.view("pi.transcript.session"),
		};
		await asOwner(async (ctx) => {
			const ref = await ctx.get(SessionDefaultsKind.contract, {
				workspace: s.n.pi,
				thing: ids.thing(pi, SessionDefaultsKind),
			});
			await withTicks(ref, "edit")!.setFields(above, ctx);
		});
		const bare = await defaultsOf(await make(Project.name, s.n.pi, "bare", { folder: await s.folder("/bare") }));
		assert.deepEqual(bare.values, {
			...above,
			location: { kind: "folder", location: { machine: await device(), folder: await s.folder("/bare") } },
		});
	});

	it("starts its sessions in its folder, and in the new one after its Edit holder changed it", async () => {
		const p3 = await make(Project.name, s.n.pi, "p3", { folder: await s.folder("/p3") });
		const machine = await device();
		assert.deepEqual(await locationOf(sessionOf(await make(SessionWorkspace.name, p3, "First", {}))), {
			machine,
			folder: await s.folder("/p3"),
		});
		const { thing } = await defaultsOf(p3);
		// An Editor of p3 edits its Defaults (people at Editor).
		const anna = await s.n.person("Anna", p3);
		await s.n.host.root(
			async (ctx) => {
				const ref = await ctx.get(SessionDefaultsKind.contract, { workspace: p3, thing }, { readyTimeout: 500 });
				const edit = withTicks(ref, "edit");
				assert.ok(edit);
				// Typed with a `..`: `setFields` places it.
				await edit.setFields(
					{ location: { kind: "folder", location: { machine, folder: `${await s.folder("/p3/next")}/../next` } } },
					ctx,
				);
			},
			context,
			{ principal: anna },
		);
		assert.deepEqual(await locationOf(sessionOf(await make(SessionWorkspace.name, p3, "Second", {}))), {
			machine,
			folder: await s.folder("/p3/next"),
		});
	});

	it("a private project is one commit (the making table's row 26): made Private; left out, shared", async () => {
		const secret = await make(Project.name, s.n.pi, "secret", { folder: await s.folder("/secret"), private: true });
		const open = await make(Project.name, s.n.pi, "open", { folder: await s.folder("/open") });
		const privateOf = async (workspace: WorkspaceId) => (await s.n.things.workspace(workspace, context))?.private;
		assert.deepEqual([await privateOf(secret), await privateOf(open)], [true, false]);
	});

	it("can't lose its Defaults", async () => {
		const p3 = await make(Project.name, s.n.pi, "p3", { folder: await s.folder("/p3") });
		const { thing } = await defaultsOf(p3);
		await refused(s.n.things.remove({ workspace: p3, thing }, context), "invalid");
	});

	it("refuses a maker who may not use the machine", async () => {
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		const machine = await device();
		// Hidden in Team: the machine isn't there for her (her None row on it would do it too).
		const team = await make(Place.name, s.n.pi, "Team", {});
		await s.n.things.setSwitch({ workspace: team, item: { kind: "thing", thing: machine }, shown: false }, context);
		// Refused at once by the machine rule (not only by the commit's requirement).
		await refused(make(Project.name, team, "p3", { folder: await s.folder("/p3") }, person), "forbidden", "notHere");
	});

	it("a new project comes with its Defaults alone", async () => {
		const p3 = await make(Project.name, s.n.pi, "p3", { folder: await s.folder("/p3") });
		assert.deepEqual(
			thingsOf(p3).map((row) => [row?.kind, row?.name, row?.fixed]),
			[[SessionDefaultsKind.name, "Session defaults", 1]],
			"a new project comes with its Session defaults alone",
		);
	});
});

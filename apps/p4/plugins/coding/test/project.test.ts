// The project workspace kind (ERNDL-1275 tests 1 and 3): a project made anywhere; a new project has one
// fixed Defaults in its own commit with its folder, machine and model, the fields left out copied from the nearest
// defaults above; a session made in it starts in that folder; its Edit holder changes the folder and the next session
// starts there; the Defaults can't be removed; a maker who may not use the machine is refused; a new project comes with
// empty Project rules (instructions), a starter thing that may be removed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	InstructionsKind,
	type KindName,
	type MachineId,
	SessionDefaultsKind,
	type SessionId,
	SessionWorkspace,
	sessionOf,
	ThisDevice,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids, testModelProvider } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import promptServer from "../../prompt/server.ts";
import { DefaultsStore } from "../../sessions/defaults.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES, WITH_MODELS } from "../../sessions/test/sessions.ts";
import { BY, refused } from "../../things/test/kind-server.ts";
import toolsServer from "../../tools/server.ts";
import { Project } from "../contract.ts";
import codingServer from "../server.ts";
import { starterCoding } from "./starter-coding.ts";

/** The coding plugin's server facet beside the sessions plugin's. */
const CODING = { name: "p4.coding", facet: codingServer };
/** The tools plugin: Coding's fixed coding tools are its kind. */
const TOOLS = { name: "p4.tools", facet: toolsServer };
/** The prompt plugin: Coding's Base instructions and a project's Project rules are its kind. */
const PROMPT = { name: "p4.prompt", facet: promptServer };

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [...WITH_MACHINES, ...WITH_MODELS, TOOLS, PROMPT, CODING]);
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
	const store = await s.n.host.get(DefaultsStore, {}, context);
	const values = (await store.defaults.ofSessionDefaults.page({ sessionDefaults: thing }, 1, context)).items[0];
	return { thing, row, values };
}

/** Session `session`'s agent thing's start location. */
async function locationOf(session: SessionId) {
	return (await s.store.agents.ofSession.page({ session }, 1, context)).items[0]?.location;
}

describe("the project kind", () => {
	it("is made anywhere workspaces are (no place of its own: the making spec's row 11)", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		await make(Project.name, coding, "p3", { folder: "/p3" });
		await make(Project.name, s.n.pi, "Stray", { folder: "/stray" });
	});

	it("comes with one fixed Defaults: its folder, this device, the model; the rest from the nearest defaults", async () => {
		const ann = await s.n.person("Ann");
		const provider = await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "medium" } as const;
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const p3 = await make(Project.name, coding, "p3", { folder: "/home/anna/p3-things", model });
		const { row, values } = await defaultsOf(p3);
		assert.deepEqual([row?.kind, row?.name, row?.fixed], ["p4.sessions.defaults", "Defaults", 1]);
		assert.deepEqual(values, {
			model,
			location: { machine: await device(), folder: "/home/anna/p3-things" },
			shared: true,
			opensWith: null,
		});
		// Left out, the model, shared and opensWith are the nearest defaults' (Pi's).
		const pi = await until(
			(await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context)).thing,
			(id) => id !== "",
			within("Pi's defaults", context),
		);
		const store = await s.n.host.get(DefaultsStore, {}, context);
		const above = {
			model,
			location: null,
			shared: false,
			opensWith: ids.view("p4.transcript.session"),
		};
		await store.set({ sessionDefaults: ids.thing(pi, SessionDefaultsKind), defaults: above }, context);
		const plain = await defaultsOf(await make(Project.name, coding, "plain", { folder: "/plain" }));
		assert.deepEqual(plain.values, { ...above, location: { machine: await device(), folder: "/plain" } });
	});

	it("starts its sessions in its folder, and in the new one after its Edit holder changed it", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const p3 = await make(Project.name, coding, "p3", { folder: "/p3" });
		const machine = await device();
		assert.deepEqual(await locationOf(sessionOf(await make(SessionWorkspace.name, p3, "First", {}))), {
			machine,
			folder: "/p3",
		});
		const { thing, values } = await defaultsOf(p3);
		// An Editor of p3 edits its Defaults (people at Editor).
		const anna = await s.n.person("Anna", p3);
		await s.n.host.root(
			async (ctx) => {
				const ref = await ctx.get(SessionDefaultsKind.contract, { workspace: p3, thing }, { readyTimeout: 500 });
				const edit = withTicks(ref, "edit");
				assert.ok(edit);
				await edit.set({ defaults: { ...values!, location: { machine, folder: ids.folder("/p3/next") } } }, ctx);
			},
			context,
			{ principal: anna },
		);
		assert.deepEqual(await locationOf(sessionOf(await make(SessionWorkspace.name, p3, "Second", {}))), {
			machine,
			folder: "/p3/next",
		});
	});

	it("a private project is one commit (the making table's row 26): made Private; left out, shared", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const secret = await make(Project.name, coding, "secret", { folder: "/secret", private: true });
		const open = await make(Project.name, coding, "open", { folder: "/open" });
		const privateOf = async (workspace: WorkspaceId) =>
			(await s.n.things.workspaces.one.page({ workspace }, 1, context)).items[0]?.private;
		assert.deepEqual([await privateOf(secret), await privateOf(open)], [true, false]);
	});

	it("can't lose its Defaults", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const p3 = await make(Project.name, coding, "p3", { folder: "/p3" });
		const { thing } = await defaultsOf(p3);
		await refused(s.n.things.remove({ workspace: p3, thing }, context), "invalid");
	});

	it("refuses a maker who may not use the machine", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		const machine = await device();
		// Hidden in Coding: the machine isn't there for her (her None row on it would do it too).
		await s.n.things.setSwitch({ workspace: coding, item: { kind: "thing", thing: machine }, shown: false }, context);
		// Refused at once by the machine rule (not only by the commit's requirement).
		await refused(make(Project.name, coding, "p3", { folder: "/p3" }, person), "forbidden", "notHere");
	});

	it("a new project comes with empty Project rules, which the owner can delete", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const p3 = await make(Project.name, coding, "p3", { folder: "/p3" });
		const rules = thingsOf(p3).filter((row) => row?.kind === InstructionsKind.name);
		assert.deepEqual(
			rules.map((row) => [row?.name, row?.fixed]),
			[["Project rules", 0]],
			"a new project comes with Project rules",
		);
		const thing = ids.thing(String(rules[0]?.thing), InstructionsKind);
		const owner = await s.n.things.machineOwner({}, context);
		await s.n.host.root(
			async (ctx) => {
				const ref = await ctx.get(InstructionsKind.contract, { workspace: p3, thing });
				assert.equal(withTicks(ref, "read")?.text.value, "", "empty");
				const here = await ctx.get(Workspace, { workspace: p3 });
				await until(here.state, () => here.removeThing !== undefined, within("Move in p3", ctx));
				await here.removeThing!({ thing }, ctx);
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: owner.name } },
		);
		assert.deepEqual(
			thingsOf(p3).map((row) => row?.kind),
			[SessionDefaultsKind.name],
		);
	});
});

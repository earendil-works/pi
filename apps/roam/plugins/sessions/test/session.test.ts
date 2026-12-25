// The session workspace kind (target §9; ERNDL-1250 test 10): a session made through `makeWorkspace` comes with its
// agent thing, fixed, in its own commit, with what `making` resolved as A's input, and lists it marked fixed; a field
// the form left out comes from the nearest session defaults (read as the server; hidden from above at its place, the
// first defaults: none from above applies there, things-decisions 235), an explicit `null` stays; a model the
// new session's agents aren't offered refuses the make, and the agent thing's `making` is undone (its `deleted` ran);
// an unshared session is Private from its make's one commit, its maker (Admin) and its own agents (Editor) in it from
// then, people from above never shown it; where it starts follows R41's rows (the machine rule judged in the parent,
// under the rule for a thing from above: a project's Editor uses Pi's This device), a scratch folder asked, preset or
// the fallback on This device made at the make, empty and named by the session; a session's own agents
// have every Editor tick in it but neither hide nor configure what comes down (Defaults: agents at Admin), which a
// setup agent (Admin above, its own session made Private) does (ERNDL-1503), its Override here of Defaults in a place
// that holds workspaces, never in a session (they shape only sessions made below their place, `appliesOnlyBelow`); the
// defaults kind's ticks (Read, Edit including Read) and its one thing in Pi, fixed there; the make's name kept on A's
// row as the session's stand-in when the form asks its first message to name it (ERNDL-1593).

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	appendedPath,
	type ChildRow,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	mayMake,
	NO_KIND,
	type Party,
	type PiRoamPrincipal,
	type PluginFacet,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	ticksOf,
	until,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, MachineHosts, scratchRootOf } from "@earendil-works/pi-roam/v1/server/environments";
import {
	builtInPlugin,
	ids,
	Place,
	pluginFacet,
	refused,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BOX_UPLOADS, TestBox } from "../../../test/test-machine.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import {
	FIRST_DEFAULTS,
	type SessionDefaults,
	type SessionDefaultsId,
	SessionDefaultsKind,
	SessionWorkspace,
} from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";
import {
	grantedOn,
	NO_PRESET,
	onWorkspace,
	type SessionsServer,
	sessionsServer,
	withMachines,
	withModels,
	workspaceMethods,
} from "./sessions.ts";

let s: SessionsServer;

/**
 * A connector for This device whose connect fails, first by plugin name (`MachineHosts` keeps the first per kind), so
 * the keeper never reaches This device.
 */
const UNREACHABLE_DEVICE: PluginFacet<PiRoamPrincipal> = {
	name: "a.unreachable-device",
	facet: defineFacet((host) => {
		contribute(host, "a.unreachable-device.connector", (self) =>
			self.contribute(MachineHosts, {
				kind: ThisDevice.name,
				connect: () => Promise.reject(new Error("test: This device can't be reached")),
			}),
		);
	}),
};

beforeEach(async () => {
	s = await sessionsServer(context, [
		...(await withMachines(context)),
		...(await withModels(context)),
		await pluginFacet(builtInPlugin("markdown-documents"), "server", context),
	]);
});

afterEach(() => s.close());

/** Sets Pi's one "Defaults" thing to `defaults`. */
async function piDefaults(defaults: SessionDefaults): Promise<SessionDefaultsId> {
	const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
	// The one thing of the defaults kind.
	const sessionDefaults = ids.thing(thing, SessionDefaultsKind);
	await (await s.n.host.get(DefaultsStore, {}, context)).set({ sessionDefaults, defaults }, context);
	return sessionDefaults;
}

/** Makes workspace `name` below `parent`, as server code; its id. */
const plainIn = (parent: WorkspaceId, name: string) =>
	s.n.things.makeWorkspace({ kind: Place.name, workspace: parent, name, input: {}, by: BY }, context);

/** Workspace `workspace`'s line in the World's table. */
const lineOf = (workspace: WorkspaceId) => s.n.world.rows("workspaces").find((row) => row.workspace === workspace);

/** The ticks `caller`'s answer on `thing` at `workspace` carries, with what they give, sorted (none: not let in). */
const ticksOn = async (workspace: WorkspaceId, thing: ThingId, caller: PiRoamPrincipal) =>
	s.n.host.root(async (ctx) => {
		const answer = await (await ctx.get(Things, {})).answerOf(
			{ workspace, thing, callerKey: callerKey(caller) },
			ctx,
		);
		return [...(answer?.ticks ?? [])].sort();
	}, context);

/** Session `session`'s agent thing's row. */
async function rowOf(session: SessionId) {
	return (await s.store.agents.ofSession.page({ session }, 1, context)).items[0];
}

/** Session `session`'s scratch folder on This device (its host's scratch root), placed as the machine spells it. */
async function deviceScratch(session: SessionId): Promise<string> {
	const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
	const device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), Machine);
	one.release();
	const keep = (await s.n.host.registry(MachineConnections, context)).value;
	const host = await keep.reach(device, ThisDevice.name, context);
	assert.ok(host !== undefined, "This device reached");
	return ids.folder(appendedPath(scratchRootOf(host), session) ?? "");
}

/** Session `session`'s scratch folder on a box: beside its uploads folder, as the box places every folder. */
const boxScratch = (session: SessionId) => appendedPath(scratchRootOf({ uploads: BOX_UPLOADS }), session);

describe("making a session", () => {
	it("makes its agent thing, fixed and living in it, in the session's own commit", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const [thing] = s.n.world.rows("things").filter((row) => row.thing === agent);
		assert.deepEqual([thing?.kind, thing?.fixed], ["pi.sessions.agent", 1]);
		const links = s.n.world.rows("places").filter((row) => row.thing === agent);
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

	it("keeps the make's name as its stand-in when its first message is to name it; none for a name someone chose", async () => {
		const unnamed = await s.session("Session", { nameFromFirstMessage: true });
		assert.equal((await rowOf(unnamed))?.standIn, "Session", "the make's name kept as the stand-in");
		const named = await s.session("Robot");
		assert.equal((await rowOf(named))?.standIn, "", "a name someone chose has no stand-in");
		const chosen = await s.session("Robot", { nameFromFirstMessage: false });
		assert.equal((await rowOf(chosen))?.standIn, "", "a name chosen with the flag off has no stand-in");
	});

	it("takes what the form left out from the nearest defaults; an explicit null stays", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProvider,
		);
		const MODEL = { provider, model: ids.model("faux-1"), thinking: "medium" } as const;
		await piDefaults({ model: MODEL, location: null, shared: true, opensWith: null });
		const inherited = await s.session("Inherited");
		assert.deepEqual((await rowOf(inherited))?.model, MODEL);
		const none = await s.session("None", { model: null });
		assert.equal((await rowOf(none))?.model, null);
	});

	it("takes the nearest defaults from the things list: a nearer one wins; a quiet place shows one again; hidden, none", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProvider,
		);
		const far = { provider, model: ids.model("faux-1"), thinking: "medium" } as const;
		const near = { provider, model: ids.model("faux-thinking"), thinking: "low" } as const;
		const pis = await piDefaults({ model: far, location: null, shared: true, opensWith: null });
		assert.deepEqual((await rowOf(await s.session("In Pi")))?.model, far);
		const plain = (parent: WorkspaceId, name: string) =>
			s.n.things.makeWorkspace({ kind: Place.name, workspace: parent, name, input: {}, by: BY }, context);
		const project = await plain(s.n.pi, "Project");
		const defaults = { model: near, location: null, shared: true, opensWith: null };
		const projects = await s.n.things.make(
			{ kind: SessionDefaultsKind.name, workspace: project, name: "Defaults", input: { defaults }, by: BY },
			context,
		);
		assert.deepEqual((await rowOf(await s.session("Near", {}, project)))?.model, near);
		const below = await plain(project, "Below");
		// A quiet place hides it with everything from above; Pi's shown there again (with the provider its model is of) is
		// the nearest shown, which applies (target §8).
		await s.n.things.setDefaults({ workspace: below, showsThings: false }, context);
		for (const thing of [pis, provider])
			await s.n.things.setSwitch({ workspace: below, item: { kind: "thing", thing }, shown: true }, context);
		assert.deepEqual((await rowOf(await s.session("Hidden", {}, below)))?.model, far);
		// The project's hidden at a place below it (things-decisions 235): none from above applies there, Pi's neither:
		// the first defaults (no model).
		const plainer = await plain(project, "Plainer");
		await s.n.things.setSwitch(
			{ workspace: plainer, item: { kind: "thing", thing: projects }, shown: false },
			context,
		);
		assert.equal((await rowOf(await s.session("No defaults", {}, plainer)))?.model, FIRST_DEFAULTS.model);
	});

	it("refuses a model the new session's agents aren't offered there, its agent thing's making undone", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProvider,
		);
		const rows = async () => (await s.store.agents.all.page({}, 100, context)).items.length;
		const before = await rows();
		await refused(
			s.session("Refused", { model: { provider, model: ids.model("no-such-model"), thinking: "off" } }),
			"forbidden",
			"modelNotOfferedHere",
		);
		// The agent thing's `deleted` runs once the make is refused (the things layer's job).
		await eventually(rows, (count) => count === before);
		await s.session("Made", { model: { provider, model: ids.model("faux-1"), thinking: "off" } });
		assert.equal(await rows(), before + 1);
	});

	it("makes a private session: Private from its first commit, people from above (not Admins) out", async () => {
		await piDefaults({ model: null, location: null, shared: false, opensWith: null });
		const ann = await s.n.person("Ann");
		const secret = await s.session("Secret");
		const [line] = s.n.world.rows("workspaces").filter((row) => row.workspace === secret);
		assert.equal(line?.private, 1, "an unshared session made Private");
		await assert.rejects(s.n.granted(ann, secret, await s.agentOf(secret)));
		const shared = await s.session("Shared", { shared: true });
		assert.ok((await s.n.granted(ann, shared, await s.agentOf(shared))).includes("send"));
	});
	it("makes a private session in one commit: its maker and its agents in, people from above never shown it", async () => {
		const [ann, bob] = [await s.n.person("Ann"), await s.n.person("Bob")];
		const byAnn = { kind: "person", person: ann.person } as const;
		// Every value of Pi's children Ann and Bob are told, from before the make until a later session shows.
		const told = new Map<string, (readonly ChildRow[])[]>([
			["Ann", []],
			["Bob", []],
		]);
		const following = async (who: PiRoamPrincipal & { name: string }, then: () => Promise<void>) =>
			onWorkspace(
				s,
				who,
				s.n.pi,
				async (ref, ctx) => {
					(await ref.children.watch(ctx)).start(async (call) => {
						if (call.kind === "value") told.get(who.name)!.push(call.value.rows);
					});
					await until(ref.children, (list) => list !== undefined, within("the children", ctx));
					await then();
					await until(
						ref.children,
						(list) => list?.rows.some(({ name }) => name === "Later") === true,
						within("the later session", ctx),
					);
				},
				context,
			);
		let secret: SessionId | undefined;
		await following(ann, () =>
			following(bob, async () => {
				secret = sessionOf(
					await s.n.things.makeWorkspace(
						{
							kind: SessionWorkspace.name,
							workspace: s.n.pi,
							name: "Secret",
							input: { shared: false },
							by: byAnn,
						},
						context,
					),
				);
				await s.session("Later");
			}),
		);
		const names = (rows: readonly ChildRow[]) => rows.map(({ name }) => name);
		assert.ok(
			told.get("Bob")!.every((rows) => !names(rows).includes("Secret")),
			"Bob never sees it",
		);
		const annSees = told.get("Ann")!.filter((rows) => names(rows).includes("Secret"));
		assert.ok(annSees.length > 0, "Ann, its maker, sees it");
		for (const rows of annSees) {
			assert.equal(
				rows.find(({ name }) => name === "Secret")?.presence.kind,
				"present",
				"present from its first value",
			);
		}
		assert.equal(lineOf(secret!)?.private, 1);
		const agent = await s.agentOf(secret!);
		assert.ok((await s.n.granted(ann, secret!, agent)).includes("stop"), "its maker: Admin");
		assert.deepEqual(
			await ticksOn(secret!, agent, { kind: "worker", session: secret! }),
			["archive", "configure", "read", "spawn"],
			"its own agents in it: Configure and Spawn",
		);
		await assert.rejects(s.n.granted(bob, secret!, agent), "Bob, an Editor from above: nothing");
		// An Admin row from above passes Private.
		await s.n.role(s.n.pi, s.n.pi, { kind: "person", person: bob.person }, "admin");
		assert.ok((await s.n.granted(bob, secret!, agent)).includes("configure"));
	});
});

describe("where a session starts (R41)", () => {
	/** Ann (an Editor in Pi: Use on its machines), a box in Pi, This device. */
	async function machines() {
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		// A box is a machine.
		const box = ids.thing(
			await s.n.things.make({ kind: TestBox.name, workspace: s.n.pi, name: "Box", input: {}, by: BY }, context),
			Machine,
		);
		const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
		const device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), Machine);
		/** Session `name` made by Ann with `input`; its id. */
		const byAnn = async (name: string, input: object) =>
			sessionOf(
				await s.n.things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: s.n.pi, name, input, by: person },
					context,
				),
			);
		/** Ann's Use on `machine`: her own None row on it (not let in on it at all), or none. */
		const use = (machine: MachineId, gives: boolean) => s.n.role(s.n.pi, machine, person, gives ? undefined : "none");
		return { box, device, byAnn, use };
	}

	it("an asked folder: there when the maker may use its machine; else the make is refused", async () => {
		const { box, byAnn, use } = await machines();
		const at = { machine: box, folder: ids.folder("/x") };
		assert.deepEqual(
			(await rowOf(await byAnn("Asked", { location: { kind: "folder", location: at } })))?.location,
			at,
		);
		await use(box, false);
		await refused(byAnn("Refused", { location: { kind: "folder", location: at } }), "forbidden", "notHere");
	});

	it("an asked scratch folder: made on its machine, named by the session, when the maker may use it; else refused", async () => {
		const { box, byAnn, use } = await machines();
		const session = await byAnn("Scratch", { location: { kind: "scratch", machine: box } });
		assert.deepEqual((await rowOf(session))?.location, { machine: box, folder: boxScratch(session) });
		await use(box, false);
		await refused(byAnn("Refused", { location: { kind: "scratch", machine: box } }), "forbidden", "notHere");
	});

	it("null: a new empty scratch folder on This device when the maker may use it, else nowhere", async () => {
		const { device, byAnn, use } = await machines();
		const own = await byAnn("Scratch", { location: null });
		assert.deepEqual(
			(await rowOf(own))?.location,
			{ machine: device, folder: await deviceScratch(own) },
			"a null location starts in a scratch folder",
		);
		assert.deepEqual(await readdir(await deviceScratch(own)), [], "made, empty");
		await use(device, false);
		assert.equal((await rowOf(await byAnn("Nowhere", { location: null })))?.location, null);
	});

	it("left out: the defaults' preset, a folder or a scratch folder on a machine the maker may use", async () => {
		const { box, byAnn } = await machines();
		const preset = { machine: box, folder: ids.folder("/preset") };
		await piDefaults({ model: null, location: { kind: "folder", location: preset }, shared: true, opensWith: null });
		assert.deepEqual((await rowOf(await byAnn("Preset", {})))?.location, preset);
		await piDefaults({ model: null, location: { kind: "scratch", machine: box }, shared: true, opensWith: null });
		const scratch = await byAnn("Scratch", {});
		assert.deepEqual((await rowOf(scratch))?.location, { machine: box, folder: boxScratch(scratch) });
	});

	it("left out otherwise (no preset, or one on a machine the maker may not use): a scratch folder on This device", async () => {
		const { box, device, byAnn, use } = await machines();
		const none = await byAnn("None", {});
		assert.deepEqual((await rowOf(none))?.location, { machine: device, folder: await deviceScratch(none) });
		await piDefaults({
			model: null,
			location: { kind: "folder", location: { machine: box, folder: ids.folder("/preset") } },
			shared: true,
			opensWith: null,
		});
		await use(box, false);
		const unusable = await byAnn("Unusable", {});
		assert.deepEqual((await rowOf(unusable))?.location, { machine: device, folder: await deviceScratch(unusable) });
	});

	it("server code: the given location placed; else the preset if its machine still exists; else a scratch folder on This device", async () => {
		const { box, device } = await machines();
		const folder = await s.folder("/given");
		// As server code may type it: the machine places it (its spelling, `.` and the trailing `/` gone).
		const given = { kind: "folder", location: { machine: device, folder: `${folder}/./` } } as const;
		assert.deepEqual((await rowOf(await s.session("Given", { location: given })))?.location, {
			machine: device,
			folder,
		});
		const elsewhere = { kind: "folder", location: { machine: ids.thing("elsewhere", Machine), folder } } as const;
		await refused(s.session("Elsewhere", { location: elsewhere }), "invalid", "notHere");
		await refused(
			s.session("Elsewhere", { location: { kind: "scratch", machine: ids.thing("elsewhere", Machine) } }),
			"invalid",
			"scratchNoMachine",
		);
		const preset = { machine: box, folder: ids.folder("/preset") };
		await piDefaults({ model: null, location: { kind: "folder", location: preset }, shared: true, opensWith: null });
		assert.deepEqual((await rowOf(await s.session("Preset")))?.location, preset);
		await piDefaults({
			model: null,
			location: {
				kind: "folder",
				location: { machine: ids.thing("gone", Machine), folder: ids.folder("/preset") },
			},
			shared: true,
			opensWith: null,
		});
		const own = await s.session("Scratch");
		assert.deepEqual((await rowOf(own))?.location, { machine: device, folder: await deviceScratch(own) });
	});

	it("This device not reached (its connect failed): the make is refused, never a session nowhere", async () => {
		await s.close();
		s = await sessionsServer(context, [
			UNREACHABLE_DEVICE,
			...(await withMachines(context)),
			...(await withModels(context)),
		]);
		const { byAnn } = await machines();
		await assert.rejects(byAnn("Scratch", {}), /This device can't be reached/, "the make refused");
		assert.deepEqual(
			s.n.world.rows("workspaces").filter((row) => row.name === "Scratch"),
			[],
			"no session made",
		);
	});

	it("a project's Editor with no row at Pi: This device in Pi usable through the project (Use read there)", async () => {
		const { device } = await machines();
		const p = await plainIn(s.n.pi, "P");
		const kim = await s.n.person("Kim", p);
		// Kim uses it (Participant on it through P, and Use read by her Editor role at P), so her session starts there.
		assert.deepEqual(await ticksOn(p, device, kim), ["read", "use"], "Kim uses This device through P");
		const session = sessionOf(
			await s.n.things.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: p,
					name: "Kim's",
					input: { location: null },
					by: { kind: "person", person: kim.person },
				},
				context,
			),
		);
		assert.deepEqual((await rowOf(session))?.location, { machine: device, folder: await deviceScratch(session) });
		// The session's own agents work there (Editor of S: Work, at Viewer).
		assert.deepEqual(await ticksOn(session, device, { kind: "worker", session }), ["work"], "its agents work there");
	});
});

describe("a session's own agents and a setup agent (ERNDL-1503)", () => {
	it("own agents: every Editor tick in their session, but neither hiding nor configuring what comes down", async () => {
		const p = await plainIn(s.n.pi, "P");
		const above = ids.thing(
			await s.n.things.make(
				{ kind: SessionDefaultsKind.name, workspace: p, name: "P's", input: NO_PRESET, by: BY },
				context,
			),
			SessionDefaultsKind,
		);
		const session = await s.session("S", {}, p);
		const agents: PiRoamPrincipal = { kind: "worker", session };
		// Configure and Spawn on their own agent thing.
		assert.deepEqual(
			await ticksOn(session, await s.agentOf(session), agents),
			["archive", "configure", "read", "spawn"],
			"own agents configure their agent thing and spawn subagents",
		);
		await onWorkspace(
			s,
			agents,
			session,
			async (ref, ctx) => {
				// Make, move, remove, rename here; no Hide (agents at Admin), no Share.
				assert.deepEqual(
					workspaceMethods(ref),
					["makeThing", "moveThing", "removeThing", "setName", "renameThing"],
					"own agents: no Hide, no Share",
				);
				assert.ok(mayMake(ref.makes!.value, DocumentKind));
				// No Defaults in a session: they shape only sessions made below their place (and agents need Admin).
				assert.ok(!mayMake(ref.makes!.value, SessionDefaultsKind), "own agents: no Override here of Defaults");
				await refused(
					ref.makeThing!({ kind: SessionDefaultsKind.name, name: "Own", input: NO_PRESET }, ctx),
					"forbidden",
					"appliesOnlyBelow",
				);
			},
			context,
		);
		// P's Defaults from above: read, never edited.
		assert.deepEqual(await grantedOn(s, agents, session, SessionDefaultsKind, above, context), [
			"defaults",
			"disabled",
			"read",
		]);

		// A setup agent: Admin at P makes its own session Private, then hides and edits Defaults below P, and overrides
		// them in Q below P; never in S, a session, where they would shape nothing.
		const setup = await s.session("Setup");
		const party: Party = { kind: "agent", session: setup };
		assert.equal(lineOf(setup)?.private, 0);
		await s.n.role(p, p, party, "admin");
		assert.equal(lineOf(setup)?.private, 1, "its session Private in the same commit");
		const setupAgents: PiRoamPrincipal = { kind: "worker", session: setup };
		assert.ok((await grantedOn(s, setupAgents, p, SessionDefaultsKind, above, context)).includes("setFields"));
		await onWorkspace(
			s,
			setupAgents,
			session,
			async (ref, ctx) => {
				assert.ok(workspaceMethods(ref).includes("hideThing"));
				assert.ok(!mayMake(ref.makes!.value, SessionDefaultsKind), "no Override here of Defaults in a session");
				await refused(
					ref.makeThing!({ kind: SessionDefaultsKind.name, name: "Override", input: NO_PRESET }, ctx),
					"forbidden",
					"appliesOnlyBelow",
				);
			},
			context,
		);
		const q = await plainIn(p, "Q");
		await onWorkspace(
			s,
			setupAgents,
			q,
			async (ref, ctx) => {
				assert.ok(mayMake(ref.makes!.value, SessionDefaultsKind));
				await ref.makeThing!({ kind: SessionDefaultsKind.name, name: "Override", input: NO_PRESET }, ctx);
			},
			context,
		);

		// Last: S's own agents make a document in S.
		const document = await onWorkspace(
			s,
			agents,
			session,
			async (ref, ctx) => (await ref.makeThing!({ kind: DocumentKind.name, name: "Plan", input: {} }, ctx)).thing,
			context,
		);
		assert.equal(s.n.world.rows("places").find((row) => row.thing === document)?.workspace, session);
	});
});

describe("the defaults kind", () => {
	it("has Read and Edit including Read, for people and agents, and its one thing in Pi", async () => {
		const ticks = Object.fromEntries(
			ticksOf(SessionDefaultsKind.contract).map(({ name, gives }) => [name, [...gives].sort()]),
		);
		assert.deepEqual(ticks, { read: ["defaults", "disabled"], edit: ["read", "setFields", "switchTool"] });
		const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
		const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
		const links = s.n.world.rows("places").filter((row) => row.thing === thing);
		assert.deepEqual(
			links.map((row) => row.workspace),
			[s.n.pi],
		);
	});

	it("sets only the fields given, in its commit: two at once both hold, each answering what it wrote", async () => {
		const sessionDefaults = await piDefaults(FIRST_DEFAULTS);
		const store = await s.n.host.get(DefaultsStore, {}, context);
		const settings = "pi.things.settings" as ViewId;
		const answers = await Promise.all([
			store.setFields({ sessionDefaults, fields: { shared: false } }, context),
			store.setFields({ sessionDefaults, fields: { opensWith: settings } }, context),
		]);
		assert.deepEqual((await store.defaults.ofSessionDefaults.page({ sessionDefaults }, 1, context)).items[0], {
			model: null,
			location: null,
			shared: false,
			opensWith: settings,
		});
		// Each answers its own change, the one committed last both.
		assert.deepEqual(
			[answers[0].shared, answers[1].opensWith, answers.some((a) => !a.shared && a.opensWith === settings)],
			[false, settings, true],
		);
	});

	it("keeps Pi's Defaults fixed in Pi: removed or moved by nobody", async () => {
		const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
		const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
		const project = await s.n.workspace(ids.session("s0"));
		await refused(s.n.things.remove({ workspace: s.n.pi, thing }, context), "invalid", "fixedStays");
		await refused(s.n.things.move({ workspace: project, from: s.n.pi, thing }, context), "invalid", "fixedStays");
		assert.equal(s.n.world.rows("things").find((row) => row.thing === thing)?.fixed, 1);
	});
});

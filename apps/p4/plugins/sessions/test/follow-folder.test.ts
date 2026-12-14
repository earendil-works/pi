// The sessions plugin's folder option in a move's dialog (`follow-folder.ts`; target §8, "Moving a workspace"; ERNDL-1343
// test 12), in a browser on the move probe over the real stores: moving a session, the dialog offers the folder the
// deepest session defaults on the destination's path name (on at first, its machine's name and the folder in the line),
// and its step after the move moves the session's default and its main conversation there; a refused step shows its
// error, the move standing; a session already working in that folder is offered nothing. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, Machines, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { callerKey, OneThing, SessionAccess } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids, type PageWorld, pageWorld, ROOT_CONVERSATION, within } from "@earendil-works/p4/v1/testing";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { SessionDefaultsKind, SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** This device's id in `w`'s Pi, once made. */
async function device(w: PageWorld): Promise<MachineId> {
	const ref = await w.page.server.host.get(OneThing, { kind: ThisDevice.name }, context);
	return ids.thing(await until(ref.thing, (id) => id !== "", within("This device", context)), MachineV1);
}

/** Makes session defaults in `workspace` whose location is `folder` on `machine`. */
function defaultsIn(w: PageWorld, workspace: WorkspaceId, machine: MachineId, folder: string) {
	const defaults = { model: null, location: { machine, folder: ids.folder(folder) }, shared: true, opensWith: null };
	return w.store((store, ctx) =>
		store.make({ kind: SessionDefaultsKind.name, workspace, name: "Defaults", input: { defaults }, by: BY }, ctx),
	);
}

/** Session `session`'s agent thing's default location and its main conversation's own, as stored. */
async function locations(w: PageWorld, session: SessionId) {
	const store = await w.page.server.host.get(AgentStore, {}, context);
	const row = (await store.agents.ofSession.page({ session }, 1, context)).items[0]!;
	const main = (await store.settings.ofAgentThing.page({ agentThing: row.agentThing }, 10, context)).items.find(
		({ conversation }) => conversation === ROOT_CONVERSATION,
	);
	return { agentThing: row.agentThing, location: row.location, main: main?.location };
}

/** The page's person as a principal (a hold's or a caller key's: the name is no part of either). */
function personOf(w: PageWorld): P4Principal {
	return { ...w.party, name: "page person" };
}

/**
 * Waits until the page's person has Configure on session `session`'s agent thing, or lacks it (`has`), as the agent
 * thing's admission answers it: a row's change reaches it a moment after the write.
 */
function configures(w: PageWorld, session: SessionId, has: boolean): Promise<unknown> {
	return w.page.server.host.root(async (ctx) => {
		const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(personOf(w)) });
		return until(
			access.answer,
			(answer) => (answer?.ticks.includes("configure") ?? false) === has,
			within(has ? "Configure on the agents" : "no Configure on the agents", ctx),
		);
	}, context);
}

/** Waits until `Machines` at `workspace` answers the page's person `done` of machine `machine`'s row (or none). */
function machineAt(
	w: PageWorld,
	workspace: WorkspaceId,
	machine: MachineId,
	done: (row: { readonly usable: boolean; readonly agentsWork: boolean } | undefined) => boolean,
	what: string,
): Promise<unknown> {
	return w.page.server.host.root(
		async (ctx) => {
			const machines = await ctx.get(Machines, { workspace });
			return until(
				machines.machines,
				({ rows }) => done(rows.find((row) => row.machine === machine)),
				within(what, ctx),
			);
		},
		context,
		{ principal: personOf(w) },
	);
}

describe("the folder option", { skip: BROWSER_SKIP }, () => {
	it("offers the deepest defaults' folder on the destination's path, and moves the session and its main conversation there", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const c = await w.workspace("C", b);
			await defaultsIn(w, b, machine, "/srv/b");
			await defaultsIn(w, c, machine, "/srv/c");
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to: c });
			await w.shows(`[data-things-move-option="followFolder"][data-checked]`);
			await w.page.browser.wait(
				`document.querySelector("[data-things-move-report]").textContent.includes("This device:/srv/c") === true`,
			);
			await w.page.browser.click("[data-things-move-confirm]");
			await w.page.browser.wait(`document.querySelector("[data-closed]").textContent === "closed"`);
			const at = { machine, folder: ids.folder("/srv/c") };
			const moved = await eventually(
				() => locations(w, session),
				(found) => found.main !== undefined,
			);
			assert.deepEqual([moved.location, moved.main], [at, at]);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows a refused step's error after the move, which stands", async () => {
		const w = await pageWorld({ as: "editor", plugins: PLUGINS });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			const c = await w.workspace("C", w.team);
			await defaultsIn(w, c, machine, "/srv/c");
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			const { agentThing, location } = await locations(w, session);
			// An Editor of Team: Move at both ends, Configure on its agents (from above) to choose their folder.
			assert.ok(agentThing);
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to: c });
			await w.shows(`[data-things-move-option="followFolder"][data-checked]`);
			// The machine hidden at C after the offer (no Use there): the step's move of the folder is refused there.
			await w.hide({ kind: "thing", thing: machine }, c);
			await w.page.browser.click("[data-things-move-confirm]");
			await w.shows("[data-error-line]");
			const parent = await w.store(async (store, ctx) => (await store.workspace(session, ctx))?.parent);
			assert.equal(parent, c);
			assert.deepEqual((await locations(w, session)).location, location);
		} finally {
			await w.close();
		}
	});

	// Opus, ERNDL-1343 round 1: offered only where its step can pass, the builder's own decision, untested.
	it("offers nothing without Configure, with the machine unusable to the mover, or the agents' Work withheld", async () => {
		const w = await pageWorld({ as: "editor", plugins: [...PLUGINS, "test/plugins/box-machine"] });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			// Three destinations, each with defaults naming a folder: on This device as it is, on a box the mover isn't let
			// in on (their own None row on it), and on This device hidden there (no Work for the agents).
			const [b, noUse, noWork] = [
				await w.workspace("B", w.team),
				await w.workspace("C", w.team),
				await w.workspace("D", w.team),
			];
			const box = ids.thing(
				await w.store((store, ctx) =>
					store.make({ kind: EditBox.name, workspace: noUse, name: "Box", input: {}, by: BY }, ctx),
				),
				MachineV1,
			);
			for (const [to, on] of [
				[b, machine],
				[noUse, box],
				[noWork, machine],
			] as const) {
				await defaultsIn(w, to, on, "/srv/b");
			}
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			const { agentThing } = await locations(w, session);
			await w.role(w.party, "none", { workspace: noUse, thing: box });
			await w.hide({ kind: "thing", thing: machine }, noWork);
			// A Participant of the session's agent thing: no Configure.
			await w.role(w.party, "participant", { workspace: session, thing: agentThing });
			// Each write reaches what the offer reads a moment later.
			await machineAt(w, noUse, box, (row) => row?.usable !== true, "the box unusable to the mover at C");
			await machineAt(w, noWork, machine, (row) => row?.agentsWork !== true, "no Work for the agents at D");
			await configures(w, session, false);
			/** Whether the dialog on `to` offers the folder, once its report and offers are read. */
			const offered = async (to: WorkspaceId) => {
				await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to });
				await w.shows("[data-things-move-report]");
				return !(await w.gone(`[data-things-move-option="followFolder"]`));
			};
			assert.equal(await offered(b), false, "no folder offered without Configure on the session's agents");
			await w.role(w.party, undefined, { workspace: session, thing: agentThing });
			await configures(w, session, true);
			assert.equal(await offered(b), true, "offered with Configure, the machine usable there");
			assert.equal(await offered(noUse), false, "no folder offered on a machine the mover may not use there");
			assert.equal(await offered(noWork), false, "no folder offered where the agents may not work on the machine");
		} finally {
			await w.close();
		}
	});

	it("offers nothing to a session already working in that folder", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			await defaultsIn(w, b, machine, "/srv/b");
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			const { agentThing } = await locations(w, session);
			const store = await w.page.server.host.get(AgentStore, {}, context);
			await store.moveLocation({ agentThing, location: { machine, folder: ids.folder("/srv/b") } }, context);
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to: b });
			// The report and the offers are read together: once it shows, every offer would.
			await w.shows("[data-things-move-report]");
			assert.ok(await w.gone(`[data-things-move-option="followFolder"]`));
		} finally {
			await w.close();
		}
	});
});

// Astra, ERNDL-1343 round 1: the main conversation moved on its own was missed.
describe("the folder option, the main conversation", { skip: BROWSER_SKIP }, () => {
	it("offers the destination when only the main conversation works elsewhere", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			await defaultsIn(w, b, machine, "/srv/b");
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			const { agentThing } = await locations(w, session);
			const store = await w.page.server.host.get(AgentStore, {}, context);
			await store.moveLocation({ agentThing, location: { machine, folder: ids.folder("/srv/b") } }, context);
			await store.moveLocation(
				{ agentThing, conversation: ROOT_CONVERSATION, location: { machine, folder: ids.folder("/old") } },
				context,
			);
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to: b });
			// The report and the offers are read together: once it shows, every offer would.
			await w.shows("[data-things-move-report]");
			assert.ok(
				!(await w.gone(`[data-things-move-option="followFolder"]`)),
				"the folder is offered when the main conversation works elsewhere",
			);
		} finally {
			await w.close();
		}
	});
});

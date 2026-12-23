// The sessions plugin's folder option in a move's dialog (`follow-folder.ts`; target §8, "Moving a workspace"; ERNDL-1343
// test 12), in a browser on the move probe over the real stores: moving a session, the dialog offers the folder the
// deepest session defaults on the destination's path name (on at first, its machine's name and the folder in the line),
// and its step after the move moves the session's default and its main conversation there; a refused step shows its
// error, the move standing; nothing is offered without the machine rule's leave there. The mover is Admin of the
// session (a move needs Share in what moves). Which locations the offer compares (a session already working in that
// folder, its main conversation alone elsewhere) and nothing offered without Configure on the agents are the component
// test's (`follow-folder.component.test.tsx`, ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	Machine,
	type MachineAccess,
	type MachineId,
	Machines,
	ThisDevice,
} from "@earendil-works/pi-roam/v1/environments";
import { callerKey, OneThing, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	ids,
	type PageWorld,
	pageWorld,
	ROOT_CONVERSATION,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { homeFolder } from "../../../test/home-folder.ts";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { pickDestination } from "../../../test/things/move-pick.ts";
import { eventually } from "../../../test/until.ts";
import { SessionDefaultsKind, SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** This device's id in `w`'s Pi, once made. */
async function device(w: PageWorld): Promise<MachineId> {
	const ref = await w.page.server.host.get(OneThing, { kind: ThisDevice.name }, context);
	return ids.thing(await until(ref.thing, (id) => id !== "", within("This device", context)), Machine);
}

/** Makes session defaults in `workspace` whose location is `folder` on `machine`. */
function defaultsIn(w: PageWorld, workspace: WorkspaceId, machine: MachineId, folder: string) {
	const location = { kind: "folder", location: { machine, folder: ids.folder(folder) } };
	const defaults = { model: null, location, shared: true, opensWith: null };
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
function personOf(w: PageWorld): PiRoamPrincipal {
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
	done: (row: { readonly access: MachineAccess; readonly agentsWork: boolean } | undefined) => boolean,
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
			// Real folders: the move places the folder it follows.
			const [srvB, srvC] = [await homeFolder(w.page.server, "srv/b"), await homeFolder(w.page.server, "srv/c")];
			await defaultsIn(w, b, machine, srvB);
			await defaultsIn(w, c, machine, srvC);
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name });
			await pickDestination(w, 1, [b, c]);
			await w.shows(`[data-things-move-option="followFolder"][data-checked]`);
			await w.page.browser.wait(
				`document.querySelector("[data-things-move-report]").textContent.includes(${JSON.stringify(`This device:${srvC}`)}) === true`,
			);
			await w.page.browser.click("[data-things-move-confirm]");
			await w.page.browser.wait(`document.querySelector("[data-closed]").textContent === "closed"`);
			const at = { machine, folder: ids.folder(srvC) };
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
			// An Editor of Team: Move at both ends; Admin of the session, as its maker is: Share in what moves, and
			// Configure on its agents to choose their folder.
			await w.role(w.party, "admin", { workspace: session });
			assert.ok(agentThing);
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name });
			await pickDestination(w, 1, [c]);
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

	// Opus, ERNDL-1343 round 1: offered only where its step can pass, the builder's own decision, untested. Without
	// Configure on the session's agents is the component test's (`follow-folder.component.test.tsx`): a mover holds Share in
	// the session, Admin there, which passes any row on its agent thing.
	it("offers nothing with the machine unusable to the mover, or the agents' Work withheld", async () => {
		const w = await pageWorld({ as: "editor", plugins: [...PLUGINS, "test/plugins/box-machine"] });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			// Three destinations, each with defaults naming a folder: on This device as it is, on a box the mover sees and
			// may not use (their own Viewer row on it: Read alone), and on This device hidden there (no Work for the agents).
			const [b, noUse, noWork] = [
				await w.workspace("B", w.team),
				await w.workspace("C", w.team),
				await w.workspace("D", w.team),
			];
			const box = ids.thing(
				await w.store((store, ctx) =>
					store.make({ kind: EditBox.name, workspace: noUse, name: "Box", input: {}, by: BY }, ctx),
				),
				Machine,
			);
			for (const [to, on] of [
				[b, machine],
				[noUse, box],
				[noWork, machine],
			] as const) {
				await defaultsIn(w, to, on, "/srv/b");
			}
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			// Admin of the session, as its maker is: a move needs Share in what moves; Configure on its agents with it.
			await w.role(w.party, "admin", { workspace: session });
			await w.role(w.party, "viewer", { workspace: noUse, thing: box });
			await w.hide({ kind: "thing", thing: machine }, noWork);
			// Each write reaches what the offer reads a moment later.
			await machineAt(
				w,
				noUse,
				box,
				(row) => row?.access === "read",
				"the box watched, not used, by the mover at C",
			);
			await machineAt(w, noWork, machine, (row) => row?.agentsWork !== true, "no Work for the agents at D");
			await configures(w, session, true);
			/** Whether the dialog on `to` offers the folder, once its report and offers are read. */
			const offered = async (to: WorkspaceId) => {
				await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name });
				await pickDestination(w, 1, [to]);
				await w.shows("[data-things-move-report]");
				return !(await w.gone(`[data-things-move-option="followFolder"]`));
			};
			assert.equal(await offered(b), true, "offered with Configure, the machine usable there");
			assert.equal(await offered(noUse), false, "no folder offered on a machine the mover may not use there");
			assert.equal(await offered(noWork), false, "no folder offered where the agents may not work on the machine");
		} finally {
			await w.close();
		}
	});
});

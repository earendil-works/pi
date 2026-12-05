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
	MAIN_CONVERSATION,
	type MachineId,
	MachineV1,
	type SessionId,
	sessionOf,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { eventually, within } from "../../../test/until.ts";
import { BY } from "../../things/test/kind-server.ts";
import { type PageWorld, pageWorld } from "../../things/test/page-world.ts";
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
		({ conversation }) => conversation === MAIN_CONVERSATION,
	);
	return { agentThing: row.agentThing, location: row.location, main: main?.location };
}

describe("the folder option", { skip: BROWSER_SKIP }, () => {
	it("offers the deepest defaults' folder on the destination's path, and moves the session and its main conversation there", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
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
		const w = await pageWorld({ role: "member", plugins: PLUGINS });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			const c = await w.workspace("C", w.team);
			await defaultsIn(w, c, machine, "/srv/c");
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			const { agentThing, location } = await locations(w, session);
			// Link at both ends to move it, Configure on its agents to choose their folder.
			await w.tick(a, "link", { workspace: a });
			await w.tick(c, "link", { workspace: c });
			await w.tick(agentThing, "configure", { workspace: session });
			await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to: c });
			await w.shows(`[data-things-move-option="followFolder"][data-checked]`);
			// Use on the machine withheld at C after the offer: the step's move of the folder is refused there.
			await w.tick(machine, "use", { workspace: c, gives: false });
			await w.page.browser.click("[data-things-move-confirm]");
			await w.shows("[data-things-error]");
			const parent = await w.store(
				async (store, ctx) => (await store.workspaces.one.page({ workspace: session }, 1, ctx)).items[0]?.parent,
			);
			assert.equal(parent, c);
			assert.deepEqual((await locations(w, session)).location, location);
		} finally {
			await w.close();
		}
	});

	// Opus, ERNDL-1343 round 1: offered only where its step can pass, the builder's own decision, untested.
	it("offers nothing without Configure, with the machine unusable to the mover, or the agents' Work withheld", async () => {
		const w = await pageWorld({ role: "member", plugins: [...PLUGINS, "test/plugins/box-machine"] });
		try {
			const machine = await device(w);
			const a = await w.workspace("A", w.team);
			// Three destinations, each with defaults naming a folder: on This device as it is, on a box the mover is let in on
			// (its Edit) with its Use withheld, and on This device with the agents' Work withheld.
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
				await w.tick(to, "link", { workspace: to });
			}
			const session = sessionOf(await w.workspace("S", a, SessionWorkspace.name));
			const { agentThing } = await locations(w, session);
			await w.tick(a, "link", { workspace: a });
			await w.tick(box, "use", { workspace: noUse, gives: false });
			await w.tick(machine, "work", { workspace: noWork, party: { kind: "agents" }, gives: false });
			/** Whether the dialog on `to` offers the folder, once its report and offers are read. */
			const offered = async (to: WorkspaceId) => {
				await w.probe("dialog", { w: a, ws: session, kind: SessionWorkspace.name, to });
				await w.shows("[data-things-move-report]");
				return !(await w.gone(`[data-things-move-option="followFolder"]`));
			};
			assert.equal(await offered(b), false, "no folder offered without Configure on the session's agents");
			await w.tick(agentThing, "configure", { workspace: session });
			assert.equal(await offered(b), true, "offered with Configure, the machine usable there");
			assert.equal(await offered(noUse), false, "no folder offered on a machine the mover may not use there");
			assert.equal(await offered(noWork), false, "no folder offered where the agents may not work on the machine");
		} finally {
			await w.close();
		}
	});

	it("offers nothing to a session already working in that folder", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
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
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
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
				{ agentThing, conversation: MAIN_CONVERSATION, location: { machine, folder: ids.folder("/old") } },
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

// The sessions plugin's folder option in a move's dialog (`follow-folder.ts`, the page registry's `MoveOption`),
// asked on the page's host: no offer where the session and its main conversation work already, nor for a scratch
// folder; an offer where the main conversation alone works elsewhere, but not without Configure. The latter is a
// direct question: a person who could actually move the session has Admin there, which passes any role on its agent
// thing. The dialog, the move's step and the machine rule: `follow-folder.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { asAgent, homeFolder } from "../../../test/component-world.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import { followFolder } from "../follow-folder.ts";
import { messages } from "../messages.ts";

/** A session in A. The main conversation works in `main`, the session's default is B's folder. */
async function opened(main: "old" | "b") {
	const { page, session, b, machine, folder, agent, role, defaults } = await worldPage(
		{ as: "editor", builtIns: [] },
		async ({ pi, place, team, thing, things, role }) => {
			const local = (await things.placesIn(pi)).find((row) => row.kind === ThisDevice.name)!;
			const machine = ids.thing(local.thing, Machine);
			const folder = ids.folder(await homeFolder("srv/b"));
			const a = await place("A");
			const session = sessionOf(await place("S", a, SessionWorkspace));
			const agent = (await things.placesIn(session)).find((row) => row.kind === AgentKind.name)!.thing;
			// A move of the main conversation moves the session too; then move only the session's default.
			await asAgent(session, "moveLocation", {
				conversation: ROOT_CONVERSATION,
				location: { machine, folder: main === "b" ? folder : await homeFolder("old") },
			});
			await asAgent(session, "moveLocation", { location: { machine, folder } });
			const b = await place("B", team);
			const defaults = await thing(SessionDefaultsKind, "Defaults", b, {
				defaults: { ...FIRST_DEFAULTS, location: { kind: "folder", location: { machine, folder } } },
			});
			return { session, b, machine, folder, agent, role, defaults };
		},
	);
	const offer = () =>
		followFolder.offer({ workspace: session, kind: SessionWorkspace.name, to: b, host: page.host }, context);
	return {
		offer,
		machine,
		folder,
		at: { workspace: b, thing: defaults },
		deny: () => role(session, "viewer", { thing: agent }),
	};
}

describe("the folder option", () => {
	it("offers nothing to a session already working in that folder", async () => {
		const { offer } = await opened("b");
		assert.equal(await offer(), undefined, "nothing offered: the session and its main conversation work there");
	});
	// Astra, ERNDL-1343 round 1: the main conversation moved on its own was missed.
	it("offers the destination when only the main conversation works elsewhere", async () => {
		const { offer, folder } = await opened("old");
		assert.deepEqual(
			(await offer())?.label,
			messages.message("followFolder", "This device", folder),
			"the folder is offered when the main conversation works elsewhere",
		);
	});
	it("offers nothing without Configure on the session's agents", async () => {
		const { offer, deny } = await opened("old");
		await deny();
		assert.equal(await offer(), undefined, "no folder offered without Configure on the session's agents");
	});
	it("offers nothing where the destination's default is a scratch folder: one is made only for a new session", async () => {
		const { offer, machine, at } = await opened("old");
		await ownerCalls(SessionDefaultsKind.name, at, "setFields", { location: { kind: "scratch", machine } });
		assert.equal(await offer(), undefined, "no offer for a scratch folder on a machine");
		await ownerCalls(SessionDefaultsKind.name, at, "setFields", { location: null });
		assert.equal(await offer(), undefined, "no offer for the first choice, a scratch folder on This device");
	});
});

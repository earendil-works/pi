// The plugins' steps for removed persons (`persons-removed.ts`): a commit that removes persons starts their job; after
// it every step contributed to `PersonsRemoved` runs for them and the run goes. Without any step the run waits, and
// runs once one arrives; each step is looked up as it is called (a reloaded one runs its new code); a step that fails
// is reported and the attempt tried again until it succeeds.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Reference,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import type { CleanupSource } from "../../src/things/contract.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { type World, world } from "./world.ts";

const share: CleanupSource = { kind: "thing", thing: ids.thing("share") };

/** A plugin keeping something per person: nothing contributed at first. */
const PLUGIN = "test-persons-removed";

/** A second one: nothing contributed at first. */
const OTHER = "test-persons-removed-other";

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [
		{ name: PLUGIN, facet: defineFacet(() => {}) },
		{ name: OTHER, facet: defineFacet(() => {}) },
	]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A person `share` made and put into Pi, then removed with everything `share` wrote: their id. */
async function removedGuest() {
	const guest = await store.createPerson({ name: "Guest", madeBy: share }, context);
	await store.setRole(
		{ workspace: pi, party: { kind: "person", person: guest }, role: "editor", source: share, by: share },
		context,
	);
	await store.deleteEverythingFrom({ source: share }, context);
	return guest;
}

describe("the plugins' steps for removed persons", () => {
	it("wait for a step, and run once one arrives", async () => {
		const guest = await removedGuest();
		assert.equal(w.runs("pi.things.sign-out"), 1);
		const ended: string[] = [];
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) => self.contribute(PersonsRemoved, async (persons) => void ended.push(...persons))),
		);
		await eventually(
			() => w.runs("pi.things.sign-out"),
			(count) => count === 0,
		);
		assert.deepEqual(ended, [guest]);
	});

	it("run every contributed step", async () => {
		const ended: string[] = [];
		await w.reload(
			OTHER,
			context,
			defineFacet((_host, self) =>
				self.contribute(PersonsRemoved, async (persons) => void ended.push(...persons.map((p) => `other:${p}`))),
			),
		);
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) => self.contribute(PersonsRemoved, async (persons) => void ended.push(...persons))),
		);
		const guest = await removedGuest();
		await eventually(
			() => w.runs("pi.things.sign-out"),
			(count) => count === 0,
		);
		assert.deepEqual(new Set(ended), new Set([guest, `other:${guest}`]));
	});

	it("a step is looked up as it is called: one reloaded while an earlier step runs is called on its new code", async () => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const calls: string[] = [];
		const later = (code: string) =>
			defineFacet((_host, self) => self.contribute(PersonsRemoved, async () => void calls.push(code)));
		// The first by plugin name (`test-persons-removed` before `-other`) holds the attempt until released.
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) =>
				self.contribute(PersonsRemoved, async () => {
					entered.resolve();
					await resume.promise;
				}),
			),
		);
		await w.reload(OTHER, context, later("old"));
		await removedGuest();
		await entered.promise;
		try {
			await w.reload(OTHER, context, later("current"));
		} finally {
			resume.resolve();
		}
		await eventually(
			() => w.runs("pi.things.sign-out"),
			(count) => count === 0,
		);
		assert.deepEqual(calls, ["current"]);
	});

	it("a failed step is reported and tried again until it succeeds", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		let failing = true;
		const ended: string[] = [];
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) =>
				self.contribute(PersonsRemoved, async (persons) => {
					if (failing) throw new Error("the sign-ins are unreachable");
					ended.push(...persons);
				}),
			),
		);
		const guest = await removedGuest();
		await eventually(
			() => reported.mock.calls.map((call) => String(call.arguments[0])).join("\n"),
			(lines) => lines.includes("things: the steps for removed persons"),
		);
		assert.equal(w.runs("pi.things.sign-out"), 1);
		failing = false;
		await eventually(
			() => w.runs("pi.things.sign-out"),
			(count) => count === 0,
		);
		assert.deepEqual(ended, [guest]);
	});
});

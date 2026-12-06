// The sign-outs of removed persons (`sign-outs.ts`): a commit that removes persons starts their job; after it their
// sign-ins end through the sign-in plugin's `SignOuts` and the run goes. Without that plugin the run waits, and ends
// them once it arrives; a `SignOut` that fails is reported and tried again until it succeeds.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Reference, type WorkspaceId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { SignOuts, ThingsStore } from "../contract.server.ts";
import type { CleanupSource } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { type World, world } from "./world.ts";

const share: CleanupSource = { kind: "thing", thing: ids.thing("share") };

/** The sign-in plugin's place: nothing contributed at first. */
const PLUGIN = "test-sign-outs";

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [{ name: PLUGIN, facet: defineFacet(() => {}) }]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A person `share` made and put into Pi, then removed with everything `share` wrote: their id. */
async function removedGuest() {
	const guest = await store.createPerson({ name: "Guest", madeBy: share }, context);
	await store.putParty({ workspace: pi, party: { kind: "person", person: guest }, source: share }, context);
	await store.deleteEverythingFrom({ source: share }, context);
	return guest;
}

describe("the sign-outs of removed persons", () => {
	it("wait for the sign-in plugin's `SignOuts`, and end once it arrives", async () => {
		const guest = await removedGuest();
		assert.equal(w.runs("@earendil-works/p4-things.sign-out"), 1);
		const ended: string[] = [];
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) => self.contribute(SignOuts, async (persons) => void ended.push(...persons))),
		);
		await eventually(
			() => w.runs("@earendil-works/p4-things.sign-out"),
			(count) => count === 0,
		);
		assert.deepEqual(ended, [guest]);
	});

	it("a failed `SignOut` is reported and tried again until it succeeds", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		let failing = true;
		const ended: string[] = [];
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) =>
				self.contribute(SignOuts, async (persons) => {
					if (failing) throw new Error("the sign-ins are unreachable");
					ended.push(...persons);
				}),
			),
		);
		const guest = await removedGuest();
		await eventually(
			() => reported.mock.calls.map((call) => String(call.arguments[0])).join("\n"),
			(lines) => lines.includes("things: the sign-ins of removed persons"),
		);
		assert.equal(w.runs("@earendil-works/p4-things.sign-out"), 1);
		failing = false;
		await eventually(
			() => w.runs("@earendil-works/p4-things.sign-out"),
			(count) => count === 0,
		);
		assert.deepEqual(ended, [guest]);
	});
});

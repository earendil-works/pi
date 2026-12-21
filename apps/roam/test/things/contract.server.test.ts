// The server helpers of `contract.server.ts` a kind's object uses (target §4, T4.17): `givesTo` (what a workspace gives
// a caller, live; the server nothing, as no party), `abortWhen` (a controller aborted once a value is lost, the
// current one included, or its watch ends, unless the context ends first) and `abortWhenLost` (a stream ends the moment
// its caller's reference loses the member it needs, fails or ends).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	CallerKey,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	map,
	type Party,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Role,
	type Source,
	type ThingId,
	until,
	WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { abortWhenLost, givesTo } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { callerOfKey } from "../../src/things/callers.ts";
import { Answer, abortWhen, ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A test object of a kind's own: what `givesTo` answers for its params. */
const Given = testNames.local("given", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { answers: map(Answer) },
});

const givenFacet = defineFacet((host) =>
	host.serve(Given, ({ workspace, callerKey }, self) => ({
		answers: givesTo(self, workspace, callerOfKey(callerKey)),
	})),
);

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [{ name: "test-given", facet: givenFacet }]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A person put into Pi: their principal and party. */
async function person(name: string): Promise<{ principal: PiRoamPrincipal; party: Party; key: CallerKey }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.setRole({ workspace: pi, party, role: "editor", source: BY, by: BY }, context);
	return { principal: { kind: "person", person: id, name }, party, key: callerKeyOf({ kind: "person", person: id }) };
}

/** Sets `party`'s row on `thing` in Pi to `role`. */
const grant = (thing: ThingId, party: Party, role: Role) =>
	store.setRole({ workspace: pi, thing, party, role, source: BY, by: BY }, context);

describe("givesTo", () => {
	it("is what the workspace gives a caller, live; the server gets nothing (no party)", async () => {
		const ada = await person("Ada");
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		const given = await w.host.get(Given, { workspace: pi, callerKey: ada.key }, context);
		assert.deepEqual(given.answers.value[thing]?.ticks, ["draw", "look", "read", "write"]);
		await grant(thing, ada.party, "admin");
		await until(
			given.answers,
			(answers) => answers[thing]?.ticks.includes("moderate") === true,
			within("Admin", context),
		);
		await grant(thing, ada.party, "none");
		await until(given.answers, (answers) => answers[thing] === undefined, within("withheld", context));
		given.release();
		const server = await w.host.get(Given, { workspace: pi, callerKey: callerKeyOf({ kind: "server" }) }, context);
		assert.deepEqual(server.answers.value, {});
		server.release();
	});
});

describe("abortWhen and abortWhenLost", () => {
	it("abortWhenLost aborts once the reference loses the member a stream needs", async () => {
		const ada = await person("Ada");
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await grant(thing, ada.party, "editor");
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Board.contract, { workspace: pi, thing });
				const controller = new AbortController();
				abortWhenLost(ref, "doDraw", controller, context);
				await new Promise((resolve) => setTimeout(resolve, 20));
				assert.equal(controller.signal.aborted, false, "Draw is still given");
				await grant(thing, ada.party, "participant");
				await eventually(
					() => controller.signal.aborted,
					(aborted) => aborted,
				);
				assert.equal(ref.doDraw, undefined);
			},
			context,
			{ principal: ada.principal },
		);
	});

	it("abortWhenLost aborts once the reference ends; a lost value aborts at once; an ended context aborts nothing", async () => {
		const ada = await person("Ada");
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		const ended = new AbortController();
		const kept = new AbortController();
		const { context: stopped, cancel: stop } = withCancel(context);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Board.contract, { workspace: pi, thing });
				abortWhenLost(ref, "doRead", ended, context);
				abortWhenLost(ref, "doRead", kept, stopped);
				stop("the stream ended first");
				// The current value counts: a member it has no more aborts at once.
				const lost = new AbortController();
				abortWhen(ref.state, () => true, lost, context);
				await eventually(
					() => lost.signal.aborted,
					(aborted) => aborted,
				);
				ref.release();
			},
			context,
			{ principal: ada.principal },
		);
		await eventually(
			() => ended.signal.aborted,
			(aborted) => aborted,
		);
		assert.equal(kept.signal.aborted, false);
	});
});

// `Things`, the things layer's object for other plugins' server code (`things-object.ts`): whether a person or a
// session's agent made anything in the Pi (`madeByPersonOrAgent`), what tells a Pi in use from a fresh one whose things
// and workspaces plugins made: a thing or a workspace counts, archived too; a plugin's never does.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference, type WorkspaceId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { Things, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const PLUGIN: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = await things.pi({}, context);
});

afterEach(() => w.close(context));

/** A plain workspace below `parent`, made by `by`. */
const workspace = (parent: WorkspaceId, by: Source) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name: "w", input: {}, by },
		context,
	);

/** A board in `where`, made by `by`. */
const board = (where: WorkspaceId, by: Source) =>
	store.make({ kind: Board.name, name: "b", workspace: where, input: {}, by }, context);

describe("whether a person or an agent made anything", () => {
	it("answers no for what plugins made alone", async () => {
		await board(await workspace(pi, PLUGIN), PLUGIN);
		assert.equal(await things.madeByPersonOrAgent({}, context), false, "a plugin's makes leave the Pi fresh");
	});

	it("answers yes for a thing a person made", async () => {
		const ann = await store.createPerson({ name: "Ann", madeBy: PLUGIN }, context);
		await board(pi, { kind: "person", person: ann });
		assert.equal(await things.madeByPersonOrAgent({}, context), true, "a person's thing counts");
	});

	it("answers yes for a workspace a session's agent made", async () => {
		await workspace(pi, { kind: "agent", session: ids.session("s1") });
		assert.equal(await things.madeByPersonOrAgent({}, context), true, "an agent's workspace counts");
	});

	it("answers yes for a person's workspace while it is archived", async () => {
		const ann = await store.createPerson({ name: "Ann", madeBy: PLUGIN }, context);
		const team = await workspace(pi, { kind: "person", person: ann });
		await store.setArchived({ parent: pi, workspace: team, archived: true }, context);
		assert.equal(await things.madeByPersonOrAgent({}, context), true, "an archived workspace still counts");
	});
});

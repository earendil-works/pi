// A make through a held `Workspace` (`held-make.ts`, target §8): `makeThrough` makes as the holder through
// `makeThing` (the page's `makeIn`), refused `forbidden` where the holder has no Make. The agents' makes:
// `agent-make.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type P4Principal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { makeThrough } from "../held-make.ts";
import { NO_PARENT } from "../tables.ts";
import { Workspace } from "../workspace.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let team: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	team = await store.makeWorkspace(
		{ kind: ids.kind("p4.things.plain"), workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
});

afterEach(() => w.close(context));

/** Gives `party` an Editor row in Team: boards are made there at Editor. */
async function mayMakeBoards(party: Party): Promise<void> {
	await store.setRole({ workspace: team, party, role: "editor", source: BY, by: BY }, context);
}

/** Runs `fn` as `principal` holding Team's `Workspace`. */
function holding<T>(
	principal: P4Principal,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => fn(await ctx.get(Workspace, { workspace: team }, { readyTimeout: 500 }), ctx),
		context,
		{ principal },
	);
}

/** The boards linked in Team. */
const boards = () => w.rows("places").filter((row) => row.workspace === team && row.kind === Board.name);

describe("a make through a held `Workspace`", () => {
	it("makes as the holder where their `makes` offers the kind, and is refused `forbidden` where it offers nothing", async () => {
		const id = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const ada: P4Principal = { kind: "person", person: id, name: "Ada" };
		// A Viewer there: present, offered nothing to make.
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: id }, role: "viewer", source: BY, by: BY },
			context,
		);
		const refusal = await holding(ada, (ref, ctx) =>
			makeThrough(ref, Board, { name: "Plan", input: {} }, ctx).then(
				() => "made",
				(error: unknown) => (isChordError(error) ? error.code : "thrown"),
			),
		);
		assert.equal(refusal, "forbidden");
		assert.deepEqual(boards(), []);
		await mayMakeBoards({ kind: "person", person: id });
		const { thing } = await holding(ada, async (ref, ctx) => {
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			return makeThrough(ref, Board, { name: "Plan", input: {} }, ctx);
		});
		assert.deepEqual(
			boards().map((row) => row.thing),
			[thing],
		);
	});
});

// Making as a session's agents (`agent-make.ts`): in the session, at another place where they have a role, never at one
// they don't (a place that doesn't exist, one they can't see and one they are only on their way through are refused
// alike, with one text); a kind `makes` doesn't offer refused from the kind's own `make` (the rung agents need, people
// only, only its plugin; for an override kind the one there to edit), never from anyone's rows; the answer the kind's
// id; the maker Admin of what it made, its rows outside its session kept after its role there is taken back (the
// session stays Private). `inEffectAt`: the thing in effect at a place, opened there (also one the session can't open,
// through rule (c) at an off-path place), a hidden one skipped, none in a quiet place; the place refused as a make's
// before any read.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	type ThingId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { inEffectAt, MAKER_NOTE, makeAsAgents, makeWorkspaceAsAgents } from "../agent-make.ts";
import { ThingsStore } from "../contract.server.ts";
import { type Party, type Source, sessionOf } from "../contract.ts";
import type { IdOf } from "../kind.ts";
import type { Role } from "../rungs.ts";
import { NO_PARENT } from "../tables.ts";
import { Board, Defaults, Login, TestArea, Tools } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: ids.kind("p4.things.plain"), workspace: parent, name, input: {}, by: BY }, context);
const give = (workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId) =>
	store.setRole({ workspace, ...(thing === undefined ? {} : { thing }), party, role, source: BY, by: BY }, context);
const agentsOf = (session: WorkspaceId): Party => ({ kind: "agent", session: sessionOf(session) });
/** Whether session `session`'s agents have an Admin row on `at`. */
const adminOf = async (at: ThingId | WorkspaceId, session: WorkspaceId) =>
	(await store.roles.at.page({ at }, 10, context)).items.some(
		({ party, role }) => party.kind === "agent" && party.session === sessionOf(session) && role === "admin",
	);
const isPrivate = async (workspace: WorkspaceId) =>
	(await store.workspaces.one.page({ workspace }, 1, context)).items[0]!.private;

/** Runs `fn` as session `session`'s worker with `here`, its `Workspace`, held for the call. */
function asAgents<T>(
	session: WorkspaceId,
	fn: (here: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => fn(await ctx.get(Workspace, { workspace: session }), ctx), context, {
		principal: { kind: "worker", session: sessionOf(session) },
	});
}

/** What a call refused with, as text (or "made"). */
async function refused(call: Promise<unknown>): Promise<string> {
	try {
		await call;
		return "made";
	} catch (error) {
		return (error as Error).message;
	}
}

describe("makeAsAgents", () => {
	it("makes in the session and at another place with a role, the agents Admin of it, its id the kind's", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "editor");
		const [mine, there] = await asAgents(s1, async (here, ctx) => {
			const made: IdOf<typeof Board> = await makeAsAgents(here, undefined, Board, { name: "Mine", input: {} }, ctx);
			return [made, await makeAsAgents(here, project, Board, { name: "There", input: {} }, ctx)];
		});
		assert.ok(await adminOf(there, s1));
		assert.ok(mine !== there);
		assert.match(MAKER_NOTE, /Admin of what you make/);
	});

	it("refuses a place it has no role in alike: none there, one it can't see, one it is only on its way through", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		const other = await plain(pi, "Other");
		await give(s1, agentsOf(s1), "editor");
		const texts = await asAgents(s1, async (here, ctx) => [
			await refused(makeAsAgents(here, ids.workspace("nowhere"), Board, { name: "x", input: {} }, ctx)),
			await refused(makeAsAgents(here, other, Board, { name: "x", input: {} }, ctx)),
			await refused(makeAsAgents(here, project, Board, { name: "x", input: {} }, ctx)),
		]);
		const of = (place: string, text: string) => text.replace(place, "<w>");
		assert.deepEqual(
			[of("nowhere", texts[0]!), of(other, texts[1]!), of(project, texts[2]!)],
			Array(3).fill("<w> is no place you have a role in (p4__things__workspace__workspaces lists them)"),
		);
	});

	it("refuses a kind it may not make from the kind's own make: the rung agents need, people only, only its plugin", async () => {
		const s1 = await plain(pi, "S1");
		const viewed = await plain(pi, "Viewed");
		await give(s1, agentsOf(s1), "editor");
		await give(viewed, agentsOf(s1), "viewer");
		const texts = await asAgents(s1, async (here, ctx) => [
			await refused(makeAsAgents(here, undefined, Defaults, { name: "d", input: {} as never }, ctx)),
			await refused(makeAsAgents(here, undefined, Login, { name: "l", input: {} as never }, ctx)),
			await refused(makeAsAgents(here, undefined, Tools, { name: "t", input: {} as never }, ctx)),
			await refused(makeWorkspaceAsAgents(here, viewed, TestArea, { name: "a", input: {} as never }, ctx)),
		]);
		assert.deepEqual(texts, [
			`you may not make test__defaults in ${s1}: making it needs Admin there (agents); if one lives there already, change that one (find it with p4__things__workspace__things; api("test__defaults") lists its tools)`,
			`you may not make test__login in ${s1}: people only: ask a person`,
			`you may not make test__tools in ${s1}: only its plugin makes it`,
			`you may not make test__area in ${viewed}: making it needs Editor there (agents)`,
		]);
	});

	it("makes a workspace below a place with a role, as the agents", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "admin");
		const area = await asAgents(s1, (here, ctx) =>
			makeWorkspaceAsAgents(here, project, TestArea, { name: "Area", input: {} as never }, ctx),
		);
		const line = (await store.workspaces.one.page({ workspace: area }, 1, context)).items[0]!;
		assert.deepEqual([line.parent, line.name], [project, "Area"]);
	});

	it("keeps the maker's rows outside its session after its role there is taken back; the session stays Private", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "editor");
		assert.equal(await isPrivate(s1), true);
		const made = await asAgents(s1, (here, ctx) =>
			makeAsAgents(here, project, Board, { name: "Kept", input: {} }, ctx),
		);
		await store.unsetRole({ workspace: project, party: agentsOf(s1) }, context);
		assert.ok(await adminOf(made, s1));
		assert.equal(await isPrivate(s1), true);
	});
});

describe("inEffectAt", () => {
	it("opens the one in effect at a place, also one the session can't open; skips a hidden one; none in a quiet place", async () => {
		const p = await plain(pi, "P");
		const s1 = await plain(p, "S1");
		const off = await plain(pi, "Off");
		const quiet = await plain(pi, "Quiet");
		// Admin of S1: Hide there, so its hidden rows are listed to the agents too, and skipped.
		await give(s1, agentsOf(s1), "admin");
		await give(off, agentsOf(s1), "editor");
		await give(quiet, agentsOf(s1), "editor");
		const pis = await store.make({ kind: Defaults.name, workspace: pi, name: "Pi's", input: {}, by: BY }, context);
		const ps = await store.make({ kind: Defaults.name, workspace: p, name: "P's", input: {}, by: BY }, context);
		// S1 quiet, Pi's shown again there: P's, nearer, hidden.
		await store.setDefaults({ workspace: s1, showsThings: false }, context);
		await store.setSwitch({ workspace: s1, item: { kind: "thing", thing: pis }, shown: true }, context);
		await store.setDefaults({ workspace: quiet, showsThings: false }, context);
		const found = await asAgents(s1, async (here, ctx) => ({
			// P's is hidden in S1 (quiet), Pi's shown again: Pi's applies there.
			s1: (await inEffectAt(here, undefined, Defaults, ctx))?.name.value,
			// At an off-path place, opened there by rule (c), though the session doesn't have it.
			off: (await inEffectAt(here, off, Defaults, ctx))?.name.value,
			quiet: await inEffectAt(here, quiet, Defaults, ctx),
			refused: await refused(inEffectAt(here, ids.workspace("nowhere"), Defaults, ctx)),
		}));
		assert.deepEqual(found, {
			s1: "Pi's",
			off: "Pi's",
			quiet: undefined,
			refused: "nowhere is no place you have a role in (p4__things__workspace__workspaces lists them)",
		});
		assert.ok(pis !== ps);
	});
});

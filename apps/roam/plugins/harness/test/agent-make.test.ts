// Making as a session's agents (`agent-make.ts`): in the session, at another place where they have a role, never at one
// they don't (a place that doesn't exist, one they can't see and one they are only on their way through are refused
// alike, with one text); a kind `makes` doesn't offer refused from the kind's own `make` (the rung agents need, people
// only, only its plugin; for an override kind the one there to edit), never from anyone's rows; a workspace below a
// place whose kind no plugin registers now refused as holding none, whatever the agents' role there; the answer the
// kind's id; no maker's row for the agents (their role at the place taken back, nothing of theirs is left on what they
// made; the session stays Private); a Private workspace made only with Admin at its parent (an Editor's refused with
// its text, an Admin's made). `inEffectAt`: the thing in effect at a place, opened there (also one the session can't
// open, through rule (c) at an off-path place), a hidden one skipped, none in a quiet place; the place refused as a
// make's before any read.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	agentKind,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type IdOf,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type Source,
	sessionOf,
	type ThingId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import {
	Board,
	Defaults,
	Login,
	SPACES_PLUGIN,
	spacesFacetOf,
	TestArea,
	TestSession,
	Tools,
} from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { inEffectAt, MAKER_NOTE, makeAsAgents, makeWorkspaceAsAgents } from "../agent-make.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: TestThings;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await thingsStore(w.host, context);
	pi = store.pi;
});

afterEach(() => w.close(context));

const space = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
const give = (workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId) =>
	store.setRole({ workspace, ...(thing === undefined ? {} : { thing }), party, role, source: BY, by: BY }, context);
const agentsOf = (session: WorkspaceId): Party => ({ kind: "agent", session: sessionOf(session) });
/** The roles of session `session`'s agents' rows on `at`. */
const rowsOf = async (at: ThingId | WorkspaceId, session: WorkspaceId) =>
	(await store.rolesAt(at, context))
		.filter(({ party }) => party.kind === "agent" && party.session === sessionOf(session))
		.map(({ role }) => role);
const isPrivate = async (workspace: WorkspaceId) => (await store.workspace(workspace, context))!.private;

/** Runs `fn` as session `session`'s worker with `here`, its `Workspace`, held for the call. */
function asAgents<T>(
	session: WorkspaceId,
	fn: (here: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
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
	it("makes in the session and at another place with a role, no row of the agents' on it, its id the kind's", async () => {
		const project = await space(pi, "Project");
		const s1 = await space(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "editor");
		const [mine, there] = await asAgents(s1, async (here, ctx) => {
			const made: IdOf<typeof Board> = await makeAsAgents(here, undefined, Board, { name: "Mine", input: {} }, ctx);
			return [made, await makeAsAgents(here, project, Board, { name: "There", input: {} }, ctx)];
		});
		assert.deepEqual(await rowsOf(there, s1), [], "no maker row for the agents");
		assert.ok(mine !== there);
		assert.match(MAKER_NOTE, /no role of your own on what you make/);
	});

	it("refuses a place with no role alike: none there, one it can't see, one it only passes through", async () => {
		const project = await space(pi, "Project");
		const s1 = await space(project, "S1");
		const other = await space(pi, "Other");
		await give(s1, agentsOf(s1), "editor");
		const texts = await asAgents(s1, async (here, ctx) => [
			await refused(makeAsAgents(here, ids.workspace("nowhere"), Board, { name: "x", input: {} }, ctx)),
			await refused(makeAsAgents(here, other, Board, { name: "x", input: {} }, ctx)),
			await refused(makeAsAgents(here, project, Board, { name: "x", input: {} }, ctx)),
		]);
		const of = (place: string, text: string) => text.replace(place, "<w>");
		assert.deepEqual(
			[of("nowhere", texts[0]!), of(other, texts[1]!), of(project, texts[2]!)],
			Array(3).fill(
				"<w> is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)",
			),
		);
	});

	it("refuses a kind it may not make by the kind's make: the agents' rung, people only, its plugin only", async () => {
		const s1 = await space(pi, "S1");
		const viewed = await space(pi, "Viewed");
		await give(s1, agentsOf(s1), "editor");
		await give(viewed, agentsOf(s1), "viewer");
		const texts = await asAgents(s1, async (here, ctx) => [
			await refused(makeAsAgents(here, undefined, Defaults, { name: "d", input: {} as never }, ctx)),
			await refused(makeAsAgents(here, undefined, Login, { name: "l", input: {} as never }, ctx)),
			await refused(makeAsAgents(here, undefined, Tools, { name: "t", input: {} as never }, ctx)),
			await refused(makeWorkspaceAsAgents(here, viewed, TestArea, { name: "a", input: {} as never }, ctx)),
		]);
		assert.deepEqual(texts, [
			`you may not make test__defaults in ${s1}: making it needs Admin there (agents; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it); if one lives there ` +
				"already, change that one (find it with pi__things__workspace__things; " +
				'api("test__defaults") lists its tools)',
			`you may not make test__login in ${s1}: people only: ask a person`,
			`you may not make test__tools in ${s1}: only its plugin makes it`,
			`you may not make test__area in ${viewed}: making it needs Editor there (agents; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
		]);
	});

	it("refuses a workspace below a place whose kind no plugin registers now, whatever the agents' role there", async () => {
		const s1 = await space(pi, "S1");
		// A place of the session-shaped kind, its kind then removed: the agents Admin there.
		const gone = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: pi, name: "Gone", input: {}, by: BY },
			context,
		);
		await give(s1, agentsOf(s1), "editor");
		await give(gone, agentsOf(s1), "admin");
		await w.reload(SPACES_PLUGIN, context, spacesFacetOf({ session: false }));
		const text = await eventually(
			() =>
				asAgents(s1, (here, ctx) =>
					refused(makeWorkspaceAsAgents(here, gone, TestArea, { name: "a", input: {} }, ctx)),
				),
			// Until the session kind's removal reached the worker's view of the kinds (a session holds none either).
			(answer) => !answer.includes("is a session"),
		);
		assert.equal(
			text,
			`you may not make test__area in ${gone}: ${gone}'s kind test__session is not installed: it holds no workspaces`,
			"refused: its kind is not installed",
		);
	});

	it("makes a workspace below a place with a role, as the agents", async () => {
		const project = await space(pi, "Project");
		const s1 = await space(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "admin");
		const area = await asAgents(s1, (here, ctx) =>
			makeWorkspaceAsAgents(here, project, TestArea, { name: "Area", input: {} as never }, ctx),
		);
		const line = (await store.workspace(area, context))!;
		assert.deepEqual([line.parent, line.name], [project, "Area"]);
	});

	it("leaves the agents nothing on what they made once their role at its place goes; the session stays Private", async () => {
		const project = await space(pi, "Project");
		const s1 = await space(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "editor");
		assert.equal(await isPrivate(s1), true);
		const [made, area] = await asAgents(s1, async (here, ctx) => [
			await makeAsAgents(here, project, Board, { name: "Made", input: {} }, ctx),
			await makeWorkspaceAsAgents(here, project, TestArea, { name: "Area", input: {} }, ctx),
		]);
		await store.unsetRole({ workspace: project, party: agentsOf(s1) }, context);
		assert.deepEqual([await rowsOf(made, s1), await rowsOf(area, s1)], [[], []]);
		const reach = await asAgents(s1, (_here, ctx) =>
			refused(ctx.get(Board.contract, { workspace: project, thing: made })),
		);
		assert.notEqual(reach, "made", "the agents reach nothing they made once their role there went");
		assert.equal(await isPrivate(s1), true);
	});

	it("makes a Private workspace only with Admin at its parent: an Editor's refused, an Admin's made", async () => {
		const project = await space(pi, "Project");
		const s1 = await space(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		await give(project, agentsOf(s1), "editor");
		const asEditor = await asAgents(s1, (here, ctx) =>
			refused(makeWorkspaceAsAgents(here, project, TestArea, { name: "Hidden", input: { private: true } }, ctx)),
		);
		assert.equal(
			asEditor,
			`you may not make ${agentKind(TestArea.name)} in ${project}: making it Private needs Admin there (agents; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			"an Editor's Private make refused",
		);
		await give(project, agentsOf(s1), "admin");
		const area = await asAgents(s1, (here, ctx) =>
			makeWorkspaceAsAgents(here, project, TestArea, { name: "Hidden", input: { private: true } }, ctx),
		);
		assert.equal(await isPrivate(area), true);
	});
});

describe("inEffectAt", () => {
	it("opens the one in effect at a place, one the session can't too; skips a hidden one; none if quiet", async () => {
		const p = await space(pi, "P");
		const s1 = await space(p, "S1");
		const off = await space(pi, "Off");
		const quiet = await space(pi, "Quiet");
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
			refused:
				"nowhere is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)",
		});
		assert.ok(pis !== ps);
	});
});

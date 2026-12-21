// `getThing` (`get-thing.ts`): a thing for one call as a session's agents, with the exact `ctx.get`s it makes. A thing
// in the session is one get; one from above too, its rung by rule (c) (an Editor of the session gets Participant's
// Write on a board above); one in a sibling session, for agents Admin of the place above both, three (the session's
// denial, `ThingPlace`, the hold at its place). Every refusal is the same text, naming no place: gone, of another kind,
// no role where it is, hidden in the session with no role at its place, a None row on it for the agents (refused
// through the session and at its place). A failure that is no no-access denial (a contract version the server no
// longer serves, a cancelled call; `catchingUp`, a broken binding, a deadline and a cancellation at each of the three
// steps) is thrown as it came, with no further get; a principal that is no worker throws. `getThingWith` answers the
// thing with a tick granted, else refuses with what the agents may do with it and the fix (none for a tick for
// people only).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	ChordError,
	type Contract,
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	forbidden,
	type IdOf,
	thingsMessages as messages,
	type Party,
	type PiRoamPrincipal,
	type Role,
	type Source,
	sessionOf,
	type ThingId,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BOARD_PATH, Board, boardFacet, Login, TestArea } from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { getThing, getThingWith } from "../get-thing.ts";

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

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
const board = (workspace: WorkspaceId, name = "Plan") =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context) as Promise<IdOf<typeof Board>>;
const give = (workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId) =>
	store.setRole({ workspace, ...(thing === undefined ? {} : { thing }), party, role, source: BY, by: BY }, context);
const agentsOf = (session: WorkspaceId): Party => ({ kind: "agent", session: sessionOf(session) });

/**
 * Runs `fn` with a call scope of session `session`'s worker whose `get`s are recorded (by the contract's name and the
 * workspace asked, `-` for none), on the server's host (what a worker's link would carry there).
 */
function asAgents<T>(
	session: WorkspaceId,
	fn: (ctx: Ctx<PiRoamPrincipal>, gets: string[]) => Promise<T>,
	scope = context,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const gets: string[] = [];
			// A call scope as `getThing` reads it: its principal and its `get`, recorded.
			const spied = {
				principal: ctx.principal,
				get: (Type: Contract, params: { readonly workspace?: WorkspaceId }, ...rest: never[]) => {
					gets.push(`${Type.name}@${params.workspace ?? "-"}`);
					return ctx.get(Type, params as never, ...rest);
				},
			} as unknown as Ctx<PiRoamPrincipal>;
			return fn(spied, gets);
		},
		scope,
		{ principal: { kind: "worker", session: sessionOf(session) } },
	);
}

/** The refusal `getThing` throws for `thing` of `Kind`, as text (or "opened"). */
async function refusal(session: WorkspaceId, Kind: typeof Board | typeof Login, thing: ThingId): Promise<string> {
	return asAgents(session, async (ctx) => {
		try {
			await getThing(Kind, thing as never, ctx);
			return "opened";
		} catch (error) {
			return String((error as Error).message).replace(thing, "<id>");
		}
	});
}

describe("getThing", () => {
	it("opens a thing in the session with one get, from above (rule (c)) with one, a sibling's with three", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		const s2 = await plain(project, "S2");
		await give(s1, agentsOf(s1), "editor");
		await give(s2, agentsOf(s2), "editor");
		await give(project, agentsOf(s2), "admin");
		const here = await board(s1, "Here");
		const above = await board(project, "Above");
		await asAgents(s1, async (ctx, gets) => {
			const mine = await getThing(Board, here, ctx);
			// Editor of S1, Participant on what comes down: Write, never Draw.
			const fromAbove = await getThing(Board, above, ctx);
			assert.deepEqual(
				[mine.doDraw !== undefined, fromAbove.doWrite !== undefined, fromAbove.doDraw],
				[true, true, undefined],
			);
			assert.deepEqual(gets, [`${Board.name}@${s1}`, `${Board.name}@${s1}`]);
		});
		// S2's agents, Admin of the project: S1's board through S2 is denied, at its place opened.
		await asAgents(s2, async (ctx, gets) => {
			const sibling = await getThing(Board, here, ctx);
			assert.ok(sibling.doModerate !== undefined, "Admin at the project: Admin on S1's board at S1");
			assert.deepEqual(gets, [`${Board.name}@${s2}`, "pi.things.thing-place@-", `${Board.name}@${s1}`]);
		});
	});

	it("refuses alike: gone, another kind, no role, hidden in the session, a None row on it; no place", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		const other = await plain(pi, "Other");
		await give(s1, agentsOf(s1), "editor");
		const gone = await board(s1, "Gone");
		await store.remove({ workspace: s1, thing: gone }, context);
		const elsewhere = await board(other, "Elsewhere");
		const hidden = await board(project, "Hidden");
		await store.setSwitch({ workspace: s1, item: { kind: "thing", thing: hidden }, shown: false }, context);
		const closed = await board(project, "Closed");
		await give(project, agentsOf(s1), "none", closed);
		const kinded = await board(s1, "A board");
		const texts = [
			await refusal(s1, Board, gone),
			await refusal(s1, Login, kinded),
			await refusal(s1, Board, elsewhere),
			await refusal(s1, Board, hidden),
			await refusal(s1, Board, closed),
		];
		assert.equal(new Set(texts.map((text) => text.replace("test__login", "test__board"))).size, 1, texts.join("\n"));
		assert.match(texts[0]!, /<id> is no test__board you can reach: it is gone, of another kind, or you have no role/);
		for (const place of [project, other, s1]) assert.ok(!texts.some((text) => text.includes(place)));
	});

	it("throws a failure that is no no-access denial as it came, with no further get", async () => {
		const s1 = await plain(pi, "S1");
		await give(s1, agentsOf(s1), "editor");
		const thing = await board(s1);
		// The board's plugin at its next version: this worker's version-1 contract no longer matches.
		const next = Board.evolve((e) => e.renameTick("draw", "sketch"));
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet((host) =>
				thingServer(host, next, {
					implement: () => ({
						title: constant(""),
						notes: () => constant({ text: "" }),
						doRead: async () => "",
						doWrite: async () => null,
						doDraw: async () => null,
						doModerate: async () => null,
						doBash: async () => null,
						doLook: async () => null,
					}),
				}),
			),
		);
		await asAgents(s1, async (ctx, gets) => {
			await assert.rejects(getThing(Board, thing, ctx), /does not match the served v2/);
			assert.equal(gets.length, 1);
		});
		await w.reload(BOARD_PATH, context, boardFacet);
		// A cancelled call.
		const stop = new AbortController();
		stop.abort();
		await assert.rejects(
			asAgents(
				s1,
				async (ctx, gets) => {
					try {
						return await getThing(Board, thing, ctx);
					} finally {
						assert.equal(gets.length, 1);
					}
				},
				withAbortSignal(stop.signal, context),
			),
		);
	});

	it("throws `catchingUp`, broken, deadline and cancellation at each step as they came, no further get", async () => {
		const notGiven = forbidden("things: nothing given here", { message: messages.message("notGiven") });
		const catchingUp = forbidden("things: the kind's grants are being read again", {
			message: messages.message("catchingUp"),
		});
		const broken = new ChordError({
			code: "unavailable",
			reason: "storage_failed",
			message: "the binding is broken",
		});
		const deadline = new ChordError({ code: "not_ready", message: "the hold's deadline passed" });
		const cancelled = new ChordError({ code: "aborted", message: "the call was stopped" });
		for (const failure of [catchingUp, broken, deadline, cancelled])
			for (const step of [1, 2, 3]) {
				const gets: string[] = [];
				// A call scope as `getThing` reads it: a worker, whose gets answer as each step needs until `step` fails.
				const ctx = {
					principal: { kind: "worker", session: ids.session("s1") },
					get: async (Type: Contract) => {
						gets.push(Type.name);
						if (gets.length === step) throw failure;
						if (gets.length === 1) throw notGiven;
						return { workspace: { value: ids.workspace("w") } };
					},
				} as unknown as Ctx<PiRoamPrincipal>;
				await assert.rejects(getThing(Board, ids.thing("b") as never, ctx), (error) => error === failure);
				assert.equal(gets.length, step, `${failure.code} at step ${step}`);
			}
	});

	it("opens a thing with a tick granted (`getThingWith`), else refuses with what the agents may do", async () => {
		const project = await plain(pi, "Project");
		const s1 = await plain(project, "S1");
		await give(s1, agentsOf(s1), "editor");
		const above = await board(project, "Above");
		await asAgents(s1, async (ctx) => {
			// Participant on what comes down: Write, never Draw.
			const writing = await getThingWith(Board, above, "write", ctx);
			assert.equal(typeof writing.doWrite, "function");
			await assert.rejects(getThingWith(Board, above, "draw", ctx), {
				message: `you may read ${above} but not draw it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			});
			// A tick for people only: no role or elevation gives it agents, so no fix is named.
			await assert.rejects(getThingWith(Board, above, "look", ctx), {
				message: `you may read ${above} but not look it (people only)`,
			});
		});
	});

	it("is a session worker's only: another principal throws", async () => {
		const s1 = await plain(pi, "S1");
		const thing = await board(s1);
		await assert.rejects(
			w.host.root((ctx) => getThing(Board, thing, ctx), context),
			/a session worker's call scope only/,
		);
	});
});

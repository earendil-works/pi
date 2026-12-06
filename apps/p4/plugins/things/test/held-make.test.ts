// A make through a held `Workspace` (`held-make.ts`, target §6, §8): `makeThrough` makes as the holder through
// `makeThing` (the page's `makeIn`), refused `forbidden` where the holder has no Make; `makeAsAgent` (the agent's
// `session.make`, which the holding wires, ERNDL-1250) makes as the session's worker and answers only once the
// published held list has the new thing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { NativeWatchHandle, WatchEnd } from "@earendil-works/chord/watch";
import {
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type NativeWatchable,
	type P4Principal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import type { AgentMake, HeldThing } from "../contract.worker.ts";
import { makeAsAgent, makeThrough } from "../held-make.ts";
import { makeTick } from "../makes.ts";
import { NO_PARENT } from "../tables.ts";
import { Workspace } from "../workspace.ts";
import { Remote } from "./devices.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let team: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	team = await store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
});

afterEach(() => w.close(context));

/** Puts `party` into Team and gives it Make for boards there. */
async function mayMakeBoards(party: Party): Promise<void> {
	await store.putParty({ workspace: team, party, source: BY }, context);
	await store.setTicks(
		{ source: BY, ticks: [{ workspace: team, thing: team, party, tick: makeTick(Board), gives: true }] },
		context,
	);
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
const boards = () => w.rows("links").filter((row) => row.workspace === team && row.kind === Board.name);

describe("a make through a held `Workspace`", () => {
	it("makes as the holder where their `makes` offers the kind, and is refused `forbidden` where it offers nothing", async () => {
		const id = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const ada: P4Principal = { kind: "person", person: id, name: "Ada" };
		await store.putParty({ workspace: team, party: { kind: "person", person: id }, source: BY }, context);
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

	it("as an agent, answers only once the published held list has the new thing", async () => {
		await mayMakeBoards({ kind: "agent", session: ids.session("s1") });
		const list = new HeldList([]);
		await holding({ kind: "worker", session: ids.session("s1") }, async (ref, ctx) => {
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			let answered = false;
			const making = makeAsAgent(ref, list, Board, { name: "Plan", input: {} }, ctx).then((made) => {
				answered = true;
				return made;
			});
			const [row] = await eventually(boards, (rows) => rows.length === 1);
			assert.equal(answered, false);
			// The holding's published entry for the new board (only its id is read here).
			const held = { thing: row!.thing } as unknown as HeldThing;
			list.set([held]);
			assert.deepEqual(await making, { thing: row!.thing, held });
		});
	});

	it("types the new held thing of an implementing kind by its merged contract (type tests)", () => {
		const addressOf = async (make: AgentMake): Promise<unknown> => {
			const { held } = await make(Remote, { name: "Box", input: { address: { host: "box" } } }, context);
			// The interface's member and the kind's own, both on the held reference's type.
			const use: ((context: Context) => Promise<string>) | undefined = held.ref.doUse;
			// @ts-expect-error a member neither the interface nor the kind declares
			void held.ref.shell;
			return [use, held.ref.address, held.implements];
		};
		// @ts-expect-error: the input is typed by the kind
		const wrong = (make: AgentMake) => make(Remote, { name: "Box", input: { host: "box" } }, context);
		assert.deepEqual([typeof addressOf, typeof wrong], ["function", "function"]);
	});
});

/** A held list the test grows (a session worker's published list, as `makeAsAgent` follows it). */
class HeldList implements NativeWatchable<readonly HeldThing[]> {
	value: readonly HeldThing[];
	readonly #listeners = new Set<(value: readonly HeldThing[]) => void>();

	constructor(value: readonly HeldThing[]) {
		this.value = value;
	}

	/** A new list: each watch is told. */
	set(value: readonly HeldThing[]): void {
		this.value = value;
		for (const listener of this.#listeners) listener(value);
	}

	async watch(context: Context): Promise<NativeWatchHandle<readonly HeldThing[]>> {
		const closed = Promise.withResolvers<WatchEnd>();
		let listener: ((value: readonly HeldThing[]) => void) | undefined;
		const stop = async (): Promise<WatchEnd> => {
			if (listener !== undefined) this.#listeners.delete(listener);
			closed.resolve({ kind: "stopped" });
			return { kind: "stopped" };
		};
		context.abortSignal?.addEventListener("abort", () => void stop());
		return {
			value: this.value,
			start: (call) => {
				listener = (value) => void call({ kind: "value", value }, context);
				this.#listeners.add(listener);
			},
			stop,
			closed: closed.promise,
		};
	}
}

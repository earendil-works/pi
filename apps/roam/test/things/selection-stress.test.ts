// People's Selections of things on a real server under a storm of writes (target §14, "Selections"): persons, each a
// client over a WebSocket of its own as a page is, hold their lists under Pi whole while several writers at once give
// and take roles, move, archive and remove what is in them, as fast as the store takes it (`selection-writes.ts`). Now
// and then the writers stop: every client's list then equals one a World made afresh would show that person, and a
// person not present has none. At the end the lists are let go: the World holds nothing for them, the heap is back to
// where it was before they opened, and neither the server nor a client reported an error. A short run in the suite;
// the long one by hand, about 11 minutes:
//
//   PI_ROAM_STRESS_MS=600000 PI_ROAM_STRESS_VIEWERS=50 PI_ROAM_STRESS_TREE=large npm test -- test/things/selection-stress.test.ts

import assert from "node:assert/strict";
import { resolve } from "node:path";
import { it, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	BACKGROUND_CONTEXT as context,
	type Host,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	SelectionList,
	type SelectionRow,
} from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { PolicySnapshots, ThingMarks, ThingsStore } from "../../src/things/contract.server.ts";
import { policyNow } from "../../src/things/policy.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { Booth, ByPlace, Room, SHELF_THINGS, ThingsBelow } from "../plugins/shelf/contract.ts";
import { onlyBuiltIns } from "../support.ts";
import { BY, Writes } from "./random-writes.ts";
import { seeded } from "./seeded.ts";
import { afresh, run, type Sizes, setupsOf, Writer } from "./selection-writes.ts";
import { engineOf } from "./world.ts";

/** How long the writers write in all, and how long between two looks at the lists. */
const STORM_MS = Number(process.env.PI_ROAM_STRESS_MS ?? 3_000);
const ROUND_MS = Math.min(STORM_MS / 2, 15_000);
const VIEWERS = Number(process.env.PI_ROAM_STRESS_VIEWERS ?? 8);
const LARGE = process.env.PI_ROAM_STRESS_TREE === "large";
/** How many write at once: the store has one line, so a few keep it busy. */
const WRITERS = 4;

const SIZES: Sizes = {
	workspaces: LARGE ? 100 : 16,
	persons: VIEWERS + 6,
	groups: 6,
	things: LARGE ? 1200 : 60,
	thingKinds: SHELF_THINGS.length,
	leaves: [Booth.name],
	// The machine's owner and those whose lists are held.
	staying: VIEWERS + 1,
};

/** Nothing outside the store changes here. */
const NOTHING_OUTSIDE = { kinds: async () => {}, policy: async () => {} };

/** The lists each person holds: every thing by name, and everything by place. */
const LISTS = [ThingsBelow, ByPlace] as const;

/** One person's client and its held lists. */
type Viewer = {
	readonly person: PersonId;
	readonly client: Host<PiRoamPrincipal>;
	lists: Reference<typeof SelectionList>[];
};

const gc = (() => {
	setFlagsFromString("--expose-gc");
	return runInNewContext("gc") as () => void;
})();

/** The heap in MiB once settled: full collections, a turn of the event loop after each. */
async function heap(): Promise<number> {
	for (let i = 0; i < 12; i++) {
		gc();
		await new Promise((done) => setTimeout(done, 20));
	}
	return process.memoryUsage().heapUsed / 2 ** 20;
}

// The storm's own length and as long again for the setup and the looks between, beside the suite's two minutes.
const TIMEOUT = { timeout: 2 * STORM_MS + 120_000 };

it(
	"every person's lists equal ones opened then after each quiet moment, and leave nothing",
	TIMEOUT,
	async (t: TestContext) => {
		const reported: unknown[][] = [];
		t.mock.method(console, "error", (...args: unknown[]) => void reported.push(args));
		const server = await testServer({ plugins: [resolve("test/plugins/shelf")], leaveOut: onlyBuiltIns() }, context);
		try {
			const engine = await engineOf(server.host, context);
			const store = await server.host.get(ThingsStore, {}, context);
			const marks = await server.host.registry(ThingMarks, context);
			const policy = await server.host.registry(PolicySnapshots, context);
			const writes = new Writes(engine, store, {
				things: SHELF_THINGS.map(({ name }) => name),
				workspaces: [Room.name, Room.name, Booth.name],
			});
			await writes.start();
			const [pi] = writes.made.workspaces as [(typeof writes.made.workspaces)[number]];
			const writer = new Writer(seeded(1), writes, SIZES);
			for (let i = 0; i < setupsOf(SIZES); i++) await run(writes, writer.setup(i), NOTHING_OUTSIDE);
			const people = writes.made.persons.slice(1, VIEWERS + 1);
			assert.equal(people.length, VIEWERS);
			/** Gives those not present at Pi, whose lists end there, a role again. */
			const invite = async () => {
				for (const person of people)
					if (!present(engine, person)) {
						const party = { kind: "person", person } as const;
						await store.setRole({ workspace: pi, party, role: "viewer", source: BY, by: BY }, context);
					}
			};
			await invite();
			const viewers: Viewer[] = await Promise.all(
				people.map(async (person) => ({
					person,
					client: await server.client({ kind: "person", person, name: person }, context),
					lists: [],
				})),
			);
			const open = () => {
				for (const viewer of viewers)
					viewer.lists = LISTS.map(({ name }) =>
						viewer.client.hold(SelectionList, { screen: "stress", selection: name, workspace: pi }, context, {
							follow: ["list"],
						}),
					);
			};
			const letGo = async () => {
				for (const viewer of viewers) for (const list of viewer.lists.splice(0)) list.release();
				await settled(() =>
					engine.views.held().views === 0 ? undefined : `${engine.views.held().views} views held`,
				);
			};
			/** Waits until every list is as it should be, telling how long the last took. */
			const compared = async (): Promise<number> => {
				const started = performance.now();
				const anew = afresh(
					engine,
					() => marks.value,
					() => policyNow(policy),
				);
				try {
					for (const viewer of viewers) {
						const here = present(engine, viewer.person);
						for (const [i, { spec }] of LISTS.entries()) {
							const view = anew.views.open(`${viewer.person} ${i}`, {
								...spec,
								viewer: { kind: "person", person: viewer.person },
								under: pi,
							});
							const expected = view.rows.map((ref) => view.project(ref));
							await settled(() => differing(viewer.lists[i]!, here ? expected : undefined));
						}
					}
				} finally {
					anew.close();
				}
				return performance.now() - started;
			};
			// Opened and let go of once before the first reading: what a first hold loads stays loaded.
			open();
			await compared();
			await letGo();
			const before = await heap();

			open();
			await compared();
			// The commits the World followed: what the writes the store took made (a refused one makes none).
			let commits = 0;
			const apply = engine.apply.bind(engine);
			engine.apply = (commit) => {
				commits++;
				apply(commit);
			};
			let written = 0;
			let rounds = 0;
			let slowest = 0;
			for (let left = STORM_MS; left > 0; left -= ROUND_MS) {
				await invite();
				const until = performance.now() + ROUND_MS;
				await Promise.all(
					Array.from({ length: WRITERS }, async () => {
						while (performance.now() < until) {
							await run(writes, writer.next(false), NOTHING_OUTSIDE);
							written++;
						}
					}),
				);
				slowest = Math.max(slowest, await compared());
				rounds++;
				if (LARGE) {
					const rows = [...engine.c.things.rows()].length;
					t.diagnostic(
						`round ${rounds}: ${written} writes, ${commits} commits, ${rows} things live, heap ${(await heap()).toFixed(1)} MiB`,
					);
				}
			}
			await letGo();
			const { roles } = engine.held();
			assert.deepEqual(engine.views.held(), { views: 0, viewers: 0, parties: 0, marks: 0, paths: 0, expiring: 0 });
			const after = await heap();
			t.diagnostic(
				`${VIEWERS} people, ${2 * VIEWERS} lists: ${written} writes, ${commits} commits, ${rounds} quiet moments, every list right within ` +
					`${slowest.toFixed(0)} ms; heap ${before.toFixed(1)} MiB before the lists opened, ${after.toFixed(1)} after`,
			);
			assert.equal(roles, 0, "no role kept for a viewer gone");
			// What is left is compiled code and the store's jobs still running, a few MiB; the lists held 25 and more of the
			// large tree.
			assert.ok(after - before < 16, `${(after - before).toFixed(1)} MiB kept once the lists were let go`);
			assert.deepEqual(server.errors, []);
			assert.deepEqual(reported, []);
		} finally {
			await server.close(context);
		}
	},
);

/** Whether `person` is present at Pi now: who may hold a list there. */
function present(engine: Engine, person: PersonId): boolean {
	return engine.rules.presentAt(engine.pi, engine.rules.who({ kind: "person", person }));
}

/** How long a list may take to be right once the writes stopped: far past what a loaded machine needs. */
const LONG_MS = 60_000;

/** Waits until `wrong` finds nothing, asking again after each turn; past `LONG_MS` it fails with what it found last. */
async function settled(wrong: () => string | undefined): Promise<void> {
	const until = performance.now() + LONG_MS;
	for (let found = wrong(); found !== undefined; found = wrong()) {
		if (performance.now() > until) assert.fail(found);
		await new Promise((done) => setTimeout(done, 5));
	}
}

/**
 * How client list `list` differs from `expected` (`undefined`: its person isn't present, so it is refused), or nothing;
 * asks for the pages it lacks.
 */
function differing(
	list: Reference<typeof SelectionList>,
	expected: readonly SelectionRow[] | undefined,
): string | undefined {
	const state = list.state.value;
	if (expected === undefined)
		return state.kind === "failed" && state.cause.kind === "denied"
			? undefined
			: `held by one not present: ${state.kind}`;
	const now = state.kind === "live" ? list.list.value : undefined;
	if (now === undefined) return `not held by one present: ${state.kind}`;
	if (now.moreAfter) {
		list.more(context).catch(() => {});
		return `${now.rows.length} rows of ${expected.length}, more to come`;
	}
	if (isDeepStrictEqual(now.rows, expected)) return undefined;
	const extra = now.rows.filter(({ row }) => !expected.some((each) => each.row === row));
	const missing = expected.filter(({ row }) => !now.rows.some((each) => each.row === row));
	return `${extra.length} rows lost and still shown (${JSON.stringify(extra.slice(0, 3))}), ${missing.length} missing (${JSON.stringify(missing.slice(0, 3))}), of ${expected.length}`;
}

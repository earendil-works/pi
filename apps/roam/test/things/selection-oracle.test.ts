// People's open Selections of things against two oracles after EVERY commit (target §14, "Selections"): random
// sequences of writes through `ThingsStore`, one per seed, each naming what is live then (`selection-writes.ts`, so
// nearly every one changes something): roles at places and on things, None, groups, Private, makes, moves, removals,
// archives and restores (of places nested in each other), hides, the owner flag, plugin roles, elevations, roles a
// thing gives at its place, roles its session's agents have on a thing, a group or a person removed, a kind's plugin
// reloaded with another rung, removed and back, device policy holding a kind back and letting go of it; a place's only
// thing moved and removed as often as any; and what orders rows: activity, marks, renames, some to a name of which
// folding leaves nothing. Selections of every depth and order are held by persons (some with no role anywhere, some
// made owners on the way), a group's member alone, a session's agents and the server. Inside each commit, right after
// the World followed it, every open list (its rows as its screen was told them) must equal one opened then on a World
// made afresh over the same caches (nothing memoized), and hold exactly the rows, at the places named exactly as, the
// reference model says (`reference.ts`, over the caches' rows as they are, none of the World's rules); after each write
// the model reads the store's file. No list walks what is under a place the write made or put back. A mismatch fails
// with its seed and the shortest sequence found that still fails: such a sequence goes into a case of its own. Once
// every list is let go, the World holds nothing for them.
//
// `PI_ROAM_WORLD_SEEDS`, `PI_ROAM_WORLD_STEPS`: more seeds, longer sequences (a full run takes 60 of 300, two minutes);
// `PI_ROAM_WORLD_FIRST`: the first of the seeds.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	BACKGROUND_CONTEXT as context,
	type SelectionRow,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { PolicySnapshots, ThingMarks } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { type PolicyNow, policyNow } from "../../src/things/policy.ts";
import type { Viewer, ViewSpec } from "../../src/things/selection-spec.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { isThing, type Ref, type View } from "../../src/things/world-view.ts";
import { Page, Policed, Starred } from "../plugins/shelf/contract.ts";
import { Board, TestArea, TestSession } from "./kinds.ts";
import { Sequence, shrunk } from "./random-writes.ts";
import { ALONE, aloneIn, type Everything, foldedOf, readEverything, selectionFrom } from "./reference.ts";
import { seeded } from "./seeded.ts";
import {
	afresh,
	everythingIn,
	kindsNow,
	run,
	type ShelfAs,
	type Sizes,
	setupsOf,
	type Write,
	Writer,
} from "./selection-writes.ts";
import { SHELF, SHELF_KINDS, SHELF_PLUGIN, shelfFacet } from "./shelf.ts";

/** The thing kinds the sequences make: the shelf's, each at its rung, and a board. */
const THING_KINDS = [...SHELF_KINDS, Board.name];

/** Every kind a held Selection may select. */
const KINDS = [...THING_KINDS, TestArea.name, TestSession.name];

/** The leaf workspace kinds. */
const LEAVES = [TestSession.name];

/** A tree small enough to compare whole after every commit, large enough that rows are looked for one by one. */
const SIZES: Sizes = {
	workspaces: 14,
	persons: 5,
	groups: 2,
	things: 40,
	thingKinds: THING_KINDS.length,
	leaves: LEAVES,
	// The machine's owner is never removed.
	staying: 1,
};

/**
 * A Selection held open: its rows as its screen was told them, each projected as it was told, and the places it walked
 * what is under (`View.candidatesAt`) since the last write began.
 */
type Held = { readonly id: string; readonly view: View; rows: SelectionRow[]; readonly walked: WorkspaceId[] };

/** The Selections `viewer` holds: every depth, each order a row's place, presence or facts decide. */
function specsOf(viewer: Viewer, places: readonly WorkspaceId[]): ViewSpec[] {
	const [pi, first, second] = places as [WorkspaceId, WorkspaceId, WorkspaceId];
	const things: ViewSpec["rows"] = { kind: "kinds", kinds: THING_KINDS };
	const starredFirst: ViewSpec["sort"] = [
		{ by: "mark", mark: Starred.name, dir: "desc" },
		{ by: "touchedAt", dir: "desc" },
	];
	const specs: Omit<ViewSpec, "viewer">[] = [
		{ rows: { kind: "all" }, under: pi, depth: "everything", group: "where", sort: [{ by: "name", dir: "asc" }] },
		{ rows: things, under: pi, depth: "below", sort: starredFirst },
		{
			rows: { kind: "kinds", kinds: KINDS },
			under: first,
			depth: "everything",
			sort: [{ by: "where", dir: "asc" }],
		},
		{
			rows: { kind: "kinds", kinds: [Page.name, Policed.name] },
			under: second,
			depth: "here",
			sort: [{ by: "touchedAt", dir: "desc" }],
		},
	];
	if (viewer.kind === "person")
		specs.push({
			rows: things,
			under: pi,
			depth: "everything",
			where: { op: "mine", mark: Starred.name, value: true },
			sort: [],
		});
	return specs.map((spec) => ({ ...spec, viewer }));
}

/** Opens each viewer's Selections and keeps the rows their screens are told. */
function heldOf({ engine, made }: Sequence): Held[] {
	const viewers: Viewer[] = [
		...made.persons.slice(0, 5).map((person): Viewer => ({ kind: "person", person })),
		...made.groups.slice(0, 1).map((group): Viewer => ({ kind: "group", group })),
		...made.workspaces.slice(1, 4).map((session): Viewer => ({ kind: "agent", session: sessionOf(session) })),
		{ kind: "server" },
	];
	return viewers.flatMap((viewer) =>
		specsOf(viewer, made.workspaces).map((spec, i) => {
			const id = `${viewer.kind === "server" ? "server" : partyKey(viewer)} ${i}`;
			const view = engine.views.open(id, spec);
			const projected = (refs: readonly Ref[]) => refs.map((ref) => view.project(ref));
			const held: Held = { id, view, rows: projected(view.rows), walked: [] };
			const candidatesAt = view.candidatesAt.bind(view);
			view.candidatesAt = (line) => {
				held.walked.push(line.workspace);
				return candidatesAt(line);
			};
			view.observers.add((op) => {
				if (op[0] === "r") held.rows = projected(op[1]);
				else held.rows.splice(op[2], op[3], ...projected(op[4]));
			});
			return held;
		}),
	);
}

/** The first difference found, named. */
type Mismatch = { readonly what: string; readonly list: unknown; readonly oracle: unknown };

/** `list` against `oracle`, named `what`; none when they are equal. */
const differ = (what: string, list: unknown, oracle: unknown): Mismatch | undefined =>
	isDeepStrictEqual(list, oracle) ? undefined : { what, list, oracle };

/**
 * What a view shows against the reference: its rows by id, each with its name and place, and the place key that names the
 * place to its viewer, in the group or the text a view ordering by places carries.
 */
function againstReference({ id, view, rows }: Held, engine: Engine, all: Everything, policy: PolicyNow) {
	const { rows: selected, viewer, where, under, depth, group, sort } = view.spec;
	if (where !== undefined) return undefined;
	const { ticks, free } = kindsNow(engine, THING_KINDS, policy);
	const kinds = [...free, TestArea.name, TestSession.name].filter(
		(kind) => selected.kind !== "kinds" || selected.kinds.includes(kind),
	);
	const expected = selectionFrom(
		viewer.kind === "group" ? aloneIn(all, viewer.group) : all,
		ticks,
		{ kinds, under, depth, leaves: LEAVES },
		viewer.kind === "server" ? "server" : viewer.kind === "group" ? ALONE : viewer,
	);
	const byPlace = sort[0]?.by === "where";
	return differ(
		`${id}: the reference's rows`,
		rows
			.map(({ row, name, parent, g, t }) => ({
				row: String(row),
				name,
				parent: String(parent),
				g,
				at: byPlace ? t : "",
			}))
			.sort((a, b) => (a.row < b.row ? -1 : 1)),
		expected.map(({ row, name, parent, where: at }) => ({
			row,
			name,
			parent,
			g: group === "where" ? at : "",
			at: byPlace ? [at, foldedOf(name)].filter((part) => part !== "").join("\u0001") : "",
		})),
	);
}

/** The first of `held` that differs from one opened now on `anew`, a World made afresh, or from the reference. */
function mismatchOf(
	held: readonly Held[],
	engine: Engine,
	anew: Engine,
	all: Everything,
	policy: PolicyNow,
): Mismatch | undefined {
	for (const each of held) {
		const other = anew.views.open(each.id, each.view.spec);
		const found =
			differ(
				`${each.id}: a list opened now`,
				each.rows,
				other.rows.map((ref) => other.project(ref)),
			) ?? againstReference(each, engine, all, policy);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** How far a run got: the first mismatch, after which write, inside a commit of it or once it answered. */
type Outcome = { readonly step: number; readonly when: string; readonly mismatch: Mismatch };

/** What a run counted: the commits compared, and the most rows of things people who are no owners held at once. */
type Counts = { commits: number; things: number };

/**
 * Runs a sequence on a World of its own, the first `from` writes its setup, comparing inside every commit after it:
 * `next` answers write `step` from what is live by then (`undefined`: a setup's write left out, else the end).
 */
async function play(
	next: (sequence: Sequence, step: number) => Write | undefined,
	from: number,
	counts: Counts = { commits: 0, things: 0 },
): Promise<Outcome | undefined> {
	const admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	const sequence = await Sequence.open(THING_KINDS, [SHELF], { admin: { folder: admin } });
	const { w, engine, store } = sequence;
	try {
		const marks = await w.host.registry(ThingMarks, context);
		const snapshots = await w.host.registry(PolicySnapshots, context);
		/** Whether device policy holds the policed kind back now (`undefined`: the kind isn't registered). */
		const holding = () => {
			const facts = engine.listReads().kinds().facts(Policed.name);
			return facts === undefined ? undefined : policyNow(snapshots).compiled.of(facts)?.make.rule === "none";
		};
		const outside = {
			kinds: async (how: ShelfAs) => {
				const as = { raised: { page: "editor" }, removed: { kinds: false }, "as before": {} } as const;
				await w.reload(SHELF_PLUGIN, context, shelfFacet(as[how]));
			},
			policy: async (holds: boolean) => {
				const kinds = holds ? { [Policed.name]: { make: "none" } } : {};
				await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
				// No kind to hold back: the file is read by the time one is back, and is compared as it is then.
				await until(
					store.policyReport,
					() => holding() === undefined || holding() === holds,
					within(`the policy ${holds ? "holding" : "letting go"}`, context),
				);
			},
		};
		for (let step = 0; step < from; step++) {
			const write = next(sequence, step);
			if (write !== undefined) await run(sequence, write, outside);
		}
		// A shorter sequence keeps the places its Selections are under.
		while (sequence.made.workspaces.length < 3) await sequence.run({ op: "workspace", parent: 0, kind: 0, by: null });
		const held = heldOf(sequence);
		let step = from;
		let outcome: Outcome | undefined;
		const check = (when: string, all: Everything) => {
			if (outcome !== undefined) return;
			const policy = () => policyNow(snapshots);
			const anew = afresh(engine, () => marks.value, policy);
			try {
				const mismatch = mismatchOf(held, engine, anew, all, policy());
				if (mismatch !== undefined) outcome = { step, when, mismatch };
			} finally {
				anew.close();
			}
		};
		// Inside each commit, once the World followed it: what every list was told by then.
		const apply = engine.apply.bind(engine);
		engine.apply = (commit) => {
			apply(commit);
			counts.commits++;
			check("inside a commit", everythingIn(engine.c));
		};
		check("opened", readEverything(w.path));
		for (;;) {
			const write = outcome === undefined ? next(sequence, step) : undefined;
			if (write === undefined) break;
			step++;
			const live = new Set([...engine.c.workspaces.rows()].map(({ workspace }) => workspace));
			for (const { walked } of held) walked.length = 0;
			await run(sequence, write, outside);
			check("the write answered", readEverything(w.path));
			// A place made or put back comes with its rows named: no list walks what is under it, nested or not.
			for (const { id, walked } of held) {
				const again = walked.filter((workspace) => !live.has(workspace));
				const mismatch = differ(`${id}: the places made or put back it walked`, again, []);
				if (mismatch !== undefined) outcome ??= { step, when: "the write answered", mismatch };
			}
			const people = held.filter(({ view }) => view.spec.viewer.kind === "person" && !view.state.owner);
			const things = people.reduce((sum, { view }) => sum + view.rows.filter(isThing).length, 0);
			counts.things = Math.max(counts.things, things);
		}
		for (const { view } of held) engine.views.close(view);
		if (outcome === undefined) {
			assert.deepEqual(engine.views.held(), { views: 0, viewers: 0, parties: 0, marks: 0, paths: 0, expiring: 0 });
			assert.equal(engine.held().roles, 0, "no role kept for a viewer gone");
			assert.deepEqual(w.errors, []);
		}
		return outcome;
	} finally {
		await w.close(context);
		await rm(admin, { recursive: true, force: true });
	}
}

/** Runs the writes `writes`, the first `from` their setup. */
const replayed = (writes: readonly Write[], from: number) => play((_sequence, step) => writes[step], from);

/** An outcome in a failure's words. */
const words = ({ step, when, mismatch: { what, list, oracle } }: Outcome) =>
	`after write ${step} (${when}): ${what}\nlist:   ${JSON.stringify(list)}\noracle: ${JSON.stringify(oracle)}`;

const FIRST = Number(process.env.PI_ROAM_WORLD_FIRST ?? 1);
const SEEDS = Array.from({ length: Number(process.env.PI_ROAM_WORLD_SEEDS ?? 6) }, (_, i) => FIRST + i);
const STEPS = Number(process.env.PI_ROAM_WORLD_STEPS ?? 200);

describe("people's Selections of things after every commit of random writes", () => {
	for (const seed of SEEDS) {
		it(`equal ones opened then and the reference's, and leave nothing once let go, seed ${seed}`, async (t: TestContext) => {
			const from = setupsOf(SIZES);
			const random = seeded(seed);
			// What was written, to replay: each write made from what the ones before it left live.
			const written: Write[] = [];
			let writer: Writer | undefined;
			const next = (sequence: Sequence, step: number) => {
				writer ??= new Writer(random, sequence, SIZES);
				if (step >= from + STEPS) return undefined;
				const write = step < from ? writer.setup(step) : writer.next(true);
				written.push(write);
				return write;
			};
			const counts: Counts = { commits: 0, things: 0 };
			const outcome = await play(next, from, counts);
			t.diagnostic(`seed ${seed}: ${counts.commits} commits compared, at most ${counts.things} rows of things`);
			if (outcome === undefined) {
				assert.ok(counts.things > 0, "people held no thing: the run proved nothing");
				return;
			}
			const { ops: minimal, outcome: last } = await shrunk(written, from, outcome.step, replayed);
			assert.fail(
				`seed ${seed}, ${words(outcome)}\nshortest failing sequence (${minimal.length} writes): ` +
					`${JSON.stringify(minimal)}\nits mismatch: ${last === undefined ? "none" : words(last)}`,
			);
		});
	}
});

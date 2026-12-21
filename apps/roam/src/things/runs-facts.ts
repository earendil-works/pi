// What a thing of a restrictable kind runs, as its row records it (target §4, "Policy"): its fact (`runsState`,
// `runs`) and the durable mark of a change under way (`runsMark`). The owner of a kind's things marks a thing before it
// writes what the thing runs and settles the mark with its committed value after; from the mark's commit to the
// settle's the thing is closed for everyone, server code included. A mark replaces any leftover one at once (a
// crash's, an abort's), so the row never reopens between two writes; a settle of a mark that is no longer the row's
// is dropped.

import { invalid, type KindName, type TableItem, type ThingId, type Tx, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { Caches, ThingLine } from "./caches.ts";
import type { RegisteredKind } from "./contract.server.ts";
import type { Current } from "./hooks.ts";
import type { JudgedRow } from "./policy.ts";
import type { ThingRuns } from "./policy-compile.ts";
import { CHANGING, NOT_ARCHIVED, SET, type Tables } from "./tables.ts";

/** The writes and the read of the row facts (`Things.markRuns`, `settleRuns`, `judgedRow`). */
export class RunsFacts {
	readonly #t: Tables;
	readonly #c: Caches;
	readonly #kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>;

	constructor(t: Tables, c: Caches, kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>) {
		this.#t = t;
		this.#c = c;
		this.#kinds = kinds;
	}

	/**
	 * Marks thing `thing` changing with a new token, replacing any unresolved mark (the row stays closed); refused
	 * (`invalid`) when it has no live row of a kind whose things run something.
	 */
	async mark(tx: Tx, thing: ThingId): Promise<{ token: string }> {
		const row = await tx.get(this.#t.things, { thing });
		if (row === undefined || row.archivedAt !== NOT_ARCHIVED)
			throw invalid("args", `things: ${thing} has no live row to mark`);
		if (this.#kinds().get(row.kind)?.value.policy.restrict !== "runs")
			throw invalid("args", `things: ${row.kind}'s things run nothing a policy judges`);
		const token = uuidv7();
		tx.update(this.#t.things, { thing }, { runsState: CHANGING, runsMark: token });
		return { token };
	}

	/**
	 * Settles thing `thing`'s mark `token` with its store's committed value `current`: `SET` with it; an `unknown` one
	 * leaves the row changing. Dropped when the row isn't changing under mark `token` (a newer mark; a row gone, or gone
	 * and made again; a row with no mark, whose token is `""` too).
	 */
	async settle(tx: Tx, thing: ThingId, token: string, current: Current): Promise<null> {
		const row = await tx.get(this.#t.things, { thing });
		if (row === undefined || row.runsState !== CHANGING || row.runsMark !== token || current.kind === "unknown")
			return null;
		tx.update(this.#t.things, { thing }, { runsState: SET, runs: current.runs, runsMark: "" });
		return null;
	}

	/** Thing `thing`'s live row as the judgements read it now (`null`: no live row). One keyed read of the cache. */
	judgedRow(thing: ThingId): JudgedRow | null {
		const line = this.#c.things.get({ thing });
		return line === undefined ? null : judgedOf(line);
	}
}

/** Row `line` as the judgements read it (`JudgedRow`): one object per cached line, kept while the line is. */
export function judgedOf(line: ThingLine): JudgedRow {
	let judged = JUDGED.get(line);
	if (judged === undefined) {
		judged = {
			thing: line.thing,
			// The column holds only what `RunsFacts` writes: one of the three states.
			runsState: line.runsState as JudgedRow["runsState"],
			// What it runs is the committed value only while its fact is set.
			runs: line.runsState === SET ? (line.runs as ThingRuns) : undefined,
			keptBy: line.keptBy,
			keptFile: line.keptFile,
		};
		JUDGED.set(line, judged);
	}
	return judged;
}

/** Each cached line's judged row (collected with the line: a commit that changes the row caches a new one). */
const JUDGED = new WeakMap<ThingLine, JudgedRow>();

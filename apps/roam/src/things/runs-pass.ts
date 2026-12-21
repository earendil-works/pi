// The activation pass of what things run (target §4, "Policy"): for each registered kind whose things run something,
// the live rows not settled yet (an older thing, never judged; a change a crash or an abort cut) are each handed to
// the kind's own `recover` hook, which marks and settles it under its owner's line from its committed value (the
// things layer imports no plugin). It runs over every such kind as the store goes live, at each change of the kinds and
// at a restore's end, and over the kinds a workspace's restore brought pending rows of, as one routine of the store
// (asks while one runs fold into one more pass after it, over every kind any of them named). Rows are paged by the
// index `pending_runs`, so settled ones are never read; a row that fails is reported and the pass goes on (it stays
// closed, retried by the next pass and the owner's next write).

import {
	and,
	type Ctx,
	eq,
	gt,
	type KindName,
	type PiRoamPrincipal,
	query,
	reportError,
	type TableItem,
	type ThingId,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import type { KindHook, RegisteredKind } from "./contract.server.ts";
import { thingsPlugin } from "./plugin.ts";
import { CHANGING, NOT_ARCHIVED, type Tables, Things, UNJUDGED } from "./tables.ts";

/** The rows a pass read: what the cost tests count (settled rows are never read). */
export const RUNS_PASS_ROWS = thingsPlugin.id("runs-pass-rows");

/** How many rows one read of the pass takes: a page size, not a bound (the pass reads every page). */
const PASS_PAGE = 100;

/** Which kinds a pass runs over: every registered kind whose things run something, or only these. */
export type PassOver = { readonly kind: "all" } | { readonly kind: "kinds"; readonly kinds: ReadonlySet<KindName> };

/** A pass over every kind. */
export const EVERY_KIND: PassOver = { kind: "all" };

/** No kind asked for (yet). */
export const NOTHING_ASKED: PassOver = { kind: "kinds", kinds: new Set() };

/** What the pass reads: the store's tables and a transaction on them, the registries now. */
export type RunsPassSources = {
	readonly t: Tables;
	readonly read: <R>(fn: (tx: Tx) => Promise<R>, ctx: Ctx<PiRoamPrincipal>) => Promise<R>;
	readonly kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>;
	readonly hooks: () => ReadonlyMap<KindName, TableItem<KindHook>>;
};

/**
 * The pass of one store attempt (see the file's head): `run` is the store's routine (`self.on` over its asks: calls
 * never overlap, asks during one fold into the next, and its `ctx` gets the hooks their own references).
 */
export class RunsPass {
	readonly #s: RunsPassSources;

	constructor(sources: RunsPassSources) {
		this.#s = sources;
	}

	/** One pass under the routine's `ctx` over the registered kinds `over` names whose things run something. */
	async run(over: PassOver, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		for (const { value } of this.#s.kinds().values()) {
			if (ctx.abortSignal?.aborted === true) return;
			if (value.policy.restrict !== "runs" || (over.kind === "kinds" && !over.kinds.has(value.name))) continue;
			for (const state of [UNJUDGED, CHANGING]) await this.#kind(value.name, state, ctx);
		}
	}

	/** `a` and `b` asked together: one pass over every kind either names. */
	static folded(a: PassOver, b: PassOver): PassOver {
		if (a.kind === "all" || b.kind === "all") return EVERY_KIND;
		return { kind: "kinds", kinds: new Set([...a.kinds, ...b.kinds]) };
	}

	/** Hands each live row of kind `kind` in state `state` to the kind's `recover`, page by page. */
	async #kind(kind: KindName, state: number, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		const { t } = this.#s;
		let after = "" as ThingId;
		for (;;) {
			const next = query(Things)
				.where((r) =>
					and(eq(r.runsState, state), eq(r.kind, kind), eq(r.archivedAt, NOT_ARCHIVED), gt(r.thing, after)),
				)
				.orderBy((r) => r.thing);
			const { items } = await this.#s.read((tx) => tx.page(t.things, next, PASS_PAGE), ctx);
			ctx.telemetry.metrics?.counter(RUNS_PASS_ROWS).add(items.length);
			for (const { thing } of items) {
				// Read now: a reload of the kind's plugin between rows hands the rest to its new hook.
				const recover = this.#s.hooks().get(kind)?.value.policy?.restrict?.runs?.recover;
				if (recover === undefined || ctx.abortSignal?.aborted === true) return;
				try {
					await recover(thing, ctx);
				} catch (error) {
					reportError(`things: ${kind} couldn't settle what ${thing} runs`, error, ctx);
				}
			}
			if (items.length < PASS_PAGE) return;
			after = items.at(-1)!.thing;
		}
	}
}

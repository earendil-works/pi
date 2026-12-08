// Which holding the harness gives the parts (target §6, "The pair's transitions"): the holding publishes its
// `Workspace` and agent thing references (the pair) only once both are live, and no part, kind tool or effect is ever
// given a pair that isn't: within the loading bound below a kept give stays installed, but its part is not called
// again and no effect starts until the pair is live (`AgentParts` defers them). The harness applies the newest
// published holding whose pair is live; while none is (a sessions plugin's reload: its successor publishes nothing
// yet, or no plugin gives one for a moment), it keeps the holding it applied last for as long as that one's pair
// stays usable, and withdraws everything once it isn't. A pair stays usable while it is live, and while it is only
// `loading` (a things plugin's reload on the server, a link coming back) for at most `LOADING_MS`, so a run already
// going keeps its model and tools across a moment's blip; it is gone at once when a reference of it is denied, failed
// or ended (the old holding released it, after a hand-over's `HAND_OVER_MS` or at once when the plugin went for
// good). So a hand-over is told from a removal by what the old holding does with its references, never by a registry
// value seen in between. `AppliedHolding` follows the states of the pairs it decides from (a released reference ends
// its watch rather than sending a value: the watch's end counts as a change too) and tells the harness of each
// change, and of a loading bound passing.

import type { Context, NativeWatchable } from "@earendil-works/p4/v1";
import type { Holding } from "@earendil-works/p4/v1/worker";
import { follow } from "./follow.ts";

/** One reference of a pair. */
type Watched = { readonly state: NativeWatchable<{ readonly kind: string }> };

/**
 * How long a pair only `loading` keeps its give: as long as the sessions plugin's hand-over (`HAND_OVER_MS`), a
 * liveness bound, not a limit on data.
 */
export const LOADING_MS = 5000;

/** Where a pair stands: both references live; none worse than `loading`; or one denied, failed or ended. */
export type PairState = "live" | "loading" | "gone";

/** Where `holding`'s pair stands. */
export function pairState({ here, agent }: Pick<Holding, "here" | "agent">): PairState {
	const a = here.state.value.kind;
	const b = agent.state.value.kind;
	if (a === "live" && b === "live") return "live";
	return (a === "live" || a === "loading") && (b === "live" || b === "loading") ? "loading" : "gone";
}

/** The holding the harness gives the parts, and the pairs' states it follows to decide. */
export class AppliedHolding {
	readonly #changed: () => void;
	readonly #context: Context;
	readonly #loadingMs: number;
	#applied: Holding | undefined;
	/** The applied pair's loading (`undefined`: it is live): the timer of its bound, and whether that passed. */
	#loading: { readonly timer: ReturnType<typeof setTimeout>; expired: boolean } | undefined;
	/** The followed references, each with the end of its state's watch. */
	#followed = new Map<Watched, () => void>();

	/**
	 * Tells `changed` of every state change of a pair it follows, and of a loading pair's bound (`loadingMs`) passing;
	 * its watches end with `context`.
	 */
	constructor(changed: () => void, context: Context, loadingMs: number) {
		this.#changed = changed;
		this.#context = context;
		this.#loadingMs = loadingMs;
	}

	/**
	 * The holding to give the parts now, `published` being the holding's value (`null` or `undefined`: none new): it if
	 * its pair is live, else the one applied last while its pair is usable (live, or only loading within the bound),
	 * else none (`undefined`: withdraw everything). Follows both from now on.
	 */
	choose(published: Holding | null | undefined): Holding | undefined {
		const candidate = published ?? undefined;
		const applied = this.#applied;
		const chosen =
			candidate !== undefined && pairState(candidate) === "live"
				? candidate
				: applied !== undefined && this.#usable(applied)
					? applied
					: undefined;
		if (chosen === undefined || pairState(chosen) === "live") this.#loaded();
		this.#applied = chosen;
		this.#follow([candidate, chosen]);
		return chosen;
	}

	/** Stops following. */
	close(): void {
		this.#loaded();
		for (const stop of this.#followed.values()) stop();
		this.#followed.clear();
	}

	/** Whether `applied`'s pair is usable: live, or only loading and its bound not passed (its timer armed at first). */
	#usable(applied: Holding): boolean {
		const state = pairState(applied);
		if (state !== "loading") return state === "live";
		if (this.#loading === undefined) {
			const loading = {
				expired: false,
				// Cleared once the pair is live again or at close; it never keeps the worker up by itself.
				timer: setTimeout(() => {
					loading.expired = true;
					this.#changed();
				}, this.#loadingMs).unref(),
			};
			this.#loading = loading;
		}
		return !this.#loading.expired;
	}

	/** The applied pair is live again, or none is applied: no loading bound runs. */
	#loaded(): void {
		if (this.#loading !== undefined) clearTimeout(this.#loading.timer);
		this.#loading = undefined;
	}

	/** Follows the states of the pairs of `holdings`, and no other. */
	#follow(holdings: readonly (Holding | undefined)[]): void {
		const wanted = new Set<Watched>();
		for (const holding of holdings) if (holding !== undefined) wanted.add(holding.here).add(holding.agent);
		for (const [ref, stop] of this.#followed) {
			if (wanted.has(ref)) continue;
			stop();
			this.#followed.delete(ref);
		}
		for (const ref of wanted)
			if (!this.#followed.has(ref)) this.#followed.set(ref, follow(ref.state, this.#changed, this.#context));
	}
}

// Which holding the harness gives the parts (target §6, "The pair's transitions"): the holding publishes its
// `Workspace` and agent thing references (the pair) only once both are live, and no part, kind tool or effect is ever
// given a pair that isn't. The harness applies the newest published holding whose pair is live; while none is (a
// sessions plugin's reload: its successor publishes nothing yet, or no plugin gives one for a moment), it keeps the
// holding it applied last for as long as that one's pair stays live, and withdraws everything once it isn't (its link
// down, denied, failed, or ended: the old holding released it, after a hand-over's `HAND_OVER_MS` or at once when the
// plugin went for good). So a hand-over is told from a removal by what the old holding does with its references, never
// by a registry value seen in between. `AppliedHolding` follows the states of the pairs it decides from (a released
// reference ends its watch rather than sending a value: the watch's end counts as a change too) and tells the harness
// of each change.

import type { Context, NativeWatchable } from "@earendil-works/p4/v1";
import type { Holding } from "@earendil-works/p4/v1/worker";
import { follow } from "./follow.ts";

/** One reference of a pair. */
type Watched = { readonly state: NativeWatchable<{ readonly kind: string }> };

/** Whether `holding`'s pair is live. */
export function pairLive({ here, agent }: Pick<Holding, "here" | "agent">): boolean {
	return here.state.value.kind === "live" && agent.state.value.kind === "live";
}

/** The holding the harness gives the parts, and the pairs' states it follows to decide. */
export class AppliedHolding {
	readonly #changed: () => void;
	readonly #context: Context;
	#applied: Holding | undefined;
	/** The followed references, each with the end of its state's watch. */
	#followed = new Map<Watched, () => void>();

	/** Tells `changed` of every state change of a pair it follows; its watches end with `context`. */
	constructor(changed: () => void, context: Context) {
		this.#changed = changed;
		this.#context = context;
	}

	/**
	 * The holding to give the parts now, `published` being the holding's value (`null` or `undefined`: none new): it if
	 * its pair is live, else the one applied last while its pair is live, else none (`undefined`: withdraw everything).
	 * Follows both from now on.
	 */
	choose(published: Holding | null | undefined): Holding | undefined {
		const candidate = published ?? undefined;
		const applied = this.#applied;
		const chosen =
			candidate !== undefined && pairLive(candidate)
				? candidate
				: applied !== undefined && pairLive(applied)
					? applied
					: undefined;
		this.#applied = chosen;
		this.#follow([candidate, chosen]);
		return chosen;
	}

	/** Stops following. */
	close(): void {
		for (const stop of this.#followed.values()) stop();
		this.#followed.clear();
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

// The session's objects the harness gives parts (target §6, "The pair's transitions"): the holding publishes its
// `Workspace` and agent thing references only once both are live, and the harness gives no part, kind tool or effect a
// pair that isn't: while a reference of the applied pair is not live (its link down, denied, failed, ended: the old
// holding's references after a hand-over), every part and kind tool is withdrawn, and given anew once the pair is live
// again. `PairWatch` follows the applied pair's states and tells the harness of each change.

import { BACKGROUND_CONTEXT, type Context, type NativeWatchable, reportError, withCancel } from "@earendil-works/p4/v1";
import type { Holding } from "@earendil-works/p4/v1/worker";

/** The pair followed now, and the end of its watches. */
type Followed = { readonly here: Holding["here"]; readonly agent: Holding["agent"]; readonly cancel: () => void };

/** Follows the states of the applied holding's pair. */
export class PairWatch {
	readonly #changed: () => void;
	readonly #context: Context;
	#followed: Followed | undefined;

	/** Tells `changed` of every state change of the pair it follows; its watches end with `context`. */
	constructor(changed: () => void, context: Context) {
		this.#changed = changed;
		this.#context = context;
	}

	/** Whether `holding`'s pair is live now; follows it from now on (a new pair ends the earlier one's watches). */
	live(holding: Holding): boolean {
		const { here, agent } = holding;
		if (this.#followed?.here !== here || this.#followed.agent !== agent) {
			this.#followed?.cancel();
			const { context, cancel } = withCancel(this.#context);
			this.#followed = { here, agent, cancel };
			this.#watch(here.state, context);
			this.#watch(agent.state, context);
		}
		return here.state.value.kind === "live" && agent.state.value.kind === "live";
	}

	/** Stops following. */
	close(): void {
		this.#followed?.cancel();
		this.#followed = undefined;
	}

	/** Tells of each value of `state` until `context` ends. */
	#watch(state: NativeWatchable<unknown>, context: Context): void {
		state.watch(context).then(
			(handle) => {
				// A change while the watch attached counts too: the harness reads the states anew.
				this.#changed();
				handle.start(async () => this.#changed());
			},
			(error: unknown) => {
				if (context.abortSignal?.aborted !== true)
					reportError("p4 harness: the session's objects", error, BACKGROUND_CONTEXT);
			},
		);
	}
}

// The call chain (§6, §8): the method calls a call runs under, found through its context, each a node that knows the
// call above it. Old work walks it during a reload (old-work.ts); a commit marks its calls through it, so a change of
// their objects' admission answers them with their results (§6, "A call that committed answers").

import { type ContextKey, createContextKey } from "../context/index.ts";

/** One link of a call chain: the attempt a method call runs on, and the chain of the call that made it (`up`). */
export type CallNode = {
	/**
	 * The attempt the call runs on: old work while that attempt drains for a restart. None for a call a provider serves
	 * to a link: its record, above the handler's ctx, runs on no attempt of this host.
	 */
	readonly on: OldWorkSource | undefined;
	up(): CallNode | undefined;
	/** A commit under the call passed the seal fence: the call and the calls above it are committed (§6, "Admission"). */
	commit(): void;
};

/** What a call chain's node runs on: an attempt, or another host's old work. */
export type OldWorkSource = { readonly draining: boolean };

/** The key under which a context carries its call chain (a method ctx is its own node: no allocation per call). */
export const CALL_CHAIN: ContextKey<CallNode> = createContextKey<CallNode>("chord.callChain");

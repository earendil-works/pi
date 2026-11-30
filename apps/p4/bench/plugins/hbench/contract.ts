// The harness bench's contract (`bench/harness.ts`): a session's worker running the harness with a model provider whose
// provider is pi-ai's real Anthropic provider pointed at the bench's HTTPS stub, driven by the bench's commands.

import { method, num, obj, remote, Session, str } from "@earendil-works/p4/v1";

/** What a worker's V8 holds, in bytes (`process.memoryUsage()`, `v8.getHeapStatistics()`). */
export const HeapUse = obj({
	/** The heap's live objects. */
	used: num(),
	/** The heap's pages in memory (what of its reservation is resident). */
	physical: num(),
	/** Memory V8 allocated with malloc for itself (zones, compiler). */
	malloced: num(),
	/** Memory of objects outside the heap that JS objects hold (buffers). */
	external: num(),
});

/** The bench on a session's worker. */
export const HBench = remote("hbench.bench", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	state: { pid: num() },
	methods: {
		/** Resolves once the harness resumed the session's work (its scheduling runs). */
		resumed: method(obj({})),
		/** Submits `text` to the main conversation and answers the settled submission's status. */
		turn: method(str(), str()),
		/** Has the worker's image processor prepare one grey PNG of `width` x `height`. */
		image: method(obj({ width: num(), height: num() })),
		/** What the worker's V8 holds now. */
		heap: method(obj({}), HeapUse),
	},
});

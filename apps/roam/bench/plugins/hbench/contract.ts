// The harness bench's contract (`bench/harness.ts`): a session's worker running the harness with a model provider whose
// provider is pi-ai's real Anthropic provider pointed at the bench's HTTPS stub, driven by the bench's commands.

import { arr, method, num, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { hbenchPlugin } from "./plugin.ts";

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

/** An image's size in pixels. */
export const ImageSize = obj({ width: num(), height: num() });

/** The bench on a session's worker. */
export const HBench = hbenchPlugin.remote("bench", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { pid: num() },
	methods: {
		/** Resolves once the harness resumed the session's work (its scheduling runs). */
		resumed: method(obj({})),
		/** Submits `text` to the main conversation and answers the settled submission's status. */
		turn: method(str(), str()),
		/** Makes a grey PNG of each size, for `image`: before the measured rows, so none counts making it. */
		makeImages: method(arr(ImageSize)),
		/**
		 * Has the worker's image processor prepare the grey PNG of `width` x `height` `makeImages` made, and answers the
		 * size it was fitted to and its base64 length (0 for none: nothing prepared).
		 */
		image: method(ImageSize, obj({ width: num(), height: num(), length: num() })),
		/** What the worker's V8 holds now. */
		heap: method(obj({}), HeapUse),
	},
});

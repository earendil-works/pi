// The `/chord` links the stand-in signed in: p3 closes a signed-in link no `LinkOpened` hook tracks (a revoke could
// never reach it), so the stand-in tracks the links of the requests it relayed, and ends them all when what signed them
// in goes (the relay's host link drops, or the stand-in closes). Part of the relay stand-in (`server.ts` says what it
// is for).

import type { LinkOpenedHook } from "@earendil-works/p3/v1/server";
import { RELAY } from "./admission.ts";

/** The open links of the stand-in's relayed requests, each by its `close`. */
export class RelayedLinks {
	readonly #closes = new Set<() => void>();

	/** The `LinkOpened` hook: tracks a link whose request this relay verified; returns what to call once it closed. */
	readonly hook: LinkOpenedHook = (request, close) =>
		request.provenance.kind === "relayed" && request.provenance.relay === RELAY ? this.#track(close) : undefined;

	/** Closes every tracked link: the relay's sign-in of them is gone. */
	closeAll(): void {
		const closes = [...this.#closes];
		this.#closes.clear();
		for (const close of closes) close();
	}

	// Made apart from `hook`, whose scope holds the request: the disposer outlives the call and must keep only `close`.
	#track(close: () => void): () => void {
		this.#closes.add(close);
		return () => {
			this.#closes.delete(close);
		};
	}
}

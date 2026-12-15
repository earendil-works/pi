// The hosts a hot-swap probe reads (`probe.ts`): the page (a DevTools session of its own beside the test driver's),
// the server (the test's process) and a session's worker (through the probe plugin's `WorkerHeap`). Each answers its
// generation tokens after garbage collection and writes its heap snapshot.

import { setImmediate as nextTurn } from "node:timers/promises";
import { writeHeapSnapshot } from "node:v8";
import type { Context } from "@earendil-works/chord/context";
import type { SessionId } from "@earendil-works/p4/v1";
import type { OpenedPage } from "../open-page.ts";
import type { DevToolsHeap } from "./devtools-heap.ts";
import { type FacetKind, TOKENS, type TokenState, tokenStates } from "./generations.ts";
import { WorkerHeap } from "./plugin/contract.ts";

/** One host whose tokens a probe reads. */
export type HostProbe = {
	readonly name: "page" | "server" | "worker";
	/** The facet kind this host evaluates. */
	readonly kind: FacetKind;
	/** The host's tokens, garbage collected first. */
	tokens(): Promise<TokenState[]>;
	/** Writes the host's heap snapshot to `path`. */
	snapshot(path: string): Promise<void>;
	/** Whether a heap snapshot's `code` node of this name is one of this host's plugin scripts (a V8 `Script`). */
	readonly script: (name: string) => boolean;
};

/** The page, read through `heap`, a DevTools session of its own on the page's target. */
export function pageHost(page: OpenedPage, heap: DevToolsHeap): HostProbe {
	return {
		name: "page",
		kind: "web",
		tokens: async () => {
			// The driver's enabled Runtime keeps what the page logged: dropped first.
			await page.browser.call("Runtime.discardConsoleEntries");
			await heap.collect();
			return heap.evaluate<TokenState[]>(TOKENS);
		},
		snapshot: (path) => heap.snapshot(path),
		script: (name) => name.includes("/_chord/web/"),
	};
}

/** The server, in this process (run with `--expose-gc`). */
export function serverHost(): HostProbe {
	const gc = (globalThis as { gc?: () => void }).gc;
	if (gc === undefined)
		throw new Error("hotSwapProbe: run the test with --expose-gc (the server runs in its process)");
	const collect = async () => {
		// A turn apart each: a `WeakRef` read in a turn keeps its target to the turn's end.
		for (let round = 0; round < 4; round++) {
			await nextTurn();
			gc();
		}
	};
	return {
		name: "server",
		kind: "server",
		tokens: async () => {
			await collect();
			return tokenStates();
		},
		snapshot: async (path) => {
			await collect();
			writeHeapSnapshot(path);
		},
		script: (name) => name.startsWith("/chord-plugins/"),
	};
}

/** Session `session`'s worker, started and kept by the probe plugin's hold from `server`'s host. */
export async function workerHost(
	host: OpenedPage["server"]["host"],
	session: SessionId,
	context: Context,
): Promise<HostProbe> {
	const ref = await host.get(WorkerHeap, { session }, context);
	return {
		name: "worker",
		kind: "worker",
		tokens: async () => JSON.parse(await ref.tokens({}, context)) as TokenState[],
		snapshot: async (path) => {
			await ref.snapshot(path, context);
		},
		script: (name) => name.startsWith("/chord-plugins/"),
	};
}

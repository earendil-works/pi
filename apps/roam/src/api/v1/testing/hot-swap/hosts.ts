// The hosts a hot-swap probe reads (`probe.ts`): the page (a DevTools session of its own beside the test driver's),
// the server (the test's process) and a session's worker (through the probe plugin's `WorkerHeap`). Each answers its
// run's generation tokens after garbage collection and writes its heap snapshot.

import { setImmediate as nextTurn } from "node:timers/promises";
import { setFlagsFromString, writeHeapSnapshot } from "node:v8";
import { runInNewContext } from "node:vm";
import type { Context } from "@earendil-works/chord/context";
import type { SessionId, Watchable } from "@earendil-works/pi-roam/v1";
import type { OpenedPage } from "../open-page.ts";
import type { DevToolsHeap } from "./devtools-heap.ts";
import { type FacetKind, type TokenState, tokenStates, tokensExpression } from "./generations.ts";
import { WorkerHeap } from "./plugin/contract.ts";

/** One host whose tokens a probe reads. */
export type HostProbe = {
	readonly name: "page" | "server" | "worker";
	/** The facet kind this host evaluates. */
	readonly kind: FacetKind;
	/** Only the worker changes process during a run: a reload of the runner replaces it. */
	readonly pid?: Watchable<number>;
	/** The host's tokens of the run, garbage collected first: what the check reads. */
	tokens(): Promise<TokenState[]>;
	/** The host's tokens of the run as they are, no garbage collected: what waiting for a new generation reads. */
	peek(): Promise<TokenState[]>;
	/** Writes the host's heap snapshot to `path`. */
	snapshot(path: string): Promise<void>;
};

/** The page, read through `heap`, a DevTools session of its own on the page. */
export function pageHost(page: OpenedPage, heap: DevToolsHeap, run: string): HostProbe {
	return {
		name: "page",
		kind: "web",
		tokens: async () => {
			// The driver's enabled Runtime keeps what the page logged: dropped first.
			await page.browser.call("Runtime.discardConsoleEntries");
			await heap.collect();
			return heap.evaluate<TokenState[]>(tokensExpression(run));
		},
		peek: () => heap.evaluate<TokenState[]>(tokensExpression(run)),
		snapshot: (path) => heap.snapshot(path),
	};
}

/** The server, in this process: its garbage collected as `test/until.ts` `collected` does, with no flag to run with. */
export function serverHost(run: string): HostProbe {
	setFlagsFromString("--expose-gc");
	const gc = runInNewContext("gc") as () => void;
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
			return tokenStates(run);
		},
		peek: async () => tokenStates(run),
		snapshot: async (path) => {
			await collect();
			writeHeapSnapshot(path);
		},
	};
}

/** Session `session`'s worker, started and kept by the probe plugin's hold from `server`'s host. */
export async function workerHost(
	host: OpenedPage["server"]["host"],
	session: SessionId,
	run: string,
	context: Context,
): Promise<HostProbe> {
	const ref = await host.get(WorkerHeap, { session }, context);
	return {
		name: "worker",
		kind: "worker",
		pid: ref.pid,
		tokens: async () => (await ref.tokens(context)).filter((state) => state.run === run),
		peek: async () => (await ref.peek(context)).filter((state) => state.run === run),
		snapshot: async (path) => {
			await ref.snapshot(path, context);
		},
	};
}

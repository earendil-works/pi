// The session object the parts get (`HarnessSession`, target §6): built once per harness, outside any tool call, so a
// part may key what it keeps by it. Its held things are the holding last applied (none once the holding is withdrawn);
// `hold` holds a session-scoped object as the session's worker for the harness's life, once per contract declaration
// and params, shared by every part; `location` is where a conversation works (`settings.ts`).

import type { Context, Contract, ParamsOf, Reference } from "@earendil-works/p4/v1";
import type {
	ConversationId,
	HarnessLocation,
	HarnessSession,
	HeldThing,
	Holding,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";

/** A session object, and `release`, which lets go of every object it held (the harness closed). */
export type OpenSession = { readonly session: HarnessSession; release(): void };

/**
 * The session object of the worker `runtime`: held things from `holding()` (the holding last applied), objects held
 * on the worker's host in `context` (the harness's), conversations' locations from `location`.
 */
export function openSession(
	runtime: WorkerRuntime,
	holding: () => Holding | undefined,
	location: (conversation: ConversationId, context: Context) => Promise<HarnessLocation | undefined>,
	context: Context,
): OpenSession {
	/** The references held, by contract (its declaration: its placement included) and params. */
	const held = new Map<Contract, Map<string, { release(): void }>>();
	const session: HarnessSession = {
		session: runtime.session,
		get workspace() {
			// A part is called only once a holding was applied (`agent-parts.ts`); `holding` keeps the last one applied.
			return holding()!.workspace;
		},
		things: (Kind) => {
			// The holding gives a kind's list only things of that kind, which are of its contract.
			return (holding()?.things.get(Kind.name) ?? []) as readonly HeldThing<typeof Kind>[];
		},
		// The hold lives as long as the harness (released at its close), not as long as the call that asked for it: no
		// context of the caller's is used.
		hold: <C extends Contract>(Type: C, params: ParamsOf<C>) => {
			let byParams = held.get(Type);
			if (byParams === undefined) {
				byParams = new Map();
				held.set(Type, byParams);
			}
			const key = paramsKey(params);
			// Held under this contract and its params: a reference of this contract's type.
			const found = byParams.get(key) as Reference<C> | undefined;
			if (found !== undefined) return found;
			const ref = runtime.host.hold(Type, params, context);
			byParams.set(key, ref);
			return ref;
		},
		location,
	};
	return {
		session,
		release: () => {
			for (const byParams of held.values()) for (const ref of byParams.values()) ref.release();
			held.clear();
		},
	};
}

/**
 * A hold's key under its contract, built per call (a few fields): its flat params in name order. The contract itself
 * is the outer key, its declaration's identity: two declarations equal in name, version and fingerprint may still be
 * placed apart (`hostAddress` is not in the fingerprint), so they never share a reference.
 */
function paramsKey(params: object): string {
	return JSON.stringify(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

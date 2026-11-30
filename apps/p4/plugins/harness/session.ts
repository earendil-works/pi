// The session object the parts get (`HarnessSession`, target §6): built once per harness, outside any tool call, so a
// part may key what it keeps by it. Its held things are the holding last applied (none once the holding is withdrawn);
// `hold` holds a session-scoped object as the session's worker for the harness's life, once per placed object (Chord's
// `placedKey`: a declaration evaluated again by a reload names the same object), shared by every part; `location` is
// where a conversation works (`settings.ts`).

import { type Context, type Contract, type ParamsOf, placedKey, type Reference } from "@earendil-works/p4/v1";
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
	/** The references held, by the placed object they name (`placedKey`). */
	const held = new Map<string, { release(): void }>();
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
			// One key per call (a few joined fields), as Chord builds its own sharing key per hold.
			const key = placedKey(Type, params, context);
			// Held under the same placed object: the same contract (name, version, fingerprint), so its reference type.
			const found = held.get(key) as Reference<C> | undefined;
			if (found !== undefined) return found;
			const ref = runtime.host.hold(Type, params, context);
			held.set(key, ref);
			return ref;
		},
		location,
	};
	return {
		session,
		release: () => {
			for (const ref of held.values()) ref.release();
			held.clear();
		},
	};
}

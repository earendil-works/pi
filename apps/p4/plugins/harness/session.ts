// The session object the parts get (`HarnessSession`, target §6): built once per harness, outside any tool call, so a
// part may key what it keeps by it. Its held things are the holding last applied (none once the holding is withdrawn);
// `hold` holds a session-scoped object as the session's worker for as long as the context it is given lasts, or until
// the harness closes: a plain reference each time, as Chord shares one wire hold among a host's references to one
// object. A give's `ready` context ends with the give (the part given again, the kind gone, the holding withdrawn); an
// `effect` context lasts as long as the part function (a give again with the same function keeps it; a new function,
// the kind gone or the holding withdrawn ends it). `location` is where a conversation works (`settings.ts`), `env` the
// environment the installed parts give at a location (the one Durable's tools get there).

import type { Context, Contract, ParamsOf } from "@earendil-works/p4/v1";
import type {
	ConversationId,
	ExecutionEnv,
	HarnessLocation,
	HarnessSession,
	HeldThing,
	Holding,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";

/** A session object, and `release`, which lets go of every object it still holds (the harness closed). */
export type OpenSession = { readonly session: HarnessSession; release(): void };

/**
 * The session object of the worker `runtime`: held things from `holding()` (the holding last applied), conversations'
 * locations from `location`, environments from `env`.
 */
export function openSession(
	runtime: WorkerRuntime,
	holding: () => Holding | undefined,
	location: (conversation: ConversationId, context: Context) => Promise<HarnessLocation | undefined>,
	env: (location: HarnessLocation, context: Context) => Promise<ExecutionEnv | undefined>,
): OpenSession {
	/** The references held and not yet released, each with its owner's abort listener. */
	const held = new Map<{ release(): void }, () => void>();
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
		// What a part keeps, with its give's `ready` context or its `effect` context: released when that context ends. A
		// tool that needs an object for one call uses the call scope instead (`chord(async (ctx) => ..., context)`: its
		// references are released when it settles), not `session.hold`.
		hold: <C extends Contract>(Type: C, params: ParamsOf<C>, context: Context) => {
			const ref = runtime.host.hold(Type, params, context);
			const signal = context.abortSignal;
			const ended = (): void => {
				held.delete(ref);
				ref.release();
			};
			held.set(ref, () => signal?.removeEventListener("abort", ended));
			if (signal?.aborted === true) ended();
			else signal?.addEventListener("abort", ended, { once: true });
			return ref;
		},
		location,
		env,
	};
	return {
		session,
		release: () => {
			for (const [ref, stop] of held) {
				stop();
				ref.release();
			}
			held.clear();
		},
	};
}

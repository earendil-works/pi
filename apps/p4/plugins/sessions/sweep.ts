// The sweep of sessions gone (target §9, "Keeping a session's work going"): what a runner keeps for a session that
// has no agent thing's row (its directory: an agent thing's removal that found no runner, its plugin reloading) is
// deleted, each one reported as it goes (decision 125: nothing of a Pi's data goes silently). The start pass runs it
// whenever the runner the route uses changes, before the pass starts its sessions (an order of its own: a start never
// touches what the sweep deletes, see `start-pass.ts`).

import { type Context, type Reference, reportError, type SessionId } from "@earendil-works/p4/v1";
import type { WorkerRunner } from "@earendil-works/p4/v1/server";
import type { AgentStore } from "./store.ts";

/**
 * Deletes what `runner` keeps of sessions `store` has no agent thing's row of, one by one, reporting each deletion and
 * each failure (that one stays, and the next runner tries again); one failing holds up none of the others. Ends at
 * `context`'s abort (the pass abandoned): the runner's calls take it, so none keeps the sweep waiting.
 */
export async function sweepGone(
	runner: WorkerRunner,
	store: Reference<typeof AgentStore>,
	context: Context,
): Promise<void> {
	let stored: readonly SessionId[];
	try {
		// The runner names what it keeps by session id.
		stored = (await runner.stored(context)) as readonly SessionId[];
	} catch (error) {
		reportFailure("sessions: the sweep of sessions gone could not list the workers' data", error, context);
		return;
	}
	for (const session of stored) {
		if (context.abortSignal?.aborted === true) return;
		try {
			// Index `by_session`: one keyed read per directory, a few at a start.
			if ((await store.agents.ofSession.page({ session }, 1, context)).items.length > 0) continue;
			await runner.remove(session, context);
			reportError("sessions: deleted the workers' data of a session gone", session, context);
		} catch (error) {
			reportFailure(`sessions: the workers' data of session ${session}, gone, is still there`, error, context);
		}
	}
}

/** Reports `error` of `what`, unless its pass was cancelled (the runner changed, the server's close): no failure. */
function reportFailure(what: string, error: unknown, context: Context): void {
	if (context.abortSignal?.aborted !== true) reportError(what, error, context);
}

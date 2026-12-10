// What a part's one-time `effect` gets (`HarnessEffects`, target §6): Durable's commit and reads, a submission without
// its wait, and a conversation's agent. Nothing that asks for progress: a submit or a wait enables Durable's
// scheduling, and effects run before work resumes.

import type { Harness } from "@earendil-works/p4/v1/worker";
import type { HarnessEffects } from "./things-worker.ts";

/** `durable`'s effects for the parts. */
export function effectsOf(durable: Harness): HarnessEffects {
	return {
		commit: (change, context, options) => durable.commit(change, context, options),
		// `bind` keeps only one overload of `snapshot`'s in the types; the bound method is the harness's own.
		snapshot: durable.snapshot.bind(durable) as Harness["snapshot"],
		inspect: (context) => durable.inspect(context),
		submission: async (id, context) => {
			const found = await durable.submission(id, context);
			return found === undefined
				? undefined
				: { id: found.id, status: (ctx) => found.status(ctx), abort: (ctx) => found.abort(ctx) };
		},
		agent: async (id, context) => (await durable.conversation(id, context))?.agent(context),
	};
}

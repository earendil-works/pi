// Whether a new session's agents in a workspace are offered a model (a workspace kind's `model` requirement, target §8;
// ERNDL-1260): asked as the server, just before a make's commit, of the providers plugin's `NewSessionModels` there
// (`listOffers`, bounded by the make's context).

import { type Context, type Host, NewSessionModels, type P4Principal } from "@earendil-works/p4/v1";
import { listOffers } from "@earendil-works/p4/v1/server";
import type { ModelOffered } from "./requires.ts";

/** The `model` requirement's question, asked on `host()` (the server's) as the server. */
export function modelOffered(host: () => Host<P4Principal>): ModelOffered {
	return (workspace, model, context: Context) =>
		host().root(async (ctx) => listOffers(await ctx.get(NewSessionModels, { workspace }), model, ctx), context);
}

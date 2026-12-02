// Whether a new session's agents in a workspace are offered a model (a workspace kind's `model` requirement, target §8;
// ERNDL-1260): asked as the server, just before a make's commit. It holds the providers plugin's `NewSessionModels`
// there until it is complete (bounded by the make's context), then the chosen model provider's rows: offered when the
// provider is listed and lists the model.

import {
	type Context,
	type Host,
	ModelProviderModels,
	NewSessionModels,
	type P4Principal,
	until,
} from "@earendil-works/p4/v1";
import type { ModelOffered } from "./requires.ts";

/** The `model` requirement's question, asked on `host()` (the server's) as the server. */
export function modelOffered(host: () => Host<P4Principal>): ModelOffered {
	return (workspace, model, context: Context) =>
		host().root(async (ctx) => {
			const list = await ctx.get(NewSessionModels, { workspace });
			await until(list.complete, (complete) => complete, ctx);
			if (!list.providers.value.includes(model.provider)) return false;
			// The rows are sent only while followed: one look, then let go.
			const rows = await (await ctx.get(ModelProviderModels, { provider: model.provider })).models.watch(ctx);
			const offered = rows.value.some(({ id }) => id === model.model);
			await rows.stop();
			return offered;
		}, context);
}

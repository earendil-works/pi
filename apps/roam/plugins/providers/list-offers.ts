// Whether a model provider list (`SessionModels`, held by the caller as the server) offers a model (target §14).
// The choice's thinking level is not checked: the held provider clamps it as it sends a request.

import { type Ctx, type PiRoamPrincipal, type Reference, until } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { SessionModels } from "./contract.ts";
import { ModelProviderModels } from "./own.ts";

/** Whether `list` (held in `ctx`) offers `model`: complete, the provider listed, the model in its rows. */
export async function listOffers(
	list: Reference<typeof SessionModels>,
	model: ModelChoice,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	await until(list.complete, (complete) => complete, ctx);
	if (!list.providers.value.includes(model.provider)) return false;
	// The rows are sent only while followed: one look, then let go.
	const rows = await (await ctx.get(ModelProviderModels, { provider: model.provider })).models.watch(ctx);
	const offered = rows.value.rows.some((info) => info.model === model.model);
	await rows.stop();
	return offered;
}

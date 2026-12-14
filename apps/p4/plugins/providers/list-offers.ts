// Whether a model provider list offers a model (target §14): `SessionModels` of a session (its own agents') or of
// another workspace (a new session's agents' there), held by the caller as the server. Waits for the list to be
// complete, then reads the chosen provider's rows once: offered when the provider is listed and lists the model (its
// thinking level is not checked: the harness clamps it at use). The sessions plugin's model checks (a choice, a make's
// `check` requirement) ask it, through `/v1/server/providers`.

import { type Ctx, type P4Principal, type Reference, until } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import type { SessionModels } from "./contract.ts";
import { ModelProviderModels } from "./own.ts";

/** Whether `list` (held in `ctx`) offers `model`: complete, the provider listed, the model in its rows. */
export async function listOffers(
	list: Reference<typeof SessionModels>,
	model: ModelChoice,
	ctx: Ctx<P4Principal>,
): Promise<boolean> {
	await until(list.complete, (complete) => complete, ctx);
	if (!list.providers.value.includes(model.provider)) return false;
	// The rows are sent only while followed: one look, then let go.
	const rows = await (await ctx.get(ModelProviderModels, { provider: model.provider })).models.watch(ctx);
	const offered = rows.value.rows.some((info) => info.model === model.model);
	await rows.stop();
	return offered;
}

// One model provider's account on the server (`ModelProviderAccount { thing, provider }`, p3's `LoginAccount`): its
// provider and the chat models of its account, pi-ai's shipped models of its provider cut to the ids its account has
// (its row; the cut is made when a credential is written). Read by the thing's `info` and by
// `SessionModels.definition` (the built-in kinds' `ModelDefinitions` entry). Its provider is loaded when the object
// activates (the object goes live only then, so no holder reads an account without its models) and again for a new
// entry of the providers registry; its two live reads, the row and the provider's models, are the same for every
// holder, and the definitions are made plain JSON here, once, for every holder and wire after it.

import type { Api, Ctx, FacetHost, JsonValue, Model, P4Principal } from "@earendil-works/p4/v1";
import {
	ModelProviderAccount,
	ModelProviderStore,
	type ModelProviderType,
	ModelProviderTypes,
} from "./contract.server.ts";
import type { ModelInfo } from "./contract.ts";

/** A model provider's account (`ModelProviderAccount`'s `account`, when it has a row). */
export type Account = {
	readonly provider: string;
	readonly providerName: string;
	/** pi-ai's definitions of its account's models, plain JSON. */
	readonly models: JsonValue[];
	readonly infos: ModelInfo[];
};

/** A provider's shipped models as the account cuts them: pi-ai's definitions (plain JSON) and their summaries. */
type Shipped = { readonly providerName: string; readonly models: JsonValue[]; readonly infos: ModelInfo[] };

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<P4Principal>): void {
	host.serve(ModelProviderAccount, ({ thing, provider }, self) => {
		const types = self.registry(ModelProviderTypes);
		const row = self.liveQuery(self.get(ModelProviderStore, {}).rows.one, { thing }, { first: 1 });
		// The provider's models, loaded for each value of the registry (a load is the entry's: once per entry).
		const shipped = self.follow(types, async (offered) => ({
			value: await shippedOf(offered.get(provider)?.value),
			detach: () => {},
		}));
		// A load that failed while activating fails the object; the registry's next value retries it.
		self.retryOn(types);
		const account = self.derive([row, shipped], ([{ rows }, models]): Account | null => {
			const found = rows[0];
			if (found === undefined || found.provider !== provider || models === null) return null;
			const has = found.models === null ? undefined : new Set(found.models);
			const kept = models.infos.flatMap((info, at) => (has === undefined || has.has(info.id) ? [at] : []));
			return {
				provider,
				providerName: models.providerName,
				models: kept.map((at) => models.models[at]!),
				infos: kept.map((at) => models.infos[at]!),
			};
		});
		return { account };
	});
}

/** `type`'s provider loaded and its shipped models as JSON; `null` without one (its plugin gone). */
async function shippedOf(type: ModelProviderType | undefined): Promise<Shipped | null> {
	if (type === undefined) return null;
	const models = (await type.load()).getModels() as readonly Model<Api>[];
	return { providerName: type.name, models: models.map(plain), infos: modelInfos(models) };
}

/**
 * The built-in kinds' model definitions (`ModelDefinitions`): model `model` of model provider `thing` (of pi-ai's
 * `provider`) as its account has it now (`undefined`: its account has no such model).
 */
export async function accountDefinition(
	provider: string,
	thing: string,
	model: string,
	ctx: Ctx<P4Principal>,
): Promise<JsonValue | undefined> {
	const account = (await ctx.get(ModelProviderAccount, { thing, provider })).account.value;
	const at = account?.infos.findIndex(({ id }) => id === model) ?? -1;
	// The account's definitions are plain JSON (`plain` made them so; `unknown` in the schema).
	return account === null || at < 0 ? undefined : (account.models[at] as JsonValue);
}

/** `models` (pi-ai's definitions) as pickers and the Settings part show them. */
export function modelInfos(models: readonly Model<Api>[]): ModelInfo[] {
	return models.map(({ id, name, reasoning, contextWindow, cost }) => ({
		id,
		name,
		reasoning,
		contextWindow,
		cost: { input: cost.input, output: cost.output, cacheRead: cost.cacheRead, cacheWrite: cost.cacheWrite },
	}));
}

/**
 * `value`, a pi-ai definition, as JSON: an own property that is `undefined` left out, at every depth. A provider may
 * give one (pi-ai's faux provider: `inputLimits: undefined`), and a member's value that is not JSON fails its delivery
 * over a link.
 */
function plain(value: unknown): JsonValue {
	if (Array.isArray(value)) return value.map(plain);
	// A definition holds JSON's types and `undefined` only (trust boundary: pi-ai's provider data).
	if (value === null || typeof value !== "object") return value as JsonValue;
	const result: { [key: string]: JsonValue } = {};
	for (const [key, field] of Object.entries(value)) if (field !== undefined) result[key] = plain(field);
	return result;
}

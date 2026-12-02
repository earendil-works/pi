// One model provider's account on the server (`ModelProviderAccount { thing }`, p3's `LoginAccount`): its provider and
// the chat models of its account, pi-ai's shipped models of its provider cut to the ids its account has (its row; the
// cut is made when a credential is written). Read by the thing's `info` and by `SessionModels.definition` (the built-in kinds' `ModelDefinitions` entry); its two live
// reads, the row and the providers registry, are the same for every holder, and the definitions are made plain JSON
// here, once, for every holder and wire after it.

import type { Api, Ctx, FacetHost, JsonValue, Model, P4Principal } from "@earendil-works/p4/v1";
import { ModelProviderAccount, ModelProviderStore, ModelProviderTypes } from "./contract.server.ts";
import type { ModelInfo } from "./contract.ts";

/** A model provider's account (`ModelProviderAccount`'s `account`, when it has a row). */
export type Account = {
	readonly provider: string;
	readonly providerName: string;
	/** pi-ai's definitions of its account's models, plain JSON. */
	readonly models: JsonValue[];
	readonly infos: ModelInfo[];
};

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<P4Principal>): void {
	host.serve(ModelProviderAccount, ({ thing }, self) => {
		const types = self.registry(ModelProviderTypes);
		const row = self.liveQuery(self.get(ModelProviderStore, {}).rows.one, { thing }, { first: 1 });
		const account = self.derive([row, types], ([{ rows }, offered]): Account | null => {
			const found = rows[0];
			const provider = found === undefined ? undefined : offered.get(found.provider)?.value;
			if (found === undefined || provider === undefined) return null;
			const all = provider.getModels() as readonly Model<Api>[];
			const has = found.models === null ? undefined : new Set(found.models);
			const models = has === undefined ? all : all.filter(({ id }) => has.has(id));
			return {
				provider: provider.id,
				providerName: provider.name,
				models: models.map(plain),
				infos: modelInfos(models),
			};
		});
		return { account };
	});
}

/**
 * The built-in kinds' model definitions (`ModelDefinitions`): model `model` of model provider `thing` as its account
 * has it now (`undefined`: its account has no such model).
 */
export async function accountDefinition(
	thing: string,
	model: string,
	ctx: Ctx<P4Principal>,
): Promise<JsonValue | undefined> {
	const account = (await ctx.get(ModelProviderAccount, { thing })).account.value;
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

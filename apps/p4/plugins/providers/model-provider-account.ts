// One model provider's account on the server (`ModelProviderAccount { provider, providerType }`, p3's `LoginAccount`):
// the chat models of its account, pi-ai's shipped models of its provider cut to the ids its account has (its row; the
// cut is made when a credential is written), as rows (`infos`, which the thing's `models` list reads, each change told
// as the splices that make it) and one model's definition by id (`definition`, for `SessionModels.definition`: the
// built-in kinds' `ModelDefinitions` entry). Its provider is loaded when the object activates (the object goes live
// only then, so no holder reads an account without its models) and again for a new entry of the providers registry,
// never for another provider's. A provider's models are shared by every account of it (`Shipped`, one per registry
// entry): read from pi-ai once, each made plain JSON once, at the first account whose cut has it, so an account keeps
// only its cut and a model no account has is never copied.

import type { Api, Ctx, FacetHost, JsonValue, Model, P4Principal } from "@earendil-works/p4/v1";
import { type ModelProviderType, ModelProviderTypes } from "./contract.server.ts";
import type { ModelId, ModelInfo, ProviderId, ProviderTypeId } from "./contract.ts";
import { modelDefinition, modelInfo } from "./model-definitions.ts";
import { modelRows } from "./model-rows.ts";
import { ModelProviderAccount, type ModelProviderRow, ModelProviderStore } from "./own.server.ts";

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<P4Principal>): void {
	host.serve(ModelProviderAccount, ({ provider, providerType }, self) => {
		const types = self.registry(ModelProviderTypes);
		const row = self.liveQuery(self.get(ModelProviderStore, {}).rows.one, { provider }, { first: 1 });
		// The models of the registry's entry for `providerType`, set before `loaded` gives the entry's name, so the cut is
		// made only from a loaded provider; an entry's models are its own (`shippedOf`), so another provider's change
		// reads nothing again.
		const models = self.writable<Shipped | null>(null);
		const loaded = self.follow(types, async (offered) => {
			const type = offered.get(providerType)?.value;
			const now = type === undefined ? null : await shippedOf(type);
			// A registry value overtaken while this one loaded never shows (Chord's rule): it sets nothing either.
			if (types.value.get(providerType)?.value === type) models.set(now);
			return { value: now === null ? null : now.providerName, detach: () => {} };
		});
		// A load that failed while activating fails the object; the registry's next value retries it.
		self.retryOn(types);
		/** The account's row, when it is one of `providerType` and the provider is loaded (`shipped`). */
		const accountRow = (rows: readonly ModelProviderRow[], name: string | null, shipped: Shipped | null) => {
			const found = rows[0];
			return found === undefined || found.providerType !== providerType || name === null || shipped === null
				? undefined
				: found;
		};
		// The ids of the row's models as a set, made again only when the row's list is another (a definition is a keyed
		// read, never a walk of the cut).
		let cut: { readonly ids: readonly ModelId[]; readonly has: ReadonlySet<string> } | undefined;
		const hasOf = (ids: readonly ModelId[] | null) => {
			if (ids === null) return null;
			if (cut?.ids !== ids) cut = { ids, has: new Set(ids) };
			return cut.has;
		};
		return {
			// A row change that keeps the cut (a refresh's status) splices nothing: the summaries are `Shipped`'s objects.
			infos: modelRows(
				self,
				self.derive([row, loaded, models], ([{ rows }, name, shipped]) => {
					const found = accountRow(rows, name, shipped);
					return found === undefined ? NO_MODELS : shipped!.infos(hasOf(found.models));
				}),
			),
			definition: async ({ model }) => {
				const shipped = models.value;
				const found = accountRow(row.value.rows, loaded.value, shipped);
				return (found === undefined ? undefined : shipped!.definition(model, hasOf(found.models))) ?? null;
			},
		};
	});
}

/** No account: no models. Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** Each registry entry's models (`Shipped`), kept with the entry; a failed load is forgotten: the next tries again. */
const SHIPPED = new WeakMap<ModelProviderType, Promise<Shipped>>();

/** `type`'s models, its provider loaded at the first call. */
function shippedOf(type: ModelProviderType): Promise<Shipped> {
	let found = SHIPPED.get(type);
	if (found === undefined) {
		const loading = type.load().then((loaded) => new Shipped(type.name, loaded.getModels() as readonly Model<Api>[]));
		SHIPPED.set(type, loading);
		loading.catch(() => {
			if (SHIPPED.get(type) === loading) SHIPPED.delete(type);
		});
		found = loading;
	}
	return found;
}

/**
 * One registry entry's models, shared by every account of its provider: pi-ai's models read once, by id, each one's
 * plain definition and summary made at the first cut that has it.
 */
class Shipped {
	readonly providerName: string;
	readonly #models: readonly Model<Api>[];
	readonly #byId: ReadonlyMap<string, Model<Api>>;
	readonly #made = new Map<string, { readonly definition: JsonValue; readonly info: ModelInfo }>();

	constructor(providerName: string, models: readonly Model<Api>[]) {
		this.providerName = providerName;
		this.#models = models;
		this.#byId = new Map(models.map((model) => [model.id, model]));
	}

	/** The summaries of the models whose ids `has` holds (every one without it), in the provider's order. */
	infos(has: ReadonlySet<string> | null): ModelInfo[] {
		const infos: ModelInfo[] = [];
		for (const model of this.#models) if (has === null || has.has(model.id)) infos.push(this.#madeOf(model).info);
		return infos;
	}

	/** Model `id`'s definition, when `has` holds it (or there is no `has`) and the provider has it. */
	definition(id: ModelId, has: ReadonlySet<string> | null): JsonValue | undefined {
		const model = this.#byId.get(id);
		return model === undefined || (has !== null && !has.has(id)) ? undefined : this.#madeOf(model).definition;
	}

	/** `model`'s plain definition and summary, made at its first use. */
	#madeOf(model: Model<Api>): { readonly definition: JsonValue; readonly info: ModelInfo } {
		let made = this.#made.get(model.id);
		if (made === undefined) {
			made = { definition: modelDefinition(model), info: modelInfo(model) };
			this.#made.set(model.id, made);
		}
		return made;
	}
}

/**
 * The built-in kinds' model definitions (`ModelDefinitions`): model `model` of model provider `provider` (of pi-ai's
 * `providerType`) as its account has it now (`undefined`: its account has no such model).
 */
export async function accountDefinition(
	providerType: ProviderTypeId,
	provider: ProviderId,
	model: ModelId,
	ctx: Ctx<P4Principal>,
): Promise<JsonValue | undefined> {
	const account = await ctx.get(ModelProviderAccount, { provider, providerType });
	// The account's definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
	return ((await account.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
}

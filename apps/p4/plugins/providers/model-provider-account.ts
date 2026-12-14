// One model provider's account on the server (`ModelProviderAccount { provider, providerType }`, p3's `LoginAccount`): its
// provider and the chat models of its account, pi-ai's shipped models of its provider cut to the ids its account has
// (its row; the cut is made when a credential is written). Read by the thing's `info` and by
// `SessionModels.definition` (the built-in kinds' `ModelDefinitions` entry). Its provider is loaded when the object
// activates (the object goes live only then, so no holder reads an account without its models) and again for a new
// entry of the providers registry, never for another provider's. A provider's models are shared by every account of
// it (`Shipped`, one per registry entry): read from pi-ai once, each made plain JSON once, at the first account whose
// cut has it, so an account keeps only its cut and a model no account has is never copied.

import {
	type Api,
	type Ctx,
	constant,
	type FacetHost,
	type JsonValue,
	type Model,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { type ModelProviderType, ModelProviderTypes, RadiusProviderAccess } from "./contract.server.ts";
import type { ModelId, ModelInfo, ProviderId, ProviderTypeId } from "./contract.ts";
import { ModelProviderAccount, ModelProviderStore } from "./own.server.ts";

/** A model provider's account (`ModelProviderAccount`'s `account`, when it has a row). */
export type Account = {
	readonly providerType: ProviderTypeId;
	readonly providerName: string;
	/** pi-ai's definitions of its account's models, plain JSON. */
	readonly models: JsonValue[];
	readonly infos: ModelInfo[];
};

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<P4Principal>): void {
	host.serve(ModelProviderAccount, ({ provider, providerType }, self) => {
		const types = self.registry(ModelProviderTypes);
		const row = self.liveQuery(self.get(ModelProviderStore, {}).rows.one, { provider }, { first: 1 });
		// The models of the registry's entry for `providerType`, set before `loaded` gives the entry's name, so the account
		// is computed only from a loaded provider; an entry's models are its own (`shippedOf`), so another provider's
		// change reads nothing again.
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
		const access = providerType === "radius" ? self.registry(RadiusProviderAccess) : constant(null);
		const account = self.derive(
			[row, loaded, models, access],
			([{ rows }, name, shipped, radius]): Account | null => {
				const found = rows[0];
				if (found === undefined || found.providerType !== providerType || name === null || shipped === null)
					return null;
				// Signed out: neither the picker nor a worker's definition lookup offers a linked model.
				if (found.source.kind === "radius" && radius?.status !== "signedIn") return null;
				const { models: definitions, infos } = shipped.cut(
					found.models === null ? undefined : new Set(found.models),
				);
				return { providerType, providerName: shipped.providerName, models: definitions, infos };
			},
		);
		return { account };
	});
}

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
 * One registry entry's models, shared by every account of its provider: pi-ai's models read once, each one's plain
 * definition and summary made at the first cut that has it.
 */
class Shipped {
	readonly providerName: string;
	readonly #models: readonly Model<Api>[];
	readonly #made = new Map<string, { readonly definition: JsonValue; readonly info: ModelInfo }>();

	constructor(providerName: string, models: readonly Model<Api>[]) {
		this.providerName = providerName;
		this.#models = models;
	}

	/** The models whose ids `has` holds (every one without it), in the provider's order. */
	cut(has: ReadonlySet<string> | undefined): { models: JsonValue[]; infos: ModelInfo[] } {
		const models: JsonValue[] = [];
		const infos: ModelInfo[] = [];
		for (const model of this.#models) {
			if (has !== undefined && !has.has(model.id)) continue;
			let made = this.#made.get(model.id);
			if (made === undefined) {
				made = { definition: plain(model), info: modelInfo(model) };
				this.#made.set(model.id, made);
			}
			models.push(made.definition);
			infos.push(made.info);
		}
		return { models, infos };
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
	const account = (await ctx.get(ModelProviderAccount, { provider, providerType })).account.value;
	const at = account?.infos.findIndex((info) => info.model === model) ?? -1;
	// The account's definitions are plain JSON (`plain` made them so; `unknown` in the schema).
	return account === null || at < 0 ? undefined : (account.models[at] as JsonValue);
}

/** `model` (pi-ai's definition) as pickers and the Settings part show it. */
export function modelInfo({ id, name, reasoning, contextWindow, cost }: Model<Api>): ModelInfo {
	return {
		// pi-ai's model id, a model of its provider's: the id is made here.
		model: id as ModelId,
		name,
		reasoning,
		contextWindow,
		cost: { input: cost.input, output: cost.output, cacheRead: cost.cacheRead, cacheWrite: cost.cacheWrite },
	};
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

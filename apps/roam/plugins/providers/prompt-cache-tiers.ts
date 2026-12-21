// The prompt cache tiers of a model provider's models on the server (`ModelProviderPromptCache`): read from each listed
// model's pi-ai definition (`model.promptCache`), as the thing's kind gives it (`ModelDefinitions`), so any kind's
// Settings part shows the prompt cache rows exactly where its models have tiers, and Pi Roam names no provider for it.
// Read again at each change of the models, of their refresh time (a catalog refresh may change only their tiers) and
// of the kinds' definitions, none published while a read is under way; a definition that can't be read leaves the
// tiers unknown (none), reported, never a failed object. Every listed model's definition is read (copied, for a
// built-in kind's account) while a Settings part holds the object, again at each such change.

import {
	type Api,
	type Ctx,
	type FacetHost,
	type KindName,
	type Model,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type TableItem,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type ModelDefinitionSource, ModelDefinitions } from "./contract.server.ts";
import {
	type ModelInfo,
	ModelProviderPromptCache,
	type PromptCacheRetention,
	type PromptCacheTier,
	type ProviderId,
} from "./contract.ts";
import { admitSignedIn, ProviderModelRows } from "./model-provider-models.ts";

/** No tiers: none read yet, none offered, or unknown. */
const NO_TIERS: PromptCacheTier[] = [];

/** Serves `ModelProviderPromptCache` on `host`. */
export function servePromptCacheTiers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ModelProviderPromptCache,
		({ provider }, _principal, _admitted, self) => {
			const source = self.get(ProviderModelRows, { provider });
			// The thing's models read whole, as `ModelProviderModels` reads them.
			const models = self.list("models", source.rows).value;
			const things = self.get(Things, {});
			const definitions = self.registry(ModelDefinitions);
			const tiers = self.writable(NO_TIERS);
			/** The models last listed (`undefined`: none yet), and the newest reading's number: an older one is dropped. */
			let rows: readonly ModelInfo[] | undefined;
			let reading = 0;
			/** The tiers the models listed last offer, as the thing's kind defines them, published unless overtaken. */
			const read = async (ctx: Ctx<PiRoamPrincipal>) => {
				if (rows === undefined) return;
				const own = ++reading;
				// The tiers being read are unknown: none shown meanwhile.
				tiers.set(NO_TIERS);
				const found = await tiersOf(provider, rows, things, definitions.value, ctx);
				if (own === reading) tiers.set(found);
			};
			self.on(models, async ({ value }, ctx) => {
				rows = value.rows;
				await read(ctx);
			});
			// Their first values are the ones the models' first read reads: only a change reads again.
			self.on(definitions, changes(read));
			self.on(source.refreshedAt, changes(read));
			// A new composition of a configured provider's account may change a model's tiers alone (an override).
			self.on(source.defined, changes(read));
			return { tiers: self.derive([tiers], ([now]) => now) };
		},
		// As `ModelProviderModels`: the tiers carry no secret and name no workspace or thing.
		{ admit: admitSignedIn },
	);
}

/** A routine's handler calling `read` at each call but the first (the value it started on). */
function changes(
	read: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): (call: unknown, ctx: Ctx<PiRoamPrincipal>) => Promise<void> {
	let started = false;
	return async (_call, ctx) => {
		if (started) await read(ctx);
		started = true;
	};
}

/**
 * The tiers `listed`'s models offer, as `provider`'s kind defines them (`definitions`, by kind); none when a definition
 * can't be read (reported).
 */
async function tiersOf(
	provider: ProviderId,
	listed: readonly ModelInfo[],
	things: Reference<typeof Things>,
	definitions: ReadonlyMap<KindName, TableItem<ModelDefinitionSource>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<PromptCacheTier[]> {
	try {
		const kind = await things.kindOf({ thing: provider }, ctx);
		const source = kind === null ? undefined : definitions.get(kind)?.value;
		if (source === undefined) return NO_TIERS;
		const found = await Promise.all(listed.map(({ model }) => source.definition(provider, model, ctx)));
		// A kind's definitions are pi-ai's `Model` as JSON (`modelDefinition`); a model no longer offered has none.
		return tiersIn(found as (Pick<Model<Api>, "promptCache"> | undefined)[]);
	} catch (error) {
		reportError(`providers: reading the prompt cache tiers of ${provider}`, error, ctx);
		return NO_TIERS;
	}
}

/** The order of the retention tiers. */
const RETENTIONS: readonly PromptCacheRetention[] = ["short", "long"];

/** Each tier and lifetime `models` offer, once: short first, then by lifetime. */
export function tiersIn(models: readonly (Pick<Model<Api>, "promptCache"> | undefined)[]): PromptCacheTier[] {
	const tiers: PromptCacheTier[] = [];
	for (const retention of RETENTIONS) {
		const lifetimes = new Set<number>();
		for (const model of models) {
			const seconds = model?.promptCache?.[retention];
			if (seconds !== undefined) lifetimes.add(seconds);
		}
		for (const seconds of [...lifetimes].sort((a, b) => a - b)) tiers.push({ retention, seconds });
	}
	return tiers.length === 0 ? NO_TIERS : tiers;
}

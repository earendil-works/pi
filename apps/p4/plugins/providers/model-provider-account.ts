// One model provider's account on the server (`ModelProviderAccount { provider, providerType }`, p3's `LoginAccount`):
// the chat models of its account, its provider's catalog (`ProviderCatalog`: pi-ai's shipped models with pi.dev's
// newer catalog over them, live) cut to the ids its account has (its row; the cut is made from the live catalog when
// a credential is written, and applies to the catalog as it is now), as rows (`rows`, which the thing's `models` list
// reads, each change told as the splices that make it), whether they can be listed (`catalog`) and one model's
// definition by id (`definition`, for `SessionModels.definition`: the built-in kinds' `ModelDefinitions` entry). The
// object goes live with its catalog (no holder reads an account before it knows its models); a provider whose module
// won't load is told as data (`catalog` failed, no rows), so a session's list never waits for it. A catalog's models
// are shared by every account of its provider, each one's summary made once by the catalog and its plain definition
// once here, at the first account that asks for it, so a model no account uses is never copied.

import type { Api, Ctx, FacetHost, JsonValue, Model, P4Principal } from "@earendil-works/p4/v1";
import type { ModelCatalog, ModelId, ModelInfo, ProviderId, ProviderTypeId } from "./contract.ts";
import { modelDefinition } from "./model-definitions.ts";
import { modelRows } from "./model-rows.ts";
import {
	ModelProviderAccount,
	type ModelProviderRow,
	ModelProviderStore,
	ProviderCatalog,
	type ProviderCatalogModels,
} from "./own.server.ts";

/** A provider's listed catalog: each model (pi-ai's `Model`) with its summary. */
type Listed = readonly { readonly model: Model<Api>; readonly info: ModelInfo }[];

/** Serves `ModelProviderAccount` on `host`. */
export function serveModelProviderAccount(host: FacetHost<P4Principal>): void {
	host.serve(ModelProviderAccount, ({ provider, providerType }, self) => {
		const row = self.liveQuery(self.get(ModelProviderStore, {}).rows.one, { provider }, { first: 1 });
		const providerCatalog = self.get(ProviderCatalog, { providerType });
		// The ids of the row's models as a set, made again only when the row's list is another (a definition is a keyed
		// read, never a walk of the cut).
		let ids: { readonly of: readonly ModelId[]; readonly has: ReadonlySet<string> } | undefined;
		const hasOf = (of: readonly ModelId[] | null) => {
			if (of === null) return null;
			if (ids?.of !== of) ids = { of, has: new Set(of) };
			return ids.has;
		};
		// The catalog's models by id, made again only when the catalog brings another list.
		let byId: { readonly of: Listed; readonly models: ReadonlyMap<string, Model<Api>> } | undefined;
		/** The account's cut, when its row is one of `providerType` and its catalog lists models: the models and the ids. */
		const cutOf = (rows: readonly ModelProviderRow[], now: ProviderCatalogModels) => {
			const found = rows[0];
			if (found === undefined || found.providerType !== providerType || now.kind !== "listed") return undefined;
			// The catalog's models are pi-ai's `Model`s (`unknown` in its schema: `ProviderCatalog` puts them there).
			return { listed: now.models as Listed, has: hasOf(found.models) };
		};
		return {
			// A row change that keeps the cut (a refresh's status) splices nothing: the summaries are the catalog's objects.
			rows: modelRows(
				self,
				self.derive([row, providerCatalog.models], ([{ rows }, now]) => {
					const cut = cutOf(rows, now);
					return cut === undefined ? NO_MODELS : infosOf(cut.listed, cut.has);
				}),
			),
			catalog: self.derive([row, providerCatalog.models], ([{ rows }, now]): ModelCatalog => {
				const found = rows[0];
				return found?.providerType === providerType && now.kind === "failed" ? now : LISTED;
			}),
			definition: async ({ model }) => {
				const cut = cutOf(row.value.rows, providerCatalog.models.value);
				if (cut === undefined || (cut.has !== null && !cut.has.has(model))) return null;
				if (byId?.of !== cut.listed) {
					byId = { of: cut.listed, models: new Map(cut.listed.map(({ model: one }) => [one.id, one])) };
				}
				const found = byId.models.get(model);
				return found === undefined ? null : definitionOf(found);
			},
		};
	});
}

/** No account, or a provider not loaded: no models. Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** An account's models listed (its rows say which). */
const LISTED: ModelCatalog = { kind: "listed" };

/** The summaries of `listed`'s models whose ids `has` holds (every one without it), in the catalog's order. */
function infosOf(listed: Listed, has: ReadonlySet<string> | null): ModelInfo[] {
	const infos: ModelInfo[] = [];
	for (const { model, info } of listed) if (has === null || has.has(model.id)) infos.push(info);
	return infos;
}

/** Each catalog model's plain definition, made at its first use and kept while the model is. */
const DEFINITIONS = new WeakMap<Model<Api>, JsonValue>();

/** `model`'s plain definition (see `DEFINITIONS`). */
function definitionOf(model: Model<Api>): JsonValue {
	let made = DEFINITIONS.get(model);
	if (made === undefined) {
		made = modelDefinition(model);
		DEFINITIONS.set(model, made);
	}
	return made;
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

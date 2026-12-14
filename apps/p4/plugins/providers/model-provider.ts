// A built-in model provider kind on the server (`serveBuiltInKind`): its object over the model providers' store.
// `authorize` needs Use; `signInAgain` and `refreshModels` need Manage. Its `making` hook has the store keep the
// maker's own finished sign-in through Auth before the make commits.

import {
	type FacetHost,
	invalid,
	type P4Principal,
	type PersonId,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { type FlowName, flowOf } from "@earendil-works/p4/v1/auth";
import { thingServer } from "@earendil-works/p4/v1/server";
import type { ModelProviderType } from "./contract.server.ts";
import { DEFAULT_PROMPT_CACHE, type LoginSourceInfo, type ModelCatalog, type ModelProviderInfo } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	ModelProviderAccount,
	type ModelProviderRow,
	ModelProviderStore,
	ProviderCatalog,
	STORED,
} from "./own.server.ts";
import type { BuiltInModelProvider } from "./own.ts";

/** Who makes or signs in again: a person (a credential is a person's decision), by their id. */
type By = { readonly kind: string; readonly person?: PersonId };

/** Serves built-in model provider kind `Kind`, of pi-ai's provider `type` (its flow is named as the kind). */
export function serveBuiltInKind(
	host: FacetHost<P4Principal>,
	Kind: BuiltInModelProvider,
	type: ModelProviderType,
): void {
	// A model provider kind's flow is named as the kind.
	const flow = flowOf(Kind);
	thingServer(host, Kind, {
		implement: ({ thing: provider, caller, self }) => {
			const store = self.get(ModelProviderStore, {});
			const account = self.get(ModelProviderAccount, { provider, providerType: type.providerType });
			const providerCatalog = self.get(ProviderCatalog, { providerType: type.providerType });
			const row = self.liveQuery(store.rows.one, { provider }, { first: 1 });
			return {
				info: infoOf(self, row, account.catalog, type),
				// Read whole: a model list shows every model of its provider.
				models: self.list("models", account.rows).value,
				// A thing whose row is gone (removed with it a moment ago) has no source left: its stored one.
				source: self.derive([row, store.notFollowed], ([{ rows }, notFollowed]) =>
					sourceInfo(rows[0]?.source ?? STORED, notFollowed),
				),
				// Its provider's catalog's, shared by every account of the provider.
				modelsRefreshedAt: providerCatalog.refreshedAt,
				// A thing whose row is gone has the defaults left.
				promptCache: self.derive([row], ([{ rows }]) => rows[0]?.promptCache ?? DEFAULT_PROMPT_CACHE),
				refreshModels: (_args, ctx) => providerCatalog.refresh({}, ctx),
				setPromptCache: (change, ctx) => store.setPromptCache({ provider, change }, ctx),
				authorize: (_args, ctx) => store.authorize({ provider }, ctx),
				signInAgain: async ({ attempt }, ctx) => {
					// A person's own sign-in comes with no source: its credential is used as stored from now on.
					await store.replace(
						{ provider, providerType: type.providerType, person: personOf(caller, flow), flow, attempt },
						ctx,
					);
					return null;
				},
			};
		},
		/** Fixes the credential source before the make commits. */
		making: async ({ thing: provider, input, by }, ctx) => {
			const person = personOf(by, flow);
			const store = await ctx.get(ModelProviderStore, {});
			await store.create({ provider, providerType: type.providerType, person, flow, attempt: input.attempt }, ctx);
		},
		/** Removes Provider-owned metadata; the credential follows the Thing's lifecycle. */
		deleted: async (provider, ctx) => {
			await (await ctx.get(ModelProviderStore, {})).remove({ provider }, ctx);
		},
	});
}

/** Only a person supplies or replaces a model provider's credential. */
function personOf(by: By, flow: FlowName): PersonId {
	if (by.kind !== "person" || by.person === undefined) {
		throw invalid("args", `providers: a person signs in to ${flow}`, { message: messages.message("noAttempt") });
	}
	return by.person;
}

/** `source` as everyone let in sees it: a variable's with whether it is followed now (none of `notFollowed`). */
function sourceInfo(source: ModelProviderRow["source"], notFollowed: readonly string[]): LoginSourceInfo {
	if (source.kind !== "env") return source;
	return { ...source, followed: !notFollowed.includes(source.variable) };
}

/**
 * A model provider's `info`: its row (`row`: how it signed in, whether it needs sign-in again) and whether its
 * account's models can be listed (`catalog`, its account's).
 */
function infoOf(
	self: Self<P4Principal>,
	row: Watchable<{ readonly rows: readonly ModelProviderRow[] }>,
	catalog: Watchable<ModelCatalog>,
	type: ModelProviderType,
): Watchable<ModelProviderInfo> {
	return self.derive([row, catalog], ([{ rows }, models]): ModelProviderInfo => {
		const found = rows[0];
		return {
			providerType: type.providerType,
			providerName: type.name,
			method: found?.method ?? "api_key",
			// A thing whose row is gone (removed with it a moment ago) can be signed in to again only.
			status: found?.status ?? "signInAgain",
			catalog: models,
		};
	});
}

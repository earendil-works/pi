// A built-in model provider kind on the server (`serveBuiltInKind`): the kind's object over the model providers' store
// (`info` from its row and its account, `authorize` under Use, `signInAgain` under Manage) and its hooks: `making`
// adopts the maker's own finished sign-in and stores its credential through Secrets before the make commits. A thing
// learns what it is from its attempt's flow, never from a data field: each kind's hooks close over its pi-ai provider's id, the
// provider itself loaded where it is used (the store, the account).

import {
	type Ctx,
	type FacetHost,
	invalid,
	type P4Principal,
	type PersonId,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CredentialSignIns, type ModelProviderType } from "./contract.server.ts";
import { type AttemptId, type FlowName, flowOf, type ModelProviderInfo, type ProviderId } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelProviderAccount, ModelProviderStore } from "./own.server.ts";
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
			return {
				info: infoOf(self, store, account, provider, type),
				authorize: (_args, ctx) => store.authorize({ provider }, ctx),
				signInAgain: async ({ attempt }, ctx) => {
					const credential = await adopted(flow, caller, attempt, ctx);
					await store.replace({ provider, providerType: type.providerType, credential }, ctx);
					return null;
				},
			};
		},
		/** Stores the adopted credential through Secrets in Pi's fixed file vault. */
		making: async ({ thing: provider, input, by }, ctx) => {
			const credential = await adopted(flow, by, input.attempt, ctx);
			const store = await ctx.get(ModelProviderStore, {});
			await store.create({ provider, providerType: type.providerType, credential }, ctx);
		},
		/** Removes Provider-owned metadata; the credential follows the Thing's lifecycle. */
		deleted: async (provider, ctx) => {
			await (await ctx.get(ModelProviderStore, {})).remove({ provider }, ctx);
		},
	});
}

/**
 * The credential of person `by`'s own finished sign-in `attempt`, adopted (usable once): refused for anyone but a
 * person, and for a sign-in of another flow than `flow` (the kind's own).
 */
async function adopted(flow: FlowName, by: By, attempt: AttemptId, ctx: Ctx<P4Principal>): Promise<unknown> {
	if (by.kind !== "person" || by.person === undefined) {
		throw invalid("args", `providers: a person signs in to ${flow}`, { message: messages.message("noAttempt") });
	}
	const own = await ctx.get(CredentialSignIns, { person: by.person });
	const found = await own.adopt({ attempt }, ctx);
	if (found.flow !== flow) {
		throw invalid("args", `providers: a ${found.flow} sign-in can't sign in to ${flow}`, {
			message: messages.message("otherFlow"),
		});
	}
	return found.credential;
}

/**
 * Model provider `provider`'s `info`: its row (how it signed in, whether it needs sign-in again) and its account's
 * models (`ModelProviderAccount`, shared by every holder).
 */
function infoOf(
	self: Self<P4Principal>,
	store: Reference<typeof ModelProviderStore>,
	account: Reference<typeof ModelProviderAccount>,
	provider: ProviderId,
	type: ModelProviderType,
): Watchable<ModelProviderInfo> {
	const row = self.liveQuery(store.rows.one, { provider }, { first: 1 });
	return self.derive([row, account.account], ([{ rows }, now]): ModelProviderInfo => {
		const found = rows[0];
		return {
			providerType: type.providerType,
			providerName: type.name,
			method: found?.method ?? "api_key",
			// A thing whose row is gone (removed with it a moment ago) can be signed in to again only.
			status: found?.status ?? "signInAgain",
			models: now?.infos ?? [],
		};
	});
}

// A built-in model provider kind on the server (`serveBuiltInKind`): the kind's object over the model providers' store
// (`info` from its row and its account, `authorize` under Use, `signInAgain` under Manage) and its hooks: `making`
// adopts the maker's own finished sign-in of the kind's flow and stores its credential before the commit that makes
// the thing; `deleted` removes the row (a refused make, the last unlink). A thing learns what it is from its attempt's
// flow, never from a data field: each kind's hooks close over its pi-ai provider's id (decision 14), the provider
// itself loaded where it is used (the store, the account).

import {
	type Ctx,
	type FacetHost,
	invalid,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CredentialSignIns, ModelProviderAccount, ModelProviderStore } from "./contract.server.ts";
import type { BuiltInModelProvider, ModelProviderInfo } from "./contract.ts";
import type { BuiltInProvider } from "./kinds.ts";
import { messages } from "./messages.ts";

/** Who makes or signs in again: a person (a credential is a person's decision), by their id. */
type By = { readonly kind: string; readonly person?: string };

/** Serves built-in model provider kind `Kind`, of pi-ai's provider `provider` (its flow is named as the kind). */
export function serveBuiltInKind(
	host: FacetHost<P4Principal>,
	Kind: BuiltInModelProvider,
	provider: BuiltInProvider,
): void {
	thingServer(host, Kind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(ModelProviderStore, {});
			const account = self.get(ModelProviderAccount, { thing, provider: provider.id });
			return {
				info: infoOf(self, store, account, thing, provider),
				authorize: (_args, ctx) => store.authorize({ thing }, ctx),
				signInAgain: async ({ attempt }, ctx) => {
					const credential = await adopted(Kind.name, caller, attempt, ctx);
					await store.replace({ thing, provider: provider.id, credential }, ctx);
					return null;
				},
			};
		},
		/** The maker's own finished sign-in, once: its credential stored before the commit that makes the thing. */
		making: async ({ thing, input, by }, ctx) => {
			const credential = await adopted(Kind.name, by, input.attempt, ctx);
			await (await ctx.get(ModelProviderStore, {})).create({ thing, provider: provider.id, credential }, ctx);
		},
		/** Its credential goes with it (a refused make, the last unlink). `remove` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ModelProviderStore, {})).remove({ thing }, ctx);
		},
	});
}

/**
 * The credential of person `by`'s own finished sign-in `attempt`, adopted (usable once): refused for anyone but a
 * person, and for a sign-in of another flow than `flow` (the kind's own).
 */
async function adopted(flow: string, by: By, attempt: string, ctx: Ctx<P4Principal>): Promise<unknown> {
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
 * Model provider `thing`'s `info`: its row (how it signed in, whether its last refresh worked) and its account's
 * models (`ModelProviderAccount`, shared by every holder).
 */
function infoOf(
	self: Self<P4Principal>,
	store: Reference<typeof ModelProviderStore>,
	account: Reference<typeof ModelProviderAccount>,
	thing: string,
	provider: BuiltInProvider,
): Watchable<ModelProviderInfo> {
	const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
	return self.derive([row, account.account], ([{ rows }, now]): ModelProviderInfo => {
		const found = rows[0];
		return {
			provider: provider.id,
			providerName: provider.name,
			method: found?.method ?? "api_key",
			// A thing whose row is gone (removed with it a moment ago) can be signed in to again only.
			status: found?.status ?? "signInAgain",
			models: now?.infos ?? [],
		};
	});
}

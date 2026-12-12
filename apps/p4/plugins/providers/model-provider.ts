// A built-in model provider kind on the server (`serveBuiltInKind`): the kind's object over the model providers' store
// (`info` from its row and its account, `source` from its row and whether its variable is followed now, `authorize`
// under Use, `signInAgain` under Manage) and its hooks: `making` has the store keep the maker's own finished sign-in
// through Auth before the make commits. Each kind requires its own sign-in flow and fixes its pi-ai provider's id;
// the provider itself is loaded where it is used (the store, the account).

import {
	type FacetHost,
	invalid,
	type P4Principal,
	type PersonId,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { type FlowName, flowOf } from "@earendil-works/p4/v1/auth";
import { thingServer } from "@earendil-works/p4/v1/server";
import type { ModelProviderType } from "./contract.server.ts";
import type { LoginSource, LoginSourceInfo, ModelProviderInfo } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelProviderAccount, type ModelProviderRow, ModelProviderStore } from "./own.server.ts";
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
			const row = self.liveQuery(store.rows.one, { provider }, { first: 1 });
			return {
				info: infoOf(self, row, account, type),
				// A thing whose row is gone (removed with it a moment ago) has no source left: its stored one.
				source: self.derive([row, store.notFollowed], ([{ rows }, notFollowed]) =>
					sourceInfo(rows[0]?.source ?? STORED, notFollowed),
				),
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
		/** Keeps the maker's own finished sign-in before the make commits. */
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

/** Only a person makes a model provider or signs in to it again. */
function personOf(by: By, flow: FlowName): PersonId {
	if (by.kind !== "person" || by.person === undefined) {
		throw invalid("args", `providers: a person signs in to ${flow}`, { message: messages.message("noAttempt") });
	}
	return by.person;
}

/** The source of a model provider with no row. */
const STORED: LoginSource = { kind: "stored" };

/** `source` as everyone let in sees it: a variable's with whether it is followed now (none of `notFollowed`). */
function sourceInfo(source: LoginSource, notFollowed: readonly string[]): LoginSourceInfo {
	if (source.kind === "stored") return source;
	return { ...source, followed: !notFollowed.includes(source.variable) };
}

/**
 * A model provider's `info`: its row (`row`: how it signed in, whether it needs sign-in again) and its account's
 * models (`ModelProviderAccount`, shared by every holder).
 */
function infoOf(
	self: Self<P4Principal>,
	row: Watchable<{ readonly rows: readonly ModelProviderRow[] }>,
	account: Reference<typeof ModelProviderAccount>,
	type: ModelProviderType,
): Watchable<ModelProviderInfo> {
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

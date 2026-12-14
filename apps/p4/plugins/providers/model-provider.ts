// A built-in model provider kind on the server (`serveBuiltInKind`): the kind's object over the model providers' store
// (`info` from its row and its account, `source` from its row and whether its variable is followed now, `authorize`
// under Use, `signInAgain` under Manage) and its hooks: `making` has the store keep the maker's own finished sign-in
// through Auth before the make commits. Only the Radius plugin may instead link a provider to its own sign-in;
// the linked provider never takes an attempt, including from its Admin.

import {
	type FacetHost,
	forbidden,
	invalid,
	type P4Principal,
	type PersonId,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { type FlowName, flowOf } from "@earendil-works/p4/v1/auth";
import { thingServer } from "@earendil-works/p4/v1/server";
import { type ModelProviderType, RadiusProviderAccess } from "./contract.server.ts";
import type { LoginSourceInfo, ModelProviderInfo } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelProviderAccount, type ModelProviderRow, ModelProviderStore, RadiusLinks, STORED } from "./own.server.ts";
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
			const access = type.providerType === "radius" ? self.registry(RadiusProviderAccess) : undefined;
			return {
				info: infoOf(self, row, account, type),
				// A thing whose row is gone (removed with it a moment ago) has no source left: its stored one.
				source: self.derive([row, store.notFollowed], ([{ rows }, notFollowed]) =>
					sourceInfo(rows[0]?.source ?? STORED, notFollowed),
				),
				authorize: async (_args, ctx) => {
					if (row.value.rows[0]?.source.kind !== "radius") return store.authorize({ provider }, ctx);
					const radius = access?.value;
					if (radius === undefined)
						throw invalid("args", "providers: the Radius sign-in is unavailable", {
							message: messages.message("linkedRadiusSignIn"),
						});
					return radius.authorize(ctx);
				},
				signInAgain: async ({ attempt }, ctx) => {
					if (row.value.rows[0]?.source.kind === "radius") {
						throw invalid("args", "providers: a linked provider signs in through Radius", {
							message: messages.message("linkedRadius"),
						});
					}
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
			if (input.source === "radius") {
				if (by.kind !== "plugin" || type.providerType !== "radius" || input.attempt !== undefined) {
					throw forbidden("providers: only the Radius plugin may link a Radius provider", {
						message: messages.message("linkedRadius"),
					});
				}
				await (await ctx.get(RadiusLinks, {})).link({ provider, by: by.plugin }, ctx);
				return;
			}
			if (input.attempt === undefined)
				throw invalid("args", "providers: missing sign-in", { message: messages.message("noAttempt") });
			const person = personOf(by, flow);
			const store = await ctx.get(ModelProviderStore, {});
			await store.create({ provider, providerType: type.providerType, person, flow, attempt: input.attempt }, ctx);
		},
		/** Removes Provider-owned metadata; the credential follows the Thing's lifecycle. */
		deleted: async (provider, ctx) => {
			if (type.providerType === "radius") await (await ctx.get(RadiusLinks, {})).deleted({ provider }, ctx);
			else await (await ctx.get(ModelProviderStore, {})).remove({ provider }, ctx);
		},
	});
}

/** Only a person supplies or replaces a standalone provider's credential. */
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
			status: found?.source.kind === "radius" && now === null ? "signInAgain" : (found?.status ?? "signInAgain"),
			models: now?.infos ?? [],
		};
	});
}

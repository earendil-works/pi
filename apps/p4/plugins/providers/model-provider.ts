// A built-in model provider kind on the server (`serveBuiltInKind`): the kind's object over the model providers' store
// (`info` from its row and its account, `source` from its row and whether its variable is followed now, `authorize`
// under Use, `signInAgain` under Manage) and its hooks: `making` adopts the maker's own finished sign-in and stores its
// credential through Secrets before the make commits. A thing learns what it is from its attempt's flow, never from a
// data field: each kind's hooks close over its pi-ai provider's id, the provider itself loaded where it is used (the
// store, the account).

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
import { type AttemptId, type FlowName, flowOf } from "@earendil-works/p4/v1/auth";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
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
					const { credential, source } = await adopted(flow, caller, attempt, ctx);
					await store.replace({ provider, providerType: type.providerType, credential, source }, ctx);
					return null;
				},
			};
		},
		/** Stores the adopted credential through Secrets in Pi's fixed file vault. */
		making: async ({ thing: provider, input, by }, ctx) => {
			const { credential, source } = await adopted(flow, by, input.attempt, ctx);
			const store = await ctx.get(ModelProviderStore, {});
			await store.create({ provider, providerType: type.providerType, credential, source }, ctx);
		},
		/** Removes Provider-owned metadata; the credential follows the Thing's lifecycle. */
		deleted: async (provider, ctx) => {
			await (await ctx.get(ModelProviderStore, {})).remove({ provider }, ctx);
		},
	});
}

/**
 * The credential of person `by`'s own finished sign-in `attempt` and its source, adopted (usable once): refused for
 * anyone but a person, and for a sign-in of another flow than `flow` (the kind's own).
 */
async function adopted(
	flow: FlowName,
	by: By,
	attempt: AttemptId,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly credential: unknown; readonly source?: LoginSource }> {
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
	return found;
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

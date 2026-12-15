// The model providers' store on the server: an opaque Secrets token and account metadata per model provider.
// Each sign-in selects a new secret; the named query each holder reads leaves out its token. Only the server resolves
// credentials.
//
// A login following an environment variable gets its new value through `keyChanged`, which writes a new secret and
// selects it only while the row still selects the one it compared: a sign-in again or a newer value that won meanwhile
// keeps its own (never written over at the row's token: a store a reload replaced may still be writing; and a new
// secret, not a rotation, so the login's own catalog of the old key no longer counts and is fetched again). A sign-in
// again sets the source anew: a typed key's ends the following. A stored key that can't be read (a restored Pi's,
// sealed by the old machine's vault) counts as another: the login works again by itself. Keys are compared here only,
// never logged or answered; the log names the variable alone. The variables not followed now (`notFollowed`) are kept
// in memory only: the shell environment plugin's next start follows them again.
//
// A request's auth refreshes the credential under its row's lease (`stored-credential.ts`), one request at a time per
// model provider.
//
// A login's own model catalog (OpenRouter's per key, a Radius login's from its gateway: `account-catalog.ts`) is a row of
// its own table (`AccountCatalogs`), never read with the login's row: a request's auth reads the login's row, and a
// catalog can be hundreds of models. It records the secret it was fetched with (`token`) and is saved only while the
// login's row still selects that secret (`saveCatalog`); it counts only while it still does, so whatever selects a new
// one (a sign-in again, a followed variable's new key) leaves it behind without touching it, and a rotation, written at
// the same token, keeps it. Rows left behind go as the store opens and with their login. Only the login's account reads
// them (`model-provider-account.ts`), through queries of their own.

import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Credential,
	type Ctx,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	invalid,
	json,
	NO_TIME,
	nul,
	type P4Principal,
	PluginError,
	type Provider,
	query,
	reportError,
	str,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { saveSignInCredential } from "@earendil-works/p4/v1/server/auth";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { AccountCatalog } from "./catalog-models.ts";
import { type CredentialRow, ModelProviderTypes } from "./contract.server.ts";
import { type LoginSource, ModelId, type PromptCache, ProviderId, ProviderTypeId, SignInMethod } from "./contract.ts";
import {
	type CarriedLogin,
	DeviceId,
	type LoginPlace,
	ModelProviderStore,
	type ProviderSignIn,
	STORED,
} from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";
import { changedPromptCache } from "./prompt-cache.ts";
import { catalogModelsOf } from "./provider-catalog.ts";
import {
	authorizeStored,
	decodeCredential,
	modelsOf,
	nameOf,
	RELEASED,
	settleStored,
	unusable,
	writeCredential,
} from "./stored-credential.ts";
import { Turns } from "./turns.ts";

/**
 * Every model provider (`provider`: its id; `providerType`: its pi-ai provider's), how it signs in, its opaque Secrets
 * token, when its credential was last unusable (0: it works), its model ids (`null`: all of the provider's), and
 * which server host holds it for a refresh (`""`: none).
 */
export const RowsV1 = providersPlugin.table("model-providers", {
	version: 1,
	columns: {
		provider: ProviderId,
		providerType: ProviderTypeId,
		method: json(SignInMethod, { version: 1 }),
		token: str(),
		failedAt: EpochMs,
		models: json(union([arr(ModelId), nul()]), { version: 1 }),
		holder: str(),
	},
	key: ["provider"],
});

/**
 * Version 2: the environment variable its key follows (`variable`, `""`: none, the key used as stored; version 1's
 * rows have none), indexed to find a variable's logins.
 */
const RowsV2 = evolveTable(RowsV1, (t) =>
	t.add("variable", str({ default: "" })).index("by_variable", ["variable", "provider"]),
);

/**
 * Version 3: `linked` on a provider with no credential of its own (made by the Radius plugin), `signIn` only on that
 * plugin's own credential (its thing's id as `provider`). Version 4 drops both.
 */
export const RowsV3 = evolveTable(RowsV2, (t) =>
	t
		.add("linked", bool({ default: false }))
		.add("signIn", str({ default: "" }))
		.index("by_sign_in", ["signIn", "provider"]),
);

/**
 * Version 4: every row is a model provider's own login. Version 3's rows that are not (linked rows, without a token,
 * and the Radius plugin's credential, whose token is cleared here) are left without a token, which no login has: the
 * store deletes them as it opens (the Radius plugin keeps its credential itself, signed in again once).
 */
export const RowsV4 = evolveTable(RowsV3, (t) =>
	t
		.update({ where: (row) => gt(row.signIn, ""), set: { token: "" } })
		.drop("linked")
		.drop("signIn"),
);

/**
 * Version 5: its prompt cache settings (`PromptCache`): `longCache` for the long retention, `warmCache` whether a
 * session's worker keeps the cache warm; version 4's rows have the defaults (`DEFAULT_PROMPT_CACHE`).
 */
const Rows = evolveTable(RowsV4, (t) =>
	t.add("longCache", bool({ default: false })).add("warmCache", bool({ default: true })),
);

/** Each login's own model catalog (see the file's head): its model provider, the secret it was fetched with, the catalog. */
const AccountCatalogs = providersPlugin.table("account-catalogs", {
	version: 1,
	columns: { provider: ProviderId, token: str(), catalog: json(AccountCatalog, { version: 1 }) },
	key: ["provider"],
});

/** This Pi's device id (`device`), one row (`slot` `"pi"`), made by the first sign-in that needs it. */
const Device = providersPlugin.table("device", {
	version: 1,
	columns: { slot: str(), device: DeviceId },
	key: ["slot"],
});

/** The one device row's slot. */
const PI_SLOT = "pi";

/** Serves `ModelProviderStore` on `host`. */
export function serveModelProviderStore(host: FacetHost<P4Principal>): void {
	host.serve(
		ModelProviderStore,
		(_params, self) => {
			const rows = self.table(Rows);
			const catalogs = self.table(AccountCatalogs);
			const device = self.table(Device);
			const types = self.registry(ModelProviderTypes);
			const runtime = self.registry(ServerRuntime);
			const secrets = self.get(Secrets, {});
			self.open(
				async (ctx) => {
					// Every secret of a provider but its own goes (one a sign-in cancelled meanwhile put too); a row without
					// a token is one of version 3's that was no login (see `RowsV4`), its secrets not the store's.
					const noLogins: ProviderId[] = [];
					for await (const { provider, token } of rows.rows(query(Rows), ctx)) {
						if (token === "") noLogins.push(provider);
						else await secrets.keepOnly({ thing: provider, tokens: [token] }, ctx);
					}
					if (noLogins.length > 0) {
						await self.tx(async (tx) => {
							for (const provider of noLogins) tx.delete(rows, { provider });
						}, ctx);
					}
					// A catalog left behind (of a secret no longer selected, or of a login gone) goes: a login's own few.
					const stale: ProviderId[] = [];
					for await (const { provider, token } of catalogs.rows(query(AccountCatalogs), ctx)) {
						if ((await read(provider, ctx))?.token !== token) stale.push(provider);
					}
					if (stale.length > 0) {
						await self.tx(async (tx) => {
							for (const provider of stale) tx.delete(catalogs, { provider });
						}, ctx);
					}
				},
				() => {},
			);
			/** The variables not followed now, as the follower last said. */
			const notFollowed = self.writable<string[]>([]);
			const turns = new Turns();
			/** One new value of a variable at a time, by variable: the last one handed is the one kept. */
			const changes = new Turns();
			const read = (provider: ProviderId, context: Context) =>
				self.tx((tx: Tx) => tx.get(rows, { provider }), context);
			type ProviderRow = NonNullable<Awaited<ReturnType<typeof read>>>;
			/** pi-ai's provider `providerType`, loaded at its first use (the registry's entry keeps it). */
			const providerOf = async (providerType: ProviderTypeId): Promise<Provider> => {
				const found = types.value.get(providerType)?.value;
				if (found === undefined) {
					throw new PluginError(providersPlugin.id("unknown"), `providers: no provider ${providerType} here`);
				}
				try {
					return await found.load();
				} catch {
					throw new PluginError(providersPlugin.id("provider-failed"), "providers: its provider could not load");
				}
			};
			/** Model provider `provider`'s row as `authorizeStored` and `settleStored` change it. */
			const credentialRow = (provider: ProviderId): CredentialRow => {
				const { host } = runtime.value;
				return {
					secrets,
					host,
					step: (decide, context) =>
						self.tx(async (tx) => {
							const found = await tx.get(rows, { provider });
							const { change, answer } = decide(found && { ...found, thing: provider });
							if (change !== undefined) tx.update(rows, { provider }, change);
							return answer;
						}, context),
					settleLater: (token, change) =>
						host.root(
							async (ctx) =>
								(await ctx.get(ModelProviderStore, {})).settle({ provider, expectedToken: token, change }, ctx),
							BACKGROUND_CONTEXT,
						),
					// Read at a rotation only: its row says which provider's catalog.
					models: async (ctx) => {
						const found = await read(provider, ctx);
						return found === undefined ? [] : catalogModelsOf(found.providerType, ctx);
					},
				};
			};
			/**
			 * Replaces model provider `provider`'s key with `key` when it still follows `variable` and holds another key: as a
			 * new secret (`renew`), selected only while the row still selects the one compared, so a sign-in again that
			 * selected a new one meanwhile wins; a new secret, not a rotation, so the login's own catalog (of the old key) no
			 * longer counts and is fetched again. A key that can't be read (missing, unreadable: a restored Pi's, sealed by
			 * the old machine's vault) counts as another, so the login works again by itself. Whether it did.
			 */
			const keepKey = async (provider: ProviderId, variable: string, key: string, context: Context) => {
				const row = await read(provider, context);
				if (row?.variable !== variable) return false;
				const next: Credential = { type: "api_key", key };
				let same: boolean;
				try {
					same = await withSecret(
						secrets,
						{ thing: provider, token: row.token },
						(bytes) => {
							const stored = decodeCredential(bytes);
							return stored.type === "api_key" && stored.key === key;
						},
						context,
					);
				} catch (error) {
					if (!unusable(error)) throw error;
					return renew(row, next, context);
				}
				if (same) return false;
				// Never written over at the row's token: a store this one replaced (a reload) may still be writing there.
				return renew(row, next, context);
			};
			/**
			 * Selects a new secret holding `next` for `row`'s model provider while it still selects `row.token` and follows
			 * `row.variable` (whoever selected another meanwhile, a sign-in again or a newer rotation, keeps it), working
			 * again (`failedAt` cleared); the replaced one removed, or the new one when it lost. Whether it did.
			 */
			const renew = async (row: ProviderRow, next: Credential, context: Context) => {
				const { provider } = row;
				const token = await writeCredential(next, (value) => secrets.put({ thing: provider, value }, context));
				const selected = await self.tx(async (tx) => {
					const now = await tx.get(rows, { provider });
					if (now?.token !== row.token || now.variable !== row.variable) return false;
					tx.update(rows, { provider }, { token, failedAt: NO_TIME, ...RELEASED });
					return true;
				}, context);
				// Cleanup can't undo the selection; reopening the store reconciles a secret left over.
				await secrets.remove({ thing: provider, token: selected ? row.token : token }, context).catch(() => {});
				return selected;
			};
			const signedIn = async (providerType: ProviderTypeId, credential: Credential, ctx: Ctx<P4Principal>) => {
				const pi = await providerOf(providerType);
				let models: ModelId[] | null;
				try {
					models = await modelsOf(pi, credential, () => catalogModelsOf(providerType, ctx));
				} catch {
					throw new PluginError(
						providersPlugin.id("models-failed"),
						"providers: its provider could not tell its models",
					);
				}
				return { method: credential.type, models, failedAt: NO_TIME, ...RELEASED };
			};
			/** Saves a finished sign-in and selects it in this writer. A replace may not recreate a missing row. */
			const selectSignIn = async (
				mode: "create" | "replace",
				{ provider, providerType, person, attempt, flow }: ProviderSignIn,
				context: Ctx<P4Principal>,
			) => {
				const allowed = (row: ProviderRow | undefined) =>
					mode === "create" ? row === undefined : row?.providerType === providerType;
				const refused = () =>
					invalid(
						"args",
						mode === "create"
							? "providers: this model provider already has a credential"
							: "providers: this model provider cannot sign in again",
					);
				if (!allowed(await read(provider, context))) throw refused();
				const { token, metadata, source } = await saveSignInCredential(
					{ person, attempt, flow, thing: provider, binding: "unbound" },
					// The matched provider flow supplies pi-ai's credential, including account-specific fields.
					async (credential) => ({
						value: credential,
						metadata: await signedIn(providerType, credential as Credential, context),
					}),
					context,
				);
				const selected = await self.tx(async (tx) => {
					const row = await tx.get(rows, { provider });
					if (!allowed(row)) return false;
					const updated = { token, ...metadata, variable: variableOf(source) };
					if (mode === "create") tx.put(rows, { provider, providerType, ...updated });
					else tx.update(rows, { provider }, updated);
					// The displaced token is the one we saw in this transaction, not the one before the vault write.
					return { previous: row?.token };
				}, context);
				// An interrupted call can have committed. Only an explicit refusal deletes the candidate here;
				// reopening the store reconciles against the actual selection.
				if (selected === false) {
					await secrets.remove({ thing: provider, token }, context).catch(() => undefined);
					throw refused();
				}
				if (selected.previous !== undefined) {
					await secrets.remove({ thing: provider, token: selected.previous }, context).catch(() => undefined);
				}
				return null;
			};
			/**
			 * Model provider `provider`'s credential at `token`, for a restore's carry-over; `undefined` when it can't be
			 * used here: missing, unreadable, no longer bound, or sealed with a key this machine lacks (a restored Pi's).
			 */
			const readable = async (provider: ProviderId, token: string, context: Context) => {
				try {
					return await withSecret(secrets, { thing: provider, token }, decodeCredential, context);
				} catch (error) {
					if (unusable(error) || valueUnavailable(error)) return undefined;
					throw error;
				}
			};
			return {
				notFollowed: self.derive([notFollowed], ([variables]) => variables),
				rows: self.queries(
					rows,
					{
						map: ({ provider, providerType, method, failedAt, models, variable, longCache, warmCache }) => ({
							provider,
							providerType,
							method,
							status: failedAt > 0 ? ("signInAgain" as const) : ("signedIn" as const),
							models,
							source: variable === "" ? STORED : { kind: "env" as const, variable },
							promptCache: promptCacheOf(longCache, warmCache),
						}),
						// The Secrets token is never read for the many holders of a model provider.
						reads: [
							"provider",
							"providerType",
							"method",
							"failedAt",
							"models",
							"variable",
							"longCache",
							"warmCache",
						],
					},
					{
						// The key.
						one: ({ provider }: { provider: ProviderId }) =>
							query(Rows).where((row) => eq(row.provider, provider)),
						// Index `by_variable`: the rows following a variable, by variable then provider.
						following: (_args: Record<string, never>) =>
							query(Rows)
								.where((row) => gt(row.variable, ""))
								.orderBy((row) => row.variable)
								.orderBy((row) => row.provider),
					},
				),
				create: (signIn, ctx) => selectSignIn("create", signIn, ctx),
				replace: (signIn, ctx) => selectSignIn("replace", signIn, ctx),
				setPromptCache: ({ provider, change }, ctx) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row === undefined) throw invalid("args", `providers: no model provider ${provider}`);
						const changed = changedPromptCache(promptCacheOf(row.longCache, row.warmCache), change);
						tx.update(rows, { provider }, { longCache: changed.retention === "long", warmCache: changed.warm });
						return changed;
					}, ctx),
				remove: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						tx.delete(rows, { provider });
						tx.delete(catalogs, { provider });
						return null;
					}, ctx),
				tokens: self.queries(
					rows,
					// One holder (the login's account): which secret the login selects, so which catalog counts.
					{ map: ({ provider, token }) => ({ provider, token }), reads: ["provider", "token"] },
					{
						// The key.
						one: ({ provider }: { provider: ProviderId }) =>
							query(Rows).where((row) => eq(row.provider, provider)),
					},
				),
				catalogs: self.queries(
					catalogs,
					{ map: ({ provider, token, catalog }) => ({ provider, token, catalog }) },
					{
						// The key.
						one: ({ provider }: { provider: ProviderId }) =>
							query(AccountCatalogs).where((row) => eq(row.provider, provider)),
					},
				),
				authorize: ({ provider }, ctx) =>
					turns.run(provider, async () => {
						const row = await read(provider, ctx);
						if (row === undefined) throw invalid("args", `providers: no model provider ${provider}`);
						const pi = await providerOf(row.providerType);
						return authorizeStored({ ...row, thing: provider }, pi, credentialRow(provider), ctx);
					}),
				saveCatalog: ({ provider, token, catalog }, ctx) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row?.token !== token) return false;
						tx.put(catalogs, { provider, token, catalog });
						return true;
					}, ctx),
				settle: ({ provider, expectedToken, change }, ctx) =>
					settleStored(credentialRow(provider), expectedToken, change, ctx),
				keyChanged: ({ variable, key }, ctx) =>
					changes.run(variable, async () => {
						const providers: ProviderId[] = [];
						// Index `by_variable`: the variable fixed.
						for await (const { provider } of rows.rows(
							query(Rows).where((row) => eq(row.variable, variable)),
							ctx,
						)) {
							providers.push(provider);
						}
						let changed = false;
						let failed = false;
						for (const provider of providers) {
							try {
								if (await keepKey(provider, variable, key, ctx)) changed = true;
							} catch (error) {
								// A sign-in again that won meanwhile keeps its own credential: nothing to report then.
								const now = await read(provider, ctx).catch(() => undefined);
								if (now?.variable === variable) {
									failed = true;
									reportError(
										`providers: model provider ${provider}: its key from ${variable} was not replaced`,
										nameOf(error),
										ctx,
									);
								}
							}
						}
						if (changed) console.info(`providers: ${variable} changed`);
						return { changed, failed };
					}),
				setNotFollowed: async ({ variables }) => {
					// The same variables again keep the value, so no source derives again.
					const now = notFollowed.value;
					const same = now.length === variables.length && variables.every((variable) => now.includes(variable));
					if (!same) notFollowed.set(variables);
					return null;
				},
				device: (_args, ctx) =>
					self.tx(async (tx) => {
						const found = await tx.get(device, { slot: PI_SLOT });
						if (found !== undefined) return found.device;
						// A new device id, made here once per Pi.
						const made = uuidv7() as DeviceId;
						tx.put(device, { slot: PI_SLOT, device: made });
						return made;
					}, ctx),
				logins: async ({ among }, ctx) => {
					const found: CarriedLogin[] = [];
					for (const provider of among) {
						const row = await read(provider, ctx);
						if (row === undefined || row.token === "") continue;
						const credential = await readable(provider, row.token, ctx);
						if (credential === undefined) continue;
						found.push({ provider, providerType: row.providerType, variable: row.variable, credential });
					}
					return found;
				},
				placeOf: async ({ providerType, variable, credential, among, match }, ctx) => {
					// `logins` of the old Pi answered it: a credential its vault held, so pi-ai's (the carry-over sealed it
					// on the way, the schema only says JSON).
					const carried = credential as Credential;
					let place: LoginPlace = { kind: "none" };
					let sameLogin: ProviderId | undefined;
					// The whole table, in key order: a Pi's model providers are few, and none is indexed by provider type.
					for await (const row of rows.rows(query(Rows), ctx)) {
						if (row.providerType !== providerType || !among.includes(row.provider)) continue;
						const stored = row.token === "" ? undefined : await readable(row.provider, row.token, ctx);
						if (stored !== undefined) {
							if (!sameCredential(stored, carried)) continue;
							if (row.variable === variable) return { kind: "holds", provider: row.provider };
							// The same login from another source: it takes the carried one's (not matching `variable`).
							if (match !== "variable") sameLogin ??= row.provider;
							continue;
						}
						// The first that can't be used (matching `variable` or `own`, only one following the same
						// variable), unless a later one follows the same variable.
						const sameVariable = row.variable === variable && variable !== "";
						if ((place.kind === "none" && match === "any") || sameVariable) {
							place = { kind: "signInAgain", provider: row.provider };
						}
					}
					return sameLogin === undefined ? place : { kind: "signInAgain", provider: sameLogin };
				},
			};
		},
		{ untraced: true },
	);
}

/** A row's prompt cache settings, from its columns. */
function promptCacheOf(longCache: boolean, warmCache: boolean): PromptCache {
	return { retention: longCache ? "long" : "short", warm: warmCache };
}

/** The column of `source`: its variable, `""` for a credential used as stored (also absent: a sign-in's own). */
function variableOf(source: LoginSource | undefined): string {
	return source?.kind === "env" ? source.variable : "";
}

/**
 * Whether two credentials are the same login: the same API key with the same provider-scoped settings (`env`: an AWS
 * profile, a Cloudflare account; Bedrock's profiles hold no key), or the same OAuth refresh token (an OAuth login's
 * access token changes at each refresh). An OAuth credential without a refresh token (OpenRouter's: its access token
 * is a lasting key) compares by its access token. Field by field, never serialized.
 */
function sameCredential(a: Credential, b: Credential): boolean {
	if (a.type === "api_key") return b.type === "api_key" && a.key === b.key && sameEnv(a.env ?? {}, b.env ?? {});
	if (b.type !== "oauth") return false;
	if (a.refresh !== "" || b.refresh !== "") return a.refresh === b.refresh;
	return a.access === b.access;
}

/** Whether two credentials' provider-scoped settings hold the same values under the same names. */
function sameEnv(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
	const names = Object.keys(a);
	return (
		names.length === Object.keys(b).length && names.every((name) => Object.hasOwn(b, name) && a[name] === b[name])
	);
}

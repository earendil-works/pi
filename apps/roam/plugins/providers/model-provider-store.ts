// The model providers' store on the server: an opaque Secrets token and account metadata per model provider.
// Each sign-in selects a new secret; the named query each holder reads leaves out its token. Only the server resolves
// credentials.
//
// A request's auth refreshes the credential under its row's lease (`stored-credential.ts`), one request at a time per
// model provider.
//
// A login's own model catalog (OpenRouter's per key, a Radius login's from its gateway: `account-catalog.ts`) is a row of
// its own table (`AccountCatalogs`), never read with the login's row: a request's auth reads the login's row, and a
// catalog can be hundreds of models. It records the key source it was fetched with (`token`: the secret, or the
// digest of an owner's key value or a file's key with its address, never its text) and is saved only while the provider still
// uses that source (`saveCatalog`); it counts only while it still does, so whatever selects a new one (a sign-in
// again, a new key value) leaves it behind without touching it, and a rotation, written at
// the same token, keeps it. Rows left behind go as the store opens and with their login. Only the login's account reads
// them (`model-provider-account.ts`), through queries of their own.
//
// An app-made model provider's configuration is a row of its own table (`Configs`): each setter changes it in one
// transaction, checked whole (`checkConfig`) before it commits, under a new revision (what an edit, a sign-in at it and
// an owner's value bind to). A stored credential is for the route it was signed in at (`signedFor`): a change of the
// route clears it, and a request refuses one whose route differs. A key comes from Secrets (`keyFrom` `secret`), from
// an owner's key value ("$NAME" or "!command": its text in `keyValue`, resolved per request, `provider-request.ts`), or
// from nowhere (`none`). What went wrong resolving a request's key or header is kept in memory (`problems`), dropped by
// any change of its key or configuration.

import {
	arr,
	awaitWithContext,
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
	map,
	NO_TIME,
	nul,
	opt,
	type PiRoamPrincipal,
	PluginError,
	type Provider,
	query,
	type Reference,
	str,
	type Tx,
	union,
	unknown,
	until,
	uuidv7,
	withAbortSignal,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { configFile, ServerRuntime, staleConfig } from "@earendil-works/pi-roam/v1/server";
import { saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { AccountCatalog } from "./catalog-models.ts";
import { type CheckKind, checkConfig } from "./check-config.ts";
import { isReference, parseConfigValue, variablesOf } from "./config-value.ts";
import { type CredentialRow, ModelProviderTypes } from "./contract.server.ts";
import {
	COMPATIBLE_TYPE,
	type ConfigRevision,
	type KeyProblem,
	ModelId,
	NO_CONFIG,
	type PromptCache,
	ProviderId,
	ProviderTypeId,
	type RequestAuth,
	SignInMethod,
} from "./contract.ts";
import { isKeyValueSource, keyDigest, keySourceOf } from "./key-source.ts";
import { messages } from "./messages.ts";
import { ModelsFile } from "./models-file.ts";
import {
	type CarriedLogin,
	DeviceId,
	type EffectiveSetup,
	type KeyFrom,
	type LoginPlace,
	ModelProviderAccount,
	ModelProviderStore,
	ProviderSetup,
	type ProviderSignIn,
	ProviderVariables,
	Route,
	type StoredConfig,
	StoredHeader,
} from "./own.server.ts";
import { NOT_OFFERED, REQUEST_BUDGET_MS } from "./own.ts";
import { providersPlugin } from "./plugin.ts";
import { changedPromptCache } from "./prompt-cache.ts";
import { apisOf } from "./provider-apis.ts";
import { catalogModelsOf } from "./provider-catalog.ts";
import {
	configRoute,
	DEFAULT_ROUTE,
	emptyConfig,
	entryOf,
	fileKeyOf,
	patchedConnection,
	piecesOf,
	sameRoute,
	setupRevision,
	withHeader,
	withModel,
	withOverride,
} from "./provider-config.ts";
import {
	configuredHeaders,
	keyAuth,
	problemRefusal,
	refusal,
	resolveHeaders,
	resolveValue,
	withConfiguredAuth,
} from "./provider-request.ts";
import { type SetupIndex, setupIndex, signedForHere } from "./setup-index.ts";
import {
	authorizeStored,
	decodeCredential,
	modelsOf,
	needsSignIn,
	RELEASED,
	settleStored,
	unusable,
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
 * rows have none), indexed to find a variable's logins. Version 7 drops it.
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
export const RowsV5 = evolveTable(RowsV4, (t) =>
	t.add("longCache", bool({ default: false })).add("warmCache", bool({ default: true })),
);

/**
 * Version 6: where the key comes from when not from Secrets (`keyFrom`: `secret`, version 5's rows; `config-value`, an
 * owner's "$NAME" or "!command" in `keyValue`, its text; `none`), indexed to find the key values to follow; and the
 * route a stored credential was signed in for (`signedFor`; absent: the default route, which every version 5
 * credential had).
 */
export const RowsV6 = evolveTable(RowsV5, (t) =>
	t
		.add("keyFrom", str<KeyFrom>({ default: "secret" }))
		.add("keyValue", str({ default: "" }))
		.add("signedFor", opt(json(Route, { version: 1 })))
		.index("by_key_from", ["keyFrom", "provider"]),
);

/**
 * Version 7: no login follows a variable: `variable` goes with its index `by_variable`, and a login that followed one
 * keeps the key it last took, used as stored from now on.
 */
export const Rows = evolveTable(RowsV6, (t) => t.drop("variable"));

/**
 * An app-made provider's configuration (a kept one's is its file entry): JSON records, checked at each write by
 * `checkConfig`; `revision` a uuidv7 per write (the JSON editor, Sign in and owners' values bind to it); `hasValues`
 * whether a header is an owner's value, indexed so the variables to follow are a keyed read.
 */
const Configs = providersPlugin.table("configs", {
	version: 1,
	columns: {
		provider: ProviderId,
		connection: json(map(unknown()), { version: 1 }),
		headers: json(arr(StoredHeader), { version: 1 }),
		models: json(arr(map(unknown())), { version: 1 }),
		overrides: json(map(map(unknown())), { version: 1 }),
		// A table column takes no length bound: `ConfigRevision` without its `max`.
		revision: str<ConfigRevision>(),
		hasValues: bool(),
	},
	key: ["provider"],
	indexes: { by_values: ["hasValues", "provider"] },
});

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
export function serveModelProviderStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ModelProviderStore,
		(_params, self) => {
			const rows = self.table(Rows);
			const configs = self.table(Configs);
			const file = configFile(self, ModelsFile);
			const catalogs = self.table(AccountCatalogs);
			const device = self.table(Device);
			const types = self.registry(ModelProviderTypes);
			const runtime = self.registry(ServerRuntime);
			const secrets = self.get(Secrets, {});
			self.open(
				async (ctx) => {
					// Every secret of a provider but its own goes (one a sign-in cancelled meanwhile put too); a provider whose
					// key is not a stored one keeps none. A stored key's row without a token is one of version 3's that was
					// no login (see `RowsV4`), its secrets not the store's.
					const noLogins: ProviderId[] = [];
					for await (const { provider, token, keyFrom } of rows.rows(query(Rows), ctx)) {
						if (token !== "") await secrets.keepOnly({ thing: provider, tokens: [token] }, ctx);
						else if (keyFrom === "secret") noLogins.push(provider);
						else await secrets.keepOnly({ thing: provider }, ctx);
					}
					if (noLogins.length > 0) {
						await self.tx(async (tx) => {
							for (const provider of noLogins) {
								tx.delete(rows, { provider });
								tx.delete(configs, { provider });
							}
						}, ctx);
					}
					// A catalog left behind (of a secret no longer selected, or of a login gone) goes: a login's own few. One
					// of a key value or a file's key stays while its login is there: its account shows it only while that is
					// still the key (the setup it needs isn't read before the store opens).
					const stale: ProviderId[] = [];
					for await (const { provider, token } of catalogs.rows(query(AccountCatalogs), ctx)) {
						const row = await read(provider, ctx);
						if (row === undefined || (!isKeyValueSource(token) && row.token !== token)) stale.push(provider);
					}
					if (stale.length > 0) {
						await self.tx(async (tx) => {
							for (const provider of stale) tx.delete(catalogs, { provider });
						}, ctx);
					}
				},
				() => {},
			);
			/** What went wrong at each provider's last request, as `problems` answers it (memory only). */
			const problems = self.writable<Readonly<Record<string, { problem: KeyProblem; revision: ConfigRevision }>>>(
				{},
			);
			const turns = new Turns();
			const read = (provider: ProviderId, context: Context) =>
				self.tx((tx: Tx) => tx.get(rows, { provider }), context);
			type ProviderRow = NonNullable<Awaited<ReturnType<typeof read>>>;
			/** A request's reading of its provider: its row, its configuration, a kept one's file key (none: `undefined`). */
			type Snapshot = {
				readonly row: ProviderRow;
				/** Its setup as a request reads it: its configuration, route, revision and models' headers. */
				readonly setup: SetupIndex;
				readonly fileKey: string | undefined;
			};
			/** A request's auth and the snapshot it was resolved from (read again after its key was resolved). */
			type Resolved = { readonly auth: RequestAuth; readonly snapshot: Snapshot };
			/** The key source a snapshot's request uses (`keySourceOf`). */
			const keySourceNow = ({ row, setup, fileKey }: Snapshot) =>
				fileKey === undefined
					? keySourceOf(row.keyFrom, row.token, keyDigest(row.keyValue), setup.route)
					: keySourceOf("file", row.token, keyDigest(fileKey), setup.route);
			/**
			 * Refuses a request whose model's definition is no longer at `binding`'s revision (`stale`), or no longer
			 * offered, as `row`'s account has it now (a back-reference, taken per call within `budget`).
			 */
			const modelAt = async (
				row: ProviderRow,
				binding: Extract<Binding, { readonly kind: "model" }>,
				budget: Context,
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const account = await awaitWithContext(
					ctx.get(ModelProviderAccount, { provider: row.provider, providerType: row.providerType }),
					budget,
				);
				const now = await account.bound({ model: binding.model }, budget);
				if (now === null) throw notOffered(row.provider, binding.model);
				if (now.revision !== binding.modelRevision) {
					throw refusal("stale", row.provider, messages.message("configStale"));
				}
			};
			/** Model provider `provider`'s stored configuration row (none: no configuration). */
			const snapshotConfig = (provider: ProviderId, context: Context) =>
				self.tx((tx: Tx) => tx.get(configs, { provider }), context);
			/** Model provider `provider`'s setup now (`ProviderSetup`: a back-reference, taken per call). */
			const setupOf = async (provider: ProviderId, ctx: Ctx<PiRoamPrincipal>) =>
				(await ctx.get(ProviderSetup, { provider })).setup.value;
			/** Refuses a commit made from models.json's state `generation` once a newer state is there. */
			const fenced = (generation: number) => {
				if (!file.current(generation)) throw staleConfig(ModelsFile.name);
			};
			/** Drops model provider `provider`'s request problem: its key or configuration changed. */
			const dropProblem = (provider: ProviderId) => {
				if (!Object.hasOwn(problems.value, provider)) return;
				const { [provider]: _dropped, ...others } = problems.value;
				problems.set(others);
			};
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
			const signedIn = async (providerType: ProviderTypeId, credential: Credential, ctx: Ctx<PiRoamPrincipal>) => {
				// A compatible endpoint's key has no pi-ai provider: its models are its configuration's.
				if (providerType === COMPATIBLE_TYPE) {
					return { method: credential.type, models: null, failedAt: NO_TIME, ...RELEASED };
				}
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
			/**
			 * Saves a finished sign-in and selects it in this writer (T1), for the route the configuration gives now
			 * (`signedFor`), while the key source is still the one read before it was saved. A replace may not recreate a
			 * missing row and needs the default route; a sign-in at a revision needs the configuration still at it.
			 */
			const selectSignIn = async (
				mode: SignInMode,
				{ provider, providerType, person, attempt, flow }: ProviderSignIn,
				context: Ctx<PiRoamPrincipal>,
			) => {
				const allowed = (row: ProviderRow | undefined) =>
					mode.kind === "create" ? row === undefined : row?.providerType === providerType;
				const refused = () =>
					invalid(
						"args",
						mode.kind === "create"
							? "providers: this model provider already has a credential"
							: "providers: this model provider cannot sign in again",
					);
				const before = await read(provider, context);
				if (!allowed(before)) throw refused();
				// A kept provider's sign-in is for its file's entry, in force and declaring no key; a make has no setup yet.
				const kept = mode.kind === "create" ? undefined : keptSetup(await setupOf(provider, context));
				if (kept?.kind === "pending") throw refusal("kept-pending", provider, kept.reason);
				if (kept !== undefined && fileKeyOf(kept) !== undefined) {
					throw refusal("key-in-file", provider, messages.message("keyInFile", ModelsFile.name));
				}
				const { token, metadata } = await saveSignInCredential(
					{ person, attempt, flow, thing: provider, binding: "unbound" },
					// The matched provider flow supplies pi-ai's credential, including account-specific fields.
					async (credential) => ({
						value: credential,
						metadata: await signedIn(providerType, credential as Credential, context),
					}),
					context,
				);
				const selected = await self.tx(async (tx): Promise<Selection> => {
					const row = await tx.get(rows, { provider });
					if (!allowed(row)) return { kind: "refused", error: refused() };
					const made = mode.kind === "create" ? mode.connection : undefined;
					const config =
						made === undefined
							? configIn(await tx.get(configs, { provider }), provider)
							: { ...emptyConfig(provider), connection: made, revision: uuidv7() as ConfigRevision };
					if (made !== undefined) tx.put(configs, { ...config, hasValues: false });
					// A kept provider's route and revision are its file entry's, the state it was read from current at the commit.
					if (kept !== undefined) tx.check(() => fenced(kept.generation));
					const route = kept === undefined ? configRoute(config) : kept.route;
					const revision = kept === undefined ? config.revision : kept.revision;
					// A sign-in again is for the default route only: a configured one signs in at the revision the person saw.
					if (mode.kind === "replace" && !sameRoute(route, DEFAULT_ROUTE)) {
						return {
							kind: "refused",
							error: refusal("sign-in-at", provider, messages.message("signInAtAddress")),
						};
					}
					const meanwhile =
						(row !== undefined && before !== undefined && !sameKeySource(row, before)) ||
						(mode.kind === "at" && revision !== mode.revision);
					if (meanwhile) return { kind: "refused", error: changedMeanwhile(provider) };
					const selection = {
						token,
						...metadata,
						keyFrom: "secret" as const,
						keyValue: "",
						...(sameRoute(route, DEFAULT_ROUTE) ? {} : { signedFor: route }),
					};
					if (row === undefined) tx.put(rows, { provider, providerType, ...selection });
					else tx.put(rows, { ...withoutRoute(row), ...selection });
					// The displaced token is the one we saw in this transaction, not the one before the vault write.
					return { kind: "selected", previous: row?.token };
				}, context);
				// An interrupted call can have committed. Only an explicit refusal deletes the candidate here;
				// reopening the store reconciles against the actual selection.
				if (selected.kind === "refused") {
					await secrets.remove({ thing: provider, token }, context).catch(() => undefined);
					throw selected.error;
				}
				if (selected.previous !== undefined && selected.previous !== "") {
					await secrets.remove({ thing: provider, token: selected.previous }, context).catch(() => undefined);
				}
				dropProblem(provider);
				return null;
			};
			/** The kind of check model provider `provider`'s configuration gets: its pi-ai provider's, or a compatible one's. */
			const checkKindOf = async (provider: ProviderId, context: Context): Promise<CheckKind> => {
				const row = await read(provider, context);
				if (row === undefined) throw noProvider(provider);
				if (row.providerType === COMPATIBLE_TYPE) return { kind: "compatible" };
				const pi = await providerOf(row.providerType);
				return { kind: "built-in", providerType: row.providerType, apis: apisOf(pi) };
			};
			/**
			 * Changes model provider `provider`'s configuration by `step` in one transaction (T2, T4a, T4b), checked whole
			 * before it commits, under a new revision; answers it as committed. A key value given (`step.keyValue`) becomes
			 * the key; a changed route clears a stored credential (`clearedKey`); either way the old secret goes after the
			 * commit.
			 */
			const configure = async (
				provider: ProviderId,
				step: ConfigStep,
				context: Ctx<PiRoamPrincipal>,
			): Promise<StoredConfig> => {
				// A kept provider's configuration is its file entry's alone.
				if (keptSetup(await setupOf(provider, context)) !== undefined) {
					throw refusal("kept-field", provider, messages.message("keptField", ModelsFile.name));
				}
				const kind = await checkKindOf(provider, context);
				const done = await self.tx(async (tx) => {
					const row = await tx.get(rows, { provider });
					if (row === undefined) throw noProvider(provider);
					const config = configIn(await tx.get(configs, { provider }), provider);
					if (step.expected !== undefined && config.revision !== step.expected) throw changedMeanwhile(provider);
					if (!step.owner && ownersOnly(row, config)) {
						throw refusal("owners-only", provider, messages.message("ownersOnly"));
					}
					const next = step.change(config);
					const checked = checkConfig(kind, entryOf(next), { kind: "app" });
					if (checked.kind === "refused") {
						throw invalid("args", `providers: ${provider}: its configuration is refused`, {
							message: checked.reason,
						});
					}
					const written: StoredConfig = { ...next, revision: uuidv7() as ConfigRevision };
					tx.put(configs, { ...written, hasValues: written.headers.some(({ kind }) => kind === "config-value") });
					if (step.keyValue !== undefined) {
						tx.put(rows, { ...clearedKey(row), keyFrom: "config-value", keyValue: step.keyValue });
						return { written, removed: row.token };
					}
					if (sameRoute(configRoute(config), configRoute(next)) || row.keyFrom !== "secret") {
						return { written, removed: "" };
					}
					tx.put(rows, clearedKey(row));
					return { written, removed: row.token };
				}, context);
				if (done.removed !== "") {
					// Cleanup can't undo the change; reopening the store reconciles a secret left over.
					await secrets.remove({ thing: provider, token: done.removed }, context).catch(() => undefined);
				}
				dropProblem(provider);
				return done.written;
			};
			/**
			 * One request's auth for model provider `provider` (`model`: its headers too; `revision`: bound to that
			 * configuration revision), within one budget for everything it waits on: its turn, variables, commands.
			 */
			const request = async (
				provider: ProviderId,
				model: ModelId | undefined,
				binding: Binding,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Resolved> => {
				const budget = withAbortSignal(AbortSignal.timeout(REQUEST_BUDGET_MS), ctx);
				// Set: `withAbortSignal` gives it one.
				const signal = budget.abortSignal!;
				try {
					return await turns.run(provider, () => resolveRequest(provider, model, binding, budget, ctx), signal);
				} catch (error) {
					if (signal.aborted && ctx.abortSignal?.aborted !== true) {
						throw refusal("key-slow", provider, messages.message("keySlow"));
					}
					throw error;
				}
			};
			/**
			 * `request`'s work in its turn: its model's definition checked (another revision is `stale`), the key and
			 * headers resolved from the row and configuration read before, then read again. Another configuration or key
			 * source (a sign-in, a new key value or header, a rotation to a new secret) resolves once more from the newest,
			 * then `key-switched`; a configuration that moves while it waits (a command running, a variable not read yet)
			 * ends that wait at once. A problem resolving is kept (`problems`) and refused.
			 */
			const resolveRequest = async (
				provider: ProviderId,
				model: ModelId | undefined,
				binding: Binding,
				budget: Context,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Resolved> => {
				for (let tries = 0; ; tries++) {
					const before = await bound(provider, binding, budget, ctx);
					// In its turn, before anything resolves: a model whose definition changed while the request waited
					// (a catalog's change alone) is refused now, never after its command ran.
					if (binding.kind === "model") await modelAt(before.row, binding, budget, ctx);
					const outcome = await untilMoved(before, budget, ctx, (step) => resolveFrom(before, model, step, ctx));
					const after = await bound(provider, binding, budget, ctx);
					if (
						outcome.kind !== "moved" &&
						sameKeySource(before.row, after.row) &&
						before.fileKey === after.fileKey &&
						before.setup.revision === after.setup.revision
					) {
						if (outcome.kind === "problem") {
							problems.set({
								...problems.value,
								[provider]: { problem: outcome.problem, revision: after.setup.revision },
							});
							throw problemRefusal(provider, outcome.problem);
						}
						dropProblem(provider);
						return { auth: outcome.auth, snapshot: after };
					}
					if (tries > 0) throw refusal("key-switched", provider, messages.message("keySwitched"));
				}
			};
			/**
			 * `step`'s outcome with a context that also ends once provider's configuration moves from `before`'s
			 * (`moved`: its waits end, a command it runs is stopped), so a wait for what the newest configuration no
			 * longer names (a header's variable withdrawn) never holds the turn; the budget's end stays the budget's.
			 */
			const untilMoved = async <T>(
				before: Snapshot,
				budget: Context,
				ctx: Ctx<PiRoamPrincipal>,
				step: (context: Context) => Promise<T>,
			): Promise<T | { readonly kind: "moved" }> => {
				const watch = withCancel(budget);
				const moved = new AbortController();
				const setup = (await awaitWithContext(ctx.get(ProviderSetup, { provider: before.row.provider }), budget))
					.setup;
				void until(setup, (now) => setupRevision(now) !== before.setup.revision, watch.context).then(
					() => moved.abort(),
					() => {},
				);
				// Set: `request` gave the budget one.
				const signal = AbortSignal.any([budget.abortSignal!, moved.signal]);
				try {
					return await step(withAbortSignal(signal, budget));
				} catch (error) {
					if (moved.signal.aborted && budget.abortSignal?.aborted !== true) return MOVED;
					throw error;
				} finally {
					watch.cancel();
				}
			};
			/**
			 * Model provider `provider`'s row and configuration (a kept one's: its file entry while in force, its key the
			 * entry's when it declares one, `fileKey`), refused `needs-model` with a configuration for a request that names
			 * no model (`binding`), and while a kept one's entry is not in force. Read before and after the key is
			 * resolved, so a configuration that lands meanwhile is caught.
			 */
			const bound = async (
				provider: ProviderId,
				binding: Binding,
				context: Context,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Snapshot> => {
				const now = await awaitWithContext(setupOf(provider, ctx), context);
				if (now.kind === "pending") throw refusal("kept-pending", provider, now.reason);
				const row = await read(provider, context);
				if (row === undefined) throw noProvider(provider);
				const setup = setupIndex(provider, now);
				if (binding.kind === "none" && setup.revision !== NO_CONFIG) {
					throw refusal("needs-model", provider, messages.message("needsModel"));
				}
				return { row, setup, fileKey: fileKeyOf(now) };
			};
			/**
			 * The auth `row` and `config` give a request for `model` (none: the provider's headers only), or the problem
			 * resolving its key or a header met.
			 */
			const resolveFrom = async (
				{ row, setup, fileKey }: Snapshot,
				model: ModelId | undefined,
				budget: Context,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<{ kind: "auth"; auth: RequestAuth } | { kind: "problem"; problem: KeyProblem }> => {
				const { provider } = row;
				// Set: `request` gave the budget one.
				const signal = budget.abortSignal!;
				let variables: Reference<typeof ProviderVariables> | undefined;
				// A back-reference (the variables follow this store): taken when a value reads one.
				const variablesNow = async () => {
					variables ??= await awaitWithContext(ctx.get(ProviderVariables, {}), budget);
					return variables;
				};
				/** One request's auth from key value `text` (a file's key, an owner's key value), or its problem. */
				const keyValueAuth = async (text: string) => {
					const key = await resolveValue(text, await variablesNow(), signal, budget);
					if (key.kind === "problem") return key;
					return {
						kind: "auth" as const,
						auth:
							row.providerType === COMPATIBLE_TYPE
								? plainKey(key.value)
								: await keyAuth(provider, await providerOf(row.providerType), key.value, signal),
					};
				};
				// The file's key, when its entry declares one, over whatever the row selects.
				const from = fileKey === undefined ? row.keyFrom : ("file" as const);
				let auth: RequestAuth;
				switch (from) {
					case "file":
					case "config-value": {
						const key = await keyValueAuth(from === "file" ? fileKey! : row.keyValue);
						if (key.kind === "problem") return { kind: "problem", problem: { in: "key", ...key.problem } };
						auth = key.auth;
						break;
					}
					case "none":
						throw needsSignIn(provider);
					case "secret":
						if (!signedForHere(setup, row.token, row.signedFor)) {
							throw refusal("address-changed", provider, messages.message("addressChanged"));
						}
						auth =
							row.providerType === COMPATIBLE_TYPE
								? await storedKey(row, budget)
								: await authorizeStored(
										{ ...row, thing: provider },
										await providerOf(row.providerType),
										credentialRow(provider),
										ctx,
										signal,
									);
						break;
				}
				const headers =
					setup.config.headers.length === 0
						? ({ kind: "headers", headers: {} } as const)
						: await resolveHeaders(setup.config.headers, await variablesNow(), signal, budget);
				if (headers.kind === "problem") return headers;
				const authHeader = setup.config.connection.authHeader === true;
				const forModel = model === undefined ? undefined : setup.modelHeaders.get(model);
				return {
					kind: "auth",
					auth: withConfiguredAuth(provider, auth, configuredHeaders(headers.headers, forModel), authHeader),
				};
			};
			/**
			 * A compatible endpoint's stored key as one request's auth: plain key auth, no refresh, no lease.
			 */
			const storedKey = async (row: ProviderRow, context: Context): Promise<RequestAuth> => {
				const credential = await withSecret(
					secrets,
					{ thing: row.provider, token: row.token },
					decodeCredential,
					context,
				).catch((error: unknown) => {
					throw unusable(error) ? needsSignIn(row.provider) : error;
				});
				// Stored data: only its flow's API key signs a compatible endpoint in.
				if (credential.type !== "api_key" || credential.key === undefined) throw needsSignIn(row.provider);
				return plainKey(credential.key);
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
				problems: self.derive([problems], ([now]) => now),
				rows: self.queries(
					rows,
					{
						map: ({
							provider,
							providerType,
							method,
							failedAt,
							models,
							longCache,
							warmCache,
							keyFrom,
							keyValue,
							signedFor,
						}) => {
							const key = keyFrom === "config-value" ? parseConfigValue(keyValue) : undefined;
							return {
								provider,
								providerType,
								method,
								status: failedAt > 0 || keyFrom === "none" ? ("signInAgain" as const) : ("signedIn" as const),
								models,
								promptCache: promptCacheOf(longCache, warmCache),
								keyFrom,
								keyVariables: key === undefined ? [] : variablesOf(key),
								keyCommand: key?.kind === "command",
								keyDigest: key === undefined ? "" : keyDigest(keyValue),
								...(signedFor === undefined ? {} : { signedFor }),
							};
						},
						// The Secrets token is never read for the many holders of a model provider; a key value's text is
						// read only to tell its variables and whether it runs a command.
						reads: [
							"provider",
							"providerType",
							"method",
							"failedAt",
							"models",
							"longCache",
							"warmCache",
							"keyFrom",
							"keyValue",
							"signedFor",
						],
					},
					{
						// The key.
						one: ({ provider }: { provider: ProviderId }) =>
							query(Rows).where((row) => eq(row.provider, provider)),
						// Index `by_key_from`: the key source fixed.
						keyValues: (_args: Record<string, never>) =>
							query(Rows)
								.where((row) => eq(row.keyFrom, "config-value"))
								.orderBy((row) => row.provider),
					},
				),
				configs: self.queries(
					configs,
					{
						map: ({ provider, connection, headers, models, overrides, revision }) => ({
							provider,
							connection,
							headers,
							models,
							overrides,
							revision,
						}),
					},
					{
						// The key.
						one: ({ provider }: { provider: ProviderId }) =>
							query(Configs).where((row) => eq(row.provider, provider)),
						// Index `by_values`: the flag fixed.
						withValues: (_args: Record<string, never>) =>
							query(Configs)
								.where((row) => eq(row.hasValues, true))
								.orderBy((row) => row.provider),
					},
				),
				setConnection: ({ provider, owner, patch }, ctx) =>
					configure(
						provider,
						{
							owner,
							change: (config) => ({ ...config, connection: patchedConnection(config.connection, patch) }),
						},
						ctx,
					),
				setHeader: ({ provider, owner, name, value }, ctx) => {
					// A plain header is a literal: a variable or a command is an owner's, set under Key.
					if (value !== null && isReference(value)) {
						throw refusal("owners-only", provider, messages.message("headerReference"));
					}
					const header = value === null ? null : ({ name, kind: "plain", value } as const);
					return configure(
						provider,
						{ owner, change: (config) => ({ ...config, headers: withHeader(config.headers, name, header) }) },
						ctx,
					);
				},
				setModel: ({ provider, owner, model, definition }, ctx) => {
					if (definition !== null && definition.id !== model) {
						throw invalid("args", `providers: ${provider}: a model's id`, {
							message: messages.message("checkModelId", model),
						});
					}
					return configure(
						provider,
						{ owner, change: (config) => ({ ...config, models: withModel(config.models, model, definition) }) },
						ctx,
					);
				},
				setOverride: ({ provider, owner, model, patch }, ctx) =>
					configure(
						provider,
						{
							owner,
							change: (config) => ({ ...config, overrides: withOverride(config.overrides, model, patch) }),
						},
						ctx,
					),
				replaceConfig: async ({ provider, owner, config: entry, revision }, ctx) => {
					// The entry as given is checked first: a piece the conversion would read as none (`models: null`) is
					// refused, never taken for an empty one.
					const checked = checkConfig(await checkKindOf(provider, ctx), entry, { kind: "app" });
					if (checked.kind === "refused") {
						throw invalid("args", `providers: ${provider}: its configuration is refused`, {
							message: checked.reason,
						});
					}
					return configure(
						provider,
						{ owner, expected: revision, change: (config) => piecesOf(config, entry) },
						ctx,
					);
				},
				setKeyValue: ({ provider, keyValue, revision }, ctx) => {
					// A literal key is typed with Sign in (into Secrets): a key value reads a variable or runs a command.
					if (!isReference(keyValue)) {
						throw refusal("key-value-literal", provider, messages.message("keyValueLiteral"));
					}
					return configure(
						provider,
						{ owner: true, expected: revision, keyValue, change: (config) => config },
						ctx,
					);
				},
				setHeaderValue: ({ provider, name, value, revision }, ctx) => {
					// A literal header is a plain one (`setHeader`): a header value reads a variable or runs a command.
					if (value !== null && !isReference(value)) {
						throw refusal("key-value-literal", provider, messages.message("keyValueLiteral"));
					}
					const header = value === null ? null : ({ name, kind: "config-value", value } as const);
					return configure(
						provider,
						{
							owner: true,
							expected: revision,
							change: (config) => ({ ...config, headers: withHeader(config.headers, name, header) }),
						},
						ctx,
					);
				},
				ownerValues: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row === undefined) throw noProvider(provider);
						const { headers } = configIn(await tx.get(configs, { provider }), provider);
						return {
							...(row.keyFrom === "config-value" ? { key: row.keyValue } : {}),
							headers: Object.fromEntries(
								headers.filter(({ kind }) => kind === "config-value").map(({ name, value }) => [name, value]),
							),
						};
					}, ctx),
				create: (signIn, ctx) => selectSignIn({ kind: "create" }, signIn, ctx),
				createKept: ({ provider, providerType }, ctx) =>
					self.tx(async (tx) => {
						// A make tried again (its commit refused after `making`) finds the row it wrote.
						if ((await tx.get(rows, { provider })) !== undefined) return null;
						tx.put(rows, { provider, providerType, ...clearedKey({}) });
						return null;
					}, ctx),
				settleKept: async ({ provider, generation, route }, ctx) => {
					const removed = await self.tx(async (tx) => {
						tx.check(() => fenced(generation));
						const row = await tx.get(rows, { provider });
						if (row === undefined || row.keyFrom !== "secret" || sameRoute(row.signedFor, route)) return "";
						tx.put(rows, clearedKey(row));
						return row.token;
					}, ctx);
					if (removed !== "") {
						// Cleanup can't undo the change; reopening the store reconciles a secret left over.
						await secrets.remove({ thing: provider, token: removed }, ctx).catch(() => undefined);
						dropProblem(provider);
					}
					return null;
				},
				createConnected: async ({ signIn, connection }, ctx) => {
					const checked = checkConfig({ kind: "compatible" }, connection, { kind: "app" });
					if (checked.kind === "refused") {
						throw invalid("args", `providers: ${signIn.provider}: its connection is refused`, {
							message: checked.reason,
						});
					}
					return selectSignIn({ kind: "create", connection }, signIn, ctx);
				},
				replace: (signIn, ctx) => selectSignIn({ kind: "replace" }, signIn, ctx),
				signInAt: ({ signIn, revision }, ctx) => selectSignIn({ kind: "at", revision }, signIn, ctx),
				setPromptCache: ({ provider, change }, ctx) =>
					self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row === undefined) throw invalid("args", `providers: no model provider ${provider}`);
						const changed = changedPromptCache(promptCacheOf(row.longCache, row.warmCache), change);
						tx.update(rows, { provider }, { longCache: changed.retention === "long", warmCache: changed.warm });
						return changed;
					}, ctx),
				remove: async ({ provider }, ctx) => {
					await self.tx(async (tx) => {
						tx.delete(rows, { provider });
						tx.delete(configs, { provider });
						tx.delete(catalogs, { provider });
					}, ctx);
					dropProblem(provider);
					return null;
				},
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
				authorize: async ({ provider }, ctx) => (await request(provider, undefined, NO_BINDING, ctx)).auth,
				request: async ({ provider, model, modelRevision }, ctx) =>
					(await request(provider, model, { kind: "model", model, modelRevision }, ctx)).auth,
				catalogAuth: async ({ provider }, ctx) => {
					const { auth, snapshot: now } = await request(provider, undefined, CURRENT, ctx);
					const { baseUrl } = now.setup.config.connection;
					return {
						auth,
						keySource: keySourceNow(now),
						...(typeof baseUrl === "string" ? { destination: baseUrl } : {}),
					};
				},
				saveCatalog: async ({ provider, token, catalog }, ctx) => {
					// The key source now: the setup read before the write's own check of the row.
					const setup = await setupOf(provider, ctx);
					return self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row === undefined || setup.kind === "pending") return false;
						const now = { row, setup: setupIndex(provider, setup), fileKey: fileKeyOf(setup) };
						if (keySourceNow(now) !== token) return false;
						tx.put(catalogs, { provider, token, catalog });
						return true;
					}, ctx);
				},
				settle: ({ provider, expectedToken, change }, ctx) =>
					settleStored(credentialRow(provider), expectedToken, change, ctx),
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
						found.push({
							provider,
							providerType: row.providerType,
							credential,
							...(row.signedFor === undefined ? {} : { signedFor: row.signedFor }),
						});
					}
					return found;
				},
				placeOf: async ({ providerType, credential, signedFor, among }, ctx) => {
					// `logins` of the old Pi answered it: a credential its vault held, so pi-ai's (the carry-over sealed it
					// on the way, the schema only says JSON).
					const carried = credential as Credential;
					const wanted = new Set(among);
					let place: LoginPlace = { kind: "none" };
					// The whole table, in key order: a Pi's model providers are few, and none is indexed by provider type.
					for await (const row of rows.rows(query(Rows), ctx)) {
						if (row.providerType !== providerType || !wanted.has(row.provider)) continue;
						// A key of another source (an owner's value) works whatever a stored credential could: never replaced.
						if (row.keyFrom === "config-value") continue;
						const stored = row.token === "" ? undefined : await readable(row.provider, row.token, ctx);
						if (stored !== undefined) {
							if (sameCredential(stored, carried) && sameRoute(row.signedFor, signedFor)) {
								return { kind: "holds", provider: row.provider };
							}
							continue;
						}
						// The first that can't be used, of the login's route and not kept (a file's entry owns its key),
						// unless a later one holds it already.
						if (place.kind !== "none" || keptSetup(await setupOf(row.provider, ctx)) !== undefined) continue;
						const config = configIn(await snapshotConfig(row.provider, ctx), row.provider);
						if (sameRoute(configRoute(config), signedFor)) {
							place = { kind: "signInAgain", provider: row.provider, revision: config.revision };
						}
					}
					return place;
				},
			};
		},
		{ untraced: true },
	);
}

/**
 * How a sign-in is selected: for a new model provider (a compatible endpoint's with its connection, its first
 * configuration), again on the default route, or at a configuration revision.
 */
type SignInMode =
	| { readonly kind: "create"; readonly connection?: Readonly<Record<string, unknown>> }
	| { readonly kind: "replace" }
	| { readonly kind: "at"; readonly revision: ConfigRevision };

/** A sign-in's selection: made (the token it displaced), or refused (with why). */
type Selection =
	| { readonly kind: "selected"; readonly previous: string | undefined }
	| { readonly kind: "refused"; readonly error: Error };

/**
 * A configuration change: who makes it (`owner`), the revision it is bound to (`expected`, none: the current one), the
 * new configuration made from the current one (`change`), and an owner's key value it sets (`keyValue`).
 */
type ConfigStep = {
	readonly owner: boolean;
	readonly expected?: ConfigRevision;
	readonly keyValue?: string;
	readonly change: (config: StoredConfig) => StoredConfig;
};

/** A stored configuration row as the configuration it is (`emptyConfig` when none). */
function configIn(
	row: (StoredConfig & { readonly hasValues: boolean }) | undefined,
	provider: ProviderId,
): StoredConfig {
	if (row === undefined) return emptyConfig(provider);
	const { hasValues: _hasValues, ...config } = row;
	return config;
}

/** Whether two rows take their key from the same place: the same source, key value and stored secret. */
function sameKeySource(
	a: { readonly keyFrom: KeyFrom; readonly keyValue: string; readonly token: string },
	b: { readonly keyFrom: KeyFrom; readonly keyValue: string; readonly token: string },
): boolean {
	return a.keyFrom === b.keyFrom && a.keyValue === b.keyValue && a.token === b.token;
}

/** Whether only owners change a provider: its key or a header is an owner's value. */
function ownersOnly(row: { readonly keyFrom: KeyFrom }, config: StoredConfig): boolean {
	return row.keyFrom === "config-value" || config.headers.some(({ kind }) => kind === "config-value");
}

/** `row` without its stored credential (T2): no key, no source, no route, no lease; a sign-in is needed. */
function clearedKey<R extends { readonly signedFor?: Route }>(row: R) {
	return {
		...withoutRoute(row),
		token: "",
		keyFrom: "none" as const,
		keyValue: "",
		failedAt: NO_TIME,
		holder: "",
		method: "api_key" as const,
		models: null,
	};
}

/** `row` without `signedFor`: a put of it clears the column. */
function withoutRoute<R extends { readonly signedFor?: Route }>(row: R): Omit<R, "signedFor"> {
	const { signedFor: _signedFor, ...rest } = row;
	return rest;
}

/** The refusal of a change made against a configuration or key that changed meanwhile. */
function changedMeanwhile(provider: ProviderId): Error {
	return refusal("changed-meanwhile", provider, messages.message("changedMeanwhile"));
}

/** The refusal of a model provider the store has no row of. */
function noProvider(provider: ProviderId): Error {
	return invalid("args", `providers: no model provider ${provider}`);
}

/**
 * What a request is bound to: no configuration (a version 4 holder's), the configuration now, or the revision of its
 * model's definition (resolved from the configuration now: one that moved without moving the model pairs with it).
 */
type Binding =
	| { readonly kind: "none" }
	| { readonly kind: "current" }
	| { readonly kind: "model"; readonly model: ModelId; readonly modelRevision: string };

/** A request bound to no configuration. Never changed. */
const NO_BINDING: Binding = { kind: "none" };

/** A request of the configuration now (an own catalog's fetch). Never changed. */
const CURRENT: Binding = { kind: "current" };

/** A request's step ended by its configuration moving. Never changed. */
const MOVED = { kind: "moved" } as const;

/** The refusal of a request for a model provider `provider` no longer offers. */
function notOffered(provider: ProviderId, model: ModelId): PluginError {
	return new PluginError(NOT_OFFERED, `providers: ${provider} offers no model ${model} here`, {
		message: messages.message("notOffered"),
	});
}

/** `setup` when it is a kept provider's (`file` or `pending`); `undefined` for an app-made one or none. */
function keptSetup(setup: EffectiveSetup) {
	return setup.kind === "file" || setup.kind === "pending" ? setup : undefined;
}

/** Key `key` as one request's plain key auth (a compatible endpoint's). */
function plainKey(key: string): RequestAuth {
	return { auth: { apiKey: key }, source: "configured key" };
}

/** A row's prompt cache settings, from its columns. */
function promptCacheOf(longCache: boolean, warmCache: boolean): PromptCache {
	return { retention: longCache ? "long" : "short", warm: warmCache };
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

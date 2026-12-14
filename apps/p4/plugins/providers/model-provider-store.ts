// The model providers' server store keeps an opaque Secrets token and account metadata per thing, including the
// Pi's own Radius sign-in. A linked provider keeps no token and only the Radius plugin authorizes it. Each sign-in
// selects a new secret; the named query each holder reads leaves out its token. Only the server resolves credentials.
//
// A login may follow an environment variable (its source, `LoginSource`; the login import makes such logins): its key
// is pi-ai's API key like a typed one, and whoever follows the variable hands its new value (`keyChanged`), which
// writes a new secret and selects it only while the row still selects the one it compared, so a sign-in again or a
// newer value that won meanwhile keeps its own (never written over at the row's token: a store a reload replaced may
// still be writing). A sign-in again sets the source anew: a typed key's ends the following. A stored key that can't be
// read (a restored Pi's, sealed by the old machine's vault) counts as another: the login works again by itself. Keys
// are compared here only, never logged or answered; the log names the variable alone. The variables whose changes are
// not picked up now (the follower's watch failed) are kept in memory (`notFollowed`), for the logins' `source`: the
// shell environment plugin's next start (a reload or the server's start) follows them again.
//
// A provider may refuse its old refresh token after rotating it. The row's lease serializes refresh across reloads, and
// background writes outlive the caller and store object. A refresh updates only the secret it leased. Its metadata
// updates and lease release count only while the row still selects that token. A lease of a server host that is gone
// holds nothing; one still running never has its refresh token sent a second time.

import {
	type Api,
	type AuthContext,
	type AuthResult,
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Credential,
	type CredentialStore,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	type Host,
	invalid,
	isChordError,
	json,
	type Model,
	NO_TIME,
	nul,
	type P4Principal,
	PluginError,
	type Provider,
	query,
	reportError,
	sleep,
	str,
	ThingId,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/p4/v1";
import { createModels, ModelsError, ServerRuntime } from "@earendil-works/p4/v1/server";
import { saveSignInCredential } from "@earendil-works/p4/v1/server/auth";
import { MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { ModelProviderTypes } from "./contract.server.ts";
import {
	type LoginSource,
	ModelId,
	type ProviderId,
	ProviderTypeId,
	type RequestAuth,
	SignInMethod,
} from "./contract.ts";
import { messages } from "./messages.ts";
import {
	type CarriedLogin,
	DeviceId,
	type LoginPlace,
	ModelProviderStore,
	type ProviderChange,
	type ProviderSignIn,
	STORED,
} from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";
import { Turns } from "./turns.ts";

/**
 * Every model provider (`provider`: its id; `providerType`: its pi-ai provider's), how it signs in, its opaque Secrets
 * token, when its credential was last unusable (0: it works), its model ids (`null`: all of the provider's), and
 * which server host holds it for a refresh (`""`: none).
 */
export const RowsV1 = providersPlugin.table("model-providers", {
	version: 1,
	columns: {
		provider: ThingId,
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
 * Version 2: the environment variable its key follows (`variable`, `""`: none, the key used as stored; rows from
 * before have none), indexed to find a variable's logins.
 */
const RowsV2 = evolveTable(RowsV1, (t) =>
	t.add("variable", str({ default: "" })).index("by_variable", ["variable", "provider"]),
);

/**
 * Version 3: `linked` on a provider with no credential of its own; `signIn` only on the Pi's own Radius thing.
 * Existing logins own their credentials, neither linked nor the Pi's own sign-in.
 */
const Rows = evolveTable(RowsV2, (t) =>
	t
		.add("linked", bool({ default: false }))
		.add("signIn", str({ default: "" }))
		.index("by_sign_in", ["signIn", "provider"]),
);

/** Index `by_sign_in`: only the Pi's own sign-in has a nonempty id. */
const radius = query(Rows)
	.where((row) => gt(row.signIn, ""))
	.orderBy((row) => row.signIn);

// The built-in pi-ai id of both the Radius thing's credential and the provider linked to it.
const RADIUS = "radius" as ProviderTypeId;

/** This Pi's device id (`device`), one row (`slot` `"pi"`), made by the first sign-in that needs it. */
const Device = providersPlugin.table("device", {
	version: 1,
	columns: { slot: str(), device: DeviceId },
	key: ["slot"],
});

/** The one device row's slot. */
const PI_SLOT = "pi";

/**
 * No ambient credentials: a model provider resolves only what it stored, never the server's environment variables or
 * files (the Pi's own keys become model providers of their own).
 */
const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

/**
 * How long a model provider needing sign-in is refused at once before one request tries again: pi-ai reports a
 * refresh refusal and a network failure alike.
 */
const RETRY_AFTER_MS = 2 * 60_000;

/** Bounds waiting for an existing refresh and sets how often the waiter checks. */
const WAIT_MS = 60_000;
const POLL_MS = 50;

/** A lease released: nobody holds the model provider. */
const RELEASED = { holder: "" } as const;

/** Whether authorization discovered that the selected credential needs sign-in again. */
type Authorization = { needsSignIn: boolean };

/** Serves `ModelProviderStore` on `host`. */
export function serveModelProviderStore(host: FacetHost<P4Principal>): void {
	host.serve(
		ModelProviderStore,
		(_params, self) => {
			const rows = self.table(Rows);
			const device = self.table(Device);
			const types = self.registry(ModelProviderTypes);
			const runtime = self.registry(ServerRuntime);
			const secrets = self.get(Secrets, {});
			self.open(
				async (ctx) => {
					// Every secret of a provider but its own goes (one a sign-in cancelled meanwhile put too).
					for await (const { provider, token, linked } of rows.rows(query(Rows), ctx)) {
						if (linked) continue;
						await secrets.keepOnly({ thing: provider, token }, ctx);
					}
				},
				() => {},
			);
			/** The variables not followed now, as the follower last said. */
			const notFollowed = self.writable<string[]>([]);
			const turns = new Turns();
			/** One new value of a variable at a time, by variable: the last one handed is the one kept. */
			const changes = new Turns();
			const read = (provider: ThingId, context: Context) => self.tx((tx: Tx) => tx.get(rows, { provider }), context);
			type ProviderRow = NonNullable<Awaited<ReturnType<typeof read>>>;
			const credentialOf = async (row: ProviderRow, authorization: Authorization, context: Context) => {
				try {
					return await withSecret(secrets, { thing: row.provider, token: row.token }, decodeCredential, context);
				} catch (error) {
					if (unusable(error)) authorization.needsSignIn = true;
					throw error;
				}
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
			/** Changes metadata only while the model provider still selects the secret the writer used. */
			const settle = (provider: ThingId, expectedToken: string, change: ProviderChange, context: Context) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { provider }))?.token !== expectedToken) return false;
					tx.update(rows, { provider }, change);
					return true;
				}, context);
			/** A rotation that outlives this store is settled by its successor, without the caller's context. */
			const ifStill = async (
				host: Host<P4Principal>,
				provider: ThingId,
				expectedToken: string,
				change: ProviderChange,
			) => {
				try {
					return await settle(provider, expectedToken, change, BACKGROUND_CONTEXT);
				} catch (error) {
					if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
					return host.root(
						async (ctx) =>
							(await ctx.get(ModelProviderStore, {})).settle({ provider, expectedToken, change }, ctx),
						BACKGROUND_CONTEXT,
					);
				}
			};
			/** Leases the selected secret, waiting for a refresh of this host (including one across reload). */
			const lease = async (provider: ThingId, expectedToken: string, context: Context) => {
				const me = runtime.value.host.incarnation;
				const until = performance.now() + WAIT_MS;
				for (;;) {
					const leased = await self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row?.token !== expectedToken) return { kind: "changed" } as const;
						if (cooling(row.failedAt)) return { kind: "cooling" } as const;
						if (row.holder === me) return { kind: "held" } as const;
						tx.update(rows, { provider }, { holder: me });
						return { kind: "leased", row } as const;
					}, context);
					if (leased.kind !== "held") return leased;
					if (performance.now() >= until) return { kind: "busy" } as const;
					await sleep(POLL_MS, context);
				}
			};
			/** The credential selected when this authorization started, read again under the lease for refresh. */
			const credentialsOf = (
				host: Host<P4Principal>,
				selected: ProviderRow,
				pi: Provider,
				authorization: Authorization,
				context: Context,
			): CredentialStore => ({
				read: async () => {
					try {
						return await credentialOf(selected, authorization, context);
					} catch (error) {
						if (authorization.needsSignIn) {
							authorization.needsSignIn = false;
							authorization.needsSignIn = await settle(
								selected.provider,
								selected.token,
								{ failedAt: epochNow() },
								context,
							);
						}
						throw error;
					}
				},
				list: async () => [{ providerId: pi.id, type: selected.method }],
				modify: async (_provider, fn) => {
					const { provider, token } = selected;
					const leased = await lease(provider, token, context);
					if (leased.kind === "cooling") {
						authorization.needsSignIn = true;
						throw new Error("providers: the credential needed sign-in a moment ago");
					}
					// Neither a superseded sign-in nor waiting too long means the account needs a sign-in.
					if (leased.kind === "changed") throw new Error("providers: the credential changed");
					if (leased.kind === "busy") throw new Error("providers: a refresh of this model provider still runs");
					let result: Credential;
					let change: ProviderChange = RELEASED;
					try {
						const current = await credentialOf(leased.row, authorization, context);
						let next: Credential | undefined;
						try {
							next = await fn(current);
						} catch (error) {
							authorization.needsSignIn = true;
							throw error;
						}
						result = next ?? current;
						if (next !== undefined) {
							const models = rotatedModels(provider, pi, next, context);
							// The caller or old store may be gone. Save a rotated refresh token before releasing its lease.
							await replaceCredential(host, leased.row, next);
							change = {
								...RELEASED,
								method: next.type,
								...(models === undefined ? {} : { models }),
								failedAt: NO_TIME,
							};
						}
					} catch (error) {
						// A failed read or refresh needs sign-in; a vault refusal only releases the lease.
						const settled = await ifStill(
							host,
							provider,
							token,
							authorization.needsSignIn ? { ...RELEASED, failedAt: epochNow() } : RELEASED,
						);
						if (!settled) authorization.needsSignIn = false;
						throw error;
					}
					if (!(await ifStill(host, provider, token, change))) {
						throw new Error("providers: the credential changed");
					}
					return result;
				},
				delete: async () => {
					throw new Error("providers: a model provider is removed through its store");
				},
			});
			/**
			 * Replaces model provider `provider`'s key with `key` when it still follows `variable` and holds another key: at
			 * the row's token, as a rotation, so a sign-in again that selected a new one meanwhile wins. A key that can't be
			 * read (missing, unreadable: a restored Pi's, sealed by the old machine's vault) counts as another: a new secret
			 * replaces it, so the login works again by itself. Whether it did.
			 */
			const keepKey = async (provider: ThingId, variable: string, key: string, context: Context) => {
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
			/**
			 * Model provider `provider`'s credential at `token`, for a restore's carry-over; `undefined` when it can't be
			 * used here: missing, unreadable, no longer bound, or sealed with a key this machine lacks (a restored Pi's).
			 */
			const readable = async (provider: ThingId, token: string, context: Context) => {
				try {
					return await withSecret(secrets, { thing: provider, token }, decodeCredential, context);
				} catch (error) {
					if (unusable(error) || lost(error)) return undefined;
					throw error;
				}
			};
			const signedIn = async (providerType: ProviderTypeId, credential: Credential) => {
				const pi = await providerOf(providerType);
				let models: ModelId[] | null;
				try {
					models = modelsOf(pi, credential);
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
					mode === "create"
						? row === undefined
						: row?.providerType === providerType && !row.linked && row.signIn === "";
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
						metadata: await signedIn(providerType, credential as Credential),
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
			return {
				notFollowed: self.derive([notFollowed], ([variables]) => variables),
				rows: self.queries(
					rows,
					{
						map: ({ provider, providerType, method, failedAt, models, variable, linked, signIn }) => ({
							provider,
							providerType,
							method,
							status: failedAt > 0 ? ("signInAgain" as const) : ("signedIn" as const),
							models,
							source: linked
								? { kind: "radius" as const }
								: variable === ""
									? STORED
									: { kind: "env" as const, variable },
							...(signIn === "" ? {} : { signIn }),
						}),
						// The Secrets token is never read for the many holders of a model provider.
						reads: ["provider", "providerType", "method", "failedAt", "models", "variable", "linked", "signIn"],
					},
					{
						radius: (_args: Record<string, never>) => radius,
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
				link: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						if (await tx.get(rows, { provider })) throw invalid("args", "providers: this login already exists");
						tx.put(rows, {
							provider,
							providerType: RADIUS,
							method: "oauth",
							linked: true,
							token: "",
							failedAt: NO_TIME,
							models: null,
							...RELEASED,
						});
						return null;
					}, ctx),
				signIn: async ({ thing: provider, token, signIn }, ctx) => {
					const previous = await self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row?.signIn === "")
							throw invalid("args", "providers: a model provider cannot own the Pi's sign-in");
						if (!row) {
							for await (const _ of tx.rows(rows, radius))
								throw invalid("args", "providers: the Pi has a Radius sign-in already");
						}
						tx.put(rows, {
							provider,
							providerType: RADIUS,
							method: "oauth",
							token,
							signIn,
							failedAt: NO_TIME,
							models: null,
							...RELEASED,
						});
						return row?.token;
					}, ctx);
					if (previous !== undefined && previous !== token)
						await secrets.remove({ thing: provider, token: previous }, ctx).catch(() => undefined);
					return null;
				},
				signOut: async (_args, ctx) => {
					const previous = await self.tx(async (tx) => {
						for await (const { provider, token } of tx.rows(rows, radius)) {
							tx.delete(rows, { provider });
							return { thing: provider, token };
						}
						return undefined;
					}, ctx);
					if (previous !== undefined) await secrets.remove(previous, ctx);
					return null;
				},
				create: (signIn, ctx) => selectSignIn("create", signIn, ctx),
				replace: (signIn, ctx) => selectSignIn("replace", signIn, ctx),
				remove: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						tx.delete(rows, { provider });
						return null;
					}, ctx),
				authorize: ({ provider, signIn }, ctx) =>
					turns.run(provider, async () => {
						const row = await read(provider, ctx);
						if (row === undefined) throw invalid("args", `providers: no model provider ${provider}`);
						if (row.linked || row.signIn !== (signIn ?? "") || cooling(row.failedAt)) throw needsSignIn(provider);
						const { host } = runtime.value;
						const pi = await providerOf(row.providerType);
						const authorization: Authorization = { needsSignIn: false };
						const models = createModels({
							credentials: credentialsOf(host, row, pi, authorization, ctx),
							authContext: NO_AMBIENT,
						});
						models.setProvider(pi);
						let result: AuthResult | undefined;
						try {
							result = await models.getAuth(pi.id);
						} catch (error) {
							reportError(`providers: model provider ${provider}: its request auth failed`, nameOf(error), ctx);
							if (authorization.needsSignIn) throw needsSignIn(provider);
							// pi-ai's OAuth refusal outside a refresh (its `toAuth` refusing a credential, one of another
							// Radius gateway, say) needs a sign-in again as a failed refresh does, while the row still
							// selects that credential (a sign-in again meanwhile is not cooled).
							if (isOAuthRefusal(error) && (await settle(provider, row.token, { failedAt: epochNow() }, ctx))) {
								throw needsSignIn(provider);
							}
							throw new PluginError(
								providersPlugin.id("auth-failed"),
								`providers: model provider ${provider}: its request auth failed`,
							);
						}
						if (result === undefined) {
							await settle(provider, row.token, { failedAt: epochNow() }, ctx);
							throw needsSignIn(provider);
						}
						// Working again without a refresh.
						if (row.failedAt > 0) await settle(provider, row.token, { failedAt: NO_TIME }, ctx);
						// Sign-out or another sign-in may have won while an unexpired bearer was being read.
						if (signIn !== undefined && (await read(provider, ctx))?.signIn !== signIn)
							throw needsSignIn(provider);
						return requestAuth(result);
					}),
				settle: ({ provider, expectedToken, change }, ctx) => settle(provider, expectedToken, change, ctx),
				keyChanged: ({ variable, key }, ctx) =>
					changes.run(variable, async () => {
						const providers: ThingId[] = [];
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
				logins: async (_args, ctx) => {
					const found: CarriedLogin[] = [];
					for await (const { provider, providerType, token, variable, linked, signIn } of rows.rows(
						query(Rows),
						ctx,
					)) {
						// Only logins of their own: a linked provider has no credential, the Radius thing's sign-in is the
						// Radius plugin's to carry.
						if (linked || signIn !== "") continue;
						const credential = await readable(provider, token, ctx);
						if (credential !== undefined)
							found.push({ provider: ownLogin(provider), providerType, variable, credential });
					}
					return found;
				},
				radiusCredential: async ({ signIn }, ctx) => {
					// Index `by_sign_in`: the Pi's own Radius row, the only one with a sign-in.
					for await (const row of rows.rows(radius, ctx)) {
						if (row.signIn !== signIn) return null;
						return (await readable(row.provider, row.token, ctx)) ?? null;
					}
					return null;
				},
				placeOf: async ({ providerType, variable, credential }, ctx) => {
					const carried = credential as Credential;
					let place: LoginPlace = { kind: "none" };
					// The whole table, in key order: a Pi's model providers are few, and none is indexed by provider type.
					for await (const row of rows.rows(query(Rows), ctx)) {
						if (row.providerType !== providerType || row.linked || row.signIn !== "") continue;
						const stored = await readable(row.provider, row.token, ctx);
						if (stored !== undefined) {
							if (sameCredential(stored, carried)) return { kind: "holds", provider: ownLogin(row.provider) };
							continue;
						}
						// The first that can't be used, unless a later one follows the same variable.
						if (place.kind === "none" || (row.variable === variable && variable !== "")) {
							place = { kind: "signInAgain", provider: ownLogin(row.provider) };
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
 * A row's thing as the model provider it is: a row with a login of its own (neither linked nor the Radius thing's
 * sign-in, which the carry-over's reads leave out) is a model provider's, made through the providers' make path.
 */
function ownLogin(provider: ThingId): ProviderId {
	return provider as ProviderId;
}

/** Saves a rotation through a fresh reference that outlives an old Providers object or cancelled caller. */
async function replaceCredential(
	host: Host<P4Principal>,
	row: { readonly provider: ThingId; readonly token: string },
	credential: Credential,
): Promise<void> {
	await host.root(async (root) => {
		const vault = await root.get(Secrets, {});
		await writeCredential(credential, (value) =>
			vault.replace({ thing: row.provider, token: row.token, value }, root),
		);
	}, BACKGROUND_CONTEXT);
}

/**
 * Whether `error` says the stored credential can't be used (missing, unreadable, not a credential), never that the
 * vault is unavailable: a sign-in again is what helps.
 */
function unusable(error: unknown): boolean {
	return (
		error instanceof PluginError &&
		(error.code === "pi.secrets.item-missing" ||
			error.code === "pi.secrets.item-unreadable" ||
			error.code === providersPlugin.id("credential-invalid"))
	);
}

/**
 * Whether two credentials are the same login: the same API key, or the same OAuth refresh token (an OAuth login's
 * access token changes at each refresh). Field by field, never serialized.
 */
function sameCredential(a: Credential, b: Credential): boolean {
	if (a.type === "api_key") return b.type === "api_key" && a.key === b.key;
	return b.type === "oauth" && a.refresh === b.refresh;
}

/** Whether `error` says the credential's secret is not bound here or its vault's key is not on this machine. */
function lost(error: unknown): boolean {
	return (
		error instanceof PluginError &&
		(error.code === "pi.secrets.access-denied" || error.code === "pi.secrets.key-missing")
	);
}

/** The column of `source`: its variable, `""` for a credential used as stored (also absent: a sign-in's own). */
function variableOf(source: LoginSource | undefined): string {
	return source?.kind === "env" ? source.variable : "";
}

const credentialDecoder = new TextDecoder("utf-8", { fatal: true });

/** Reads authenticated bytes that only this store serialized. */
function decodeCredential(value: Uint8Array): Credential {
	try {
		return JSON.parse(credentialDecoder.decode(value)) as Credential;
	} catch {
		throw new PluginError(providersPlugin.id("credential-invalid"), "providers: the stored credential is invalid");
	}
}

/** Clears the serialized credential after Secrets settles. */
async function writeCredential<T>(credential: Credential, write: (value: Uint8Array) => Promise<T>): Promise<T> {
	const value = encodeCredential(credential);
	try {
		return await write(value);
	} finally {
		value.fill(0);
	}
}

/** Bounds the byte allocation and leaves no serialized string in the waiting write. */
function encodeCredential(credential: Credential): Uint8Array {
	let text: string;
	try {
		text = JSON.stringify(credential);
	} catch {
		throw new PluginError(providersPlugin.id("credential-invalid"), "providers: the credential is not JSON");
	}
	if (Buffer.byteLength(text, "utf8") > MAX_SECRET_VALUE_BYTES) {
		throw invalid("args", "providers: the credential is too large");
	}
	return Buffer.from(text, "utf8");
}

/** The ids of the models `credential`'s account has among `pi`'s (`null`: the provider says all of them). */
function modelsOf(pi: Provider, credential: Credential): ModelId[] | null {
	if (pi.filterModels === undefined) return null;
	// pi-ai's model ids, each a model of this provider's: the ids are made here.
	return pi.filterModels(pi.getModels() as readonly Model<Api>[], credential).map(({ id }) => id as ModelId);
}

/** The models of model provider `provider`'s account after rotation. A failed cut leaves the known model list alone. */
function rotatedModels(
	provider: ThingId,
	pi: Provider,
	next: Credential,
	context: Context,
): ModelId[] | null | undefined {
	try {
		return modelsOf(pi, next);
	} catch {
		// Nothing of the thrown value: a provider's (its name, its text) may carry anything, or throw itself.
		reportError(`providers: model provider ${provider}: its models`, "its provider could not tell them", context);
		return undefined;
	}
}

/** Whether a model provider needed sign-in a moment ago: refuse it at once during the cooldown. */
function cooling(failedAt: EpochMs): boolean {
	return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;
}

/** Whether `error`, what pi-ai's `getAuth` threw, is its OAuth refusal (`ModelsError` code `oauth`). */
function isOAuthRefusal(error: unknown): boolean {
	try {
		return error instanceof ModelsError && error.code === "oauth";
	} catch {
		// A value whose field throws: no refusal.
		return false;
	}
}

/** The error of a model provider that needs a sign-in again: a fixed text, never the provider's. */
function needsSignIn(provider: ThingId): PluginError {
	return new PluginError(
		providersPlugin.id("sign-in-again"),
		`providers: model provider ${provider} needs a sign-in again`,
		{
			message: messages.message("signInFirst"),
		},
	);
}

/** pi-ai's `ModelsError` codes: fixed texts, the only part of a thrown value that is logged. */
const CODES: ReadonlySet<unknown> = new Set([
	"model_source",
	"model_validation",
	"provider",
	"stream",
	"auth",
	"oauth",
]);

/**
 * A thrown value as the log may name it: pi-ai's `ModelsError` by its code, anything else as an error. A provider's
 * error (its name, its text) may carry what its server answered, access or refresh tokens among it, and its fields may throw.
 */
export function nameOf(error: unknown): string {
	try {
		if (error instanceof ModelsError && CODES.has(error.code)) return `ModelsError(${error.code})`;
	} catch {
		// A provider's value whose field throws: named as any other.
	}
	return "an error";
}

/** pi-ai's request auth as the contract carries it: absent fields left out. */
function requestAuth({ auth, env, source }: AuthResult): RequestAuth {
	return {
		auth: {
			...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
			...(auth.headers === undefined ? {} : { headers: auth.headers }),
			...(auth.baseUrl === undefined ? {} : { baseUrl: auth.baseUrl }),
		},
		...(env === undefined ? {} : { env }),
		...(source === undefined ? {} : { source }),
	};
}

// The logins' store on the server (`LoginStore`): each login keeps an opaque Secrets token, keyed by the login's thing
// id, and resolves its credential only for request authorization and refresh. Version 3 migrates version 2's plaintext
// credential rows into the sealed file vault, then clears their credential column. A credential never leaves the
// server except as one request's auth, and a provider's error text reaches neither a caller nor the log.
//
// A refresh may rotate the refresh token: the provider then refuses the old one. So one refresh at a time per login,
// across the store's objects too (a lease in its row: after a reload the next object waits for the one before), each
// written only over the credential it read (its row's version, new at every write) and under a context that outlives
// both its caller and the store's object, so a token the provider rotated is never lost. The lease is the server
// process's (one at a time has the store) and runs out only with its refresh: a refresh still running (its provider
// may ignore the abort pi-ai gives it) never has its token sent a second time; a request waiting for it gives up after
// a while instead. A lease of a process that is gone (a restart) holds nothing; so a release that could not be
// written (the store closing) holds its login until the next start.

import {
	type Api,
	type AuthContext,
	type AuthResult,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Credential,
	type CredentialStore,
	defineTable,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	type Model,
	nul,
	opt,
	type P3Principal,
	PluginError,
	type Provider,
	query,
	reportError,
	sleep,
	str,
	type Tx,
	union,
	unknown,
} from "@earendil-works/p3/v1";
import { createModels, ModelsError, ServerRuntime } from "@earendil-works/p3/v1/server";
import { FILE_VAULT, Secrets, withSecret } from "../secrets/contract.server.ts";
import { typeModels } from "./catalog.ts";
import { CatalogStore, type LoginChange, LoginStore } from "./contract.server.ts";
import { SignInMethod } from "./contract.ts";
import type { RequestAuth } from "./kind.ts";
import { LoginProviders } from "./login-providers.ts";
import { Turns } from "./turns.ts";

/**
 * Version 1's login row: provider metadata, a plaintext credential, refresh status, account models, a credential
 * version and the process holding its refresh. Version 3 keeps the column only for evolution and writes `null` there.
 */
const LoginsV1 = defineTable("providers.logins", {
	version: 1,
	columns: {
		thing: str(),
		provider: str(),
		method: json(SignInMethod, { version: 1 }),
		credential: json(unknown(), { version: 1 }),
		failedAt: int(),
		models: json(union([arr(str()), nul()]), { version: 1 }),
		version: str(),
		holder: str(),
	},
	key: ["thing"],
});

/** Version 2: the logins of a provider found by an index (a new catalog of its type works their accounts out again). */
const LoginsV2 = evolveTable(LoginsV1, (t) => t.index("by_provider", ["provider"]));

/** Version 3: an opaque Secrets token; migrated rows clear `credential` to `null`. */
const Logins = evolveTable(LoginsV2, (t) => t.add("secret", opt(str())));

/** One-time store migrations whose irreversible cleanup still needs to finish. */
const Migrations = defineTable("providers.migrations", {
	version: 1,
	columns: { name: str() },
	key: ["name"],
});

const CREDENTIAL_MIGRATION = "credentials.v3";

/** This Pi's device id, one row (`device` `"pi"`), made by the first sign-in that needs it. */
const Device = defineTable("providers.device", {
	version: 1,
	columns: { device: str(), id: str() },
	key: ["device"],
});

/**
 * No ambient credentials: a login resolves only what it stored, never the server's environment variables or files
 * (the Pi's own keys become logins of their own).
 */
const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

const credentialEncoder = new TextEncoder();
const credentialDecoder = new TextDecoder("utf-8", { fatal: true });

/** Serializes the credential only for its bounded trip into a vault. */
function encodeCredential(credential: Credential): Uint8Array {
	return credentialEncoder.encode(JSON.stringify(credential));
}

/** Decodes bytes only this plugin serialized; a corrupt vault item fails authorization without exposing its value. */
function decodeCredential(value: Uint8Array): Credential {
	return JSON.parse(credentialDecoder.decode(value)) as Credential;
}

/**
 * How long a login whose refresh failed is refused at once before one request tries again: pi-ai reports a refusal
 * and a network failure alike, and nothing signs a login in again yet.
 */
const RETRY_AFTER_MS = 2 * 60_000;

/**
 * How long a request waits for a refresh this process runs (pi-ai's refresh times out after 15 s, unless its provider
 * ignores the abort) before it fails, on the monotonic clock; and how often it looks.
 */
const WAIT_MS = 60_000;
const POLL_MS = 50;

/** A lease released: nobody holds the login. */
const RELEASED = { holder: "" } as const;

/** What a request learned of its refresh: whether it failed (or was refused at once, after a failed one). */
type Refresh = { failed: boolean };

/** Serves `LoginStore` on `host`. */
export function serveStore(host: FacetHost<P3Principal>): void {
	host.serve(LoginStore, (_params, self) => {
		const logins = self.table(Logins);
		const migrations = self.table(Migrations);
		const device = self.table(Device);
		const providers = self.registry(LoginProviders);
		const turns = new Turns();
		// This server process: its id and its start; a process id alone comes back after a restart.
		const me = `${process.pid}@${performance.timeOrigin}`;
		const read = (thing: string, context: Context) => self.tx((tx: Tx) => tx.get(logins, { thing }), context);
		const providerOf = (id: string): Provider => {
			const found = providers.value.get(id)?.value;
			if (found === undefined) throw new PluginError("providers.unknown", `providers: no plugin offers ${id}`);
			return found;
		};
		const runtime = self.registry(ServerRuntime);
		const catalogs = self.get(CatalogStore, {});
		const secrets = self.get(Secrets, {});
		/** A row's credential from its vault, or from the version-2 column while startup migration is pending. */
		const credentialOf = async (
			row: NonNullable<Awaited<ReturnType<typeof read>>>,
			context: Context,
		): Promise<{ readonly credential: Credential; readonly revision?: string }> => {
			if (row.secret === undefined) return { credential: row.credential as Credential };
			return withSecret(
				secrets,
				{ owner: row.thing, token: row.secret },
				(value, revision) => ({ credential: decodeCredential(value), revision }),
				context,
			);
		};
		/**
		 * Provider `provider`'s chat models, for the cut to an account, and its catalog's revision: its type's catalog,
		 * the stored one laid over the shipped ones. Not read for a provider that cuts nothing (every one but Copilot):
		 * its accounts have them all.
		 */
		const offeredOf = async (provider: Provider, context: Context): Promise<Offered> => {
			if (provider.filterModels === undefined) return NOTHING_OFFERED;
			const [row] = (await catalogs.catalogs.one.page({ provider: provider.id }, 1, context)).items;
			return { models: typeModels(provider, row?.entry), revision: row?.revision ?? "" };
		};
		/**
		 * Works login `thing`'s account out again over its type's catalog as it is now, unless its credential changed
		 * meanwhile (a write of its own then cut it).
		 */
		const recutOne = async (thing: string, provider: Provider, context: Context) => {
			const offered = await offeredOf(provider, context);
			const row = await read(thing, context);
			if (row === undefined) return;
			const { credential } = await credentialOf(row, context);
			const models = rotatedModels(thing, provider, offered.models, row.models, credential, context);
			if (!sameIds(models, row.models)) await settle(thing, row.version, { models }, context);
		};
		/**
		 * After a credential write cut over `offered`: cuts it again if its type's catalog changed since (a new one may
		 * have been stored while the write ran, and its recut have read the credential before it).
		 */
		const recutIfNewer = async (thing: string, provider: Provider, offered: Offered, context: Context) => {
			if (provider.filterModels === undefined) return;
			if ((await offeredOf(provider, context)).revision !== offered.revision)
				await recutOne(thing, provider, context);
		};
		/** Puts one credential in a vault and clears the serialized bytes as soon as the vault has them. */
		const putSecret = async (thing: string, credential: Credential, vault: string, context: Context) => {
			const value = encodeCredential(credential);
			try {
				return await secrets.put({ owner: thing, vault, value }, context);
			} finally {
				value.fill(0);
			}
		};
		/** Seals every version-2 plaintext credential with the file vault's key, one independently retryable row at a time. */
		const migratePlaintext = async (context: Context): Promise<void> => {
			let pending =
				(await self.tx((tx) => tx.get(migrations, { name: CREDENTIAL_MIGRATION }), context)) !== undefined;
			let prepared = false;
			for (;;) {
				const rows = await self.tx(async (tx) => {
					const found: NonNullable<Awaited<ReturnType<typeof read>>>[] = [];
					for await (const row of tx.rows(logins, query(Logins))) if (row.secret === undefined) found.push(row);
					return found;
				}, context);
				if (rows.length > 0 && !prepared) {
					// ON, not SQLite's FAST mode: replaced credential cells are overwritten before their pages are retired.
					await runtime.value.store.read((database) => database.exec("PRAGMA secure_delete = ON"), context);
					prepared = true;
					if (!pending) {
						await self.tx(async (tx) => {
							tx.put(migrations, { name: CREDENTIAL_MIGRATION });
							return null;
						}, context);
						pending = true;
					}
				}
				let waiting = false;
				for (const row of rows) {
					// An earlier object of this process may still be refreshing it after a live apply; its rotated token wins.
					if (row.holder === me) {
						waiting = true;
						continue;
					}
					await turns.run(row.thing, async () => {
						const token = await putSecret(row.thing, row.credential as Credential, FILE_VAULT, context);
						const kept = await self.tx(async (tx) => {
							const current = await tx.get(logins, { thing: row.thing });
							if (current === undefined || current.secret !== undefined || current.version !== row.version)
								return false;
							tx.update(
								logins,
								{ thing: row.thing },
								{
									credential: null,
									secret: token,
									version: crypto.randomUUID(),
									...RELEASED,
								},
							);
							return true;
						}, context);
						if (!kept) await secrets.remove({ owner: row.thing, token }, context);
					});
				}
				if (!waiting) {
					if (pending) {
						const checkpoint = await runtime.value.store.read(async (database) => {
							await database.exec("VACUUM");
							return database.get<{ busy: number; log: number }>("PRAGMA main.wal_checkpoint(TRUNCATE)");
						}, context);
						// VACUUM can succeed while a reader pins plaintext WAL frames. Keep the marker and let onLive retry.
						if (checkpoint?.busy !== 0 || checkpoint.log !== 0)
							throw new Error("providers: could not truncate the WAL after migrating credentials");
						await self.tx(async (tx) => {
							tx.delete(migrations, { name: CREDENTIAL_MIGRATION });
							return null;
						}, context);
					}
					return;
				}
				await sleep(POLL_MS, context);
			}
		};
		self.onLive(migratePlaintext);
		/** Changes login `thing` while its credential is still of `version`. */
		const settle = (thing: string, version: string, change: LoginChange, context: Context) =>
			self.tx(async (tx) => {
				if ((await tx.get(logins, { thing }))?.version === version) tx.update(logins, { thing }, change);
				return null;
			}, context);
		/**
		 * `settle` under a context nothing ends (neither the request's caller nor this object's routine). A refresh that
		 * outlived this object (a reload stopped waiting for it after its drain bound, 5 s, while a refresh may take 15)
		 * has its successor write it: the token its provider rotated is never lost.
		 */
		const ifStill = async (thing: string, version: string, change: LoginChange) => {
			try {
				await settle(thing, version, change, BACKGROUND_CONTEXT);
			} catch {
				await runtime.value.host.root(async (ctx) => {
					await (await ctx.get(LoginStore, {})).settle({ thing, version, change }, ctx);
				}, BACKGROUND_CONTEXT);
			}
		};
		/**
		 * Holds login `thing` for a refresh: waits while another request of this process holds it (one of the store's
		 * previous object, after a reload), then takes it; `gone` once the login is, `cooling` while the last refresh
		 * failed a moment ago (the one this request waited for, perhaps), `busy` when the one it waited for still runs.
		 */
		const lease = async (thing: string, context: Context) => {
			const until = performance.now() + WAIT_MS;
			for (;;) {
				const leased = await self.tx(async (tx) => {
					const row = await tx.get(logins, { thing });
					if (row === undefined) return { kind: "gone" } as const;
					if (cooling(row.failedAt)) return { kind: "cooling" } as const;
					if (row.holder === me) return { kind: "held" } as const;
					tx.update(logins, { thing }, { holder: me });
					return { kind: "leased", row } as const;
				}, context);
				if (leased.kind !== "held") return leased;
				if (performance.now() >= until) return { kind: "busy" } as const;
				await sleep(POLL_MS, context);
			}
		};
		/** Login `thing`'s credential as pi-ai's store (one provider: the login's), read fresh at every use. */
		const credentialsOf = (
			thing: string,
			provider: Provider,
			refresh: Refresh,
			context: Context,
		): CredentialStore => ({
			read: async () => {
				const row = await read(thing, context);
				return row === undefined ? undefined : (await credentialOf(row, context)).credential;
			},
			list: async () => {
				const row = await read(thing, context);
				if (row === undefined) return [];
				return [{ providerId: provider.id, type: (await credentialOf(row, context)).credential.type }];
			},
			modify: async (_provider, fn) => {
				// Read before the lease: nothing may fail between a rotation and its write.
				const offered = await offeredOf(provider, context);
				const leased = await lease(thing, context);
				if (leased.kind === "gone") return undefined;
				if (leased.kind === "cooling") {
					refresh.failed = true;
					throw new Error("providers: the last refresh failed a moment ago");
				}
				// Not a failed refresh: the request fails (`authFailed`), the login stays as it is.
				if (leased.kind === "busy") throw new Error("providers: a refresh of this login still runs");
				const { row } = leased;
				let resolved: Awaited<ReturnType<typeof credentialOf>>;
				try {
					resolved = await credentialOf(row, context);
				} catch (error) {
					await ifStill(thing, row.version, RELEASED);
					throw error;
				}
				const current = resolved.credential;
				let next: Credential | undefined;
				try {
					next = await fn(current);
				} catch (error) {
					refresh.failed = true;
					// With the lease's release: a request waiting for this refresh is refused at once too.
					await ifStill(thing, row.version, { ...RELEASED, failedAt: Date.now() });
					throw error;
				}
				if (next === undefined) {
					await ifStill(thing, row.version, RELEASED);
					return current;
				}
				if (row.secret === undefined || resolved.revision === undefined) {
					await ifStill(thing, row.version, {
						...RELEASED,
						credential: next,
						models: rotatedModels(thing, provider, offered.models, row.models, next, context),
						version: crypto.randomUUID(),
						failedAt: 0,
					});
				} else {
					const token = row.secret;
					const expected = resolved.revision;
					const value = encodeCredential(next);
					try {
						await runtime.value.host.root(async (root) => {
							await (await root.get(Secrets, {})).replace({ owner: thing, token, expected, value }, root);
						}, BACKGROUND_CONTEXT);
					} catch (error) {
						await ifStill(thing, row.version, RELEASED);
						throw error;
					} finally {
						value.fill(0);
					}
					await ifStill(thing, row.version, {
						...RELEASED,
						credential: null,
						models: rotatedModels(thing, provider, offered.models, row.models, next, context),
						version: crypto.randomUUID(),
						failedAt: 0,
					});
				}
				// The rotation is stored, its cut too whatever the caller does since (Astra, round 2 of the catalog); a
				// failure to cut it again only waits for the next catalog.
				await recutIfNewer(thing, provider, offered, BACKGROUND_CONTEXT).catch(() => undefined);
				return next;
			},
			delete: async () => {
				throw new Error("providers: a login is removed through its store");
			},
		});
		/** Stores login `thing`'s credential: `create` a new one, else replace one of the same provider. */
		const store = async (
			kind: "create" | "replace",
			thing: string,
			id: string,
			credential: unknown,
			ctx: Context,
		) => {
			// Only this plugin's server code stores credentials, pi-ai's.
			const saved = credential as Credential;
			const provider = providerOf(id);
			const offered = await offeredOf(provider, ctx);
			const models = modelsOf(provider, saved, offered.models);
			if (kind === "create") {
				if ((await read(thing, ctx)) !== undefined)
					throw invalid("args", `providers: login ${thing} cannot take this credential (${kind})`);
				const token = await putSecret(thing, saved, FILE_VAULT, ctx);
				const kept = await self.tx(async (tx) => {
					if ((await tx.get(logins, { thing })) !== undefined) return false;
					tx.put(logins, {
						thing,
						provider: id,
						method: saved.type,
						credential: null,
						secret: token,
						failedAt: 0,
						models,
						version: crypto.randomUUID(),
						...RELEASED,
					});
					return true;
				}, ctx);
				if (!kept) {
					await secrets.remove({ owner: thing, token }, ctx);
					throw invalid("args", `providers: login ${thing} cannot take this credential (${kind})`);
				}
			} else {
				let kept = false;
				for (let attempt = 0; attempt < 4 && !kept; attempt++) {
					const found = await read(thing, ctx);
					if (found?.provider !== id)
						throw invalid("args", `providers: login ${thing} cannot take this credential (${kind})`);
					let token = found.secret;
					if (token === undefined) {
						token = await putSecret(thing, saved, FILE_VAULT, ctx);
					} else {
						const value = encodeCredential(saved);
						try {
							await secrets.replace({ owner: thing, token, value }, ctx);
						} finally {
							value.fill(0);
						}
					}
					kept = await self.tx(async (tx) => {
						const current = await tx.get(logins, { thing });
						if (current?.provider !== id || current.version !== found.version || current.secret !== found.secret)
							return false;
						tx.put(logins, {
							...current,
							method: saved.type,
							credential: null,
							secret: token,
							failedAt: 0,
							models,
							version: crypto.randomUUID(),
							...RELEASED,
						});
						return true;
					}, ctx);
					if (!kept && found.secret === undefined) await secrets.remove({ owner: thing, token }, ctx);
				}
				if (!kept) throw invalid("args", "providers: the login changed while its credential was replaced");
			}
			await recutIfNewer(thing, provider, offered, ctx);
			return null;
		};
		return {
			logins: self.queries(
				logins,
				{
					map: ({ thing, provider, method, failedAt, models }) => ({
						thing,
						provider,
						method,
						status: failedAt > 0 ? ("signInAgain" as const) : ("signedIn" as const),
						models,
					}),
					// The credential and its opaque token are never read for the many holders of a login.
					reads: ["thing", "provider", "method", "failedAt", "models"],
				},
				// The key.
				{ one: ({ thing }: { thing: string }) => query(Logins).where((login) => eq(login.thing, thing)) },
			),
			create: ({ thing, provider, credential }, ctx) => store("create", thing, provider, credential, ctx),
			replace: ({ thing, provider, credential }, ctx) => store("replace", thing, provider, credential, ctx),
			remove: async ({ thing }, ctx) => {
				const row = await read(thing, ctx);
				if (row?.secret !== undefined) await secrets.remove({ owner: thing, token: row.secret }, ctx);
				await self.tx(async (tx) => {
					tx.delete(logins, { thing });
					return null;
				}, ctx);
				return null;
			},
			authorize: ({ thing }, ctx) =>
				turns.run(thing, async () => {
					const row = await read(thing, ctx);
					if (row === undefined) throw invalid("args", `providers: no login ${thing}`);
					if (cooling(row.failedAt)) throw needsSignIn(thing);
					const provider = providerOf(row.provider);
					const refresh: Refresh = { failed: false };
					const models = createModels({
						credentials: credentialsOf(thing, provider, refresh, ctx),
						authContext: NO_AMBIENT,
					});
					models.setProvider(provider);
					let result: AuthResult | undefined;
					try {
						result = await models.getAuth(provider.id);
					} catch (error) {
						reportError(`providers: login ${thing}: its request auth failed`, nameOf(error), ctx);
						// A refresh that failed (refused, or the network): refused for a while, then tried again.
						if (refresh.failed) throw needsSignIn(thing);
						throw new PluginError("providers.authFailed", `providers: login ${thing}: its request auth failed`);
					}
					if (result === undefined) {
						await ifStill(thing, row.version, { failedAt: Date.now() });
						throw needsSignIn(thing);
					}
					// Signed in again without a refresh (a refresh wrote a new version, its own clearing).
					if (row.failedAt > 0) await settle(thing, row.version, { failedAt: 0 }, ctx);
					return requestAuth(result);
				}),
			settle: async ({ thing, version, change }, ctx) => settle(thing, version, change, ctx),
			recut: async ({ provider: id }, ctx) => {
				const provider = providers.value.get(id)?.value;
				if (provider?.filterModels === undefined) return null;
				const things: string[] = [];
				await self.tx(async (tx) => {
					// Index `by_provider`: `provider` fixed. A provider has few logins: read whole.
					for await (const row of tx.rows(
						logins,
						query(Logins).where((login) => eq(login.provider, id)),
					)) {
						things.push(row.thing);
					}
					return null;
				}, ctx);
				for (const thing of things) await recutOne(thing, provider, ctx);
				return null;
			},
			device: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(device, { device: "pi" });
					if (found !== undefined) return found.id;
					const id = crypto.randomUUID();
					tx.put(device, { device: "pi", id });
					return id;
				}, ctx),
		};
	});
}

/** What a provider offers an account: its type's chat models, and its catalog's revision (`""`: none stored). */
type Offered = { readonly models: readonly Model<Api>[]; readonly revision: string };

/** What a provider that cuts nothing offers: its accounts have every model, so nothing is read. */
const NOTHING_OFFERED: Offered = { models: [], revision: "" };

/** Whether two id lists (`null`: all) are the same, in order. */
function sameIds(a: readonly string[] | null, b: readonly string[] | null): boolean {
	if (a === null || b === null) return a === b;
	return a.length === b.length && a.every((id, at) => id === b[at]);
}

/**
 * The ids of the models `credential`'s account has among its type's `offered` ones (`null`: the provider says all of
 * them).
 */
function modelsOf(provider: Provider, credential: Credential, offered: readonly Model<Api>[]): string[] | null {
	return provider.filterModels === undefined ? null : provider.filterModels(offered, credential).map(({ id }) => id);
}

/**
 * The models of login `thing`'s account after a rotation; the ones known before when its provider cannot tell them:
 * the rotated token is written whatever happens, as the provider refuses the one before it.
 */
function rotatedModels(
	thing: string,
	provider: Provider,
	offered: readonly Model<Api>[],
	known: string[] | null,
	next: Credential,
	context: Context,
): string[] | null {
	try {
		return modelsOf(provider, next, offered);
	} catch {
		// Nothing of the thrown value: a provider's (its name, its text) may carry anything, or throw itself.
		reportError(`providers: login ${thing}: its models`, "its provider could not tell them", context);
		return known;
	}
}

/** Whether a refresh failed (at `failedAt`, 0: none did) a moment ago: its login is refused at once. */
function cooling(failedAt: number): boolean {
	return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;
}

/** The error of a login that needs a sign-in again: a fixed text, never the provider's. */
function needsSignIn(thing: string): PluginError {
	return new PluginError("providers.signInAgain", `providers: login ${thing} needs a sign-in again`);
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
 * error (its name, its text) may carry what its server answered, tokens among it, and its fields may throw.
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

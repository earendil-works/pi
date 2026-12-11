// The model providers' server store keeps an opaque Secrets token and account metadata per thing. Each sign-in
// selects a new secret; the named query each holder reads leaves out its token. Only the server resolves credentials.
//
// A provider may refuse its old refresh token after rotating it. The row's lease serializes refresh across reloads,
// and background writes outlive the caller and store object. A refresh updates only the secret it leased. Its
// metadata updates and lease release count only while the row still selects that token. A lease of a server host
// that is gone holds nothing; one still running never has its refresh token sent a second time.

import {
	type Api,
	type AuthContext,
	type AuthResult,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Credential,
	type CredentialStore,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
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
	type Tx,
	union,
} from "@earendil-works/p4/v1";
import { createModels, ModelsError, ServerRuntime, ThingRecords } from "@earendil-works/p4/v1/server";
import { MAX_SECRET_VALUE_BYTES, SECRETS_OWNER, Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { ModelProviderTypes } from "./contract.server.ts";
import { ModelId, ProviderId, ProviderTypeId, type RequestAuth, SignInMethod } from "./contract.ts";
import { messages } from "./messages.ts";
import { DeviceId, ModelProviderStore, type ProviderChange } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";
import { Turns } from "./turns.ts";

/**
 * Every model provider (`provider`: its id; `providerType`: its pi-ai provider's), how it signs in, its opaque Secrets
 * token, when its credential was last unusable (0: it works), its model ids (`null`: all of the provider's), and
 * which server host holds it for a refresh (`""`: none).
 */
const Rows = providersPlugin.table("model-providers", {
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
			const things = self.get(ThingRecords, {});
			self.open(
				async (ctx) => {
					// Wait on the Things line for promotions already queued by cancelled sign-ins.
					await things.pending({ owner: SECRETS_OWNER }, ctx);
					for await (const { provider, token } of rows.rows(query(Rows), ctx)) {
						let after: string | undefined;
						do {
							const bindings = await things.records.ofThing.page(
								{ owner: SECRETS_OWNER, thing: provider },
								50,
								ctx,
								{ after },
							);
							for (const { token: held } of bindings.items) {
								if (held !== token) await secrets.remove({ thing: provider, token: held }, ctx);
							}
							after = bindings.next;
						} while (after !== undefined);
					}
				},
				() => {},
			);
			const turns = new Turns();
			const read = (provider: ProviderId, context: Context) =>
				self.tx((tx: Tx) => tx.get(rows, { provider }), context);
			type ProviderRow = NonNullable<Awaited<ReturnType<typeof read>>>;
			const credentialOf = async (row: ProviderRow, authorization: Authorization, context: Context) => {
				try {
					return await withSecret(secrets, { thing: row.provider, token: row.token }, decodeCredential, context);
				} catch (error) {
					if (
						error instanceof PluginError &&
						(error.code === "pi.secrets.item-missing" ||
							error.code === "pi.secrets.item-unreadable" ||
							error.code === providersPlugin.id("credential-invalid"))
					) {
						authorization.needsSignIn = true;
					}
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
			const settle = (provider: ProviderId, expectedToken: string, change: ProviderChange, context: Context) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { provider }))?.token !== expectedToken) return false;
					tx.update(rows, { provider }, change);
					return true;
				}, context);
			/** A rotation that outlives this store is settled by its successor, without the caller's context. */
			const ifStill = async (
				host: Host<P4Principal>,
				provider: ProviderId,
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
			const lease = async (provider: ProviderId, expectedToken: string, context: Context) => {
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
			return {
				rows: self.queries(
					rows,
					{
						map: ({ provider, providerType, method, failedAt, models }) => ({
							provider,
							providerType,
							method,
							status: failedAt > 0 ? ("signInAgain" as const) : ("signedIn" as const),
							models,
						}),
						// The Secrets token is never read for the many holders of a model provider.
						reads: ["provider", "providerType", "method", "failedAt", "models"],
					},
					// The key.
					{
						one: ({ provider }: { provider: ProviderId }) =>
							query(Rows).where((row) => eq(row.provider, provider)),
					},
				),
				create: async ({ provider, providerType, credential }, ctx) => {
					// Only this plugin's server code writes a pi-ai credential from the kind's adopted attempt.
					const saved = credential as Credential;
					const change = await signedIn(providerType, saved);
					if ((await read(provider, ctx)) !== undefined) {
						throw invalid("args", "providers: this model provider already has a credential");
					}
					const token = await writeCredential(saved, (value) => secrets.put({ thing: provider, value }, ctx));
					const kept = await self.tx(async (tx) => {
						if ((await tx.get(rows, { provider })) !== undefined) return false;
						tx.put(rows, { provider, providerType, token, ...change });
						return true;
					}, ctx);
					if (!kept) {
						await secrets.remove({ thing: provider, token }, ctx);
						throw invalid("args", "providers: this model provider already has a credential");
					}
					return null;
				},
				replace: async ({ provider, providerType, credential }, ctx) => {
					const saved = credential as Credential;
					const change = await signedIn(providerType, saved);
					if ((await read(provider, ctx))?.providerType !== providerType) {
						throw invalid("args", "providers: this model provider cannot sign in again");
					}
					const token = await writeCredential(saved, (value) => secrets.put({ thing: provider, value }, ctx));
					// The selected token and its metadata commit together. Read the displaced token inside
					// this transaction: another sign-in may have won while the new secret was being created.
					const previous = await self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row?.providerType !== providerType) return undefined;
						tx.update(rows, { provider }, { token, ...change });
						return row.token;
					}, ctx);
					if (previous === undefined) {
						await secrets.remove({ thing: provider, token }, ctx);
						throw invalid("args", "providers: this model provider cannot sign in again");
					}
					// Cleanup cannot undo the selected credential. Reopening the store reconciles unused
					// credentials left by interrupted sign-ins or failed cleanup.
					await secrets.remove({ thing: provider, token: previous }, ctx).catch(() => {});
					return null;
				},
				remove: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						tx.delete(rows, { provider });
						return null;
					}, ctx),
				authorize: ({ provider }, ctx) =>
					turns.run(provider, async () => {
						const row = await read(provider, ctx);
						if (row === undefined) throw invalid("args", `providers: no model provider ${provider}`);
						if (cooling(row.failedAt)) throw needsSignIn(provider);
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
						return requestAuth(result);
					}),
				settle: ({ provider, expectedToken, change }, ctx) => settle(provider, expectedToken, change, ctx),
				device: (_args, ctx) =>
					self.tx(async (tx) => {
						const found = await tx.get(device, { slot: PI_SLOT });
						if (found !== undefined) return found.device;
						// A new device id, made here once per Pi.
						const made = crypto.randomUUID() as DeviceId;
						tx.put(device, { slot: PI_SLOT, device: made });
						return made;
					}, ctx),
			};
		},
		{ untraced: true },
	);
}

/** Saves a rotation through a fresh reference that outlives an old Providers object or cancelled caller. */
async function replaceCredential(
	host: Host<P4Principal>,
	row: { readonly provider: ProviderId; readonly token: string },
	credential: Credential,
): Promise<void> {
	await host.root(async (root) => {
		const vault = await root.get(Secrets, {});
		await writeCredential(credential, (value) =>
			vault.replace({ thing: row.provider, token: row.token, value }, root),
		);
	}, BACKGROUND_CONTEXT);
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
	provider: ProviderId,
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

/** The error of a model provider that needs a sign-in again: a fixed text, never the provider's. */
function needsSignIn(provider: ProviderId): PluginError {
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

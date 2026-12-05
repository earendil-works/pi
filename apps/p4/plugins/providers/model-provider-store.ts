// The model providers' server store keeps an opaque Secrets token, its revision and account metadata per thing. The
// named query each holder reads leaves out the token and revision. Only the server resolves the credential, and authorize returns request
// auth, never stored credentials or provider diagnostics.
//
// A provider may refuse its old refresh token after rotating it. The row's lease serializes refresh across reloads;
// background settlement outlives the caller and store object so a rotation is not lost. Safe pending metadata lets a
// fresh server host finish a credential replacement that Secrets committed. The Secrets revision orders both credential
// writes and the Provider metadata derived from them. A lease belongs to the server process and runs
// out only with its refresh: a refresh still running (its
// provider may ignore the abort pi-ai gives it) never has its refresh token sent a second time; a request waiting for it gives
// up after a while instead. A lease of a process that is gone (a restart) holds nothing; so a release that could not
// be written (the store closing) holds its model provider until the next start.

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
	defineDocument,
	defineTable,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	type Host,
	invalid,
	isChordError,
	json,
	type Model,
	nul,
	obj,
	type P4Principal,
	PluginError,
	type Provider,
	query,
	type Reference,
	reportError,
	sleep,
	str,
	type Tx,
	union,
} from "@earendil-works/p4/v1";
import {
	createModels,
	MAX_SECRET_VALUE_BYTES,
	ModelsError,
	Secrets,
	ServerRuntime,
	withSecret,
} from "@earendil-works/p4/v1/server";
import { DeviceId, ModelProviderStore, ModelProviderTypes, OperationId, ProviderChange } from "./contract.server.ts";
import { ModelId, ProviderId, ProviderTypeId, type RequestAuth, SignInMethod } from "./contract.ts";
import { messages } from "./messages.ts";
import { Turns } from "./turns.ts";

/**
 * Every model provider (`thing`: its id; `provider`: its pi-ai provider's), how it signs in, its opaque Secrets token
 * and revision, when its last refresh failed (0: it did not), its model ids (`null`: all of the provider's), and which
 * server process holds it for a refresh (`""`: none).
 */
export const RowsV1 = defineTable("providers.model-providers", {
	version: 1,
	columns: {
		thing: ProviderId,
		provider: ProviderTypeId,
		method: json(SignInMethod, { version: 1 }),
		token: str(),
		revision: str(),
		failedAt: EpochMs,
		models: json(union([arr(ModelId), nul()]), { version: 1 }),
		holder: str(),
	},
	key: ["thing"],
});

/** Version 2: the model provider's id is `provider`, its pi-ai provider's `providerType`. */
export const Rows = evolveTable(RowsV1, (t) => t.rename("provider", "providerType").rename("thing", "provider"));

/** This Pi's device id (`id`), one row (`device` `"pi"`), made by the first sign-in that needs it. */
export const DeviceV1 = defineTable("providers.device", {
	version: 1,
	columns: { device: str(), id: DeviceId },
	key: ["device"],
});

/** Version 2: the row's key is `slot` (`"pi"`), the device id `device`. */
export const Device = evolveTable(DeviceV1, (t) => t.rename("device", "slot").rename("id", "device"));

/** Safe metadata staged before a credential replacement crosses into Secrets (`thing`: the model provider's id). */
export const PendingCredentialsV1 = defineTable("providers.pending-credentials", {
	version: 1,
	columns: {
		thing: ProviderId,
		operation: OperationId,
		signIn: bool(),
		expectedRevision: str(),
		change: json(ProviderChange, { version: 1 }),
	},
	key: ["thing"],
});

/** Version 2: the model provider's id is `provider`. */
export const PendingCredentials = evolveTable(PendingCredentialsV1, (t) => t.rename("thing", "provider"));

/** The one device row's slot. */
const PI_SLOT = "pi";

/** Records which server host checked pending writes before accepting new ones. */
const CredentialRecovery = defineDocument("providers.credential-recovery", {
	schema: obj({ incarnation: str() }),
	version: 1,
	initial: () => ({ incarnation: "" }),
	persist: true,
	checkpointWhen: () => true,
});

/**
 * No ambient credentials: a model provider resolves only what it stored, never the server's environment variables or
 * files (the Pi's own keys become model providers of their own).
 */
const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

/**
 * How long a model provider whose refresh failed is refused at once before one request tries again: pi-ai reports a
 * refusal and a network failure alike.
 */
const RETRY_AFTER_MS = 2 * 60_000;

/** Bounds waiting for an existing refresh or replacement, and sets how often the waiter checks. */
const WAIT_MS = 60_000;
const POLL_MS = 50;

/** No refresh failed: the epoch's start, a time no failure has. */
const NOT_FAILED = 0 as EpochMs;

/** A lease released: nobody holds the model provider. */
const RELEASED = { holder: "" } as const;

/** What a request learned of its refresh: whether it failed (or was refused at once, after a failed one). */
type Refresh = { failed: boolean };

type Preparation = Parameters<Reference<typeof ModelProviderStore>["prepareCredential"]>[0];
type Settlement = Parameters<Reference<typeof ModelProviderStore>["settleCredential"]>[0];
type Cancellation = Parameters<Reference<typeof ModelProviderStore>["cancelCredential"]>[0];
type PendingCredential = Omit<Settlement, "revision">;

/** Serves `ModelProviderStore` on `host`. */
export function serveModelProviderStore(host: FacetHost<P4Principal>): void {
	host.serve(
		ModelProviderStore,
		(_params, self) => {
			const rows = self.table(Rows);
			const device = self.table(Device);
			const pendingCredentials = self.table(PendingCredentials);
			const recovery = self.document(CredentialRecovery);
			const types = self.registry(ModelProviderTypes);
			const runtime = self.registry(ServerRuntime);
			const secrets = self.get(Secrets, {});
			const turns = new Turns();
			const replacements = new Turns();
			const read = (provider: ProviderId, context: Context) =>
				self.tx((tx: Tx) => tx.get(rows, { provider }), context);
			const credentialOf = (row: NonNullable<Awaited<ReturnType<typeof read>>>, context: Context) =>
				withSecret(
					secrets,
					{ thing: row.provider, token: row.token },
					(value, revision) => ({ credential: decodeCredential(value), revision }),
					context,
				);
			/** pi-ai's provider `providerType`, loaded at its first use (the registry's entry keeps it). */
			const providerOf = async (providerType: ProviderTypeId): Promise<Provider> => {
				const found = types.value.get(providerType)?.value;
				if (found === undefined) {
					throw new PluginError("providers.unknown", `providers: no provider ${providerType} here`);
				}
				try {
					return await found.load();
				} catch {
					throw new PluginError("providers.providerFailed", "providers: its provider could not load");
				}
			};
			// This server process: its id and its start; a process id alone comes back after a restart.
			const me = `${process.pid}@${performance.timeOrigin}`;
			/** Changes model provider `provider` while its metadata still represents `expectedRevision`. */
			const settle = (
				provider: ProviderId,
				expectedRevision: string,
				change: ProviderChange,
				context: Context,
				nextRevision = expectedRevision,
			) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { provider }))?.revision !== expectedRevision) return false;
					tx.update(rows, { provider }, { ...change, revision: nextRevision });
					return true;
				}, context);
			/**
			 * `settle` under a context nothing ends (neither the request's caller nor this object's routine). A refresh that
			 * outlived this object (a reload stopped waiting for it after its drain bound, 5 s, while a refresh may take 15)
			 * has its successor write it: the refresh token its provider rotated is never lost.
			 */
			const ifStill = async (
				host: Host<P4Principal>,
				provider: ProviderId,
				expectedRevision: string,
				change: ProviderChange,
			) => {
				try {
					await settle(provider, expectedRevision, change, BACKGROUND_CONTEXT);
				} catch {
					await host.root(async (ctx) => {
						await (await ctx.get(ModelProviderStore, {})).settle({ provider, expectedRevision, change }, ctx);
					}, BACKGROUND_CONTEXT);
				}
			};
			const prepareCredential = (
				{ operation, kind, provider, expectedRevision, change }: Preparation,
				ctx: Context,
			) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { provider }))?.revision !== expectedRevision)
						return { kind: "changed" } as const;
					const pending = await tx.get(pendingCredentials, { provider });
					if (pending !== undefined) {
						return pending.operation === operation
							? ({ kind: "prepared" } as const)
							: ({ kind: "busy" } as const);
					}
					tx.put(pendingCredentials, { operation, signIn: kind === "signIn", provider, expectedRevision, change });
					return { kind: "prepared" } as const;
				}, ctx);
			const cancelCredential = ({ provider, operation }: Cancellation, ctx: Context) =>
				self.tx(async (tx) => {
					if ((await tx.get(pendingCredentials, { provider }))?.operation === operation) {
						tx.delete(pendingCredentials, { provider });
					}
					return null;
				}, ctx);
			const settlePrepared = (
				provider: ProviderId,
				expectedRevision: string,
				revision: string,
				operation: OperationId,
				change: ProviderChange,
				ctx: Context,
			) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { provider }))?.revision !== expectedRevision) return false;
					tx.update(rows, { provider }, { ...change, revision });
					if ((await tx.get(pendingCredentials, { provider }))?.operation === operation) {
						tx.delete(pendingCredentials, { provider });
					}
					return true;
				}, ctx);
			const settleCredential = async (
				{ operation, kind, provider, expectedRevision, revision, change }: Settlement,
				ctx: Context,
			) => {
				if (await settlePrepared(provider, expectedRevision, revision, operation, change, ctx)) return null;
				// A refresh can read a new sign-in's revision before its metadata write. Reconcile the model cut,
				// but leave the current lease and cooling state alone.
				const { method, models } = change;
				const metadata = kind === "signIn" ? change : { method, ...(models === undefined ? {} : { models }) };
				for (;;) {
					const row = await read(provider, ctx);
					if (row === undefined || row.revision === revision) break;
					const current = await withSecret(secrets, { thing: provider, token: row.token }, (_, rev) => rev, ctx);
					// A newer credential superseded this write; never rewrite the credential to settle metadata.
					if (revision !== current) break;
					if (await settlePrepared(provider, row.revision, revision, operation, metadata, ctx)) return null;
				}
				await cancelCredential({ provider, operation }, ctx);
				return null;
			};
			const prepareMetadata = async (host: Host<P4Principal>, args: Preparation) => {
				try {
					return await prepareCredential(args, BACKGROUND_CONTEXT);
				} catch (error) {
					if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
					return host.root(
						async (ctx) => (await ctx.get(ModelProviderStore, {})).prepareCredential(args, ctx),
						BACKGROUND_CONTEXT,
					);
				}
			};
			const persistMetadata = async (host: Host<P4Principal>, args: Settlement): Promise<null> => {
				try {
					// While this object drains the successor may still be waiting on it. Use this store first.
					return await settleCredential(args, BACKGROUND_CONTEXT);
				} catch (error) {
					if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
					return host.root(
						async (ctx) => (await ctx.get(ModelProviderStore, {})).settleCredential(args, ctx),
						BACKGROUND_CONTEXT,
					);
				}
			};
			const forgetMetadata = async (host: Host<P4Principal>, args: Cancellation): Promise<null> => {
				try {
					return await cancelCredential(args, BACKGROUND_CONTEXT);
				} catch (error) {
					if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
					return host.root(
						async (ctx) => (await ctx.get(ModelProviderStore, {})).cancelCredential(args, ctx),
						BACKGROUND_CONTEXT,
					);
				}
			};
			const reconcileReplacementFailure = async (
				host: Host<P4Principal>,
				row: { readonly provider: ProviderId; readonly token: string },
				expectedSecretRevision: string,
				prepared: PendingCredential,
				error: unknown,
			): Promise<void> => {
				try {
					if (error instanceof PluginError && error.code === "secrets.changed") {
						await forgetMetadata(host, prepared);
						return;
					}
					const revision = await host.root(
						async (ctx) =>
							withSecret(
								await ctx.get(Secrets, {}),
								{ thing: row.provider, token: row.token },
								(_, rev) => rev,
								ctx,
							),
						BACKGROUND_CONTEXT,
					);
					if (revision === expectedSecretRevision) await forgetMetadata(host, prepared);
					else await persistMetadata(host, { ...prepared, revision });
				} catch {
					// Keep the prepared metadata: startup can reconcile it once Secrets is readable again.
				}
			};
			/**
			 * Holds model provider `provider` for a refresh: waits while another request of this process holds it (one of the
			 * store's previous object, after a reload), then takes it; `gone` once the model provider is, `cooling` while the
			 * last refresh failed a moment ago (the one this request waited for, perhaps), `busy` when the one it waited for
			 * still runs, or `pending` while a replacement owns the credential's next write.
			 */
			const lease = async (provider: ProviderId, context: Context) => {
				const until = performance.now() + WAIT_MS;
				for (;;) {
					const leased = await self.tx(async (tx) => {
						const row = await tx.get(rows, { provider });
						if (row === undefined) return { kind: "gone" } as const;
						if (cooling(row.failedAt)) return { kind: "cooling" } as const;
						if (row.holder === me) return { kind: "held" } as const;
						if ((await tx.get(pendingCredentials, { provider })) !== undefined)
							return { kind: "pending" } as const;
						tx.update(rows, { provider }, { holder: me });
						return { kind: "leased", row } as const;
					}, context);
					if (leased.kind !== "held") return leased;
					if (performance.now() >= until) return { kind: "busy" } as const;
					await sleep(POLL_MS, context);
				}
			};
			/** Model provider `provider`'s credential as pi-ai's store (one provider: its own), read fresh at every use. */
			const credentialsOf = (
				host: Host<P4Principal>,
				provider: ProviderId,
				pi: Provider,
				refresh: Refresh,
				context: Context,
			): CredentialStore => ({
				read: async () => {
					const row = await read(provider, context);
					return row === undefined ? undefined : (await credentialOf(row, context)).credential;
				},
				list: async () => {
					const row = await read(provider, context);
					return row === undefined ? [] : [{ providerId: pi.id, type: row.method }];
				},
				modify: async (_provider, fn) => {
					const leased = await lease(provider, context);
					if (leased.kind === "gone") return undefined;
					if (leased.kind === "cooling") {
						refresh.failed = true;
						throw new Error("providers: the last refresh failed a moment ago");
					}
					// Not a failed refresh: the request fails (`authFailed`), the model provider stays as it is.
					if (leased.kind === "busy") throw new Error("providers: a refresh of this model provider still runs");
					if (leased.kind === "pending") throw new Error("providers: a credential replacement has not settled");
					const { row } = leased;
					try {
						const { credential: current, revision } = await credentialOf(row, context);
						// Sign-in can commit a new credential after the lease was taken. Do not rotate a revision
						// whose rotation this lease could not prepare and save.
						if (revision !== row.revision) throw new Error("providers: the credential changed");
						let next: Credential | undefined;
						try {
							next = await fn(current);
						} catch (error) {
							refresh.failed = true;
							throw error;
						}
						if (next === undefined) {
							await ifStill(host, provider, row.revision, RELEASED);
							return current;
						}
						const models = rotatedModels(provider, pi, next, context);
						const change = {
							...RELEASED,
							method: next.type,
							...(models === undefined ? {} : { models }),
							failedAt: NOT_FAILED,
						};
						// One credential write's id, made here.
						const operation = crypto.randomUUID() as OperationId;
						const prepared = await prepareMetadata(host, {
							operation,
							kind: "refresh",
							provider,
							expectedRevision: row.revision,
							change,
						});
						if (prepared.kind !== "prepared") throw new Error("providers: the credential changed");
						// The old store's reference can be gone by now. Do not use the caller's context after a rotation.
						let written: string;
						try {
							written = await replaceCredential(host, row, next, revision);
						} catch (error) {
							await reconcileReplacementFailure(
								host,
								row,
								revision,
								{ operation, kind: "refresh", provider, expectedRevision: row.revision, change },
								error,
							);
							throw error;
						}
						await persistMetadata(host, {
							operation,
							kind: "refresh",
							provider,
							expectedRevision: row.revision,
							revision: written,
							change,
						});
						return next;
					} catch (error) {
						// Vault errors and a stale revision release the lease without cooling the account.
						await ifStill(
							host,
							provider,
							row.revision,
							refresh.failed ? { ...RELEASED, failedAt: epochNow() } : RELEASED,
						);
						throw error;
					}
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
					throw new PluginError("providers.modelsFailed", "providers: its provider could not tell its models");
				}
				return { method: credential.type, models, failedAt: NOT_FAILED, ...RELEASED };
			};
			self.open(
				async (ctx) => {
					// A reload keeps the host and its background writes alive. Only a new host can assume
					// that no writer from the previous host can still commit.
					const { incarnation } = runtime.value.host;
					if (recovery.value.incarnation === incarnation) return;
					const pending = query(PendingCredentials).orderBy((row) => row.provider, "asc");
					let after: string | undefined;
					do {
						const {
							items: [prepared],
							next,
						} = await self.tx(
							(tx) => tx.page(pendingCredentials, pending, 1, after === undefined ? {} : { after }),
							ctx,
						);
						after = next;
						if (prepared === undefined) break;
						const row = await read(prepared.provider, ctx);
						if (row === undefined || row.revision !== prepared.expectedRevision) {
							await cancelCredential(prepared, ctx);
							continue;
						}
						let revision: string;
						try {
							revision = await withSecret(
								secrets,
								{ thing: row.provider, token: row.token },
								(_, rev) => rev,
								ctx,
							);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							if (
								!(error instanceof PluginError) ||
								(error.code !== "secrets.item_missing" &&
									error.code !== "secrets.key_missing" &&
									error.code !== "secrets.access_denied" &&
									error.code !== "secrets.vault_failed")
							) {
								throw error;
							}
							// No proof of a commit or non-commit. Leave this account fenced and check the next.
							continue;
						}
						if (revision === prepared.expectedRevision) {
							await cancelCredential(prepared, ctx);
							continue;
						}
						const { signIn, ...metadata } = prepared;
						await settleCredential({ ...metadata, kind: signIn ? "signIn" : "refresh", revision }, ctx);
					} while (after !== undefined);
					await recovery.change((draft) => {
						draft.incarnation = incarnation;
					}, ctx);
				},
				() => {},
			);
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
						// The Secrets token and revision are never read for the many holders of a model provider.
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
					const { token, revision } = await writeCredential(saved, (value) =>
						secrets.put({ thing: provider, value }, ctx),
					);
					const kept = await self.tx(async (tx) => {
						if ((await tx.get(rows, { provider })) !== undefined) return false;
						tx.put(rows, { provider, providerType, token, revision, ...change });
						return true;
					}, ctx);
					if (!kept) {
						await secrets.remove({ thing: provider, token }, ctx);
						throw invalid("args", "providers: this model provider already has a credential");
					}
					return null;
				},
				replace: ({ provider, providerType, credential }, ctx) =>
					replacements.run(provider, async () => {
						// Only this plugin's server code writes a pi-ai credential from the kind's adopted attempt.
						const saved = credential as Credential;
						const metadata = await signedIn(providerType, saved);
						const { host } = runtime.value;
						let busyUntil: number | undefined;
						for (;;) {
							const row = await read(provider, ctx);
							if (row?.providerType !== providerType) {
								throw invalid("args", "providers: this model provider cannot sign in again");
							}
							ctx.abortSignal?.throwIfAborted();
							// One credential write's id, made here.
							const operation = crypto.randomUUID() as OperationId;
							const prepared = await prepareMetadata(host, {
								operation,
								kind: "signIn",
								provider,
								expectedRevision: row.revision,
								change: metadata,
							});
							if (prepared.kind === "busy") {
								if (busyUntil === undefined) {
									// Recovery can leave this row fenced. Surface a vault refusal instead of polling it.
									await withSecret(secrets, { thing: provider, token: row.token }, () => null, ctx);
									busyUntil = performance.now() + WAIT_MS;
								} else if (performance.now() >= busyUntil) {
									throw new PluginError("providers.credentialBusy", "A credential replacement is unresolved", {
										message: messages.message("credentialBusy"),
									});
								}
								await sleep(POLL_MS, ctx);
								continue;
							}
							if (prepared.kind === "changed") continue;
							let revision: string;
							try {
								revision = await replaceCredential(host, row, saved, row.revision);
							} catch (error) {
								await reconcileReplacementFailure(
									host,
									row,
									row.revision,
									{ operation, kind: "signIn", provider, expectedRevision: row.revision, change: metadata },
									error,
								);
								if (error instanceof PluginError && error.code === "secrets.changed") continue;
								throw error;
							}
							return persistMetadata(host, {
								operation,
								kind: "signIn",
								provider,
								expectedRevision: row.revision,
								revision,
								change: metadata,
							});
						}
					}),
				remove: ({ provider }, ctx) =>
					self.tx(async (tx) => {
						tx.delete(pendingCredentials, { provider });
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
						const refresh: Refresh = { failed: false };
						const models = createModels({
							credentials: credentialsOf(host, provider, pi, refresh, ctx),
							authContext: NO_AMBIENT,
						});
						models.setProvider(pi);
						let result: AuthResult | undefined;
						try {
							result = await models.getAuth(pi.id);
						} catch (error) {
							reportError(`providers: model provider ${provider}: its request auth failed`, nameOf(error), ctx);
							// A refresh that failed (refused, or the network): refused for a while, then tried again.
							if (refresh.failed) throw needsSignIn(provider);
							throw new PluginError(
								"providers.authFailed",
								`providers: model provider ${provider}: its request auth failed`,
							);
						}
						if (result === undefined) {
							await ifStill(host, provider, row.revision, { failedAt: epochNow() });
							throw needsSignIn(provider);
						}
						// Working again without a refresh (a refresh wrote a new revision, its own clearing).
						if (row.failedAt > 0) await settle(provider, row.revision, { failedAt: NOT_FAILED }, ctx);
						return requestAuth(result);
					}),
				settle: async ({ provider, expectedRevision, change }, ctx) => {
					await settle(provider, expectedRevision, change, ctx);
					return null;
				},
				prepareCredential,
				settleCredential,
				cancelCredential,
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

/** Replaces on a fresh reference that outlives an old Providers object or a cancelled caller. */
function replaceCredential(
	host: Host<P4Principal>,
	row: { readonly provider: ProviderId; readonly token: string },
	credential: Credential,
	expectedRevision: string,
): Promise<string> {
	return host.root(async (root) => {
		const vault = await root.get(Secrets, {});
		return writeCredential(credential, (value) =>
			vault.replace(
				{
					thing: row.provider,
					token: row.token,
					value,
					expectedRevision,
				},
				root,
			),
		);
	}, BACKGROUND_CONTEXT);
}

const credentialDecoder = new TextDecoder("utf-8", { fatal: true });

/** Reads authenticated bytes that only this store serialized. */
function decodeCredential(value: Uint8Array): Credential {
	try {
		return JSON.parse(credentialDecoder.decode(value)) as Credential;
	} catch {
		throw new PluginError("providers.credentialInvalid", "providers: the stored credential is invalid");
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
		throw new PluginError("providers.credentialInvalid", "providers: the credential is not JSON");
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

/** Whether a refresh failed (at `failedAt`, 0: none did) a moment ago: its model provider is refused at once. */
function cooling(failedAt: EpochMs): boolean {
	return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;
}

/** The error of a model provider that needs a sign-in again: a fixed text, never the provider's. */
function needsSignIn(provider: ProviderId): PluginError {
	return new PluginError("providers.signInAgain", `providers: model provider ${provider} needs a sign-in again`, {
		message: messages.message("signInFirst"),
	});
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

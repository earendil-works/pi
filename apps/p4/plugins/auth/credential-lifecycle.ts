// Shared lifecycle of a consumer's selected credential. Auth coordinates Secrets and the consumer's transaction line;
// the consumer owns the row, its account metadata, and the service-specific operation on the credential.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type EpochMs,
	epochNow,
	invalid,
	isChordError,
	NO_TIME,
	type P4Principal,
	PluginError,
	type Self,
	sleep,
	type ThingId,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	MAX_SECRET_VALUE_BYTES,
	SecretRecords,
	Secrets,
	ServerRuntime,
	withSecret,
} from "@earendil-works/p4/v1/server";
import { authPlugin } from "./plugin.ts";

/** The credential selected by a consumer's row; `holder` is the server host incarnation of a refresh. */
export type CredentialSelection = {
	readonly token: string;
	readonly holder: string;
	readonly failedAt: EpochMs;
};

/** Metadata changed only if the row still selects the writer's token. */
export type CredentialChange<M> = { readonly holder?: string; readonly failedAt?: EpochMs; readonly metadata?: M };

/**
 * The consumer's own storage, accessed inside its transaction line (table or document). Read a selection snapshot
 * (undefined when unconnected), not a document draft. Write only the supplied fields and consumer metadata.
 * `settleAfterReload` calls the successor's method, which must use the same conditional `settle` operation.
 */
export type CredentialRows<K extends ThingId, R extends CredentialSelection, M> = {
	read(tx: Tx, thing: K): Promise<R | undefined>;
	update(tx: Tx, thing: K, change: CredentialChange<M>): void | Promise<void>;
	settleAfterReload(thing: K, token: string, change: CredentialChange<M>, ctx: Ctx<P4Principal>): Promise<boolean>;
};

/** Whether the consumer committed a new selection, and the old token displaced by that very commit. */
export type CredentialSelected =
	| { readonly kind: "selected"; readonly previous?: string }
	| { readonly kind: "refused" };

const RETRY_AFTER_MS = 2 * 60_000;
const WAIT_MS = 60_000;
const POLL_MS = 50;
const REFRESH_MS = 30_000;
const RELEASED = { holder: "" } as const;

/** A failed credential is refused for a while before another request retries it. */
export function credentialCooling(failedAt: EpochMs): boolean {
	return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;
}

/**
 * Lifecycle operations for one activation of the consumer's store. Keep one instance there, and use `run` around
 * authorization of each Thing. The durable lease in the consumer's row also covers work surviving this activation.
 * No credentials or lifecycle rows are persisted by Auth itself.
 */
export function credentialLifecycle<K extends ThingId, R extends CredentialSelection, M>(
	self: Self<P4Principal>,
	rows: CredentialRows<K, R, M>,
) {
	const secrets = self.get(Secrets, {});
	const things = self.get(SecretRecords, {});
	const runtime = self.registry(ServerRuntime);
	const tails = new Map<K, Promise<void>>();

	const read = (thing: K, context: Context) => self.tx((tx) => rows.read(tx, thing), context);
	const settle = (thing: K, token: string, change: CredentialChange<M>, context: Context) =>
		self.tx(async (tx) => {
			if ((await rows.read(tx, thing))?.token !== token) return false;
			await rows.update(tx, thing, change);
			return true;
		}, context);

	async function lease(thing: K, token: string, context: Context) {
		const me = runtime.value.host.incarnation;
		const until = performance.now() + WAIT_MS;
		for (;;) {
			const leased = await self.tx(async (tx) => {
				const row = await rows.read(tx, thing);
				if (row?.token !== token) return { kind: "changed" } as const;
				if (credentialCooling(row.failedAt)) return { kind: "cooling" } as const;
				if (row.holder === me) return { kind: "held" } as const;
				await rows.update(tx, thing, { holder: me });
				return { kind: "leased" } as const;
			}, context);
			if (leased.kind !== "held") return leased;
			if (performance.now() >= until) return { kind: "busy" } as const;
			await sleep(POLL_MS, context);
		}
	}

	return {
		read,
		settle,
		/** Serialize authorization for a Thing within this store activation without retaining its result. */
		run<T>(thing: K, work: () => Promise<T>): Promise<T> {
			const run = (tails.get(thing) ?? Promise.resolve()).then(work);
			const tail = run.then(
				() => {},
				() => {},
			);
			tails.set(thing, tail);
			void tail.then(() => {
				if (tails.get(thing) === tail) tails.delete(thing);
			});
			return run;
		},
		/**
		 * Reconcile only Things for which the consumer owns the entire set of Secrets bindings, at store activation.
		 * Each entry gives every selected token of that Thing, including an empty set for an unconnected account.
		 * Enumerate all accounts that could have leftover bindings. A first save in a Thing's `making` is instead
		 * covered by Things retirement if its make never commits.
		 */
		async reconcile<T>(
			selected: AsyncIterable<T>,
			selectionOf: (
				row: T,
			) => { thing: ThingId; tokens: readonly string[] } | Promise<{ thing: ThingId; tokens: readonly string[] }>,
			context: Context,
		) {
			// Wait for promotions already queued by an interrupted save, before enumerating the committed bindings.
			await things.pending({}, context);
			for await (const row of selected) {
				const { thing, tokens } = await selectionOf(row);
				let after: string | undefined;
				do {
					const bindings = await things.secrets.ofThing.page({ thing }, 50, context, { after });
					for (const binding of bindings.items) {
						if (!tokens.includes(binding.token)) await secrets.remove(binding, context);
					}
					after = bindings.next;
				} while (after !== undefined);
			}
		},
		/**
		 * Write a fresh secret; select it in the consumer's transaction together with its metadata. The callback
		 * validates the destination (a reconnect must not create a missing account) and returns the actual displaced
		 * token. Preserve both if the commit is uncertain. A first save belongs in `making` or in an already recorded
		 * account, so retirement or activation reconciliation can find an interrupted write.
		 */
		async save(
			thing: K,
			credential: unknown,
			select: (tx: Tx, selection: CredentialSelection) => Promise<CredentialSelected>,
			context: Context,
		): Promise<boolean> {
			const token = await writeCredential(credential, (value) => secrets.put({ thing, value }, context));
			const selected = await self.tx((tx) => select(tx, { token, holder: "", failedAt: NO_TIME }), context);
			if (selected.kind === "refused") {
				await secrets.remove({ thing, token }, context);
				return false;
			}
			if (selected.previous !== undefined) {
				await secrets.remove({ thing, token: selected.previous }, context).catch(() => {});
			}
			return true;
		},
		/**
		 * Read or refresh the selection that an authorization started with. `C` is the consumer's own stored JSON
		 * shape. The refresh callback rechecks expiry using the credential read under the lease; `undefined` keeps it.
		 * Refresh receives a timeout signal independent of the caller's abort signal; use it for bounded service I/O.
		 * The lease is retained until refresh actually settles, so a late rotation can still be saved.
		 */
		access<C>(
			thing: K,
			selected: CredentialSelection,
			metadataOf: (credential: C) => M | undefined,
			context: Context,
		) {
			const host = runtime.value.host;
			const { token } = selected;
			let needsSignIn = false;
			const credentialOf = async (): Promise<C> => {
				try {
					return await withSecret(secrets, { thing, token }, decodeCredential<C>, context);
				} catch (error) {
					if (
						error instanceof PluginError &&
						(error.code === "pi.secrets.item-missing" ||
							error.code === "pi.secrets.item-unreadable" ||
							error.code === authPlugin.id("credential-invalid"))
					)
						needsSignIn = true;
					throw error;
				}
			};
			const ifStill = async (change: CredentialChange<M>) => {
				try {
					return await settle(thing, token, change, BACKGROUND_CONTEXT);
				} catch (error) {
					if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
					return host.root((ctx) => rows.settleAfterReload(thing, token, change, ctx), BACKGROUND_CONTEXT);
				}
			};
			return {
				get needsSignIn() {
					return needsSignIn;
				},
				read: async () => {
					try {
						return await credentialOf();
					} catch (error) {
						if (needsSignIn) {
							needsSignIn = false;
							needsSignIn = await settle(thing, token, { failedAt: epochNow() }, context);
						}
						throw error;
					}
				},
				modify: async (refresh: (current: C, signal: AbortSignal) => Promise<C | undefined>): Promise<C> => {
					const leased = await lease(thing, token, context);
					if (leased.kind === "cooling") {
						needsSignIn = true;
						throw new Error("auth: the credential needed sign-in a moment ago");
					}
					if (leased.kind === "changed") throw new Error("auth: the credential changed");
					if (leased.kind === "busy") throw new Error("auth: a refresh of this credential still runs");
					let result: C;
					let change: CredentialChange<M> = RELEASED;
					try {
						const current = await credentialOf();
						context.abortSignal?.throwIfAborted();
						let next: C | undefined;
						try {
							next = await refresh(current, AbortSignal.timeout(REFRESH_MS));
						} catch (error) {
							needsSignIn = true;
							throw error;
						}
						result = next ?? current;
						if (next !== undefined) {
							// A rotated credential is saved even if the original caller, store or metadata computation fails.
							await host.root(async (ctx) => {
								const vault = await ctx.get(Secrets, {});
								await writeCredential(next, (value) => vault.replace({ thing, token, value }, ctx));
							}, BACKGROUND_CONTEXT);
							const metadata = metadataOf(next);
							change = { ...RELEASED, failedAt: NO_TIME, ...(metadata === undefined ? {} : { metadata }) };
						}
					} catch (error) {
						if (!(await ifStill(needsSignIn ? { ...RELEASED, failedAt: epochNow() } : RELEASED)))
							needsSignIn = false;
						throw error;
					}
					if (!(await ifStill(change))) throw new Error("auth: the credential changed");
					return result;
				},
			};
		},
	};
}

const credentialDecoder = new TextDecoder("utf-8", { fatal: true });

/** Authenticated bytes previously serialized by the consumer's lifecycle. The consumer owns their JSON shape. */
function decodeCredential<C>(value: Uint8Array): C {
	try {
		return JSON.parse(credentialDecoder.decode(value)) as C;
	} catch {
		throw new PluginError(authPlugin.id("credential-invalid"), "auth: the stored credential is invalid");
	}
}

/** Bound the serialized credential and clear the bytes after Secrets settles. */
async function writeCredential<T>(credential: unknown, write: (value: Uint8Array) => Promise<T>): Promise<T> {
	const value = encodeCredential(credential);
	try {
		return await write(value);
	} finally {
		value.fill(0);
	}
}

/** Bound the byte allocation without retaining the serialized string during the write. */
function encodeCredential(credential: unknown): Uint8Array {
	let text: string | undefined;
	try {
		text = JSON.stringify(credential);
	} catch {
		throw new PluginError(authPlugin.id("credential-invalid"), "auth: the credential is not JSON");
	}
	if (text === undefined)
		throw new PluginError(authPlugin.id("credential-invalid"), "auth: the credential is not JSON");
	if (Buffer.byteLength(text, "utf8") > MAX_SECRET_VALUE_BYTES) {
		throw invalid("args", "auth: the credential is too large");
	}
	return Buffer.from(text, "utf8");
}

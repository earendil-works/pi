// The Pi's own Radius credential (`RadiusCredential`): the Secrets token the Pi signed in to Radius with, and one
// request's auth from it, refreshed through pi-ai under the row's lease as a model provider's is.
// The sign-in serializes its choices and gives each a fresh `signIn` id: only that choice's authorization is answered.
// As it opens, every secret of the Radius thing but the selected one goes (a replacement or an interrupted sign-in put
// one); with none selected, the sign-in removes them all. Server code of this plugin only, after the owner's check;
// `current` never carries a token.
// A restore's carry-over alone reads the credential itself (`credential`; `credentialHeld` after its pull).

import {
	type Api,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	EpochMs,
	eq,
	type FacetHost,
	invalid,
	type Model,
	method,
	NO_TIME,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	str,
	ThingId,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { RequestAuth } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	authorizeStored,
	CredentialChange,
	type CredentialRow,
	type StoredCredential,
	settleStored,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { radiusPlugin } from "./plugin.ts";
import { radiusProviderLoader } from "./radius-provider.ts";

/** The Pi's Radius credential, server-only: see the file's head. */
export const RadiusCredential = radiusPlugin.local("credential", {
	// 2: `credential`, `credentialHeld`.
	version: 2,
	params: {},
	members: {
		/** The selected sign-in's id and whether its credential needs a sign-in again; `null`: none selected. */
		current: union([obj({ signIn: str(), status: oneOf("signedIn", "signInAgain") }), nul()]),
		/** Selects the opaque Secrets token the sign-in saved under the Radius thing `thing`, as sign-in `signIn`. */
		signIn: method(obj({ thing: ThingId, token: str({ min: 1 }), signIn: str({ min: 1 }) })),
		/** Drops the selected credential and its secret. */
		signOut: method(obj({})),
		/** One request's auth of sign-in `signIn`, refreshed here when it expired; refused for any other sign-in. */
		authorize: method(obj({ signIn: str({ min: 1 }) }), RequestAuth),
		/** Changes the row while it selects `token`; whether it did (`authorizeStored`'s writes after a reload). */
		settle: method(obj({ token: str(), change: CredentialChange }), bool()),
		/**
		 * Sign-in `signIn`'s pi-ai credential, plaintext, for a restore's carry-over (`restore-carry-over.ts`); `null`
		 * once it is not current or its secret can't be read here (a restored Pi's, sealed with the old machine's key).
		 */
		credential: method(obj({ signIn: str({ min: 1 }) }), union([unknown(), nul()])),
		/**
		 * `credential` as a restore's last read, after its pull: the grant as the pull's refreshes left it, then every
		 * authorization and refresh here waits `CARRIED_HOLD_MS` (or until the object ends): the restart comes first, and
		 * no later refresh rotates the carried refresh token away.
		 */
		credentialHeld: method(obj({ signIn: str({ min: 1 }) }), union([unknown(), nul()])),
	},
});

/**
 * The selected credential (`slot` `"pi"`, the one row): the Radius thing it is kept under, its Secrets token, the
 * sign-in's id, when it last needed a sign-in (0: it works), and which server host holds its refresh lease (`""`:
 * none).
 */
const Credentials = radiusPlugin.table("credential", {
	version: 1,
	columns: { slot: str(), thing: ThingId, token: str(), signIn: str(), failedAt: EpochMs, holder: str() },
	key: ["slot"],
});

/** The one row's slot. */
const PI_SLOT = "pi";

/** No models; never changed. */
const NO_MODELS: readonly Model<Api>[] = [];

/** How long `credentialHeld` holds the credential's line: well past a staged restore's restart. */
const CARRIED_HOLD_MS = 30_000;

/** Serves `RadiusCredential` on `host`. */
export function serveCredential(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RadiusCredential,
		(_params, self) => {
			const rows = self.table(Credentials);
			const secrets = self.get(Secrets, {});
			const runtime = self.registry(ServerRuntime);
			const radius = radiusProviderLoader();
			// The key: its one row, live.
			const selected = self.query(
				rows,
				query(Credentials).where((row) => eq(row.slot, PI_SLOT)),
				1,
			);
			const read = (context: Context) => self.tx((tx) => tx.get(rows, { slot: PI_SLOT }), context);
			self.open(
				async (ctx) => {
					const row = await read(ctx);
					if (row !== undefined) await secrets.keepOnly({ thing: row.thing, tokens: [row.token] }, ctx);
				},
				() => {
					for (const release of holds) release();
				},
			);
			// The holds `credentialHeld` put in line: released by their timers, or at once as the object ends.
			const holds = new Set<() => void>();
			const credentialRow = (): CredentialRow => {
				const { host } = runtime.value;
				return {
					secrets,
					host,
					step: (decide, context) =>
						self.tx(async (tx) => {
							const found = await tx.get(rows, { slot: PI_SLOT });
							const { change, answer } = decide(found && storedOf(found));
							// An OAuth credential with all of Radius's models: only its lease and its failure change.
							if (change !== undefined) {
								const { holder, failedAt } = change;
								tx.update(
									rows,
									{ slot: PI_SLOT },
									{
										...(holder === undefined ? {} : { holder }),
										...(failedAt === undefined ? {} : { failedAt }),
									},
								);
							}
							return answer;
						}, context),
					settleLater: (token, change) =>
						host.root(
							async (ctx) => (await ctx.get(RadiusCredential, {})).settle({ token, change }, ctx),
							BACKGROUND_CONTEXT,
						),
					// Its row keeps no cut (`step` writes none): nothing to cut from.
					models: async () => NO_MODELS,
				};
			};
			// One at a time: a refresh is never asked twice of one credential here, and the credential is never read while
			// a refresh replaces it. The tail keeps neither outcome (a credential read stays its caller's alone).
			let tail: Promise<void> = Promise.resolve();
			const inLine = <T>(fn: () => Promise<T>): Promise<T> => {
				const run = tail.then(fn);
				tail = run.then(
					() => undefined,
					() => undefined,
				);
				return run;
			};
			/** Sign-in `signIn`'s credential, plaintext; `null` once not current or unreadable here (run in line). */
			const credentialOf = async (signIn: string, context: Context): Promise<unknown> => {
				const row = await read(context);
				if (row?.signIn !== signIn) return null;
				try {
					// Decoded from the vault's bytes themselves (a view): no copy of the plaintext outlives `withSecret`.
					return await withSecret(
						secrets,
						{ thing: row.thing, token: row.token },
						(bytes) => JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8")),
						context,
					);
				} catch (error) {
					if (unreadable(error)) return null;
					throw error;
				}
			};
			return {
				current: self.derive([selected], ([found]) => {
					const row = found[0];
					return row === undefined
						? null
						: { signIn: row.signIn, status: row.failedAt > 0 ? ("signInAgain" as const) : ("signedIn" as const) };
				}),
				signIn: async ({ thing, token, signIn }, ctx) => {
					const previous = await self.tx(async (tx) => {
						const row = await tx.get(rows, { slot: PI_SLOT });
						tx.put(rows, { slot: PI_SLOT, thing, token, signIn, failedAt: NO_TIME, holder: "" });
						return row;
					}, ctx);
					// The next open removes one a failure here left.
					if (previous !== undefined && previous.token !== token)
						await secrets.remove({ thing: previous.thing, token: previous.token }, ctx).catch(() => undefined);
					return null;
				},
				signOut: async (_args, ctx) => {
					const previous = await self.tx(async (tx) => {
						const row = await tx.get(rows, { slot: PI_SLOT });
						if (row !== undefined) tx.delete(rows, { slot: PI_SLOT });
						return row;
					}, ctx);
					if (previous !== undefined) await secrets.remove({ thing: previous.thing, token: previous.token }, ctx);
					return null;
				},
				authorize: ({ signIn }, ctx) =>
					inLine(async () => {
						const row = await read(ctx);
						if (row?.signIn !== signIn) throw invalid("args", "radius: this Radius sign-in is no longer current");
						return authorizeStored(storedOf(row), await radius(), credentialRow(), ctx);
					}),
				settle: ({ token, change }, ctx) => settleStored(credentialRow(), token, change, ctx),
				credential: ({ signIn }, ctx) => inLine(() => credentialOf(signIn, ctx)),
				credentialHeld: ({ signIn }, ctx) => {
					const answer = inLine(() => credentialOf(signIn, ctx));
					// Queued right behind the read: whatever comes in line after it waits.
					tail = tail.then(
						() =>
							new Promise<void>((resolve) => {
								const release = () => {
									clearTimeout(timer);
									holds.delete(release);
									resolve();
								};
								const timer = setTimeout(release, CARRIED_HOLD_MS);
								timer.unref();
								holds.add(release);
							}),
					);
					return answer;
				},
			};
		},
		{ untraced: true },
	);
}

/** Whether `error` says the credential's secret can't be read on this Pi (`valueUnavailable`), or is not JSON. */
function unreadable(error: unknown): boolean {
	return error instanceof SyntaxError || valueUnavailable(error);
}

/** The row as `authorizeStored` reads it: an OAuth credential. */
function storedOf(row: {
	readonly thing: ThingId;
	readonly token: string;
	readonly failedAt: EpochMs;
	readonly holder: string;
}): StoredCredential {
	return { thing: row.thing, token: row.token, method: "oauth", failedAt: row.failedAt, holder: row.holder };
}

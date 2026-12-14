// The Pi's own Radius credential (`RadiusCredential`): the opaque Secrets token of the credential the Pi signed in to
// Radius with, kept under the Radius thing in this plugin's store, and one request's auth from it, refreshed through
// pi-ai under the row's lease as a model provider's is (`authorizeStored`, `/v1/server/providers`). The sign-in
// (`account-sign-in.ts`) serializes its choices and gives each a fresh `signIn` id: only that choice's authorization is
// answered. As it opens, every secret of the Radius thing but the selected one goes (a replacement or a sign-in a stop
// interrupted put one); with none selected, the sign-in removes them all. Server code of this plugin only, after the
// owner's check; `current` never carries a token.

import {
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	EpochMs,
	eq,
	type FacetHost,
	invalid,
	method,
	NO_TIME,
	nul,
	obj,
	oneOf,
	type P4Principal,
	type Provider,
	query,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { RequestAuth } from "@earendil-works/p4/v1/providers";
import { loadProvider, ServerRuntime } from "@earendil-works/p4/v1/server";
import {
	authorizeStored,
	CredentialChange,
	type CredentialRow,
	type StoredCredential,
	settleStored,
} from "@earendil-works/p4/v1/server/providers";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { RADIUS_PROVIDER } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";

/** The Pi's Radius credential, server-only: see the file's head. */
export const RadiusCredential = radiusPlugin.local("credential", {
	version: 1,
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
	},
});

/**
 * The selected credential (`slot` `"pi"`, the one row): the Radius thing it is kept under, its Secrets token, the
 * sign-in's id, when it last needed a sign-in (0: it works), and which server host holds its refresh lease (`""`: none).
 */
const Credentials = radiusPlugin.table("credential", {
	version: 1,
	columns: { slot: str(), thing: ThingId, token: str(), signIn: str(), failedAt: EpochMs, holder: str() },
	key: ["slot"],
});

/** The one row's slot. */
const PI_SLOT = "pi";

/** Serves `RadiusCredential` on `host`. */
export function serveCredential(host: FacetHost<P4Principal>): void {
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
					if (row !== undefined) await secrets.keepOnly({ thing: row.thing, token: row.token }, ctx);
				},
				() => {},
			);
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
				};
			};
			let line: Promise<unknown> = Promise.resolve();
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
				// One request at a time: a refresh is never asked twice of one credential here.
				authorize: ({ signIn }, ctx) => {
					const run = line.then(async () => {
						const row = await read(ctx);
						if (row?.signIn !== signIn) throw invalid("args", "radius: this Radius sign-in is no longer current");
						return authorizeStored(storedOf(row), await radius(), credentialRow(), ctx);
					});
					line = run.catch(() => undefined);
					return run;
				},
				settle: ({ token, change }, ctx) => settleStored(credentialRow(), token, change, ctx),
			};
		},
		{ untraced: true },
	);
}

/**
 * pi-ai's Radius provider for one object's life (at the gateway this Pi uses): made at the first call and the same one
 * answered after it, so a request never builds it again; callers while it loads share the load, and a failed load is
 * forgotten, so the next call tries again.
 */
export function radiusProviderLoader(): () => Promise<Provider> {
	let loaded: Promise<Provider> | undefined;
	return () => {
		if (loaded === undefined) {
			// pi-ai has a Radius provider: the plugin is built on it.
			const loading = loadProvider(RADIUS_PROVIDER).then((provider) => provider!);
			loaded = loading;
			loading.catch(() => {
				if (loaded === loading) loaded = undefined;
			});
		}
		return loaded;
	};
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

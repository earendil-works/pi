// Synthetic broker-backed Google account: its own keyed documents, snake-case grant and email-bound reconnects.
// No broker or Google service is contacted; the test supplies the service's refresh operation.

import {
	AttemptId,
	bool,
	checkValue,
	defineFacet,
	EpochMs,
	flowOf,
	invalid,
	keyed,
	lit,
	method,
	NO_TIME,
	nul,
	num,
	obj,
	opt,
	plugin,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import {
	type CredentialChange,
	CredentialSignIns,
	credentialCooling,
	credentialLifecycle,
	thingServer,
} from "@earendil-works/p4/v1/server";

const google = plugin("test-google-account");
export const GoogleKind = google.thing("account", {
	version: 1,
	ticks: {},
	make: { atLeast: "editor", for: "people" },
	input: obj({ attempt: AttemptId }),
});

export const GoogleGrant = obj({
	email: str(),
	access_token: str(),
	refresh_token: str(),
	expiry_date: num(),
	scope: opt(str()),
});
export type GoogleGrant = Static<typeof GoogleGrant>;

const Record = obj({ email: union([str(), nul()]), token: str(), holder: str(), failedAt: EpochMs });
const Records = google.document("accounts", {
	version: 1,
	keyed: true,
	persist: true,
	schema: Record,
	initial: () => ({ email: null, token: "", holder: "", failedAt: NO_TIME }),
	checkpointWhen: () => true,
});

export const GoogleAccounts = google.local("store", {
	version: 1,
	params: {},
	members: {
		records: keyed(Record),
		save: method(obj({ thing: ThingId, grant: GoogleGrant, mode: union([lit("create"), lit("reconnect")]) })),
		clear: method(obj({ thing: ThingId })),
		authorize: method(obj({ thing: ThingId }), str()),
		settle: method(
			obj({ thing: ThingId, token: str(), change: obj({ holder: opt(str()), failedAt: opt(EpochMs) }) }),
			bool(),
		),
	},
});

export function googleAccount(refresh: (grant: GoogleGrant, signal: AbortSignal) => Promise<GoogleGrant>) {
	return defineFacet((host) => {
		host.serve(GoogleAccounts, (_params, self) => {
			const records = self.document(Records);
			const lifecycle = credentialLifecycle(self, {
				read: async (tx, thing: ThingId) => {
					const row = await tx.draft(records, thing);
					return row.token === "" ? undefined : { ...row };
				},
				update: async (tx, thing, change: CredentialChange<never>) => {
					const row = await tx.draft(records, thing);
					if (change.holder !== undefined) row.holder = change.holder;
					if (change.failedAt !== undefined) row.failedAt = change.failedAt;
				},
				settleAfterReload: async (thing, token, { metadata: _metadata, ...change }, ctx) =>
					(await ctx.get(GoogleAccounts, {})).settle({ thing, token, change }, ctx),
			});
			self.open(
				(ctx) =>
					lifecycle.reconcile(
						records.keys(ctx),
						async (key) => {
							const row = await records.get(key, ctx);
							return { thing: key as ThingId, tokens: row?.token ? [row.token] : [] };
						},
						ctx,
					),
				() => {},
			);
			return {
				records,
				// The authorized kind chooses creation or reconnect; reconnect cannot recreate a retired record.
				save: async ({ thing, grant, mode }, ctx) => {
					const kept = await lifecycle.save(
						thing,
						grant,
						async (tx, selection) => {
							const row = await tx.draft(records, thing);
							if (mode === "create" ? row.token !== "" : row.token === "" || row.email !== grant.email)
								return { kind: "refused" };
							const previous = row.token;
							Object.assign(row, selection, { email: grant.email });
							return { kind: "selected", ...(previous === "" ? {} : { previous }) };
						},
						ctx,
					);
					if (!kept) throw invalid("args", "google: sign in to the existing email");
					return null;
				},
				clear: async ({ thing }, ctx) => {
					await records.retire(thing, ctx);
					return null;
				},
				authorize: ({ thing }, ctx) =>
					lifecycle.run(thing, async () => {
						const row = await lifecycle.read(thing, ctx);
						if (row === undefined || credentialCooling(row.failedAt))
							throw invalid("args", "google: sign in again");
						const credential = lifecycle.access<GoogleGrant>(thing, row, () => undefined, ctx);
						try {
							const current = await credential.read();
							const fresh =
								current.expiry_date > Date.now()
									? current
									: await credential.modify((grant, signal) =>
											grant.expiry_date > Date.now() ? Promise.resolve(undefined) : refresh(grant, signal),
										);
							if (row.failedAt > 0) await lifecycle.settle(thing, row.token, { failedAt: NO_TIME }, ctx);
							return fresh.access_token;
						} catch (error) {
							if (credential.needsSignIn) throw invalid("args", "google: sign in again");
							throw error;
						}
					}),
				settle: ({ thing, token, change }, ctx) => lifecycle.settle(thing, token, change, ctx),
			};
		});
		thingServer(host, GoogleKind, {
			implement: () => ({}),
			// The pending Thing owns any secret of a creation that never commits; retirement cleans it.
			making: async ({ thing, by, input }, ctx) => {
				if (by.kind !== "person") throw invalid("args", "google: a person signs in");
				const signIns = await ctx.get(CredentialSignIns, { person: by.person });
				const credential = await signIns.adopt({ attempt: input.attempt, flow: flowOf(GoogleKind) }, ctx);
				if (checkValue(GoogleGrant, credential) !== undefined) throw invalid("args", "google: invalid grant");
				await (await ctx.get(GoogleAccounts, {})).save(
					{ thing, grant: credential as GoogleGrant, mode: "create" },
					ctx,
				);
			},
			deleted: async (thing, ctx) => {
				await (await ctx.get(GoogleAccounts, {})).clear({ thing }, ctx);
			},
		});
	});
}

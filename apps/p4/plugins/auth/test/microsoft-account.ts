// Synthetic direct OAuth Microsoft account: its own keyed documents and camel-case grant, retaining the public
// client and tenant; reconnect is bound to the stable account ID, so the email may change.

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

const microsoft = plugin("test-microsoft-account");
export const MicrosoftKind = microsoft.thing("account", {
	version: 1,
	ticks: {},
	make: { atLeast: "editor", for: "people" },
	input: obj({ attempt: AttemptId }),
});

export const MicrosoftGrant = obj({
	email: str(),
	accountId: str(),
	clientId: str(),
	tenant: str(),
	accessToken: str(),
	refreshToken: str(),
	expiresAt: num(),
});
export type MicrosoftGrant = Static<typeof MicrosoftGrant>;

const Record = obj({ email: union([str(), nul()]), accountId: str(), token: str(), holder: str(), failedAt: EpochMs });
const Records = microsoft.document("accounts", {
	version: 1,
	keyed: true,
	persist: true,
	schema: Record,
	initial: () => ({ email: null, accountId: "", token: "", holder: "", failedAt: NO_TIME }),
	checkpointWhen: () => true,
});

const Metadata = obj({ email: str() });
export const MicrosoftAccounts = microsoft.local("store", {
	version: 1,
	params: {},
	members: {
		records: keyed(Record),
		save: method(obj({ thing: ThingId, grant: MicrosoftGrant, mode: union([lit("create"), lit("reconnect")]) })),
		clear: method(obj({ thing: ThingId })),
		authorize: method(obj({ thing: ThingId }), str()),
		settle: method(
			obj({
				thing: ThingId,
				token: str(),
				change: obj({ holder: opt(str()), failedAt: opt(EpochMs), metadata: opt(Metadata) }),
			}),
			bool(),
		),
	},
});

export function microsoftAccount(refresh: (grant: MicrosoftGrant, signal: AbortSignal) => Promise<MicrosoftGrant>) {
	return defineFacet((host) => {
		host.serve(MicrosoftAccounts, (_params, self) => {
			const records = self.document(Records);
			const lifecycle = credentialLifecycle(self, {
				read: async (tx, thing: ThingId) => {
					const row = await tx.draft(records, thing);
					return row.token === "" ? undefined : { ...row };
				},
				update: async (tx, thing, { metadata, ...change }: CredentialChange<Static<typeof Metadata>>) => {
					Object.assign(await tx.draft(records, thing), change, metadata);
				},
				settleAfterReload: async (thing, token, change, ctx) =>
					(await ctx.get(MicrosoftAccounts, {})).settle({ thing, token, change }, ctx),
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
							if (mode === "create" ? row.token !== "" : row.token === "" || row.accountId !== grant.accountId)
								return { kind: "refused" };
							const previous = row.token;
							Object.assign(row, selection, { email: grant.email, accountId: grant.accountId });
							return { kind: "selected", ...(previous === "" ? {} : { previous }) };
						},
						ctx,
					);
					if (!kept) throw invalid("args", "microsoft: sign in to the existing account ID");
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
							throw invalid("args", "microsoft: sign in again");
						const credential = lifecycle.access<MicrosoftGrant>(thing, row, ({ email }) => ({ email }), ctx);
						try {
							const current = await credential.read();
							const fresh =
								current.expiresAt > Date.now()
									? current
									: await credential.modify((grant, signal) =>
											grant.expiresAt > Date.now() ? Promise.resolve(undefined) : refresh(grant, signal),
										);
							if (row.failedAt > 0) await lifecycle.settle(thing, row.token, { failedAt: NO_TIME }, ctx);
							return fresh.accessToken;
						} catch (error) {
							if (credential.needsSignIn) throw invalid("args", "microsoft: sign in again");
							throw error;
						}
					}),
				settle: ({ thing, token, change }, ctx) => lifecycle.settle(thing, token, change, ctx),
			};
		});
		thingServer(host, MicrosoftKind, {
			implement: () => ({}),
			// The pending Thing owns any secret of a creation that never commits; retirement cleans it.
			making: async ({ thing, by, input }, ctx) => {
				if (by.kind !== "person") throw invalid("args", "microsoft: a person signs in");
				const signIns = await ctx.get(CredentialSignIns, { person: by.person });
				const credential = await signIns.adopt({ attempt: input.attempt, flow: flowOf(MicrosoftKind) }, ctx);
				if (checkValue(MicrosoftGrant, credential) !== undefined) throw invalid("args", "microsoft: invalid grant");
				await (await ctx.get(MicrosoftAccounts, {})).save(
					{ thing, grant: credential as MicrosoftGrant, mode: "create" },
					ctx,
				);
			},
			deleted: async (thing, ctx) => {
				await (await ctx.get(MicrosoftAccounts, {})).clear({ thing }, ctx);
			},
		});
	});
}

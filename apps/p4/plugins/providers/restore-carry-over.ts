// The providers plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `sign-ins`): the model providers'
// logins. A restore replaces the new Pi's model providers with the old Pi's, whose credentials the old machine's vault
// sealed: a login made at the first start (a typed API key, an OAuth sign-in, a key the login import follows in an
// environment variable) would be gone, and the restored ones ask to sign in again. So each login whose credential can be
// read is carried with its thing's name and the variable it follows. On the restored Pi it goes to the model provider of
// its provider type that holds it already (nothing to do), else to one of that type whose credential can't be used, so
// the session defaults and sessions naming that provider by id work again with their model; else a new model provider
// in Pi is made with it (a working one with another credential is never replaced). Both go through the owner's held
// sign-in, as a sign-in again and a make do, so the credential and its source are kept as any sign-in's.

import {
	arr,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	obj,
	type P4Principal,
	type Reference,
	type Static,
	str,
	unknown,
} from "@earendil-works/p4/v1";
import { flowOf, type LoginSource } from "@earendil-works/p4/v1/auth";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	ProviderId,
	ProviderTypeId,
	providerTypeOf,
} from "./contract.ts";
import { type CarriedLogin, ModelProviderStore } from "./own.server.ts";
import { providersPlugin } from "./plugin.ts";

/** One carried login: its model provider on the new Pi, its name there, its provider type, variable and credential. */
const Carried = obj({
	provider: ProviderId,
	name: str({ min: 1, max: 200 }),
	providerType: ProviderTypeId,
	variable: str(),
	credential: unknown(),
});

/** The record: every carried login. */
const Record = arr(Carried);

type Carried = Static<typeof Carried>;

/** The providers' pi-ai ids, in `BUILT_IN_MODEL_PROVIDERS`' order. */
const PROVIDER_TYPES = BUILT_IN_PROVIDERS.map(providerTypeOf);

/** Contributes the model providers' carry-over on `host`. */
export function contributeCarryOver(host: FacetHost<P4Principal>): void {
	contribute(host, providersPlugin.id("carry-over"), (self) => {
		const store = self.get(ModelProviderStore, {});
		const things = self.get(Things, {});
		self.contribute(RestoreCarryOvers, [
			{
				name: providersPlugin.id("logins"),
				stage: "sign-ins",
				exported: async (ctx) => {
					const logins = await store.logins({}, ctx);
					if (logins.length === 0) return null;
					const carried: JsonValue[] = [];
					for (const login of logins) {
						const { credential, ...rest } = await withName(login, things, ctx);
						// The store decoded it from the JSON it stored.
						carried.push({ ...rest, credential: credential as JsonValue });
					}
					return carried;
				},
				apply: async (record, ctx) => {
					// A record this plugin exported, read back from a file (a trust boundary).
					if (checkValue(Record, record) !== undefined) {
						throw invalid("args", "providers: the carried logins are not ones this plugin exported");
					}
					for (const login of record as unknown as readonly Carried[]) await applyLogin(login, ctx);
				},
			},
		]);
	});
}

/** Login `login` with its thing's name (the kind's provider name for a thing without one). */
async function withName(
	login: CarriedLogin,
	things: Reference<typeof Things>,
	ctx: Ctx<P4Principal>,
): Promise<Carried> {
	const name = (await things.nameOf({ thing: login.provider }, ctx)) ?? providerName(login.providerType);
	return { ...login, name };
}

/** Puts carried login `login` on this Pi (see the file's head). A provider type no kind serves here is skipped. */
async function applyLogin(login: Carried, ctx: Ctx<P4Principal>): Promise<void> {
	const at = PROVIDER_TYPES.indexOf(login.providerType);
	if (at === -1) return;
	const Kind = BUILT_IN_MODEL_PROVIDERS[at]!;
	const store = await ctx.get(ModelProviderStore, {});
	const place = await store.placeOf(
		{ providerType: login.providerType, variable: login.variable, credential: login.credential },
		ctx,
	);
	if (place.kind === "holds") return;
	const things = await ctx.get(Things, {});
	const person = await things.owner({}, ctx);
	const flow = flowOf(Kind);
	const source: LoginSource | undefined =
		login.variable === "" ? undefined : { kind: "env", variable: login.variable };
	const signIns = await ctx.get(CredentialSignIns, { person });
	const attempt = await signIns.hold(
		{ flow, credential: login.credential, ...(source === undefined ? {} : { source }) },
		ctx,
	);
	if (place.kind === "signInAgain") {
		await store.replace({ provider: place.provider, providerType: login.providerType, person, attempt, flow }, ctx);
		return;
	}
	// Keyed by the new Pi's model provider: made again after a crash, the one made first is answered.
	const workspace = await things.pi({}, ctx);
	const by = { kind: "person", person } as const;
	await makeThing(things, Kind, { workspace, name: login.name, input: { attempt }, by, key: login.provider }, ctx);
}

/** Built-in provider `providerType`'s name, as people read it. */
function providerName(providerType: ProviderTypeId): string {
	return BUILT_IN_PROVIDERS[PROVIDER_TYPES.indexOf(providerType)]?.name ?? providerType;
}

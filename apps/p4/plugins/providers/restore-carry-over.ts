// The providers plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `sign-ins`): the model providers'
// logins. A restore replaces the new Pi's model providers with the old Pi's, whose credentials the old machine's vault
// sealed: a login made at the first start (a typed API key, an OAuth sign-in, a key the login import follows in an
// environment variable) would be gone, and the restored ones ask to sign in again. So each login whose credential can be
// read is carried with its thing's name and the variable it follows. Only Pi's own model providers (things in Pi itself)
// are carried and matched: one in a project or another workspace is that workspace's, and must not reach Pi's agents.
// On the restored Pi a login goes to the model provider of its provider type that holds it already (nothing to do; one
// holding it from another source takes the carried source), else to one of that type whose credential can't be used,
// so the session defaults and sessions naming that provider by id work again with their model; else a new model
// provider in Pi is made with it (a working one with another credential is never replaced). Both go through the
// owner's held sign-in, as a sign-in again and a make do, so the credential and its source are kept as any sign-in's.

import {
	arr,
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
	obj,
	type P4Principal,
	type Reference,
	type Static,
	str,
	type ThingId,
	unknown,
} from "@earendil-works/p4/v1";
import { flowOf, type LoginSource } from "@earendil-works/p4/v1/auth";
import { callerKey, Gives, makeThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/p4/v1/server/backup";
import { BUILT_IN_PROVIDERS, builtInKindOf, ModelProviderV1, ProviderId, ProviderTypeId } from "./contract.ts";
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
const CarriedLogins = arr(Carried);

type Carried = Static<typeof Carried>;

/** Contributes the model providers' carry-over on `host`. */
export function contributeCarryOver(host: FacetHost<P4Principal>): void {
	contribute(host, providersPlugin.id("carry-over"), (self) => {
		const store = self.get(ModelProviderStore, {});
		const things = self.get(Things, {});
		self.contribute(RestoreCarryOvers, [
			restoreCarryOver(CarriedLogins, {
				name: providersPlugin.id("logins"),
				stage: "sign-ins",
				exported: async (ctx) => {
					const logins = await store.logins({ among: await providersInPi(things, ctx) }, ctx);
					if (logins.length === 0) return null;
					const carried: Carried[] = [];
					for (const login of logins) carried.push(await withName(login, things, ctx));
					return carried;
				},
				apply: async (logins, ctx) => {
					for (const login of logins) await applyLogin(login, ctx);
				},
			}),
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
	const Kind = builtInKindOf(login.providerType);
	if (Kind === undefined) return;
	const store = await ctx.get(ModelProviderStore, {});
	const things = await ctx.get(Things, {});
	const among = await providersInPi(things, ctx);
	const place = await store.placeOf(
		{ providerType: login.providerType, variable: login.variable, credential: login.credential, among },
		ctx,
	);
	if (place.kind === "holds") return;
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

/** The model providers in Pi itself (not in a project or another workspace below it), as its owner sees them. */
async function providersInPi(things: Reference<typeof Things>, ctx: Ctx<P4Principal>): Promise<ProviderId[]> {
	const pi = await things.pi({}, ctx);
	// A caller key reads the person's id alone (the name is no part of it).
	const owner = callerKey({ kind: "person", person: await things.owner({}, ctx), name: "" });
	const answers = (await ctx.get(Gives, { workspace: pi, callerKey: owner })).answers.value;
	return Object.entries(answers).flatMap(([thing, answer]) => {
		// The answers are keyed by thing id: a model provider's when its kind implements the interface; depth 0: in Pi.
		const provider = answer.depth === 0 ? idOf(ModelProviderV1, { ...answer, thing: thing as ThingId }) : undefined;
		return provider === undefined ? [] : [provider];
	});
}

/** Built-in provider `providerType`'s name, as people read it. */
function providerName(providerType: ProviderTypeId): string {
	return BUILT_IN_PROVIDERS.find((provider) => provider.providerType === providerType)?.name ?? providerType;
}

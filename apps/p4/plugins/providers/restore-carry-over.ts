// The providers plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `sign-ins`): the model providers'
// logins. A restore replaces the new Pi's model providers with the old Pi's, whose credentials the old machine's vault
// sealed: a login made at the first start (a typed API key, an OAuth sign-in, a key the login import follows in an
// environment variable) would be gone, and the restored ones ask to sign in again. So each login whose credential can
// be read is carried with its thing's name and the variable it follows. Only Pi's own model providers (things in Pi
// itself) are carried and matched: one in a project or another workspace is that workspace's, and must not reach Pi's
// agents. On the restored Pi a login goes to the model provider of its provider type that holds it already (nothing to
// do; one holding it from another source takes the carried source), else to one of that type whose credential can't be
// used, so the session defaults and sessions naming that provider by id work again with their model; else a new model
// provider in Pi is made with it (a working one with another credential is never replaced). Both go through the owner's
// held sign-in, as a sign-in again and a make do, so the credential and its source are kept as any sign-in's. Each
// model provider takes at most one carried login: two with the same key from different sources (a typed key and a copy
// following a variable, or two alike) get one each, whatever the logins' order: the logins already held claim theirs
// first, then each login takes one that can't be used following its variable, then one holding its key from another
// source, then any other, so a second run finds each held and changes nothing, and a variable's change reaches only the
// login following it.

import {
	arr,
	type Ctx,
	callerKeyOf,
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
import { Gives, makeThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/p4/v1/server/backup";
import { BUILT_IN_PROVIDERS, builtInKindOf, ModelProviderV1, ProviderId, ProviderTypeId } from "./contract.ts";
import { type LoginPlace, ModelProviderStore } from "./own.server.ts";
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
					const inPi = await providersInPi(things, ctx);
					const among = inPi.map(({ provider }) => provider);
					const logins = await store.logins({ among }, ctx);
					if (logins.length === 0) return null;
					const names = new Map(inPi.map(({ provider, name }) => [provider, name]));
					// A thing without a name of its own reads as its kind's provider name.
					return logins.map((login) => ({
						...login,
						name: names.get(login.provider) || providerName(login.providerType),
					}));
				},
				apply: async (logins, ctx) => {
					const among = (await providersInPi(things, ctx)).map(({ provider }) => provider);
					// The model providers a carried login took: each takes at most one.
					const claimed = new Set<ProviderId>();
					const free = () => among.filter((provider) => !claimed.has(provider));
					// First the model providers holding a carried login already, then the ones that can't be used following
					// a carried login's variable, then the ones holding its key from another source, then any other place,
					// each step over every login before the next: a login processed first never takes the place another
					// login matches better.
					let pending: Carried[] = [];
					for (const login of logins) {
						const place = await placeOf(login, free(), "variable", ctx);
						if (place?.kind === "holds") claimed.add(place.provider);
						else if (place !== undefined) pending.push(login);
					}
					for (const match of ["variable", "own"] as const) {
						const rest: Carried[] = [];
						for (const login of pending) {
							const place = (await placeOf(login, free(), match, ctx))!;
							if (place.kind === "none") rest.push(login);
							else claimed.add(await applyLogin(login, place, ctx));
						}
						pending = rest;
					}
					for (const login of pending) {
						claimed.add(await applyLogin(login, (await placeOf(login, free(), "any", ctx))!, ctx));
					}
				},
			}),
		]);
	});
}

/**
 * Where carried login `login` goes among model providers `among` (`match`: see `ModelProviderStore.placeOf`);
 * `undefined` for a provider type no kind serves.
 */
async function placeOf(
	login: Carried,
	among: readonly ProviderId[],
	match: "variable" | "own" | "any",
	ctx: Ctx<P4Principal>,
) {
	if (builtInKindOf(login.providerType) === undefined) return undefined;
	const store = await ctx.get(ModelProviderStore, {});
	const { providerType, variable, credential } = login;
	return store.placeOf({ providerType, variable, credential, among: [...among], match }, ctx);
}

/**
 * Puts carried login `login` on this Pi at `place` (among the model providers no other carried login took; see the
 * file's head). Answers the model provider that holds it.
 */
async function applyLogin(login: Carried, place: LoginPlace, ctx: Ctx<P4Principal>): Promise<ProviderId> {
	// Only logins of a provider type a kind serves are pending.
	const Kind = builtInKindOf(login.providerType)!;
	const store = await ctx.get(ModelProviderStore, {});
	const things = await ctx.get(Things, {});
	if (place.kind === "holds") return place.provider;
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
		return place.provider;
	}
	// Keyed by the new Pi's model provider: made again after a crash, the one made first is answered.
	const workspace = await things.pi({}, ctx);
	const by = { kind: "person", person } as const;
	const { thing } = await makeThing(
		things,
		Kind,
		{ workspace, name: login.name, input: { attempt }, by, key: login.provider },
		ctx,
	);
	// A thing of a model provider kind.
	return thing as ProviderId;
}

/**
 * The model providers in Pi itself (not in a project or another workspace below it) with their names, as its owner
 * sees them.
 */
async function providersInPi(
	things: Reference<typeof Things>,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly provider: ProviderId; readonly name: string }[]> {
	const pi = await things.pi({}, ctx);
	const owner = callerKeyOf({ kind: "person", person: await things.owner({}, ctx) });
	const answers = (await ctx.get(Gives, { workspace: pi, callerKey: owner })).answers.value;
	return Object.entries(answers).flatMap(([thing, answer]) => {
		// The answers are keyed by thing id: a model provider's when its kind implements the interface; depth 0: in Pi.
		const provider = answer.depth === 0 ? idOf(ModelProviderV1, { ...answer, thing: thing as ThingId }) : undefined;
		return provider === undefined ? [] : [{ provider, name: answer.name }];
	});
}

/** Built-in provider `providerType`'s name, as people read it. */
function providerName(providerType: ProviderTypeId): string {
	return BUILT_IN_PROVIDERS.find((provider) => provider.providerType === providerType)?.name ?? providerType;
}

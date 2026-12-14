// Global Radius owns the Pi's OAuth credential. Auth hands the same pi-ai login to a browser and the commands;
// Secrets binds it to the seeded Radius thing, and the plugin's own store keeps and refreshes it (`credential.ts`).
// A sign-in pins the gateway, principal and organization. Every new bearer is checked against them before use. The
// identity (`Kept`, a document) and the credential (a table, its refresh lease a row's) are two stores of the plugin,
// joined by the sign-in's fresh id; a start finds them disagreeing only after a stop between the two commits.
// A restore carries the sign-in, credential included (`carried`), and the restored Pi signs in with it again (`adopt`):
// the restored credential was sealed with the old machine's key. Adopting restores the carried pin with the credential
// and verifies it as any bearer is (`token`): refreshed when it expired, refused when it names another account. Each
// carried record has an id given at export; the last one adopted is kept (`Kept.consumed`) through a sign-out or
// another sign-in, so the same record applied again changes nothing.

import { createHash } from "node:crypto";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Credential,
	type Ctx,
	type FacetHost,
	type HandleOf,
	invalid,
	lit,
	method,
	nul,
	obj,
	type P4Principal,
	PersonId,
	type Provider,
	type Reference,
	reportError,
	type Static,
	str,
	type ThingId,
	union,
	unknown,
	until,
	uuidv7,
} from "@earendil-works/p4/v1";
import { AttemptId } from "@earendil-works/p4/v1/auth";
import { loadProvider, OneThing, radiusGateway, ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns, saveSignInCredential } from "@earendil-works/p4/v1/server/auth";
import { piAiFlow } from "@earendil-works/p4/v1/server/providers";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { CommandSignIn, CommandSignInState } from "./command-sign-in.ts";
import { AccountState, RadiusAccount } from "./contract.ts";
import { RadiusCredential } from "./credential.ts";
import { identityOf } from "./identity.ts";
import { messages } from "./messages.ts";
import { LOGIN_FLOW, RADIUS_PROVIDER } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { nameOf, radiusError } from "./problems.ts";

/** Each sign-in gets a fresh id. A consumer of an older sign-in never gets the new one's bearer. */
const Access = obj({ signIn: str(), gateway: str(), principal: str(), organization: str() });

/** The sign-in server code may use now, or no access. */
export type AccountAccess = Static<typeof Access> | null;

/**
 * A sign-in as a restore carries it: the record's id (a fresh one at each export, what marks it adopted), whom it is
 * (as `/v1/context` named them at sign-in) and pi-ai's credential, the token set. A file brings it back (a trust
 * boundary): the credential is checked again as a sign-in's is.
 */
export const CarriedSignIn = obj({
	id: str({ min: 1 }),
	gateway: str({ min: 1 }),
	principal: str(),
	organization: str(),
	organizationName: str(),
	user: str(),
	credential: unknown(),
});

/** A sign-in as a restore carries it (see the schema). */
export type CarriedSignIn = Static<typeof CarriedSignIn>;

/**
 * Server-only. The Radius thing checks ownership before forwarding a page's call. `carried`, `carriedHeld` and `adopt`
 * are a restore's carry-over (`restore-carry-over.ts`).
 */
export const RadiusAccountSignIn = radiusPlugin.local("account-sign-in", {
	// 3: `carried`, `carriedHeld`, `adopt`.
	version: 3,
	params: {},
	members: {
		account: AccountState,
		access: union([Access, nul()]),
		commandSignIn: CommandSignInState,
		signIn: method(obj({ person: PersonId, attempt: AttemptId })),
		signOut: method(obj({})),
		startCommandSignIn: method(obj({})),
		token: method(obj({ signIn: str() }), str()),
		/** The current sign-in with its credential; `null` signed out, asked to sign in again, or unreadable here. */
		carried: method(obj({}), union([CarriedSignIn, nul()])),
		/**
		 * `carried` as the restore's last read, after its pull: the grant as the pull's refreshes left it, and no refresh
		 * on this Pi for a while after it (`RadiusCredential.credentialHeld`), so the carried grant stays the newest.
		 */
		carriedHeld: method(obj({}), union([CarriedSignIn, nul()])),
		/**
		 * Signs the Pi in with the carried sign-in as its owner, its pin (gateway, principal, organization) with its
		 * credential, in place of the one it has, then verifies it as every bearer is; nothing when this record (by its
		 * id) was adopted before, whatever was chosen since. One that names another account shows as such.
		 */
		adopt: method(CarriedSignIn),
	},
});

/** A changed principal or organization requires a fresh sign-in even after a restart. */
const Identity = obj({
	signIn: str(),
	gateway: str(),
	principal: str(),
	organization: str(),
	organizationName: str(),
	user: str(),
});

type Identity = Static<typeof Identity>;

const State = union([
	obj({ kind: lit("signedOut") }),
	obj({ kind: lit("signedIn"), identity: Identity }),
	obj({ kind: lit("otherAccount"), identity: Identity }),
]);

type State = Static<typeof State>;

/**
 * `consumed`: the id of the last carried record adopted (`CarriedSignIn.id`), kept through a sign-out or another
 * sign-in: a restore applying the same record again changes nothing. A credential the restored Pi can read under the
 * same pin is no such mark: a restore may bring back a grant Radius revoked since.
 */
const Kept = radiusPlugin.document("global-sign-in", {
	schema: obj({ state: State, consumed: union([str(), nul()]) }),
	// 2: `consumed`.
	version: 2,
	// The one older version, 1, is `{ state }` with this `State`, checked by its schema as it was written: read as is.
	migrate: (old) => ({ state: (old as { state: State }).state, consumed: null }),
	initial: () => ({ state: { kind: "signedOut" as const }, consumed: null }),
	persist: true,
	checkpointWhen: () => true,
});

/** The OAuth method of pi-ai's Radius sign-in: the one way the Pi signs in, and its credential's type. */
const OAUTH = "oauth";

/**
 * The Pi's Radius sign-in flow, the page's form's and the commands': pi-ai's Radius OAuth (by browser or device code),
 * run as providers runs a pi-ai login (`piAiFlow`).
 */
export const RADIUS_SIGN_IN = piAiFlow(LOGIN_FLOW, { oauth: messages.message("signIn") }, loadRadius);

/** pi-ai's Radius provider. */
async function loadRadius(): Promise<Provider> {
	const provider = await loadProvider(RADIUS_PROVIDER);
	if (provider === undefined) throw new Error("radius: pi-ai has no Radius provider");
	return provider;
}

/** A choice supersedes every sign-in still verifying its identity, including a command waiting on a device code. */
export type Claim = { readonly generation: number };

/** How a new sign-in was made: verified already (its bearer's hash), or by adopting carried record `of` (its id). */
type Made = { readonly kind: "verified"; readonly hash: string } | { readonly kind: "adopted"; readonly of: string };

/** Serves the global sign-in, its command interaction and the common verified bearer for all consumers. */
export function serveAccountSignIn(host: FacetHost<P4Principal>): void {
	host.serve(
		RadiusAccountSignIn,
		(_params, self) => {
			const kept = self.document(Kept);
			const credentials = self.get(RadiusCredential, {});
			const secrets = self.get(Secrets, {});
			const account = self.get(OneThing, { kind: RadiusAccount.name });
			const runtime = self.registry(ServerRuntime);
			const live = Promise.withResolvers<Context>();
			const flow = new SignInFlow(kept, credentials, configuredGateway());
			const command = new CommandSignIn({
				state: self.writable<CommandSignInState>({ kind: "none", problem: null }),
				live: live.promise,
				// Its scope lasts as long as the flow; the object's end aborts the interaction's signal.
				run: (interaction, context) =>
					runtime.value.host.root(
						(ctx) => RADIUS_SIGN_IN.run(interaction, { method: OAUTH, thing: null }, ctx),
						context,
					),
				begin: () => flow.choose(),
				signIn: (credential, claim, context) =>
					runtime.value.host.root(async (ctx) => {
						const person = await (await ctx.get(Things, {})).owner({}, ctx);
						const signIns = await ctx.get(CredentialSignIns, { person });
						if (!flow.holds(claim)) return;
						const attempt = await signIns.hold({ flow: LOGIN_FLOW, credential }, ctx);
						await flow.signIn(person, attempt, claim, ctx);
					}, context),
			});
			// If a stop split credential selection from recording the verified identity, trust neither half.
			self.open(
				async (ctx) => {
					const current = credentials.current.value;
					const { state } = kept.value;
					if (current !== null && (state.kind === "signedOut" || state.identity.signIn !== current.signIn)) {
						await credentials.signOut({}, ctx);
					}
					const thing = account.thing.value;
					if (thing !== "" && current === null) await secrets.keepOnly({ thing }, ctx);
				},
				() => {
					flow.choose();
				},
			);
			self.onLive(async (ctx) => {
				live.resolve(ctx);
			});
			return {
				account: self.derive([kept, credentials.current], ([{ state }, current]) => flow.shown(state, current)),
				access: self.derive([kept, credentials.current], ([{ state }, current]) =>
					flow.accessOf(state, current?.signIn),
				),
				commandSignIn: self.derive([command.state], ([now]) => now),
				signIn: async ({ person, attempt }, ctx) => {
					command.stop();
					const claim = flow.choose();
					const shown = (await ctx.get(CredentialSignIns, { person })).attempt.value;
					if (
						shown?.attempt !== attempt ||
						shown.status !== "done" ||
						shown.flow !== LOGIN_FLOW ||
						shown.method !== OAUTH
					) {
						throw oauthOnly();
					}
					await flow.signIn(person, attempt, claim, ctx);
					return null;
				},
				signOut: async (_args, ctx) => {
					command.stop();
					await flow.signOut(ctx);
					return null;
				},
				startCommandSignIn: async (_args, ctx) => {
					await command.start(ctx);
					return null;
				},
				token: ({ signIn }, ctx) => flow.token(signIn, ctx),
				carried: (_args, ctx) => flow.carried((signIn) => credentials.credential({ signIn }, ctx)),
				carriedHeld: (_args, ctx) => flow.carried((signIn) => credentials.credentialHeld({ signIn }, ctx)),
				adopt: async (carried, ctx) => {
					if (kept.value.consumed === carried.id) return null;
					await flow.adopt(carried, () => command.stop(), ctx);
					return null;
				},
			};
		},
		{ untraced: true },
	);
}

/** An invalid gateway must not stop the rest of the Pi. */
function configuredGateway(): string | undefined {
	try {
		return radiusGateway();
	} catch (error) {
		reportError("radius: no Radius gateway", error, BACKGROUND_CONTEXT);
		return undefined;
	}
}

function oauthOnly() {
	return invalid("args", "radius: only a finished Radius sign-in by browser or code signs this Pi in", {
		message: messages.message("apiKey"),
	});
}

/** Only commits queue behind one another. A blocked identity request never holds up a sign-out or a new login. */
class SignInFlow {
	readonly #kept: HandleOf<typeof Kept>;
	readonly #credentials: Reference<typeof RadiusCredential>;
	readonly #gateway: string | undefined;
	#generation = 0;
	#line: Promise<unknown> = Promise.resolve();
	#verified: { readonly signIn: string; readonly hash: string } | undefined;
	#asking: { readonly signIn: string; readonly done: Promise<string> } | undefined;

	constructor(
		kept: HandleOf<typeof Kept>,
		credentials: Reference<typeof RadiusCredential>,
		gateway: string | undefined,
	) {
		this.#kept = kept;
		this.#credentials = credentials;
		this.#gateway = gateway;
	}

	choose(): Claim {
		this.#generation += 1;
		return { generation: this.#generation };
	}

	holds(claim: Claim): boolean {
		return claim.generation === this.#generation;
	}

	shown(state: State, current: Reference<typeof RadiusCredential>["current"]["value"]): AccountState {
		if (state.kind === "signedOut" || state.identity.signIn !== current?.signIn) return { status: "signedOut" };
		const { gateway, organizationName: organization, user } = state.identity;
		const shown = { gateway, organization, user };
		if (state.kind === "otherAccount") return { status: "signInAgain", why: "otherAccount", ...shown };
		if (gateway !== this.#gateway) return { status: "signInAgain", why: "otherGateway", ...shown };
		if (current.status === "signInAgain") return { status: "signInAgain", why: "sessionEnded", ...shown };
		return { status: "signedIn", ...shown };
	}

	accessOf(state: State, signIn: string | undefined): AccountAccess {
		if (state.kind !== "signedIn" || state.identity.signIn !== signIn || state.identity.gateway !== this.#gateway)
			return null;
		const { gateway, principal, organization } = state.identity;
		return { signIn, gateway, principal, organization };
	}

	async signIn(person: PersonId, attempt: AttemptId, claim: Claim, ctx: Ctx<P4Principal>): Promise<void> {
		const gateway = this.#gateway;
		if (gateway === undefined) throw radiusError(messages.message("otherGateway"), "P4_RADIUS_GATEWAY is wrong");
		const account = await ctx.get(OneThing, { kind: RadiusAccount.name });
		const thing = await until(account.thing, (id) => id !== "", ctx);
		const { token, metadata } = await saveSignInCredential(
			{ person, attempt, flow: LOGIN_FLOW, thing, binding: "unbound" },
			async (credential) => {
				// The matched flow hands Auth pi-ai's credential. Check its method even for server-held attempts.
				const bearer = await initialBearer(credential as Credential, gateway);
				const who = await identityOf(gateway, bearer, ctx);
				return { value: credential, metadata: { who, hash: hashOf(bearer) } };
			},
			ctx,
		);
		const made = { kind: "verified" as const, hash: metadata.hash };
		await this.#commit(thing, token, { gateway, ...metadata.who }, made, claim, ctx);
	}

	/**
	 * Signs in with `carried`, once `stopCommand` stopped a command sign-in under way: its credential held by the owner,
	 * its pin and credential committed unverified, then verified by `token` (a refresh when its access token expired,
	 * `/v1/context` against the pin). A credential that names another account, or whose refresh is refused, leaves the
	 * Pi asking for a sign-in again, as for any sign-in; one that can't be verified now is verified by the next use. One
	 * signed in at another gateway (it changed over the restart, or none is configured) is reported and dropped,
	 * nothing changed: the owner signs in again by hand, and the restore's other carry-overs go on.
	 */
	async adopt(carried: CarriedSignIn, stopCommand: () => void, ctx: Ctx<P4Principal>): Promise<void> {
		const { id, credential, ...pin } = carried;
		const gateway = this.#gateway;
		if (gateway === undefined || pin.gateway !== gateway) {
			const why = new Error(`signed in at ${pin.gateway}; this Pi's gateway: ${gateway ?? "none"}`);
			reportError("radius: the carried sign-in is of another gateway than this Pi's; it is dropped", why, ctx);
			return;
		}
		stopCommand();
		const claim = this.choose();
		const person = await (await ctx.get(Things, {})).owner({}, ctx);
		const signIns = await ctx.get(CredentialSignIns, { person });
		const attempt = await signIns.hold({ flow: LOGIN_FLOW, credential }, ctx);
		const account = await ctx.get(OneThing, { kind: RadiusAccount.name });
		const thing = await until(account.thing, (id) => id !== "", ctx);
		const { token } = await saveSignInCredential(
			{ person, attempt, flow: LOGIN_FLOW, thing, binding: "unbound" },
			(credential) => {
				// `unknown` from the file; `oauthOf` checks it is pi-ai's Radius OAuth credential, and refuses it otherwise.
				oauthOf(credential as Credential, gateway);
				return { value: credential, metadata: null };
			},
			ctx,
		);
		const signIn = await this.#commit(thing, token, pin, { kind: "adopted", of: id }, claim, ctx);
		if (signIn === undefined) return;
		await until(this.#credentials.current, (current) => current?.signIn === signIn, ctx);
		// The account shows a refusal (another account, a session ended); a failure now is retried by the next use.
		await this.token(signIn, ctx).catch(() => undefined);
	}

	/**
	 * Selects credential `token` under `thing` as a new sign-in pinned to `identity`, `made` as it says (an adopted
	 * record's id kept as consumed); its id, or `undefined` (and the credential removed) once another choice superseded
	 * `claim`.
	 */
	#commit(
		thing: ThingId,
		token: string,
		identity: Omit<Identity, "signIn">,
		made: Made,
		claim: Claim,
		ctx: Ctx<P4Principal>,
	): Promise<string | undefined> {
		return this.#inLine(async () => {
			if (!this.holds(claim)) {
				await (await ctx.get(Secrets, {})).remove({ thing, token }, ctx);
				return undefined;
			}
			const signIn = uuidv7();
			await this.#credentials.signIn({ thing, token, signIn }, ctx);
			await this.#kept.change((draft) => {
				draft.state = { kind: "signedIn", identity: { signIn, ...identity } };
				if (made.kind === "adopted") draft.consumed = made.of;
			}, ctx);
			this.#verified = made.kind === "verified" ? { signIn, hash: made.hash } : undefined;
			return signIn;
		});
	}

	/** The current sign-in with its credential as `read` reads it, under a fresh id (`RadiusAccountSignIn.carried`). */
	async carried(read: (signIn: string) => Promise<unknown>): Promise<CarriedSignIn | null> {
		const { state } = this.#kept.value;
		const current = this.#credentials.current.value;
		if (state.kind !== "signedIn" || current?.status !== "signedIn" || state.identity.signIn !== current.signIn)
			return null;
		const credential = await read(current.signIn);
		if (credential === null) return null;
		const { signIn: _signIn, ...who } = state.identity;
		return { id: uuidv7(), ...who, credential };
	}

	signOut(context: Context): Promise<void> {
		this.choose();
		return this.#inLine(async () => {
			await this.#credentials.signOut({}, context);
			await this.#kept.change((draft) => {
				draft.state = { kind: "signedOut" };
			}, context);
		});
	}

	/** One refresh and verification for concurrent consumers; cancellation stops just that caller's wait. */
	async token(signIn: string, context: Context): Promise<string> {
		const pointer = this.#usable(signIn);
		if (this.#asking?.signIn !== signIn) {
			const done = this.#bearer(pointer).finally(() => {
				if (this.#asking?.done === done) this.#asking = undefined;
			});
			this.#asking = { signIn, done };
		}
		const bearer = await awaitWithContext(this.#asking.done, context);
		this.#usable(signIn);
		return bearer;
	}

	#usable(signIn: string): Identity {
		const { state } = this.#kept.value;
		if (
			state.kind === "signedOut" ||
			state.identity.signIn !== signIn ||
			this.#credentials.current.value?.signIn !== signIn
		)
			throw radiusError(messages.message("notSignedIn"), "");
		if (state.kind === "otherAccount") throw radiusError(messages.message("otherAccount"), "");
		if (state.identity.gateway !== this.#gateway) throw radiusError(messages.message("otherGateway"), "");
		return state.identity;
	}

	async #bearer(pointer: Identity): Promise<string> {
		const { signIn, gateway } = pointer;
		const context = BACKGROUND_CONTEXT;
		const answered = await this.#credentials.authorize({ signIn }, context).catch((error: unknown) => {
			throw radiusError(messages.message("accountFailed"), nameOf(error));
		});
		const bearer = answered.auth.apiKey;
		if (answered.source !== "OAuth" || bearer === undefined) throw radiusError(messages.message("accountFailed"), "");
		this.#usable(signIn);
		const hash = hashOf(bearer);
		if (this.#verified?.signIn === signIn && this.#verified.hash === hash) return bearer;
		const who = await identityOf(gateway, bearer, context);
		if (who.principal === pointer.principal && who.organization === pointer.organization) {
			this.#verified = { signIn, hash };
			return bearer;
		}
		await this.#inLine(() =>
			this.#kept.change((draft) => {
				const now = draft.state;
				if (now.kind === "signedIn" && now.identity.signIn === signIn) {
					draft.state = { kind: "otherAccount", identity: pointer };
				}
			}, context),
		);
		throw radiusError(messages.message("otherAccount"), "");
	}

	#inLine<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#line.then(fn, fn);
		this.#line = run.catch(() => undefined);
		return run;
	}
}

/** pi-ai checks its own gateway, which may have changed since we pinned the destination of `/v1/context`. */
async function initialBearer(credential: Credential, gateway: string): Promise<string> {
	const checked = oauthOf(credential, gateway);
	try {
		const oauth = (await loadProvider(RADIUS_PROVIDER))?.auth.oauth;
		const bearer = (await oauth?.toAuth(checked))?.apiKey;
		if (bearer !== undefined) return bearer;
	} catch (error) {
		throw radiusError(messages.message("accountFailed"), nameOf(error));
	}
	throw radiusError(messages.message("accountFailed"), "");
}

/** `credential` as pi-ai's Radius OAuth credential issued by `gateway`; refused when it is not one. */
function oauthOf(credential: Credential, gateway: string): Extract<Credential, { type: typeof OAUTH }> {
	if (credential.type !== OAUTH) throw oauthOnly();
	if (credential.gateway !== gateway) throw radiusError(messages.message("accountFailed"), "wrong issuing gateway");
	return credential;
}

/** Only the hash, never the verified bearer, survives the request. */
function hashOf(bearer: string): string {
	return createHash("sha256").update(bearer).digest("hex");
}

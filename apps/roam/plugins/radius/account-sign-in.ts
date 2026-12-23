// The Pi's Radius sign-in (`RadiusAccountSignIn`): Global Radius owns the Pi's OAuth credential.
// Auth hands the same pi-ai login to a browser and the commands; Secrets binds it to the seeded Radius thing, and the
// plugin's own store keeps and refreshes it (`credential.ts`).
// A sign-in pins the gateway, principal and organization; every new bearer is checked against them before use.
// The identity (a document) and the credential (a table, its refresh lease a row's) are two stores, joined by the
// sign-in's fresh id: a start finds them disagreeing only after a stop between the two commits.
// A restore carries the sign-in with its credential (`carried`) and the restored Pi adopts it once (`adopt`).
// Every page of the owner showing their finished sign-in hands it over (two windows, a tab): one attempt signs the Pi
// in once, and each hand-over gets that one's outcome.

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
	PersonId,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type Static,
	str,
	type ThingId,
	union,
	unknown,
	until,
	uuidv7,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type Attempt, AttemptId, type SignInWay } from "@earendil-works/pi-roam/v1/auth";
import { OneThing, radiusGateway, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	type CredentialInteraction,
	CredentialSignIns,
	saveSignInCredential,
} from "@earendil-works/pi-roam/v1/server/auth";
import { piAiFlow } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	CommandAttempt,
	type CommandFinished,
	CommandSignIn,
	CommandSignInState,
	CommandStart,
} from "./command-sign-in.ts";
import { RadiusAccess } from "./contract.server.ts";
import { AccountState, RadiusAccount } from "./contract.ts";
import { RadiusCredential } from "./credential.ts";
import { identityOf, memberNameOf } from "./identity.ts";
import { messages } from "./messages.ts";
import { LOGIN_FLOW } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { nameOf, radiusError } from "./problems.ts";
import { Queue } from "./queue.ts";
import { loadRadius } from "./radius-provider.ts";
import { RadiusRemote } from "./remote.ts";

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
	version: 1,
	params: {},
	members: {
		account: AccountState,
		access: union([Access, nul()]),
		commandSignIn: CommandSignInState,
		commandAttempt: CommandAttempt,
		signIn: method(obj({ person: PersonId, attempt: AttemptId })),
		signOut: method(obj({})),
		/** Starts the commands' sign-in as `CommandStart` says, ending the one under way. */
		startCommandSignIn: method(CommandStart),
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

/**
 * A changed principal or organization requires a fresh sign-in even after a restart. `user` is the person's name to
 * show, or the principal's id where Radius named nobody (as every store before names were looked up holds it): read
 * through `shownName`, never shown as is.
 */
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
	version: 1,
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

/** A choice supersedes every sign-in still verifying its identity, including a command waiting on a device code. */
export type Claim = { readonly generation: number };

/** How a new sign-in was made: verified already (its bearer's hash), or by adopting carried record `of` (its id). */
type Made = { readonly kind: "verified"; readonly hash: string } | { readonly kind: "adopted"; readonly of: string };

/** Serves the global sign-in, its command interaction and the common verified bearer for all consumers. */
export function serveAccountSignIn(host: FacetHost<PiRoamPrincipal>): void {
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
			// The attempt handed over last and its outcome: a second hand-over of it (a page's, the commands') waits for
			// that one, never choosing again (which would supersede the sign-in it is making).
			let handed:
				| { readonly person: PersonId; readonly attempt: AttemptId; readonly done: Promise<void> }
				| undefined;
			/** `person`'s finished `attempt` handed over once: by `make` unless a hand-over of it is under way or done. */
			const once = (person: PersonId, attempt: AttemptId, make: () => Promise<void>): Promise<void> => {
				if (handed?.attempt !== attempt || handed.person !== person) {
					handed = { person, attempt, done: make() };
					// Each caller observes it; none left waiting (its call ended) leaves it unhandled.
					handed.done.catch(() => undefined);
				}
				return handed.done;
			};
			const command = new CommandSignIn({
				state: self.writable<CommandSignInState>({ kind: "none", problem: null }),
				attempt: self.writable<CommandAttempt>(null),
				live: live.promise,
				// Its scope lasts as long as the flow; the object's end aborts the interaction's signal.
				run: (interaction, way, context) =>
					runtime.value.host.root(async (ctx): Promise<CommandFinished> => {
						if (way === "browser") return browserAttempt(interaction, ctx);
						const credential = await RADIUS_SIGN_IN.run(interaction, { method: OAUTH, thing: null }, ctx);
						return { kind: "credential", credential };
					}, context),
				begin: () => flow.choose(),
				signIn: (finished, claim, context) =>
					runtime.value.host.root(async (ctx) => {
						if (finished.kind === "attempt") {
							const { person, attempt } = finished;
							if (!flow.holds(claim)) return;
							await once(person, attempt, () => flow.signIn(person, attempt, claim, ctx));
							return;
						}
						const person = await (await ctx.get(Things, {})).owner({}, ctx);
						const signIns = await ctx.get(CredentialSignIns, { person });
						if (!flow.holds(claim)) return;
						const attempt = await signIns.hold({ flow: LOGIN_FLOW, credential: finished.credential }, ctx);
						await flow.signIn(person, attempt, claim, ctx);
					}, context),
				turnOnRemote: (claim, context) =>
					runtime.value.host.root(async (ctx) => {
						const { state } = kept.value;
						if (!flow.holds(claim) || state.kind !== "signedIn") return;
						const { principal, organization } = state.identity;
						// The switch is checked against the access everyone uses, which follows this sign-in in a moment.
						const access = await runtime.value.host.registry(RadiusAccess, ctx);
						await until(access, (now) => now?.principal === principal || !flow.holds(claim), ctx);
						const remote = await ctx.get(RadiusRemote, {});
						if (flow.holds(claim)) await remote.setOn({ on: true, account: { principal, organization } }, ctx);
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
			/**
			 * The commands' browser way: the owner's attempt through Auth, as a page's, from the Pi's own origin (Auth's
			 * callback there finishes it), Radius's address told, followed until it finished. The command's end cancels it
			 * while it runs; a finished one is left to its hand-over (a page's may be under way). A page's start replacing
			 * it, or a page cancelling it, ends the command as a page's choice.
			 */
			const browserAttempt = async (
				interaction: CredentialInteraction,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<CommandFinished> => {
				const port = runtime.value.listening()?.port;
				if (port === undefined) throw new Error("radius: the Pi does not listen yet");
				const person = await (await ctx.get(Things, {})).owner({}, ctx);
				const signIns = await ctx.get(CredentialSignIns, { person });
				const browserOrigin = `http://127.0.0.1:${port}`;
				const attempt = await signIns.start(
					{ flow: LOGIN_FLOW, method: OAUTH, way: BY_BROWSER, browserOrigin },
					ctx,
				);
				const end = () => {
					const now = signIns.attempt.value;
					if (now?.attempt === attempt && now.status === "working") {
						signIns.cancel({ attempt }, BACKGROUND_CONTEXT).catch(() => undefined);
					}
				};
				interaction.signal.addEventListener("abort", end, { once: true });
				try {
					const waiting = withAbortSignal(interaction.signal, ctx);
					const ours = (now: Attempt | null) => now?.attempt === attempt;
					const told = await until(
						signIns.attempt,
						(now) => !ours(now) || now?.status !== "working" || now.notices.some(isAddress),
						waiting,
					);
					const address = told?.notices.find(isAddress);
					if (address?.type === "auth_url") interaction.notify({ type: "auth_url", url: address.url });
					const last = await until(signIns.attempt, (now) => !ours(now) || now?.status !== "working", waiting);
					if (last === null || last.attempt !== attempt) {
						command.stop();
						throw new Error("radius: a page's sign-in replaced the commands'");
					}
					if (last.status !== "done") throw new Error("radius: the browser sign-in ended");
					return { kind: "attempt", person, attempt };
				} finally {
					interaction.signal.removeEventListener("abort", end);
				}
			};
			/** Signs the Pi in with `person`'s finished `attempt` in the object's own context: a caller's end ends nothing. */
			const handOver = async (person: PersonId, attempt: AttemptId) =>
				runtime.value.host.root(
					async (ctx) => {
						const shown = (await ctx.get(CredentialSignIns, { person })).attempt.value;
						if (shown?.attempt !== attempt || shown.status !== "done") throw signInEnded();
						if (shown.flow !== LOGIN_FLOW || shown.method !== OAUTH) throw oauthOnly();
						command.stop();
						await flow.signIn(person, attempt, flow.choose(), ctx);
					},
					await live.promise,
				);
			return {
				account: self.derive([kept, credentials.current], ([{ state }, current]) => flow.shown(state, current)),
				access: self.derive([kept, credentials.current], ([{ state }, current]) =>
					flow.accessOf(state, current?.signIn),
				),
				commandSignIn: self.derive([command.state], ([now]) => now),
				commandAttempt: self.derive([command.attempt], ([now]) => now),
				signIn: async ({ person, attempt }, ctx) => {
					await awaitWithContext(
						once(person, attempt, () => handOver(person, attempt)),
						ctx,
					);
					return null;
				},
				signOut: async (_args, ctx) => {
					command.stop();
					await flow.signOut(ctx);
					return null;
				},
				startCommandSignIn: async (start, ctx) => {
					await command.start(start, ctx);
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

/** The browser way of pi-ai's Radius flow (its method question's option). */
const BY_BROWSER: SignInWay = { kind: "option", option: "browser" };

/** Whether `notice` is the provider's address the browser opens. */
function isAddress(notice: Attempt["notices"][number]): boolean {
	return notice.type === "auth_url";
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

/** A hand-over of an attempt that is no longer the person's finished one: used, replaced, cancelled or run out. */
function signInEnded() {
	return invalid("args", "radius: that sign-in was used or has ended", { message: messages.message("signInEnded") });
}

/** A hand-over of a finished sign-in of another flow, or by another method than the Pi's OAuth. */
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
	// Commits, one at a time.
	readonly #line = new Queue();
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
		const { gateway, organizationName: organization } = state.identity;
		const shown = { gateway, organization, user: shownName(state.identity) };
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

	async signIn(person: PersonId, attempt: AttemptId, claim: Claim, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		const gateway = this.#gateway;
		if (gateway === undefined) throw radiusError(messages.message("otherGateway"), "PI_ROAM_RADIUS_GATEWAY is wrong");
		const account = await ctx.get(OneThing, { kind: RadiusAccount.name });
		const thing = await until(account.thing, (id) => id !== "", ctx);
		const { token, metadata } = await saveSignInCredential(
			{ person, attempt, flow: LOGIN_FLOW, thing, binding: "unbound" },
			async (credential) => {
				// The matched flow hands Auth pi-ai's credential. Check its method even for server-held attempts.
				const bearer = await initialBearer(credential as Credential, gateway);
				const found = await identityOf(gateway, bearer, ctx);
				const user = found.user ?? (await memberNameOf(gateway, bearer, found, ctx)) ?? found.principal;
				return { value: credential, metadata: { who: { ...found, user }, hash: hashOf(bearer) } };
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
	async adopt(carried: CarriedSignIn, stopCommand: () => void, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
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
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<string | undefined> {
		return this.#line.run(async () => {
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
		return this.#line.run(async () => {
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

	/**
	 * Names sign-in `pointer`'s person `user` while it is still the sign-in and unnamed: a sign-in from before names were
	 * looked up, or whose lookup failed, gets its name with its next verified bearer.
	 */
	async #name(pointer: Identity, user: string | null): Promise<void> {
		if (user === null) return;
		await this.#line.run(() =>
			this.#kept.change((draft) => {
				const now = draft.state;
				if (now.kind === "signedIn" && now.identity.signIn === pointer.signIn && shownName(now.identity) === null)
					now.identity.user = user;
			}, BACKGROUND_CONTEXT),
		);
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
			if (shownName(pointer) === null)
				await this.#name(pointer, who.user ?? (await memberNameOf(gateway, bearer, who, context)));
			this.#verified = { signIn, hash };
			return bearer;
		}
		await this.#line.run(() =>
			this.#kept.change((draft) => {
				const now = draft.state;
				if (now.kind === "signedIn" && now.identity.signIn === signIn) {
					draft.state = { kind: "otherAccount", identity: pointer };
				}
			}, context),
		);
		throw radiusError(messages.message("otherAccount"), "");
	}
}

/** The name `identity` shows: `null` where Radius named nobody (its `user` is then the principal's id). */
function shownName(identity: Identity): string | null {
	return identity.user === identity.principal ? null : identity.user;
}

/** pi-ai checks its own gateway, which may have changed since we pinned the destination of `/v1/context`. */
async function initialBearer(credential: Credential, gateway: string): Promise<string> {
	const checked = oauthOf(credential, gateway);
	try {
		const oauth = (await loadRadius()).auth.oauth;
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

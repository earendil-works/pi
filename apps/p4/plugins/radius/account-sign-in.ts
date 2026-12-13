// The Pi's sign-in to Radius on the server (`RadiusAccountSignIn`, server code of this plugin only): a pointer, never a
// credential. It names the Radius account the Pi is signed in with (a `pi.providers.radius` model provider, whose
// credential the providers plugin keeps and refreshes), the gateway, and who it is at Radius (`/v1/context`, read when
// it is set). It is set with a finished OAuth sign-in of the account's flow (the plugin makes the account, "Radius", in
// the person's name) or with an OAuth Radius account in Pi the person manages; `signOut` clears it, the account stays.
// While it is set, the server holds the account: a deleted account signs the Pi out, and its status says when its
// session ended. `token` is the account's bearer (`authorize`, one call for every caller asking meanwhile), answered
// only while it is an OAuth credential's and once it is verified: a bearer other than the last verified one (only its
// hash is kept) is checked against the pinned principal first, so another person's account behind it asks the owner to
// sign in again before its bearer goes anywhere; so does another gateway than the one this Pi uses now. Every choice
// (a sign-in, a sign-out, the commands' sign-in, `command-sign-in.ts`) takes a generation, and its commit counts only
// while no later choice came (`Claim`), so a slow one never overwrites a newer one. It checks no caller: the Radius
// thing lets only an owner sign in, use an account or sign out.

import { createHash } from "node:crypto";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type FacetHost,
	type HandleOf,
	type Host,
	type InterfaceRef,
	invalid,
	type JsonValue,
	lit,
	method,
	nul,
	obj,
	type P4Principal,
	PersonId,
	PI_WORKSPACE,
	type Reference,
	reportError,
	type Static,
	sleep,
	str,
	union,
	until,
	uuidv7,
	type Writable,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { AttemptId } from "@earendil-works/p4/v1/auth";
import { ModelProviderV1, ProviderId, type RequestAuth } from "@earendil-works/p4/v1/providers";
import {
	callerKey,
	type InterfaceHolder,
	makeThing,
	radiusGateway,
	ServerRuntime,
	Things,
	thingAs,
} from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { CommandSignIn, CommandSignInState } from "./command-sign-in.ts";
import { AccountState } from "./contract.ts";
import { identityOf } from "./identity.ts";
import { messages } from "./messages.ts";
import { LOGIN_FLOW, RadiusLogin } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { nameOf, radiusError } from "./problems.ts";

/**
 * What server code uses of the sign-in: its id (new at each sign-in), the gateway, the verified principal and its
 * organization's id; `null` while signed out, or while it must sign in again.
 */
const Access = union([obj({ signIn: str(), gateway: str(), principal: str(), organization: str() }), nul()]);

/** What server code uses of the sign-in (see `Access`). */
export type AccountAccess = Static<typeof Access>;

/**
 * The Pi's sign-in to Radius (see the file's head): `account` as the Radius thing shows it, `access` as server code
 * uses it, `token` a verified bearer of sign-in `signIn`; every choice (`signIn`, `signInWith`, `signOut`) ends the
 * commands' device-code sign-in under way (`commandSignIn`, `startCommandSignIn`, answering once its code shows).
 */
export const RadiusAccountSignIn = radiusPlugin.local("account-sign-in", {
	version: 1,
	params: {},
	members: {
		account: AccountState,
		access: Access,
		commandSignIn: CommandSignInState,
		signIn: method(obj({ person: PersonId, attempt: AttemptId })),
		signInWith: method(obj({ person: PersonId, provider: ProviderId })),
		signOut: method(obj({})),
		startCommandSignIn: method(obj({})),
		token: method(obj({ signIn: str() }), str()),
	},
});

/** The sign-in's pointer: its id (new at each sign-in), the Radius account, the gateway and who it is there. */
const Pointer = obj({
	signIn: str(),
	provider: ProviderId,
	gateway: str(),
	principal: str(),
	organization: str(),
	organizationName: str(),
	user: str(),
});

type Pointer = Static<typeof Pointer>;

/**
 * The sign-in: signed out (`last`: the account it was last signed in with, offered first next time), signed in, or to
 * sign in again because its account signs in to another Radius account, or by an API key, now. Another gateway and an
 * ended session also ask for it, but follow the configuration and the account's status: they are never stored.
 */
const KeptState = union([
	obj({ kind: lit("signedOut"), last: union([ProviderId, nul()]) }),
	obj({ kind: lit("signedIn"), pointer: Pointer }),
	obj({ kind: lit("signInAgain"), pointer: Pointer, why: union([lit("otherAccount"), lit("apiKey")]) }),
]);

type KeptState = Static<typeof KeptState>;

const NONE: KeptState = { kind: "signedOut", last: null };

/** The sign-in kept (see `KeptState`). */
const Kept = radiusPlugin.document("account-sign-in", {
	schema: obj({ state: KeptState }),
	version: 1,
	initial: () => ({ state: NONE }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** What a Radius account is named when the plugin makes it. */
const ACCOUNT_NAME = "Radius";

/** What a choice's commit asks: that no later choice came since generation `generation` (a sign-in, a sign-out). */
export type Claim = { readonly generation: number };

/** Serves `RadiusAccountSignIn` on `host`. */
export function serveAccountSignIn(host: FacetHost<P4Principal>): void {
	host.serve(RadiusAccountSignIn, (_params, self) => {
		const kept = self.document(Kept);
		const runtime = self.registry(ServerRuntime);
		const things = self.get(Things, {});
		const live = Promise.withResolvers<Context>();
		const flow = new SignInFlow({
			kept,
			held: self.writable<Held>({ signIn: undefined, ref: undefined }),
			sessionEnded: self.writable(false),
			things,
			asAccount: thingAs(self, ModelProviderV1),
			host: () => runtime.value.host,
			gateway: configuredGateway(),
		});
		const command = new CommandSignIn({
			state: self.writable<CommandSignInState>({ kind: "none", problem: null }),
			live: live.promise,
			begin: () => flow.choose(),
			// As the server: the commands are the owner's, over the data directory's socket.
			signIn: (credential, claim, context) =>
				runtime.value.host.root(async (ctx) => {
					await flow.signInHeld(credential, claim, ctx);
				}, context),
		});
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			try {
				await flow.follow(ctx);
			} finally {
				// The object ends: no choice under way commits.
				flow.choose();
			}
		});
		return {
			account: self.derive([kept, flow.sessionEnded], ([{ state }, ended]) => flow.shown(state, ended)),
			access: self.derive([kept], ([{ state }]) => flow.accessOf(state)),
			commandSignIn: self.derive([command.state], ([now]) => now),
			// A new choice ends the commands' sign-in under way, as a sign-out does.
			signIn: async ({ person, attempt }, ctx) => {
				command.stop();
				await flow.signIn(person, attempt, ctx);
				return null;
			},
			signInWith: async ({ person, provider }, ctx) => {
				command.stop();
				await flow.signInWith(person, provider, ctx);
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
		};
	});
}

/** The gateway this Pi uses now; `undefined` while its configuration is wrong (nothing signs in then; reported). */
function configuredGateway(): string | undefined {
	try {
		return radiusGateway();
	} catch (error) {
		reportError("radius: no Radius gateway", error, BACKGROUND_CONTEXT);
		return undefined;
	}
}

/** The account held for the sign-in now: its sign-in's id (`undefined`: signed out) and the account once held. */
type Held = {
	readonly signIn: string | undefined;
	readonly ref: InterfaceRef<typeof ModelProviderV1> | undefined;
};

/** What the sign-in works with: its document, the account held, the things layer, the server's host, the gateway. */
type FlowParts = {
	readonly kept: HandleOf<typeof Kept>;
	readonly held: Writable<Held>;
	readonly sessionEnded: Writable<boolean>;
	readonly things: Reference<typeof Things>;
	readonly asAccount: InterfaceHolder<typeof ModelProviderV1>;
	readonly host: () => Host<P4Principal>;
	readonly gateway: string | undefined;
};

/** A Radius account's OAuth sign-in method (the providers' `SignInMethod`, Auth's method id alike). */
const OAUTH = "oauth";

/** What pi-ai's request auth names an OAuth credential's source (`resolveStoredOAuth`); an API key's is another. */
const OAUTH_SOURCE = "OAuth";

/** How long holding the account waits before it tries again, at first and at most. */
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;

/**
 * The sign-in's moves, one object per `RadiusAccountSignIn` object: following the pointer (the account held), setting
 * it, clearing it, asking for a sign-in again, its bearers and their verification. Writes of the pointer run one after
 * another (`inLine`), each checking its claim there.
 */
class SignInFlow {
	readonly sessionEnded: Writable<boolean>;
	readonly gateway: string | undefined;
	readonly #parts: FlowParts;
	/** Raised by every choice and by the object's end: a commit claimed under an older one doesn't count. */
	#generation = 0;
	/** The bearer last verified as the sign-in's principal: the sign-in and the bearer's hash, never the bearer. */
	#verified: { readonly signIn: string; readonly hash: string } | undefined;
	/** The verification under way, by sign-in and bearer hash, shared by every caller of the same bearer meanwhile. */
	readonly #verifying = sharedRun<void>();
	/** The account's request auth under way, by sign-in, shared by every caller of the same sign-in meanwhile. */
	readonly #asking = sharedRun<Bearer>();
	#line: Promise<unknown> = Promise.resolve();

	constructor(parts: FlowParts) {
		this.#parts = parts;
		this.sessionEnded = parts.sessionEnded;
		this.gateway = parts.gateway;
	}

	/** A new choice: every choice under way stops counting; its own claim. */
	choose(): Claim {
		this.#generation += 1;
		return { generation: this.#generation };
	}

	/** Whether `claim` would still commit now: no later choice (or the object's end) came since it was taken. */
	holds(claim: Claim): boolean {
		return claim.generation === this.#generation;
	}

	/** The sign-in as the Radius thing shows it: kept `state`, its account's session ended (`ended`). */
	shown(state: KeptState, ended: boolean): AccountState {
		if (state.kind === "signedOut") return { status: "signedOut", last: state.last };
		const { provider, gateway, organizationName: organization, user } = state.pointer;
		const shown = { provider, gateway, organization, user };
		if (state.kind === "signInAgain") return { status: "signInAgain", why: state.why, ...shown };
		if (gateway !== this.gateway) return { status: "signInAgain", why: "otherGateway", ...shown };
		if (ended) return { status: "signInAgain", why: "sessionEnded", ...shown };
		return { status: "signedIn", ...shown };
	}

	/** What server code uses of kept `state`: a sign-in through this Pi's gateway, not asking for a sign-in again. */
	accessOf(state: KeptState): AccountAccess {
		if (state.kind !== "signedIn" || state.pointer.gateway !== this.gateway) return null;
		const { signIn, gateway, principal, organization } = state.pointer;
		return { signIn, gateway, principal, organization };
	}

	/** Holds the account of each pointer set in turn, until `context` (the object's own) ends. */
	async follow(context: Context): Promise<void> {
		for (;;) {
			const pointer = pointerOf(this.#parts.kept.value.state);
			this.#parts.held.set({ signIn: pointer?.signIn, ref: undefined });
			this.sessionEnded.set(false);
			const stop = new AbortController();
			const holding =
				pointer === undefined ? Promise.resolve() : this.#hold(pointer, withAbortSignal(stop.signal, context));
			try {
				await until(this.#parts.kept, ({ state }) => pointerOf(state)?.signIn !== pointer?.signIn, context);
			} catch {
				// The object ended.
				return;
			} finally {
				stop.abort();
				await holding;
			}
		}
	}

	/** Signs in with `person`'s finished OAuth sign-in `attempt` of the account's flow: a new account, "Radius". */
	async signIn(person: PersonId, attempt: AttemptId, ctx: Ctx<P4Principal>): Promise<void> {
		const claim = this.choose();
		const shown = (await ctx.get(CredentialSignIns, { person })).attempt.value;
		if (
			shown?.attempt !== attempt ||
			shown.status !== "done" ||
			shown.flow !== LOGIN_FLOW ||
			shown.method !== OAUTH
		) {
			throw invalid("args", "radius: only a finished Radius sign-in by browser or code signs this Pi in", {
				message: messages.message("apiKey"),
			});
		}
		await this.#point(await this.#make(person, attempt, ctx), claim, ctx);
	}

	/**
	 * Signs in with `credential` (pi-ai's OAuth credential of the Radius provider) held for the machine's owner, as
	 * `claim` allows: a new account, named "Radius".
	 */
	async signInHeld(credential: JsonValue, claim: Claim, ctx: Ctx<P4Principal>): Promise<void> {
		// Checked before the credential is held and before an account is made: a choice that lost makes nothing.
		if (!this.holds(claim)) return;
		const person = await this.#parts.things.owner({}, ctx);
		const signIns = await ctx.get(CredentialSignIns, { person });
		const attempt = await signIns.hold({ flow: LOGIN_FLOW, credential }, ctx);
		if (!this.holds(claim)) return;
		await this.#point(await this.#make(person, attempt, ctx), claim, ctx);
	}

	/** Signs in with Radius account `provider`, one in Pi `person` manages (its OAuth checked as it is pointed at). */
	async signInWith(person: PersonId, provider: ProviderId, ctx: Ctx<P4Principal>): Promise<void> {
		const claim = this.choose();
		const workspace = await this.#parts.things.pi({}, ctx);
		// A caller key reads the person's id alone (the name is no part of it).
		const key = callerKey({ kind: "person", person, name: "" });
		const answer = await this.#parts.things.answerOf({ workspace, thing: provider, callerKey: key }, ctx);
		if (answer?.kind !== RadiusLogin.name || !answer.ticks.includes("manage")) {
			throw invalid("args", "radius: only a Radius account in Pi its caller manages signs this Pi in", {
				message: messages.message("notYourAccount"),
			});
		}
		await this.#point(provider, claim, ctx);
	}

	/**
	 * Clears the pointer: everything using the sign-in stops, and no choice under way commits; the account stays, and
	 * is offered first at the next sign-in.
	 */
	signOut(context: Context): Promise<void> {
		this.choose();
		return this.#inLine(() =>
			this.#parts.kept.change((draft) => {
				const now = draft.state;
				draft.state = { kind: "signedOut", last: now.kind === "signedIn" ? now.pointer.provider : null };
			}, context),
		);
	}

	/**
	 * A verified bearer of sign-in `signIn`: its account's request auth, answered only while it is an OAuth
	 * credential's and the sign-in is set and usable, then and right before it is answered.
	 */
	async token(signIn: string, context: Context): Promise<string> {
		const pointer = this.#usable(signIn);
		const now = this.#parts.held.value;
		// Ready: no watch. Else wait for the hold, or for the pointer to go.
		const held =
			now.signIn === signIn && now.ref !== undefined
				? now
				: await until(this.#parts.held, (next) => next.signIn !== signIn || next.ref !== undefined, context);
		if (held.signIn !== signIn || held.ref === undefined) throw radiusError(messages.message("notSignedIn"), "");
		this.#usable(signIn);
		// The sign-in's own ask, not the caller's: a caller ending mid-ask (an MCP connection let go) stops waiting
		// only, and cuts no read of the account's credential short.
		const { ref } = held;
		const bearer = await awaitWithContext(
			this.#asking(signIn, () => bearerOf(ref, BACKGROUND_CONTEXT)),
			context,
		);
		if (bearer.kind === "apiKey") {
			await this.#signInAgain(pointer, "apiKey");
			throw radiusError(messages.message("apiKey"), "");
		}
		await awaitWithContext(this.#verify(pointer, bearer.bearer), context);
		this.#usable(signIn);
		return bearer.bearer;
	}

	/** Sign-in `signIn`'s pointer while it is set, signed in and through this Pi's gateway; else a refusal. */
	#usable(signIn: string): Pointer {
		const { state } = this.#parts.kept.value;
		const pointer = pointerOf(state);
		if (pointer?.signIn !== signIn) throw radiusError(messages.message("notSignedIn"), "");
		if (state.kind === "signInAgain") throw radiusError(messages.message(state.why), "");
		if (pointer.gateway !== this.gateway) {
			throw radiusError(messages.message("otherGateway"), `this Pi signed in through ${pointer.gateway}`);
		}
		return pointer;
	}

	/**
	 * Verifies `bearer` as `pointer`'s principal unless it is the last one verified; another principal asks for a
	 * sign-in again and the bearer is never answered.
	 */
	async #verify(pointer: Pointer, bearer: string): Promise<void> {
		const { signIn } = pointer;
		const hash = hashOf(bearer);
		if (this.#verified?.signIn === signIn && this.#verified.hash === hash) return;
		await this.#verifying(`${signIn}:${hash}`, () => this.#identity(pointer, bearer, hash));
	}

	/** Reads who `bearer` is: `pointer`'s principal (its hash kept as verified), or the owner must sign in again. */
	async #identity(pointer: Pointer, bearer: string, hash: string): Promise<void> {
		const who = await identityOf(pointer.gateway, bearer, BACKGROUND_CONTEXT);
		if (who.principal === pointer.principal && who.organization === pointer.organization) {
			this.#verified = { signIn: pointer.signIn, hash };
			return;
		}
		await this.#signInAgain(pointer, "otherAccount");
		throw radiusError(messages.message("otherAccount"), "");
	}

	/** Asks for a sign-in again for `why`, if `pointer`'s sign-in is still the one signed in. */
	#signInAgain(pointer: Pointer, why: "otherAccount" | "apiKey"): Promise<void> {
		return this.#inLine(() =>
			this.#parts.kept.change((draft) => {
				const now = draft.state;
				if (now.kind === "signedIn" && now.pointer.signIn === pointer.signIn) {
					draft.state = { kind: "signInAgain", pointer, why };
				}
			}, BACKGROUND_CONTEXT),
		);
	}

	/** Holds `pointer`'s account until `context` ends, again after a failure; an account gone signs the Pi out. */
	async #hold(pointer: Pointer, context: Context): Promise<void> {
		for (let backoff = RETRY_MIN_MS; ; backoff = Math.min(backoff * 2, RETRY_MAX_MS)) {
			let failure: unknown;
			try {
				await this.#parts.host().root(async (root) => {
					const ref = await this.#parts.asAccount({ workspace: PI_WORKSPACE, thing: pointer.provider }, root);
					this.#parts.held.set({ signIn: pointer.signIn, ref });
					void this.#followStatus(ref, root);
					await until(ref.state, (state) => state.kind === "failed" || state.kind === "ended", root);
				}, context);
			} catch (error) {
				failure = error;
			}
			if (context.abortSignal?.aborted === true) return;
			this.#parts.held.set({ signIn: pointer.signIn, ref: undefined });
			try {
				if ((await this.#parts.things.nameOf({ thing: pointer.provider }, context)) === null) {
					await this.#clear(pointer.signIn, context);
					return;
				}
				if (failure !== undefined) reportError("radius: the Radius account is not held", failure, context);
				await sleep(backoff, context);
			} catch {
				// The object ended.
				return;
			}
		}
	}

	/** Shows whether `ref`'s account's session ended (it needs a sign-in again), until its hold ends. */
	async #followStatus(ref: InterfaceRef<typeof ModelProviderV1>, context: Context): Promise<void> {
		try {
			for (;;) {
				const ended = ref.info.value.status === "signInAgain";
				this.sessionEnded.set(ended);
				await until(ref.info, (info) => (info.status === "signInAgain") !== ended, context);
			}
		} catch {
			// The hold ended.
		}
	}

	/** Makes an account in Pi with `person`'s finished sign-in `attempt`, in their name. */
	async #make(person: PersonId, attempt: AttemptId, ctx: Ctx<P4Principal>): Promise<ProviderId> {
		const workspace = await this.#parts.things.pi({}, ctx);
		const by = { kind: "person", person } as const;
		const made = await makeThing(
			this.#parts.things,
			RadiusLogin,
			{ workspace, name: ACCOUNT_NAME, input: { attempt }, by },
			ctx,
		);
		return made.thing;
	}

	/**
	 * Points the sign-in at OAuth account `provider` through this Pi's gateway, with who its bearer is now (verified),
	 * if `claim` still holds once its turn comes: a new sign-in.
	 */
	async #point(provider: ProviderId, claim: Claim, ctx: Ctx<P4Principal>): Promise<void> {
		const { gateway } = this;
		if (gateway === undefined) throw radiusError(messages.message("otherGateway"), "P4_RADIUS_GATEWAY is wrong");
		// As the server: the account's request auth is Use's, for agents and server code.
		const { who, bearer } = await this.#parts.host().root(async (root) => {
			const ref = await this.#parts.asAccount({ workspace: PI_WORKSPACE, thing: provider }, root);
			const answered = await bearerOf(ref, root);
			if (answered.kind === "apiKey") {
				throw invalid("args", "radius: a Radius account by API key can't sign this Pi in", {
					message: messages.message("apiKey"),
				});
			}
			return { who: await identityOf(gateway, answered.bearer, root), bearer: answered.bearer };
		}, ctx);
		const signIn = uuidv7();
		await this.#inLine(async () => {
			if (!this.holds(claim)) return;
			await this.#parts.kept.change((draft) => {
				draft.state = { kind: "signedIn", pointer: { signIn, provider, gateway, ...who } };
			}, ctx);
			this.#verified = { signIn, hash: hashOf(bearer) };
		});
	}

	/** Signs sign-in `signIn` out, if it is still the one set (its account is gone). */
	#clear(signIn: string, context: Context): Promise<void> {
		return this.#inLine(() =>
			this.#parts.kept.change((draft) => {
				if (pointerOf(draft.state)?.signIn === signIn) draft.state = NONE;
			}, context),
		);
	}

	/** Runs `fn` after every earlier write in line settled. */
	#inLine<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#line.then(fn, fn);
		this.#line = run.catch(() => undefined);
		return run;
	}
}

/** `state`'s pointer: signed in, or to sign in again; `undefined` signed out. */
function pointerOf(state: KeptState): Pointer | undefined {
	return state.kind === "signedOut" ? undefined : state.pointer;
}

/** One run per key, shared by every caller asking for the same key while it runs. */
function sharedRun<T>(): (key: string, start: () => Promise<T>) => Promise<T> {
	let now: { readonly key: string; readonly done: Promise<T> } | undefined;
	return (key, start) => {
		if (now?.key !== key) {
			const run = { key, done: start() };
			now = run;
			void run.done
				.finally(() => {
					if (now === run) now = undefined;
				})
				.catch(() => {});
		}
		return now.done;
	};
}

/** A bearer's hash, all that is kept of a verified one. */
function hashOf(bearer: string): string {
	return createHash("sha256").update(bearer).digest("hex");
}

/** What an account's request auth gave: an OAuth credential's bearer, or a credential that is no OAuth one. */
type Bearer = { readonly kind: "oauth"; readonly bearer: string } | { readonly kind: "apiKey" };

/**
 * The bearer `ref`'s account gives a request now (its request auth's API key, refreshed by the providers plugin), when
 * what it answered is an OAuth credential's: its sign-in method may change between a read of its info and the ask.
 */
async function bearerOf(ref: InterfaceRef<typeof ModelProviderV1>, context: Context): Promise<Bearer> {
	let answered: RequestAuth;
	try {
		// Held as the server, which every tick of a thing is granted to (Use's `authorize` among them).
		answered = await ref.authorize!({}, context);
	} catch (error) {
		// What pi-ai's flow threw may carry what the gateway answered: its kind only.
		throw radiusError(messages.message("accountFailed"), nameOf(error));
	}
	if (answered.source !== OAUTH_SOURCE) return { kind: "apiKey" };
	const bearer = answered.auth.apiKey;
	if (bearer === undefined) throw radiusError(messages.message("accountFailed"), "it gave no access token");
	return { kind: "oauth", bearer };
}

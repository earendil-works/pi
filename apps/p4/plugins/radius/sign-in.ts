// The Pi's Radius sign-in on the server (`RadiusSignIn`, server code of this plugin only): what is kept of it (a
// persisted document: its id, the vault token of its credential, the gateway, who it is, whether Radius refused its
// refresh), the device-code sign-in under way (in memory: a restart forgets it), a fresh access token for every use
// (refreshed here, one refresh at a time, under a lease a reload's successor waits out, the rotated credential saved
// whatever happens to the caller or this object), and signing out. The credential lives in Pi's vault, owned by the
// Radius thing seeded in Pi; only this object reads it, keeping the current one in memory, and the access token it
// answers is the only part that leaves it.

import {
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	type HandleOf,
	type Host,
	method,
	type NativeWatchable,
	nul,
	obj,
	type P4Principal,
	PluginError,
	type Problem,
	type Reference,
	reportError,
	type Static,
	str,
	type ThingId,
	union,
	until,
	type Writable,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { OneThing, ServerRuntime, ThingRecords } from "@earendil-works/p4/v1/server";
import { SECRETS_OWNER, Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { AccountState, RadiusAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	type Credential,
	type DeviceCode,
	gatewayOf,
	pollDeviceCode,
	refreshCredential,
	startDeviceCode,
	type Who,
	whoIs,
} from "./oauth.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, radiusError } from "./problems.ts";

/** What server code uses of the sign-in: its id, the gateway and the organization's id; `null` while it can't be used. */
const SignedIn = union([obj({ signIn: str(), gateway: str(), organization: str() }), nul()]);

/** What server code uses of the sign-in (see the schema). */
export type SignedIn = Static<typeof SignedIn>;

/**
 * The Pi's Radius sign-in: `account` as its page shows it, `access` as server code uses it (the sign-in's id, the
 * gateway, the organization's id; `null` while it can't be used), a device-code sign-in (`start` answers once its code
 * shows in `account`; its outcome shows there too), `cancel`, `signOut`, and `token`, a fresh access token of sign-in
 * `signIn` (refreshed when it expired; refused once that sign-in is gone or refused by Radius). Server code of this
 * plugin only: it checks no caller.
 */
export const RadiusSignIn = radiusPlugin.local("sign-in", {
	version: 1,
	params: {},
	members: {
		account: AccountState,
		access: SignedIn,
		start: method(obj({})),
		cancel: method(obj({})),
		signOut: method(obj({})),
		token: method(obj({ signIn: str() }), str()),
		/**
		 * The refresh `flow` started was saved through the server's host: its lease ends, and an incarnation that isn't
		 * `flow` (a reload's) reads the saved credential next.
		 */
		refreshed: method(obj({ flow: str() })),
	},
});

/**
 * What is kept of a sign-in: its own id (new at each sign-in), its credential's vault token, the gateway, who it is,
 * whether Radius refused its refresh.
 */
const Kept = obj({
	signIn: str(),
	token: str(),
	gateway: str(),
	organization: str(),
	organizationName: str(),
	user: str(),
	refused: bool(),
});

/** A kept sign-in (see `Kept`). */
type KeptSignIn = Static<typeof Kept>;

/** The sign-in kept (`null`: signed out). */
const Account = radiusPlugin.document("account", {
	schema: obj({ kept: union([Kept, nul()]) }),
	version: 1,
	initial: () => ({ kept: null }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/**
 * The refresh under way, whichever incarnation of this object started it (a reload's successor sees its predecessor's):
 * the starting flow's id and when its lease ends (`null`: none). Radius rotates the refresh token, so a second refresh
 * with the credential before it would be refused: a flow waits out another's lease, then reads the saved credential.
 * In memory: a restart ends every refresh.
 */
const Refreshing = radiusPlugin.document("refreshing", {
	schema: obj({ lease: union([obj({ flow: str(), until: EpochMs }), nul()]) }),
	version: 1,
	initial: () => ({ lease: null }),
});

/** A device-code sign-in: none (why the last one failed, `null`: it didn't), or its code showing. */
type Attempt =
	| { readonly kind: "none"; readonly problem: Problem | null }
	| { readonly kind: "code"; readonly code: string; readonly uri: string; readonly expiresAt: EpochMs };

/** No sign-in under way, and nothing to say. */
const NONE: Attempt = { kind: "none", problem: null };

/** Serves `RadiusSignIn` on `host`. */
export function serveSignIn(host: FacetHost<P4Principal>): void {
	host.serve(RadiusSignIn, (_params, self) => {
		const account = self.document(Account);
		const runtime = self.registry(ServerRuntime);
		const flow = new SignInFlow({
			account,
			refreshing: self.document(Refreshing),
			attempt: self.writable<Attempt>(NONE),
			secrets: self.get(Secrets, {}),
			accountThing: self.get(OneThing, { kind: RadiusAccount.name }).thing,
			host: () => runtime.value.host,
		});
		self.open(
			async () => {},
			() => flow.end(),
		);
		const records = self.get(ThingRecords, {});
		// A sign-in interrupted between its vault write and its keep leaves a secret nobody names: removed once live.
		self.onLive((context) => flow.sweep(records, context));
		return {
			account: self.derive([account, flow.attempt], ([{ kept }, now]) => stateOf(kept, now)),
			access: self.derive([account], ([{ kept }]) =>
				kept === null || kept.refused
					? null
					: { signIn: kept.signIn, gateway: kept.gateway, organization: kept.organization },
			),
			start: async (_args, context) => {
				await flow.start(context);
				return null;
			},
			cancel: async () => {
				flow.stop();
				return null;
			},
			signOut: async (_args, context) => {
				await flow.signOut(context);
				return null;
			},
			token: ({ signIn }, context) => flow.token(signIn, context),
			refreshed: async ({ flow: saved }, context) => {
				await flow.refreshed(saved, context);
				return null;
			},
		};
	});
}

/** What a sign-in flow works with: the object's documents, attempt, vault, Radius thing and server host. */
type FlowParts = {
	readonly account: HandleOf<typeof Account>;
	readonly refreshing: HandleOf<typeof Refreshing>;
	readonly attempt: Writable<Attempt>;
	readonly secrets: Reference<typeof Secrets>;
	readonly accountThing: NativeWatchable<ThingId>;
	readonly host: () => Host<P4Principal>;
};

/** What a failure of the sign-in that is no problem of the plugin's says. */
const FAILED = messages.message("radiusFailed");

/**
 * The sign-in's moves, one object per `RadiusSignIn` object: the device-code sign-in under way, keeping its
 * credential, refreshing, and signing out. Keeps, sign-outs, the sweep and the save of a refresh run one after
 * another (`inLine`): each replaces or reads the one kept sign-in.
 */
class SignInFlow {
	readonly attempt: Writable<Attempt>;
	readonly #parts: FlowParts;
	/** This flow's id: its refresh lease's (`Refreshing`). */
	readonly #id = crypto.randomUUID();
	/** Aborted when the object ends: a sign-in under way stops with it (a refresh does not: its credential is saved). */
	readonly #life = new AbortController();
	#running: AbortController | undefined;
	/** The kept credential the object read or made last, by its vault token: the vault is read only to refresh. */
	#held: { readonly token: string; readonly credential: Credential } | undefined;
	/** The refresh under way, of the kept credential `token` names. */
	#refreshing: { readonly token: string; readonly access: Promise<string> } | undefined;
	#line: Promise<unknown> = Promise.resolve();

	constructor(parts: FlowParts) {
		this.#parts = parts;
		this.attempt = parts.attempt;
	}

	/** Starts a device-code sign-in, ending the one under way; answers once its code shows, or why it didn't start. */
	async start(context: Context): Promise<void> {
		this.stop();
		const controller = new AbortController();
		this.#running = controller;
		const signal = AbortSignal.any([controller.signal, this.#life.signal]);
		try {
			const gateway = gatewayOf();
			const device = await startDeviceCode(gateway, signal);
			if (this.#running !== controller) return;
			this.attempt.set({ kind: "code", code: device.code, uri: device.uri, expiresAt: device.expiresAt });
			void this.#finish(gateway, device, controller, signal);
		} catch (error) {
			if (this.#running !== controller) return;
			this.#running = undefined;
			this.attempt.set({ kind: "none", problem: problemOf(error, FAILED) });
			reportError("radius: a sign-in did not start", error, context);
		}
	}

	/** Ends the sign-in under way, if any. */
	stop(): void {
		this.#running?.abort();
		this.#running = undefined;
		this.attempt.set(NONE);
	}

	/** Ends with the object: a sign-in under way stops. */
	end(): void {
		this.#life.abort();
	}

	/** Signs out: the kept sign-in goes, then its credential leaves the vault. */
	signOut(context: Context): Promise<void> {
		return this.#inLine(async () => {
			this.stop();
			const previous = this.#parts.account.value.kept;
			if (previous === null) return;
			this.#held = undefined;
			await this.#parts.account.change((draft) => {
				draft.kept = null;
			}, context);
			await this.#removeSecret(previous.token, context);
		});
	}

	/**
	 * A fresh access token of sign-in `signIn`: refreshed once for every caller asking meanwhile. A caller whose
	 * `context` aborts stops waiting; the refresh goes on (its rotated credential must be saved).
	 */
	async token(signIn: string, context: Context): Promise<string> {
		const kept = this.#parts.account.value.kept;
		if (kept === null || kept.signIn !== signIn) throw radiusError(messages.message("notSignedIn"), "");
		if (kept.refused) throw radiusError(messages.message("signInRefused"), "");
		const credential = await this.#credential(kept, context);
		if (credential.expires > epochNow()) return credential.access;
		if (this.#refreshing?.token !== kept.token) {
			const now = { token: kept.token, access: this.#refresh(kept) };
			this.#refreshing = now;
			void now.access
				.finally(() => {
					if (this.#refreshing === now) this.#refreshing = undefined;
				})
				.catch(() => {});
		}
		return untilAbort(this.#refreshing.access, context);
	}

	/** Removes every secret of the Radius thing but the kept one's (see `serveSignIn`). */
	sweep(records: Reference<typeof ThingRecords>, context: Context): Promise<void> {
		return this.#inLine(async () => {
			const thing = await this.#accountThing(context);
			let after: string | undefined;
			do {
				const page = await records.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 50, context, { after });
				for (const { token } of page.items) {
					if (token !== this.#parts.account.value.kept?.token) await this.#removeSecret(token, context);
				}
				after = page.next;
			} while (after !== undefined);
		});
	}

	/** Waits for `device`'s approval and keeps what it gave, unless it was ended; the outcome shows in `attempt`. */
	async #finish(gateway: string, device: DeviceCode, controller: AbortController, signal: AbortSignal): Promise<void> {
		const current = () => this.#running === controller && !signal.aborted;
		try {
			const credential = await pollDeviceCode(gateway, device, signal);
			const who = await whoIs(gateway, credential.access, signal);
			// The caller's call ended when the code showed: the keep is the object's own.
			if (await this.#keep(gateway, credential, who, current, BACKGROUND_CONTEXT)) this.stop();
		} catch (error) {
			if (!current()) return;
			this.#running = undefined;
			this.attempt.set({ kind: "none", problem: problemOf(error, FAILED) });
		}
	}

	/**
	 * Keeps `credential` as a new sign-in, the one before removed from the vault, if the attempt is `current` still
	 * once its turn came (a Cancel meanwhile keeps nothing); whether it kept it.
	 */
	#keep(gateway: string, credential: Credential, who: Who, current: () => boolean, context: Context) {
		return this.#inLine(async () => {
			if (!current()) return false;
			const thing = await this.#accountThing(context);
			const token = await writeCredential(credential, (value) => this.#parts.secrets.put({ thing, value }, context));
			const previous = this.#parts.account.value.kept;
			this.#held = { token, credential };
			await this.#parts.account.change((draft) => {
				draft.kept = { signIn: crypto.randomUUID(), token, gateway, ...who, refused: false };
			}, context);
			if (previous !== null) await this.#removeSecret(previous.token, context);
			return true;
		});
	}

	/** `kept`'s credential: the one in memory, else the vault's; one that can't be read asks to sign in again. */
	async #credential(kept: KeptSignIn, context: Context): Promise<Credential> {
		if (this.#held?.token === kept.token) return this.#held.credential;
		try {
			const thing = await this.#accountThing(context);
			const credential = await withSecret(
				this.#parts.secrets,
				{ thing, token: kept.token },
				decodeCredential,
				context,
			);
			this.#held = { token: kept.token, credential };
			return credential;
		} catch (error) {
			if (!(error instanceof PluginError) || !UNREADABLE.has(error.code)) throw error;
			await this.#refuse(kept);
			throw radiusError(messages.message("signInRefused"), "");
		}
	}

	/** Another incarnation's refresh `flow` was saved: what this one holds is read again; the lease ends. */
	async refreshed(flow: string, context: Context): Promise<void> {
		if (flow !== this.#id) this.#held = undefined;
		await this.#parts.refreshing.change((draft) => {
			if (draft.lease?.flow === flow) draft.lease = null;
		}, context);
	}

	/**
	 * Refreshes `kept`'s credential, under a lease: after another incarnation's refresh (a reload's predecessor) ended
	 * or its lease ran out, as its rotated credential is the one to refresh. The refresh and its save outlive the caller
	 * and this object: once Radius rotated the refresh token, the old one is refused, so the new one is held in memory
	 * first and saved through the server's host. A refusal marks the sign-in refused (the Pi signs in again).
	 */
	async #refresh(kept: KeptSignIn): Promise<string> {
		await this.#othersRefresh();
		const credential = await this.#credential(kept, BACKGROUND_CONTEXT);
		// Refreshed meanwhile by an earlier turn, or by another incarnation.
		if (credential.expires > epochNow()) return credential.access;
		await this.#parts.refreshing.change((draft) => {
			draft.lease = { flow: this.#id, until: epochPlus(epochNow(), LEASE_MS) };
		}, BACKGROUND_CONTEXT);
		try {
			const refreshed = await refreshCredential(kept.gateway, credential, NEVER);
			if (refreshed.kind === "refused") {
				await this.#refuse(kept);
				throw radiusError(messages.message("signInRefused"), "");
			}
			this.#held = { token: kept.token, credential: refreshed.credential };
			await this.#inLine(async () => {
				// Signed out or in again meanwhile: the vault token is gone with the sign-in.
				if (this.#parts.account.value.kept?.token !== kept.token) return;
				await this.#save(kept.token, refreshed.credential);
			});
			if (this.#parts.account.value.kept?.signIn !== kept.signIn) {
				throw radiusError(messages.message("notSignedIn"), "");
			}
			return refreshed.credential.access;
		} finally {
			// Ended by the save's notice already; once this object ended, the lease runs out instead.
			void this.refreshed(this.#id, BACKGROUND_CONTEXT).catch(() => {});
		}
	}

	/** Waits out another incarnation's refresh lease, then reads the credential afresh. */
	async #othersRefresh(): Promise<void> {
		const { lease } = this.#parts.refreshing.value;
		if (lease === null || lease.flow === this.#id || lease.until <= epochNow()) return;
		try {
			const ends = withAbortSignal(AbortSignal.timeout(lease.until - epochNow()), BACKGROUND_CONTEXT);
			await until(this.#parts.refreshing, (now) => now.lease?.flow !== lease.flow, ends);
		} catch {
			// Its lease ran out: its refresh failed, or was not saved.
		}
		this.#held = undefined;
	}

	/** Saves `credential` in place of vault token `token`'s through the server's host; a failure is reported. */
	async #save(token: string, credential: Credential): Promise<void> {
		try {
			await this.#parts.host().root(async (root) => {
				// Through the host, not this object's references: this object may have ended (a reload) meanwhile.
				const one = await root.get(OneThing, { kind: RadiusAccount.name });
				const thing = await until(one.thing, (id) => id !== "", root);
				const vault = await root.get(Secrets, {});
				await writeCredential(credential, (value) => vault.replace({ thing, token, value }, root));
			}, BACKGROUND_CONTEXT);
			// The object serving the sign-in once live (this one, or a reload's successor) reads it next. Not awaited: a
			// successor goes live only once this object's calls drained.
			void this.#parts
				.host()
				.root(
					async (root) => (await root.get(RadiusSignIn, {})).refreshed({ flow: this.#id }, root),
					BACKGROUND_CONTEXT,
				)
				.catch((error: unknown) => reportError("radius: a saved refresh was not told", error, BACKGROUND_CONTEXT));
		} catch (error) {
			// The credential stays in memory: the next refresh saves its successor.
			reportError("radius: a refreshed credential was not saved", error, BACKGROUND_CONTEXT);
		}
	}

	/** Marks `kept` refused, if it is still the one kept. */
	async #refuse(kept: KeptSignIn): Promise<void> {
		this.#held = undefined;
		await this.#parts.account.change((draft) => {
			if (draft.kept?.signIn === kept.signIn) draft.kept.refused = true;
		}, BACKGROUND_CONTEXT);
	}

	/** Removes vault token `token`'s secret; a failure is reported, the next sweep takes it. */
	async #removeSecret(token: string, context: Context): Promise<void> {
		const thing = await this.#accountThing(context);
		await this.#parts.secrets.remove({ thing, token }, context).catch((error: unknown) => {
			reportError("radius: a replaced credential stayed in the vault", error, context);
		});
	}

	/** The Radius thing's id: its credential's owner in the vault (made when the kind registers). */
	#accountThing(context: Context): Promise<ThingId> {
		return until(this.#parts.accountThing, (thing) => thing !== "", context);
	}

	/** Runs `fn` after every earlier move in line settled. */
	#inLine<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#line.then(fn, fn);
		this.#line = run.catch(() => undefined);
		return run;
	}
}

/** How long a refresh's lease lasts: past its request's timeout (30 s) and its save. */
const LEASE_MS = 60_000;

/** `promise`, or its abort's reason once `context` aborts first. */
function untilAbort<T>(promise: Promise<T>, context: Context): Promise<T> {
	const signal = context.abortSignal;
	if (signal === undefined) return promise;
	if (signal.aborted) return Promise.reject(signal.reason);
	const aborted = Promise.withResolvers<never>();
	const abort = () => aborted.reject(signal.reason);
	signal.addEventListener("abort", abort, { once: true });
	return Promise.race([promise, aborted.promise]).finally(() => signal.removeEventListener("abort", abort));
}

/** A signal that never aborts: a refresh is bounded by its request's own timeout only. */
const NEVER = new AbortController().signal;

/** The vault's refusals of a credential that can't be read: the Pi signs in again. */
const UNREADABLE: ReadonlySet<string> = new Set([
	"pi.secrets.item-missing",
	"pi.secrets.item-unreadable",
	"pi.secrets.key-missing",
	radiusPlugin.id("credential-invalid"),
]);

/** The sign-in as its page shows it, from what is kept and the sign-in under way. */
function stateOf(kept: KeptSignIn | null, now: Attempt): AccountState {
	if (now.kind === "code") return { status: "signingIn", code: now.code, uri: now.uri, expiresAt: now.expiresAt };
	if (kept === null) return { status: "signedOut", problem: now.problem };
	const shown = { gateway: kept.gateway, organization: kept.organizationName, user: kept.user };
	return kept.refused ? { status: "signInAgain", ...shown } : { status: "signedIn", ...shown };
}

const decoder = new TextDecoder("utf-8", { fatal: true });

/** Reads bytes only this object wrote to the vault. */
function decodeCredential(value: Uint8Array): Credential {
	try {
		return JSON.parse(decoder.decode(value)) as Credential;
	} catch {
		throw new PluginError(radiusPlugin.id("credential-invalid"), "radius: the stored credential is invalid");
	}
}

/** Hands `credential`'s bytes to `write`, then zeroes them. */
async function writeCredential<T>(credential: Credential, write: (value: Uint8Array) => Promise<T>): Promise<T> {
	const value = Buffer.from(JSON.stringify(credential), "utf8");
	try {
		return await write(value);
	} finally {
		value.fill(0);
	}
}

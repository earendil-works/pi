// A pi-ai credential in Secrets selected by its owner's store row, and one request's auth from it (`authorizeStored`).
// A change counts only while the row still selects the token it was made for. A provider may refuse its old refresh
// token after rotating it, so a refresh runs under the row's lease (the server host's incarnation), which serializes
// refreshes across the owner's reloads: a lease of a host that is gone holds nothing; one of the host still running is
// waited for, never taken. A refresh writes the rotated credential at its leased token before it releases the lease,
// through a reference that outlives the caller and the owner's object; its metadata and the release count only while
// the row still selects that token. A credential that needed sign-in again is
// refused at once for a while (`cooling`): pi-ai reports a refresh refusal and a network failure alike. Only the server
// resolves credentials; nothing a provider threw is logged but pi-ai's error codes.

import {
	type Api,
	type AuthContext,
	type AuthResult,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Credential,
	type CredentialStore,
	type Ctx,
	EpochMs,
	epochNow,
	type Host,
	invalid,
	isChordError,
	type Model,
	NO_TIME,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	PluginError,
	type Provider,
	reportError,
	type Static,
	sleep,
	str,
	type ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { createModels, ModelsError } from "@earendil-works/pi-roam/v1/server";
import { MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { CredentialRow, StoredCredential } from "./contract.server.ts";
import { ModelId, type RequestAuth, SignInMethod } from "./contract.ts";
import { messages } from "./messages.ts";
import { providersPlugin } from "./plugin.ts";

/**
 * A change of the row selecting a stored credential: how it signs in now, its refresh lease's holder (`""`: none), when
 * it last needed a sign-in (0: it works), its account's model ids after a rotation (`null`: all of them). An owner
 * keeps the fields its row has (one with all of its provider's models keeps no `models`). Declared here and re-exported
 * by the contract file: the plugin's own store imports it, and the contract file imports the store through `piAiFlow`.
 */
export const CredentialChange = obj({
	method: opt(SignInMethod),
	holder: opt(str()),
	failedAt: opt(EpochMs),
	models: opt(union([arr(ModelId), nul()])),
});

/** A change of the row selecting a stored credential (see `CredentialChange`). */
export type CredentialChange = Static<typeof CredentialChange>;

/** A lease released: nobody holds the credential. */
export const RELEASED = { holder: "" } as const;

/**
 * One request's auth from `stored`, the credential its owner's row selects now: refreshed when it expired, under the
 * row's lease (`row`, the owner's writes). Throws `pi.providers.sign-in-again` while it needs a sign-in again (a
 * refresh refused, a credential unusable or refused by pi-ai, cooling), `pi.providers.auth-failed` for any other
 * failure (logged by pi-ai's error code only). The owner runs one at a time per credential. The caller waits within
 * `signal` (the request's budget), never longer.
 */
export async function authorizeStored(
	stored: StoredCredential,
	pi: Provider,
	row: CredentialRow,
	ctx: Ctx<PiRoamPrincipal>,
	signal?: AbortSignal,
): Promise<RequestAuth> {
	if (cooling(stored.failedAt)) throw needsSignIn(stored.thing);
	const authorization: Authorization = { needsSignIn: false };
	const models = createModels({
		credentials: credentialsOf(stored, pi, row, authorization, ctx),
		authContext: NO_AMBIENT,
	});
	models.setProvider(pi);
	let result: AuthResult | undefined;
	try {
		// The caller waits within `signal`; an OAuth rotation under way goes on and is saved without it (pi-ai's own rule).
		result = await models.getAuth(pi.id, signal === undefined ? undefined : { signal });
	} catch (error) {
		// The request's budget ended: its own refusal, no failure of the credential.
		signal?.throwIfAborted();
		reportError(`providers: ${stored.thing}: its request auth failed`, nameOf(error), ctx);
		if (authorization.needsSignIn) throw needsSignIn(stored.thing);
		// pi-ai's OAuth refusal outside a refresh (its `toAuth` refusing a credential, one of another Radius gateway,
		// say) needs a sign-in again as a failed refresh does, while the row still selects that credential (a sign-in
		// again meanwhile is not cooled).
		if (isOAuthRefusal(error) && (await settleStored(row, stored.token, { failedAt: epochNow() }, ctx))) {
			throw needsSignIn(stored.thing);
		}
		throw new PluginError(providersPlugin.id("auth-failed"), `providers: ${stored.thing}: its request auth failed`);
	}
	if (result === undefined) {
		await settleStored(row, stored.token, { failedAt: epochNow() }, ctx);
		throw needsSignIn(stored.thing);
	}
	// Working again without a refresh.
	if (stored.failedAt > 0) await settleStored(row, stored.token, { failedAt: NO_TIME }, ctx);
	return requestAuth(result);
}

/** Changes `row` by `change` while it still selects `token`; whether it did. */
export function settleStored(
	row: CredentialRow,
	token: string,
	change: CredentialChange,
	context: Context,
): Promise<boolean> {
	return row.step((found) => (found?.token === token ? { change, answer: true } : { answer: false }), context);
}

/** A refresh lease asked of the owner's row (see `takeLease`). */
type Lease =
	| { readonly kind: "leased"; readonly row: StoredCredential }
	| { readonly kind: "held" }
	| { readonly kind: "cooling" }
	| { readonly kind: "changed" };

/**
 * The refresh lease of `row` for host incarnation `holder`, while it still selects `token`: `changed` (it selects
 * another, or is gone), `cooling` (it needed sign-in a moment ago), `held` (a refresh of this host runs), else `leased`
 * (written in the same transaction).
 */
function takeLease(row: CredentialRow, token: string, holder: string, context: Context): Promise<Lease> {
	return row.step((found): { change?: CredentialChange; answer: Lease } => {
		if (found?.token !== token) return { answer: { kind: "changed" } };
		if (cooling(found.failedAt)) return { answer: { kind: "cooling" } };
		if (found.holder === holder) return { answer: { kind: "held" } };
		return { change: { holder }, answer: { kind: "leased", row: found } };
	}, context);
}

/** Whether authorization discovered that the selected credential needs sign-in again. */
type Authorization = { needsSignIn: boolean };

/**
 * No ambient credentials: a stored credential resolves only what it stored, never the server's environment variables or
 * files (the Pi's own keys become model providers of their own).
 */
export const NO_AMBIENT: AuthContext = { env: async () => undefined, fileExists: async () => false };

/** Bounds waiting for an existing refresh and sets how often the waiter checks. */
const WAIT_MS = 60_000;
const POLL_MS = 50;

/** The credential selected when this authorization started, read again under the lease for refresh. */
function credentialsOf(
	selected: StoredCredential,
	pi: Provider,
	row: CredentialRow,
	authorization: Authorization,
	context: Ctx<PiRoamPrincipal>,
): CredentialStore {
	const { thing, token } = selected;
	return {
		read: async () => {
			try {
				return await credentialOf(row, selected, authorization, context);
			} catch (error) {
				if (authorization.needsSignIn) {
					authorization.needsSignIn = false;
					authorization.needsSignIn = await settleStored(row, token, { failedAt: epochNow() }, context);
				}
				throw error;
			}
		},
		list: async () => [{ providerId: pi.id, type: selected.method }],
		modify: async (_provider, fn) => {
			const leased = await lease(row, token, context);
			if (leased.kind === "cooling") {
				authorization.needsSignIn = true;
				throw new Error("providers: the credential needed sign-in a moment ago");
			}
			// Neither a superseded sign-in nor waiting too long means the account needs a sign-in.
			if (leased.kind === "changed") throw new Error("providers: the credential changed");
			if (leased.kind === "busy") throw new Error("providers: a refresh of this credential still runs");
			let result: Credential;
			let change: CredentialChange = RELEASED;
			try {
				const current = await credentialOf(row, leased.row, authorization, context);
				let next: Credential | undefined;
				try {
					next = await fn(current);
				} catch (error) {
					authorization.needsSignIn = true;
					throw error;
				}
				result = next ?? current;
				if (next !== undefined) {
					const models = await rotatedModels(thing, pi, next, row, context);
					// The caller or the owner's object may be gone. Save a rotated refresh token before releasing its lease.
					await replaceCredential(row.host, leased.row, next);
					change = {
						...RELEASED,
						method: next.type,
						...(models === undefined ? {} : { models }),
						failedAt: NO_TIME,
					};
				}
			} catch (error) {
				// A failed read or refresh needs sign-in; a vault refusal only releases the lease.
				const settled = await ifStill(
					row,
					token,
					authorization.needsSignIn ? { ...RELEASED, failedAt: epochNow() } : RELEASED,
				);
				if (!settled) authorization.needsSignIn = false;
				throw error;
			}
			if (!(await ifStill(row, token, change))) throw new Error("providers: the credential changed");
			return result;
		},
		delete: async () => {
			throw new Error("providers: a stored credential is removed through its owner");
		},
	};
}

/** Leases the selected credential, waiting for a refresh of this host (including one across a reload). */
async function lease(
	row: CredentialRow,
	token: string,
	context: Context,
): Promise<Exclude<Lease, { kind: "held" }> | { readonly kind: "busy" }> {
	const me = row.host.incarnation;
	const until = performance.now() + WAIT_MS;
	for (;;) {
		const leased = await takeLease(row, token, me, context);
		if (leased.kind !== "held") return leased;
		if (performance.now() >= until) return { kind: "busy" };
		await sleep(POLL_MS, context);
	}
}

/** A change that outlives the owner's object (a reload) is settled by its successor, without the caller's context. */
async function ifStill(row: CredentialRow, token: string, change: CredentialChange): Promise<boolean> {
	try {
		return await settleStored(row, token, change, BACKGROUND_CONTEXT);
	} catch (error) {
		if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
		return row.settleLater(token, change);
	}
}

/** The credential `selected` names, read from Secrets; one that can't be used needs a sign-in again. */
async function credentialOf(
	row: CredentialRow,
	selected: StoredCredential,
	authorization: Authorization,
	context: Context,
): Promise<Credential> {
	try {
		return await withSecret(row.secrets, { thing: selected.thing, token: selected.token }, decodeCredential, context);
	} catch (error) {
		if (unusable(error)) authorization.needsSignIn = true;
		throw error;
	}
}

/** Saves a rotation through a fresh reference that outlives the owner's object or a cancelled caller. */
async function replaceCredential(
	host: Host<PiRoamPrincipal>,
	selected: { readonly thing: ThingId; readonly token: string },
	credential: Credential,
): Promise<void> {
	await host.root(async (root) => {
		const vault = await root.get(Secrets, {});
		await writeCredential(credential, (value) =>
			vault.replace({ thing: selected.thing, token: selected.token, value }, root),
		);
	}, BACKGROUND_CONTEXT);
}

/**
 * Whether `error` says the stored credential can't be used (missing, unreadable, not a credential), never that the
 * vault is unavailable: a sign-in again is what helps.
 */
export function unusable(error: unknown): boolean {
	return (
		error instanceof PluginError &&
		(error.code === "pi.secrets.item-missing" ||
			error.code === "pi.secrets.item-unreadable" ||
			error.code === providersPlugin.id("credential-invalid"))
	);
}

const credentialDecoder = new TextDecoder("utf-8", { fatal: true });

/** Reads authenticated bytes that only a stored credential's writer serialized. */
export function decodeCredential(value: Uint8Array): Credential {
	try {
		return JSON.parse(credentialDecoder.decode(value)) as Credential;
	} catch {
		throw new PluginError(providersPlugin.id("credential-invalid"), "providers: the stored credential is invalid");
	}
}

/** Clears the serialized credential after Secrets settles. */
export async function writeCredential<T>(credential: Credential, write: (value: Uint8Array) => Promise<T>): Promise<T> {
	const value = encodeCredential(credential);
	try {
		return await write(value);
	} finally {
		value.fill(0);
	}
}

/** Bounds the byte allocation and leaves no serialized string in the waiting write. */
function encodeCredential(credential: Credential): Uint8Array {
	let text: string;
	try {
		text = JSON.stringify(credential);
	} catch {
		throw new PluginError(providersPlugin.id("credential-invalid"), "providers: the credential is not JSON");
	}
	if (Buffer.byteLength(text, "utf8") > MAX_SECRET_VALUE_BYTES) {
		throw invalid("args", "providers: the credential is too large");
	}
	return Buffer.from(text, "utf8");
}

/**
 * The ids of the models `credential`'s account has among `models` (its provider's live catalog, read only when `pi`
 * cuts: `null` when the provider says all of them).
 */
export async function modelsOf(
	pi: Provider,
	credential: Credential,
	models: () => Promise<readonly Model<Api>[]>,
): Promise<ModelId[] | null> {
	if (pi.filterModels === undefined) return null;
	// pi-ai's model ids, each a model of this provider's: the ids are made here.
	return pi.filterModels(await models(), credential).map(({ id }) => id as ModelId);
}

/** The models of `thing`'s account after rotation, cut from `row`'s. A failed cut leaves the known model list alone. */
async function rotatedModels(
	thing: ThingId,
	pi: Provider,
	next: Credential,
	row: CredentialRow,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ModelId[] | null | undefined> {
	try {
		return await modelsOf(pi, next, () => row.models(ctx));
	} catch {
		// Nothing of the thrown value: a provider's (its name, its text) may carry anything, or throw itself.
		reportError(`providers: ${thing}: its models`, "its provider could not tell them", ctx);
		return undefined;
	}
}

/**
 * How long a credential needing sign-in is refused at once before one request tries again: pi-ai reports a refresh
 * refusal and a network failure alike.
 */
const RETRY_AFTER_MS = 2 * 60_000;

/** Whether a credential needed sign-in a moment ago: refuse it at once during the cooldown. */
function cooling(failedAt: EpochMs): boolean {
	return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;
}

/** Whether `error`, what pi-ai's `getAuth` threw, is its OAuth refusal (`ModelsError` code `oauth`). */
function isOAuthRefusal(error: unknown): boolean {
	try {
		return error instanceof ModelsError && error.code === "oauth";
	} catch {
		// A value whose field throws: no refusal.
		return false;
	}
}

/** The error of a credential that needs a sign-in again: a fixed text, never the provider's. */
export function needsSignIn(thing: ThingId): PluginError {
	return new PluginError(providersPlugin.id("sign-in-again"), `providers: ${thing} needs a sign-in again`, {
		message: messages.message("signInFirst"),
	});
}

/** pi-ai's `ModelsError` codes: fixed texts, the only part of a thrown value that is logged. */
const CODES: ReadonlySet<unknown> = new Set([
	"model_source",
	"model_validation",
	"provider",
	"stream",
	"auth",
	"oauth",
]);

/**
 * A thrown value as the log may name it: pi-ai's `ModelsError` by its code, anything else as an error. A provider's
 * error (its name, its text) may carry what its server answered, access or refresh tokens among it, and its fields may
 * throw.
 */
export function nameOf(error: unknown): string {
	try {
		if (error instanceof ModelsError && CODES.has(error.code)) return `ModelsError(${error.code})`;
	} catch {
		// A provider's value whose field throws: named as any other.
	}
	return "an error";
}

/**
 * A provider's answer `text` as a log or an error may show it: without `key` (the credential's secret sent with the
 * request; `""`: none, whole), and without the value of any `Bearer …` or `authorization` field it echoed, also one cut
 * off inside the secret (pi-ai truncates an answer's body). A bare key echoed elsewhere and cut off by that truncation
 * is not caught.
 */
export function redactedAnswer(text: string, key: string): string {
	return (key === "" ? text : text.replaceAll(key, "[redacted]"))
		.replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
		.replace(/(authorization"?\s*[:=]\s*"?)(?!Bearer \[redacted\])[^\s",}]+/gi, "$1[redacted]");
}

/** pi-ai's request auth as the contract carries it: absent fields left out. */
export function requestAuth({ auth, env, source }: AuthResult): RequestAuth {
	return {
		auth: {
			...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
			...(auth.headers === undefined ? {} : { headers: auth.headers }),
			...(auth.baseUrl === undefined ? {} : { baseUrl: auth.baseUrl }),
		},
		...(env === undefined ? {} : { env }),
		...(source === undefined ? {} : { source }),
	};
}

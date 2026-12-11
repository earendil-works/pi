// Radius's sign-in endpoints as this Pi uses them: which gateway it signs in to, a device-code sign-in (RFC 8628:
// the code the owner enters at Radius, then the token once they approved), a refresh, and who a credential is
// (`/v1/context`). The same OAuth client and scope as pi-ai's Radius provider (`pi-gateway`, `gateway offline_access`),
// so one token serves the API, the relay and the model gateway. Written here rather than through pi-ai's Radius OAuth:
// a built-in plugin bundles no npm package, and the base's `loadProvider` offers only the default gateway's provider.
// Every answer is wire input, checked; every failure is a problem in plain words (`problems.ts`).

import { setTimeout as sleep } from "node:timers/promises";
import {
	checkValue,
	type EpochMs,
	epochNow,
	epochPlus,
	num,
	obj,
	opt,
	type Schema,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";

/** pi-ai's default Radius gateway (`DEFAULT_RADIUS_GATEWAY`): where a Pi signs in unless told otherwise. */
export const DEFAULT_GATEWAY = "https://radius.pi.dev";

/** The OAuth client and scope of pi-ai's Radius provider: one token for Radius's API, relay and models. */
const CLIENT_ID = "pi-gateway";
const SCOPE = "gateway offline_access";

/**
 * The gateway this Pi signs in to: `P4_RADIUS_GATEWAY` when set (another Radius, a test's stand-in), else Radius's own.
 * Its origin only; `https:` unless it is this machine (a stand-in on a loopback address).
 */
export function gatewayOf(): string {
	// A trust boundary: the server's environment.
	const configured = process.env.P4_RADIUS_GATEWAY;
	if (configured === undefined || configured === "") return DEFAULT_GATEWAY;
	const url = URL.canParse(configured) ? new URL(configured) : undefined;
	const loopback = url !== undefined && LOOPBACK.has(url.hostname);
	if (url === undefined || (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) {
		throw new Error(`radius: P4_RADIUS_GATEWAY must be an https: origin, not ${configured}`);
	}
	return url.origin;
}

/** The host names that are this machine. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The Radius shell of the default gateway: the origin that frames a Pi's page there (cortex's `RADIUS_UI_ORIGIN`). */
const DEFAULT_SHELL = "https://radius.earendil.com";

/**
 * The origin of the Radius shell that frames this Pi's page when it is signed in to `gateway`: Radius's own for the
 * default gateway, else `P4_RADIUS_SHELL` when set (another Radius, a test's stand-in); `undefined` when unknown, so
 * nothing may frame the page. Radius names no shell of a gateway, so the Pi knows it this way.
 */
export function shellOf(gateway: string): string | undefined {
	if (gateway === DEFAULT_GATEWAY) return DEFAULT_SHELL;
	// A trust boundary: the server's environment.
	const configured = process.env.P4_RADIUS_SHELL;
	if (configured === undefined || configured === "") return undefined;
	if (!URL.canParse(configured) || new URL(configured).origin !== configured) {
		throw new Error(`radius: P4_RADIUS_SHELL must be an origin, not ${configured}`);
	}
	return configured;
}

/** A credential as the vault keeps it: the access token, the refresh token, and when the access token expires. */
export type Credential = { readonly access: string; readonly refresh: string; readonly expires: EpochMs };

/** A device-code sign-in under way: the code the owner enters at `uri` before `expiresAt`, and how to poll for it. */
export type DeviceCode = {
	readonly code: string;
	readonly uri: string;
	readonly expiresAt: EpochMs;
	readonly device: string;
	readonly intervalMs: number;
};

/** `POST /v1/oauth/device`'s answer (the fields read here). */
const DeviceAnswer = open(
	obj({
		device_code: str({ min: 1 }),
		user_code: str({ min: 1 }),
		verification_uri: str({ min: 1 }),
		// Seconds, which Radius may answer with a fraction.
		expires_in: num({ min: 1 }),
		interval: opt(num({ min: 0 })),
	}),
);

/** RFC 8628: the interval when the server names none, and the least one this Pi polls at. */
const DEFAULT_INTERVAL_MS = 5_000;
const LEAST_INTERVAL_MS = 1_000;

/** Starts a device-code sign-in at `gateway`. */
export async function startDeviceCode(gateway: string, signal: AbortSignal): Promise<DeviceCode> {
	const answer = checked(
		DeviceAnswer,
		await post(gateway, "/v1/oauth/device", { client_id: CLIENT_ID, scope: SCOPE }, signal),
	);
	// The page shows this as a link: only an http(s) address.
	const uri = URL.canParse(answer.verification_uri) ? new URL(answer.verification_uri) : undefined;
	if (uri === undefined || (uri.protocol !== "https:" && uri.protocol !== "http:")) {
		throw radiusError(messages.message("radiusFailed"), "unexpected answer: verification_uri is no web address");
	}
	return {
		code: answer.user_code,
		uri: uri.href,
		expiresAt: epochPlus(epochNow(), Math.round(answer.expires_in * 1000)),
		device: answer.device_code,
		intervalMs: Math.max(LEAST_INTERVAL_MS, Math.round((answer.interval ?? DEFAULT_INTERVAL_MS / 1000) * 1000)),
	};
}

/** RFC 8628 §3.5: a `slow_down` answer adds this much to the interval. */
const SLOW_DOWN_MS = 5_000;

/**
 * Polls for `device`'s token until the owner approved it (its credential), declined it, or its code ran out. A failed
 * poll (the network, an answer of another shape) is asked again until then: the owner may approve meanwhile.
 */
export async function pollDeviceCode(gateway: string, device: DeviceCode, signal: AbortSignal): Promise<Credential> {
	const body = {
		grant_type: "urn:ietf:params:oauth:grant-type:device_code",
		client_id: CLIENT_ID,
		device_code: device.device,
	};
	let intervalMs = device.intervalMs;
	let failed: unknown;
	for (;;) {
		await sleep(intervalMs, undefined, { signal });
		if (epochNow() >= device.expiresAt) throw failed ?? radiusError(messages.message("expired"), "");
		let answer: TokenAnswer;
		try {
			answer = await tokenAnswer(gateway, body, signal);
		} catch (error) {
			if (signal.aborted) throw error;
			failed = error;
			continue;
		}
		failed = undefined;
		if (answer.kind === "credential") return answer.credential;
		if (answer.error === "authorization_pending") continue;
		if (answer.error === "slow_down") {
			intervalMs += SLOW_DOWN_MS;
			continue;
		}
		if (answer.error === "access_denied") throw radiusError(messages.message("denied"), "");
		if (answer.error === "expired_token") throw radiusError(messages.message("expired"), "");
		throw radiusError(messages.message("radiusFailed"), `Radius answered ${answer.error}`);
	}
}

/**
 * What refreshing `credential` gave: a new credential, or `refused` when Radius no longer takes its refresh token (the
 * Pi signs in again). A network failure or another answer rejects with its problem: the credential may still work.
 */
export type Refreshed = { readonly kind: "credential"; readonly credential: Credential } | { readonly kind: "refused" };

/** Refreshes `credential` at `gateway`. */
export async function refreshCredential(
	gateway: string,
	credential: Credential,
	signal: AbortSignal,
): Promise<Refreshed> {
	const answer = await tokenAnswer(
		gateway,
		{ grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: credential.refresh },
		signal,
	);
	if (answer.kind === "credential") return answer;
	if (answer.error === "invalid_grant") return { kind: "refused" };
	throw radiusError(messages.message("radiusFailed"), `Radius answered ${answer.error}`);
}

/** Who a credential is at Radius: its organization (id and the name to show) and the person (the name to show). */
export type Who = { readonly organization: string; readonly organizationName: string; readonly user: string };

/** `GET /v1/context`'s answer (the fields read here; the names when Radius gives them). */
const ContextAnswer = open(
	obj({
		actor: open(obj({ principal_id: str({ min: 1 }), email: opt(str()), name: opt(str()) })),
		organization: open(obj({ id: str({ min: 1 }), name: opt(str()) })),
	}),
);

/** Who `access` is at `gateway`. */
export async function whoIs(gateway: string, access: string, signal: AbortSignal): Promise<Who> {
	const response = await request(gateway, "/v1/context", { headers: { authorization: `Bearer ${access}` } }, signal);
	if (response.status === 401) throw radiusError(messages.message("signInRefused"), "Radius answered 401");
	const { actor, organization } = checked(ContextAnswer, await json(response));
	return {
		organization: organization.id,
		organizationName: organization.name ?? organization.id,
		user: actor.email ?? actor.name ?? actor.principal_id,
	};
}

/** Whom an access token authenticates at Radius: the principal's id and its organization's (as a relay names them). */
export type Principal = { readonly principal: string; readonly organization: string };

/** Whom `access` authenticates at `gateway`. */
export async function principalOf(gateway: string, access: string, signal: AbortSignal): Promise<Principal> {
	const response = await request(gateway, "/v1/context", { headers: { authorization: `Bearer ${access}` } }, signal);
	if (response.status === 401) throw radiusError(messages.message("signInRefused"), "Radius answered 401");
	if (!response.ok) throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}`);
	const { actor, organization } = checked(ContextAnswer, await json(response));
	return { principal: actor.principal_id, organization: organization.id };
}

/** The token endpoint's answer: a credential, or the OAuth error it named. */
type TokenAnswer =
	| { readonly kind: "credential"; readonly credential: Credential }
	| { readonly kind: "error"; readonly error: string };

/** `POST /v1/oauth/token`'s answer (the fields read here). */
const TokenGranted = open(
	obj({ access_token: str({ min: 1 }), refresh_token: str({ min: 1 }), expires_in: num({ min: 0 }) }),
);

/** An OAuth error answer (RFC 6749 §5.2; the field read here). */
const TokenRefused = open(obj({ error: str({ min: 1 }) }));

/**
 * An access token is taken as expired this long before it does (at most half its life), so a request never goes out
 * with one about to.
 */
const EXPIRY_SKEW_MS = 60_000;

/** Asks the token endpoint with `body`. */
async function tokenAnswer(gateway: string, body: Record<string, string>, signal: AbortSignal): Promise<TokenAnswer> {
	const response = await request(
		gateway,
		"/v1/oauth/token",
		{ method: "POST", body: new URLSearchParams(body) },
		signal,
	);
	const value = await json(response);
	if (response.ok) {
		const granted = checked(TokenGranted, value);
		const lifeMs = Math.round(granted.expires_in * 1000);
		const expires = epochPlus(epochNow(), lifeMs - Math.min(EXPIRY_SKEW_MS, lifeMs / 2));
		return {
			kind: "credential",
			credential: { access: granted.access_token, refresh: granted.refresh_token, expires },
		};
	}
	if (checkValue(TokenRefused, value) !== undefined) {
		throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}`);
	}
	// Checked just above.
	return { kind: "error", error: (value as Static<typeof TokenRefused>).error };
}

/** A form `POST` of `body` to `path`, answered with JSON; another status is a problem. */
async function post(
	gateway: string,
	path: string,
	body: Record<string, string>,
	signal: AbortSignal,
): Promise<unknown> {
	const response = await request(gateway, path, { method: "POST", body: new URLSearchParams(body) }, signal);
	if (!response.ok) throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}`);
	return json(response);
}

/** How long one request to Radius may take. */
const REQUEST_MS = 30_000;

/** One request to `path` at `gateway`; unreachable rejects with its problem. */
async function request(gateway: string, path: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
	try {
		return await fetch(new URL(path, gateway), {
			...init,
			headers: { accept: "application/json", ...init.headers },
			redirect: "error",
			signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
		});
	} catch (error) {
		if (signal.aborted) throw error;
		// A refused connection to a host with several addresses is an AggregateError without a message: its cause says.
		const cause = (error as { cause?: { code?: string; message?: string } }).cause;
		const words = [error instanceof Error ? error.message : String(error), cause?.code ?? cause?.message ?? ""];
		throw radiusError(messages.message("unreachable"), words.filter((word) => word !== "").join(": "));
	}
}

/** `response`'s body as JSON; another body is a problem. */
function json(response: Response): Promise<unknown> {
	return response.json().catch(() => {
		throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}, not JSON`);
	});
}

/** Radius's `answer`, wire input, checked against `schema`; an answer of another shape is a problem. */
function checked<T>(schema: Schema<T>, answer: unknown): T {
	const wrong = checkValue(schema, answer);
	if (wrong !== undefined) throw radiusError(messages.message("radiusFailed"), `unexpected answer: ${wrong}`);
	// Checked against the schema just now.
	return answer as T;
}

/** `schema`, open: Radius may add fields to its answers and messages (they are ignored). */
export function open<T>(schema: Schema<T>): Schema<T> {
	// A closed object's schema with its unknown fields allowed: the same shape otherwise.
	return { ...schema, additionalProperties: true } as Schema<T>;
}

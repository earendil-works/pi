// Radius's API as the owner (`RadiusApi`), for the plugin's server code, with the owner's access read at each call: the
// owner's machines, and the owner's Pis and the Pis others share with the owner, with the grants that open them (for
// the desktop apps' commands, `commands.ts`, and the Pi relay, `pi-relay.ts`), each only while the Pi is
// signed in (`signedInAs`).
// Every answer is wire input, checked; a failed status's body goes only to the server's log, the bearer redacted.

import {
	arr,
	bool,
	type Context,
	checkValue,
	type FacetHost,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type Schema,
	str,
} from "@earendil-works/pi-roam/v1";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { type AccountState, Enrollment, ListedMachine, RadiusServerId } from "./contract.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { radiusError, redacted } from "./problems.ts";

/** Radius's API with the owner's access, for the plugin's own server code: the machines listed, enrolled, removed. */
export const RadiusApi = radiusPlugin.local("api", {
	version: 1,
	params: {},
	members: {
		list: method(undefined, arr(ListedMachine)),
		enroll: method(obj({ name: opt(str()) }), Enrollment),
		remove: method(obj({ server: RadiusServerId }), nul()),
	},
});

/** Serves `RadiusApi` on `host`. */
export function serveApi(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RadiusApi, (_params, self) => {
		const access = self.registry(RadiusAccess);
		return {
			list: (ctx) => listMachines(access.value, ctx),
			enroll: ({ name }, ctx) => enrollMachine(access.value, name, ctx),
			remove: async ({ server }, ctx) => {
				await removeMachine(access.value, server, ctx);
				return null;
			},
		};
	});
}

/** `schema`, open: Radius may add fields to its answers and messages (they are ignored). */
export function open<T>(schema: Schema<T>): Schema<T> {
	// A closed object's schema with its unknown fields allowed: the same shape otherwise.
	return { ...schema, additionalProperties: true } as Schema<T>;
}

/**
 * One server of `GET /v1/pi/servers`'s answer (the fields read here): a machine (`kind: "env"`) or a Pi (`"pi"`),
 * another person's when `shared`; `bridge` (`"pi-host"`) only while it is online and said its page speaks the host
 * bridge.
 */
const ServerAnswer = open(
	obj({
		serverId: str(),
		kind: str(),
		name: opt(str()),
		organization: open(obj({ id: str(), name: str() })),
		status: oneOf("online", "offline", "unknown"),
		lastSeenAt: str(),
		shared: opt(bool()),
		bridge: opt(str()),
	}),
);

/** `GET /v1/pi/servers`'s answer (the fields read here). */
const ListAnswer = open(obj({ servers: arr(ServerAnswer) }));

/** `POST /v1/pi/servers/enrollments`'s answer (the fields read here). */
const EnrollmentAnswer = open(obj({ code: str(), expires_at: str(), install: open(obj({ sh: str(), ps1: str() })) }));

/** The owner's machines, as Radius lists them (`kind: "env"` only, with an id Radius gives machines). */
export async function listMachines(access: RadiusAccessValue | undefined, context: Context): Promise<ListedMachine[]> {
	return (await listOwn(access, context)).map((server) => ({
		server: server.serverId,
		...(server.name === undefined ? {} : { name: server.name }),
		status: server.status,
		lastSeenAt: server.lastSeenAt,
	}));
}

/**
 * A new enrollment code for a machine named `name` (a hint the agent may override), with the commands that install the
 * agent with it.
 */
export async function enrollMachine(
	access: RadiusAccessValue | undefined,
	name: string | undefined,
	context: Context,
): Promise<Enrollment> {
	const body = name === undefined ? {} : { name };
	const answer = checked(
		EnrollmentAnswer,
		await radiusJson(access, "POST", "/v1/pi/servers/enrollments", context, body),
	);
	return {
		code: answer.code,
		expiresAt: answer.expires_at,
		install: { sh: answer.install.sh, ps1: answer.install.ps1 },
	};
}

/**
 * Removes machine `server` at Radius (`DELETE /v1/pi/servers/{organization}/{server}`): Radius revokes its credentials
 * and disconnects its agent. A machine Radius no longer lists counts as removed.
 */
export async function removeMachine(
	access: RadiusAccessValue | undefined,
	server: string,
	context: Context,
): Promise<void> {
	const machine = (await listOwn(access, context)).find((listed) => listed.serverId === server);
	if (machine === undefined) return;
	const path = `/v1/pi/servers/${encodeURIComponent(machine.organization.id)}/${encodeURIComponent(server)}`;
	const { response, bearer } = await radiusFetch(access, "DELETE", path, context);
	if (!response.ok && response.status !== 404) throw await refused(response, bearer);
}

/**
 * A Pi as Radius lists it: its server id, the name it reported, its status, and whether its page speaks the host
 * bridge (a p3 or Pi Roam Pi), known only while it is online (`false` otherwise). One another person shares with the
 * owner says so (`shared`) and names its organization, in which it opens (any organization: the owner need not be a
 * member); the owner's own are of the sign-in's organization and say neither, as before.
 */
export type ListedPi = {
	readonly server: string;
	readonly name?: string;
	readonly status: "online" | "offline" | "unknown";
	readonly hostBridge: boolean;
	/** Set, with `organization`, for a Pi shared with the owner (the wire's shape, as Radius's). */
	readonly shared?: true;
	readonly organization?: { readonly id: string; readonly name: string };
};

/** The owner's Pis, or that Radius doesn't offer Pi to the owner (its feature `pi_shell` is off for them). */
export type PiListing = { readonly kind: "pis"; readonly pis: ListedPi[] } | { readonly kind: "notEnabled" };

/**
 * The sign-in's access and its organization's name while the Pi is signed in to Radius; none while it is signed out or
 * must sign in again (it then has no access).
 */
export function signedInAs(
	account: AccountState,
	access: RadiusAccessValue | undefined,
): { readonly access: RadiusAccessValue; readonly name: string } | undefined {
	return account.status === "signedIn" && access !== undefined ? { access, name: account.organization } : undefined;
}

/**
 * The owner's own Pis in the sign-in's organization and the Pis other people share with the owner in any organization,
 * as Radius lists them (`GET /v1/pi/servers?kind=pi`, in its order). A person without Pi of their own (Radius's
 * `pi_shell` off) gets the shared ones alone, and `notEnabled` while none is shared with them.
 */
export async function listPis(access: RadiusAccessValue, context: Context): Promise<PiListing> {
	const answer = await piApiJson(access, "GET", "/v1/pi/servers?kind=pi", context);
	if (answer.kind === "notEnabled") return answer;
	if (answer.kind === "notFound") throw radiusError(messages.message("radiusFailed"), "Radius answered 404");
	const pis = checked(ListAnswer, answer.value).servers.filter(
		(server) =>
			server.kind === "pi" &&
			(server.shared === true || server.organization.id === access.organization) &&
			checkValue(RadiusServerId, server.serverId) === undefined,
	);
	return {
		kind: "pis",
		pis: pis.map((server) => ({
			server: server.serverId,
			...(server.name === undefined ? {} : { name: server.name }),
			status: server.status,
			hostBridge: server.bridge === "pi-host",
			...(server.shared === true
				? { shared: true, organization: { id: server.organization.id, name: server.organization.name } }
				: {}),
		})),
	};
}

/**
 * A grant that opens one of the owner's Pis or one shared with the owner: a URL that opens its page on its Radius
 * origin, valid about a minute; or none, as Radius answered (the feature off, or no such Pi the owner may open there).
 */
export type PiGrant =
	| { readonly kind: "grant"; readonly url: string }
	| { readonly kind: "notEnabled" }
	| { readonly kind: "notFound" };

/** `POST /v1/pi/servers/{organization}/{server}/open`'s answer (the fields read here). */
const GrantAnswer = open(obj({ url: str() }));

/**
 * A grant that opens `path` (an address of the Pi's page, `/` and no second `/` after it) of Pi `server` in
 * `organization`: the owner's own in the sign-in's organization, or one shared with the owner in its own.
 */
export async function openPi(
	access: RadiusAccessValue,
	organization: string,
	server: string,
	path: string,
	context: Context,
): Promise<PiGrant> {
	const at = `/v1/pi/servers/${encodeURIComponent(organization)}/${encodeURIComponent(server)}/open`;
	const answer = await piApiJson(access, "POST", `${at}?path=${encodeURIComponent(path)}`, context);
	if (answer.kind !== "answer") return answer;
	const { url } = checked(GrantAnswer, answer.value);
	if (!URL.canParse(url)) throw radiusError(messages.message("radiusFailed"), "unexpected answer: no URL");
	return { kind: "grant", url };
}

/** What Radius's Pi API answered: JSON, or a 404 of its feature gate (`notEnabled`) or of anything else. */
type PiApiAnswer =
	| { readonly kind: "answer"; readonly value: unknown }
	| { readonly kind: "notEnabled" }
	| { readonly kind: "notFound" };

/** The error Radius answers (404) for its Pi API to a person whose feature `pi_shell` is off. */
const PI_NOT_ENABLED = "pi_shell_not_enabled";

/** A refusal's body as Radius words it (the field read here). */
const RefusalBody = open(obj({ error: str() }));

/** One request to Radius's Pi API as the owner; a refusal other than a 404 rejects with the problem. */
async function piApiJson(
	access: RadiusAccessValue,
	method: "GET" | "POST",
	path: string,
	context: Context,
): Promise<PiApiAnswer> {
	const { response, bearer } = await radiusFetch(access, method, path, context);
	if (response.ok) return { kind: "answer", value: await jsonOf(response) };
	const body = await bodyOf(response);
	if (response.status !== 404) throw refusal(response.status, body, bearer);
	return errorOf(body) === PI_NOT_ENABLED ? { kind: "notEnabled" } : { kind: "notFound" };
}

/** The `error` of a refusal's `body` (wire input), if it names one. */
function errorOf(body: string): string | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return undefined;
	}
	// Checked against `RefusalBody` just now.
	return checkValue(RefusalBody, parsed) === undefined ? (parsed as { error: string }).error : undefined;
}

/** The owner's machines as Radius's API lists them (`kind: "env"` only, with an id Radius gives machines). */
async function listOwn(access: RadiusAccessValue | undefined, context: Context) {
	const answer = checked(ListAnswer, await radiusJson(access, "GET", "/v1/pi/servers?kind=env", context));
	return answer.servers.filter(
		(server) => server.kind === "env" && checkValue(RadiusServerId, server.serverId) === undefined,
	);
}

/** Radius's `answer`, wire input, checked against `schema`; an answer of another shape is a problem. */
export function checked<T>(schema: Schema<T>, answer: unknown): T {
	const wrong = checkValue(schema, answer);
	if (wrong !== undefined) throw radiusError(messages.message("radiusFailed"), `unexpected answer: ${wrong}`);
	// Checked against the schema just now.
	return answer as T;
}

/** One request to Radius's API as the owner, answered with JSON; a refusal rejects with the problem. */
async function radiusJson(
	access: RadiusAccessValue | undefined,
	method: "GET" | "POST",
	path: string,
	context: Context,
	body?: object,
): Promise<unknown> {
	const { response, bearer } = await radiusFetch(access, method, path, context, body);
	if (!response.ok) throw await refused(response, bearer);
	return jsonOf(response);
}

/** The JSON of Radius's `response`; one that isn't JSON is a problem. */
function jsonOf(response: Response): Promise<unknown> {
	return response.json().catch(() => {
		throw radiusError(messages.message("radiusFailed"), "unexpected answer: not JSON");
	});
}

/**
 * One request to Radius's API as the owner, with its response as it came and the bearer it went with; not connected or
 * unreachable rejects.
 */
async function radiusFetch(
	access: RadiusAccessValue | undefined,
	method: "GET" | "POST" | "DELETE",
	path: string,
	context: Context,
	body?: object,
): Promise<{ readonly response: Response; readonly bearer: string }> {
	if (access === undefined) throw radiusError(messages.message("notSignedIn"), "");
	const bearer = await access.token(context);
	return { response: await radiusRequest(access.gateway, bearer, method, path, context, body), bearer };
}

/** How long one request to Radius may take. */
const REQUEST_MS = 30_000;

/**
 * One request to `path` at `gateway` with `bearer` (a JSON `body` when given), its response as it came: no status is
 * judged here. Unreachable (or past `REQUEST_MS`) rejects with its problem.
 */
export async function radiusRequest(
	gateway: string,
	bearer: string,
	method: "GET" | "POST" | "PUT" | "DELETE",
	path: string,
	context: Context,
	body?: object,
): Promise<Response> {
	const timeout = AbortSignal.timeout(REQUEST_MS);
	const signal = context.abortSignal === undefined ? timeout : AbortSignal.any([timeout, context.abortSignal]);
	try {
		return await fetch(new URL(path, gateway), {
			method,
			headers: {
				authorization: `Bearer ${bearer}`,
				accept: "application/json",
				...(body === undefined ? {} : { "content-type": "application/json" }),
			},
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			redirect: "error",
			signal,
		});
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		// A refused connection to a host with several addresses is an AggregateError without a message: its cause says.
		const cause = (error as { cause?: { code?: string; message?: string } }).cause;
		const words = [error instanceof Error ? error.message : String(error), cause?.code ?? cause?.message ?? ""];
		throw radiusError(messages.message("unreachable"), words.filter((word) => word !== "").join(": "));
	}
}

/**
 * Radius's refusal as a problem, from its status alone (the bearer refused for 401): its body goes only to the server's
 * log, the bearer redacted (a gateway echoing the request must not put it into a problem anyone sees).
 */
async function refused(response: Response, bearer: string): Promise<Error> {
	return refusal(response.status, await bodyOf(response), bearer);
}

/** The start of a refusal's body, as far as the log keeps it (none when it can't be read). */
async function bodyOf(response: Response): Promise<string> {
	return (await response.text().catch(() => "")).slice(0, 500);
}

/** Radius's refusal with `status` and `body` as a problem (see `refused`). */
function refusal(status: number, body: string, bearer: string): Error {
	console.warn(`radius: Radius refused a request (${status}): ${redacted(body, bearer)}`);
	const details = `Radius answered ${status}`;
	if (status === 401) return radiusError(messages.message("sessionEnded"), details);
	return radiusError(messages.message("radiusFailed"), details);
}

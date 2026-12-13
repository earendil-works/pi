// Radius's API as the owner: `RadiusApi`, the plugin's own way to it with the owner's
// access (`RadiusAccess`, read at each call), for its server code: listing the owner's machines (servers of kind `env`),
// minting an enrollment code with the commands that install the agent, and removing a machine. Every answer is wire
// input, checked; every failure is a problem in plain words (`problems.ts`): not connected, Radius unreachable, the
// bearer refused, or the status Radius answered (its body only in the server's log, the bearer redacted).

import {
	arr,
	type Context,
	checkValue,
	type FacetHost,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type P4Principal,
	type Schema,
	str,
} from "@earendil-works/p4/v1";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { ListedMachine, RadiusServerId } from "./contract.ts";
import { messages } from "./messages.ts";
import { Enrollment } from "./own.ts";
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
export function serveApi(host: FacetHost<P4Principal>): void {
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

/** One server of `GET /v1/pi/servers?kind=env`'s answer (the fields read here). */
const ServerAnswer = open(
	obj({
		serverId: str(),
		kind: str(),
		name: opt(str()),
		organization: open(obj({ id: str() })),
		status: oneOf("online", "offline", "unknown"),
		lastSeenAt: str(),
	}),
);

/** `GET /v1/pi/servers?kind=env`'s answer (the fields read here). */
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
	method: "GET" | "POST" | "DELETE",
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
	const body = (await response.text().catch(() => "")).slice(0, 500);
	console.warn(`radius: Radius refused a request (${response.status}): ${redacted(body, bearer)}`);
	const details = `Radius answered ${response.status}`;
	if (response.status === 401) return radiusError(messages.message("sessionEnded"), details);
	return radiusError(messages.message("radiusFailed"), details);
}

// The mcp plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	type Admission,
	allow,
	type Caller,
	type Context,
	constant,
	deny,
	invalid,
	isLoopback,
	method,
	type NativeWatchable,
	obj,
	opt,
	type PersonId,
	type PiRoamPrincipal,
	type Problem,
	Server,
	type SessionId,
	type Static,
	str,
	until,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ThingRuns } from "@earendil-works/pi-roam/v1/server";
import {
	McpClientSecret,
	type McpServerKey,
	McpServerKind,
	type McpStatus,
	McpTransport,
	type McpTransportInput,
} from "./contract.ts";
import { McpFilesKind } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";
import { serviceOf } from "./services.ts";

/** The problem `status` holds: none while connected, or while connecting the first time. */
export function statusProblem(status: McpStatus): Problem | null {
	return status.kind === "connected" ? null : status.problem;
}

/** Whether a server in `status` asks a person to sign in: what its Settings and the agents' ask both show Sign in for. */
export function asksSignIn(status: McpStatus): boolean {
	return status.kind === "signIn";
}

/**
 * Whether `status` is a first connect's: connecting with no problem yet (a failed attempt leaves its problem in the
 * next connecting status). A server on its first connect with no tools yet is one whose tools are still coming.
 */
export function firstConnect(status: McpStatus): boolean {
	return status.kind === "connecting" && status.problem === null;
}

/**
 * What a placed transport runs, as device policy judges it (target §4, "Policy"): its URL, or its program with its
 * arguments and folder (none: the server's home).
 */
export function runsOfTransport(transport: McpTransport): ThingRuns {
	return transport.kind === "http"
		? { kind: "url", url: transport.url }
		: { kind: "command", command: transport.command, args: transport.args, folder: transport.folder ?? null };
}

/**
 * An MCP server make's input as prepared (device policy's `prepared`, target §4 "Policy"): its transport placed, and
 * the sign-in source it reaches it with, if any. What a keeper of this Pi's mcp.json hands a make too.
 */
export const McpPrepared = obj({ transport: McpTransport, source: opt(str()) });

/** An MCP server make's prepared input (see `McpPrepared`). */
export type McpPrepared = Static<typeof McpPrepared>;

/** Whether `a` and `b` reach a server the same way, field by field. */
export function sameTransport(a: McpTransportInput, b: McpTransportInput): boolean {
	switch (a.kind) {
		case "http":
			return (
				b.kind === "http" &&
				a.url === b.url &&
				clientIdOf(a) === clientIdOf(b) &&
				a.oauth?.callbackPort === b.oauth?.callbackPort
			);
		case "stdio":
			return (
				b.kind === "stdio" &&
				a.command === b.command &&
				a.folder === b.folder &&
				a.args.length === b.args.length &&
				a.args.every((arg, at) => arg === b.args[at])
			);
	}
}

/** Whether `transport` is a service that signs in only an app registered beforehand (`services.ts`), and names none. */
export function needsApp(transport: McpTransportInput): boolean {
	return transport.kind === "http" && transport.oauth === undefined && serviceOf(transport.url) !== undefined;
}

/** The person's own client ID `transport` signs in with (`""`: none, Pi identifies itself; or a program). */
export function clientIdOf(transport: McpTransportInput): string {
	return transport.kind === "http" ? (transport.oauth?.clientId ?? "") : "";
}

/**
 * Whether what was given for `a` (its sign-in, its own client's secret) still stands for `b`: an HTTP server at the
 * same address with the same client ID. Another return port changes neither.
 */
export function sameApp(a: McpTransportInput, b: McpTransportInput): boolean {
	return a.kind === "http" && b.kind === "http" && a.url === b.url && clientIdOf(a) === clientIdOf(b);
}

/**
 * Where a person's page stages the client secret typed in a make form in `workspace`, for a make's input to name it by
 * a one-time handle (a make's input is never a secret): for a person who may make MCP servers there. `stage` keeps
 * `secret` in the server's memory a while, for that person's make alone, replacing the one the same `form` (an id the
 * form made) staged before; it answers the handle.
 */
export const McpSecretStaging = mcpPlugin.remote("secret-staging", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		stage: method(obj({ form: str({ min: 1, max: 100 }), secret: McpClientSecret }), str()),
	},
});

/** The MCP server's sign-in flow's name (`CredentialFlows`, `sign-in-flow.ts`): the kind's. */
export const MCP_FLOW = flowOf(McpServerKind);

/** The sign-in flow of the `mcp.json` files' servers by URL (`sign-in-flow.ts`): the MCP files kind's. */
export const MCP_FILES_FLOW = flowOf(McpFilesKind);

/** Sign-in methods for an HTTP MCP server. */
export const OAUTH = "oauth";
export const OAUTH_LOOPBACK = "oauth-loopback";

/**
 * An MCP server's key, what tells one server from another wherever it is configured (an MCP server thing, an
 * `mcp.json` entry): `<namespace>|<url>`, as pi keys a server's sign-in (`mcpNamespace(alias)|String(new URL(url))`),
 * so one address can be several servers, each its own account. `namespace` is `mcpNamespace(alias)` from the caller's
 * API. One exception: an address on a loopback host (`localhost`, `127.0.0.0/8`, `::1`) is another server on every
 * machine, so its key also names the machine it is reached from (`<namespace>|<url>|<machine>`): a sign-in there never
 * follows it to another machine. Public names stay shared: one sign-in serves every machine reaching them.
 */
export function serverKey(namespace: string, url: string, machine: MachineId): McpServerKey {
	const parsed = new URL(url);
	const key = `${namespace}|${String(parsed)}`;
	// The one mint of a server's key.
	return (isLoopback(parsed) ? `${key}|${machine}` : key) as McpServerKey;
}

/**
 * The person `caller` is: the sign-ins (an MCP server's Edit, an MCP files thing's) are people's; server code and the
 * agents sign in nowhere.
 */
export function personOf(caller: Caller): PersonId {
	if (caller.kind !== "person") throw invalid("args", "mcp: only a person signs in at an MCP server");
	return caller.person;
}

const OWN_WORKER: Admission<Record<string, never>> = allow({});

const NOT_OWN: Admission<never> = deny("mcp: a session's own worker only");

/** The admission of an object only session `session`'s own worker holds (its file servers' report and sign-ins). */
export function ownWorker(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
): Watchable<Admission<Record<string, never>>> {
	return constant(principal.kind === "worker" && principal.session === session ? OWN_WORKER : NOT_OWN);
}

/** Resolves once `watchable` holds another value than now, or once `context` ends. */
export async function changed(watchable: NativeWatchable<unknown>, context: Context): Promise<void> {
	const now = watchable.value;
	try {
		await until(watchable, (value) => value !== now, context);
	} catch {
		// Ended: whoever waits goes on (its own end, or the next round).
	}
}

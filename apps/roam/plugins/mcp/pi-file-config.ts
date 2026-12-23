// Checks the entries of this Pi's `mcp.json` (`server/<name>/mcp.json`) and its administrator's, which the server
// keeps as MCP server things (`pi-file.ts`): pi's format, each entry a raw subtree checked here one by one, so one bad
// entry keeps the rest. An entry off (`"enabled": false`) is off whatever else it holds. An HTTP entry's `oauth` names
// the person's own client, by `clientId` and `callbackPort`; its secret is refused (a file holds none: a person enters
// it once in the server's Settings), and so is every other field of it. Refused: what the server kind can't hold yet
// (headers, provider tokens, environment variables), credentials in an address, variables (Pi expands none), a stdio
// folder that isn't a full path. `timeout` and `protocol` are kept, reported as not applied. Reasons never quote a
// value (`file-entries.ts`). Pure: placement on This device is `pi-file.ts`'s.

import { checkValue, isFullPath, type JsonValue } from "@earendil-works/pi-roam/v1";
import { validateMcpServerConfig } from "@earendil-works/pi-roam/v1/server";
import { McpServerInput } from "./contract.ts";
import { ADDRESS_CREDENTIALS, carriesCredentials, hasVariable, isObject, UNEXPANDED } from "./file-entries.ts";
import { wrongProtocol } from "./services.ts";

/** What this Pi's (or its administrator's) `mcp.json` says of one server, checked (see the file's head). */
export type PiFileEntry =
	/** A server to keep: its make's input (a stdio folder as typed), and the fields it has that the kind doesn't apply. */
	| {
			readonly kind: "server";
			readonly input: McpServerInput;
			readonly notApplied: readonly ("timeout" | "protocol")[];
	  }
	/** Off in the file. */
	| { readonly kind: "disabled" }
	/** Refused: why, value-free. */
	| { readonly kind: "refused"; readonly reason: string };

/** Why a field the server kind has no place for is refused. */
const UNSUPPORTED = "headers, provider tokens and environment variables aren't supported in this Pi's mcp.json yet";

/** Fields the server kind can't hold, and why each is refused. */
const REFUSED_FIELDS: readonly (readonly [string, string])[] = [
	["headers", UNSUPPORTED],
	["auth", UNSUPPORTED],
	["env", UNSUPPORTED],
	["runOn", "a server of this Pi's mcp.json runs on This device"],
	["shared", "a server of this Pi's mcp.json is the Pi's: every session uses it"],
];

/** The longest name a kept server's key takes (`Things.make`'s bound). */
const KEY_MAX = 200;

/** Each server of a layer's `mcpServers` (`servers`, raw by name) checked (see the file's head), by name. */
export function layerEntriesOf(servers: Readonly<Record<string, JsonValue>>): ReadonlyMap<string, PiFileEntry> {
	const entries = new Map<string, PiFileEntry>();
	for (const [name, raw] of Object.entries(servers)) entries.set(name, entryOf(name, raw));
	return entries;
}

/** Server `name`'s entry `raw` checked. */
function entryOf(name: string, raw: JsonValue): PiFileEntry {
	const refused = (reason: string): PiFileEntry => ({ kind: "refused", reason });
	if (!isObject(raw)) return refused("an entry must be an object");
	// A valid off never leaves a connection running because of a field the kind can't hold.
	if (raw.enabled === false) return { kind: "disabled" };
	if (raw.enabled !== undefined && raw.enabled !== true) return refused("enabled must be true or false");
	// The name is the kept server's key: bounded as every thing's key is.
	if (name.length > KEY_MAX) return refused(`a server's name is at most ${KEY_MAX} characters`);
	for (const [field, why] of REFUSED_FIELDS)
		if (raw[field] !== undefined) return refused(`"${field}" is refused: ${why}`);
	const oauthRefusal = raw.oauth === undefined ? undefined : refusedOAuth(raw.oauth);
	if (oauthRefusal !== undefined) return refused(oauthRefusal);
	const result = validateMcpServerConfig(name, raw);
	if (result.kind === "invalid") return refused(result.error);
	const transport = transportOf(result);
	if (transport.kind === "refused") return refused(transport.reason);
	const input: McpServerInput = { transport: transport.transport };
	const failed = checkValue(McpServerInput, input);
	if (failed !== undefined) return refused(`not a server this Pi can keep (${failed})`);
	const notApplied = (["timeout", "protocol"] as const).filter((field) => raw[field] !== undefined);
	return { kind: "server", input, notApplied };
}

/** Why an entry's `oauth` is refused for the fields it has, value-free; their values are pi-mcp's to check. */
function refusedOAuth(oauth: JsonValue): string | undefined {
	// pi-mcp says what is no object.
	if (!isObject(oauth)) return undefined;
	if (oauth.clientSecret !== undefined)
		return `"oauth.clientSecret" is refused: a file holds no secret; enter it in the server's Settings, where Pi keeps it`;
	if (Object.keys(oauth).some((field) => field !== "clientId" && field !== "callbackPort"))
		return `"oauth" takes only "clientId" and "callbackPort" in this Pi's mcp.json`;
	return oauth.clientId === undefined ? '"oauth" needs "clientId", the client ID of your own app' : undefined;
}

/** A transport as a make takes it, or why an entry is refused. */
type Checked =
	| { readonly kind: "transport"; readonly transport: McpServerInput["transport"] }
	| { readonly kind: "refused"; readonly reason: string };

/**
 * The transport of an entry pi-mcp checked: its address with the person's own client, or its program with a folder that
 * is a full path.
 */
function transportOf(result: Exclude<ReturnType<typeof validateMcpServerConfig>, { kind: "invalid" }>): Checked {
	if (result.kind === "http") {
		const { url, oauth } = result.config;
		if (hasVariable(url)) return { kind: "refused", reason: `${UNEXPANDED} (in the address)` };
		if (carriesCredentials(url))
			return { kind: "refused", reason: `${ADDRESS_CREDENTIALS}: sign in in the app instead` };
		if (wrongProtocol(url)) return { kind: "refused", reason: "this service's address must start with https://" };
		// `refusedOAuth` let it through: it has a client ID.
		if (oauth?.clientId === undefined) return { kind: "transport", transport: { kind: "http", url } };
		const { clientId, callbackPort } = oauth;
		if (hasVariable(clientId)) return { kind: "refused", reason: `${UNEXPANDED} (in the client ID)` };
		const client = { clientId, ...(callbackPort === undefined ? {} : { callbackPort }) };
		return { kind: "transport", transport: { kind: "http", url, oauth: client } };
	}
	const { command, args = [], cwd } = result.config;
	if (result.config.oauth !== undefined)
		return { kind: "refused", reason: '"oauth" is for a server with an address ("url"), not a program' };
	for (const word of [command, ...args, ...(cwd === undefined ? [] : [cwd])])
		if (hasVariable(word))
			return { kind: "refused", reason: `${UNEXPANDED} (in the command, its arguments or its folder)` };
	if (cwd !== undefined && !isFullPath(cwd))
		return { kind: "refused", reason: "cwd must be a full path: the server has no folder to resolve it against" };
	return {
		kind: "transport",
		transport: { kind: "stdio", command, args, ...(cwd === undefined ? {} : { folder: cwd }) },
	};
}

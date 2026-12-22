// Streamable HTTP, one JSON response per request. No sessions, event stream or cached grants.
import {
	type Ctx,
	isChordError,
	type JsonValue,
	PluginError,
	reportError,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import {
	HttpFailure,
	type HttpRequest,
	type HttpResponse,
	isJsonValue,
	STATELESS_PROTOCOL_VERSION,
} from "@earendil-works/pi-roam/v1/server";
import { type Entry, InvalidArguments } from "./catalog.ts";

const serverInfo = { name: "pi-roam", version: "0.1.0" };
const capabilities = { tools: {} };
const instructions =
	"Use pi__things__workspace__things to find targets. Tools reflect current access in this workspace. Refresh tools/list after making things or changing roles.";
const versions = ["2025-11-25", "2025-06-18"];
const headers = { "Cache-Control": "no-store" };
const MAX_BYTES = 16 * 1024 * 1024;

type Id = number | string | null;
function failure(id: Id, code: number, message: string, status = 200): HttpResponse {
	return { kind: "json", status, headers, value: { jsonrpc: "2.0", id, error: { code, message } } };
}
function object(value: JsonValue | undefined): value is Record<string, JsonValue> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Client metadata is protocol information, never the name shown for an app or a source of authority.
function clientInfo(value: JsonValue | undefined) {
	return (
		object(value) &&
		typeof value.name === "string" &&
		typeof value.version === "string" &&
		(value.title === undefined || typeof value.title === "string")
	);
}

// A refusal, missing reference or plugin-declared failure is an ordinary tool outcome. For unexpected
// failures log only the operation we registered, never the thrown value, request or client-supplied name.
function unexpected(error: unknown, operation: string, ctx: Ctx) {
	if (isChordError(error) || error instanceof PluginError || ctx.abortSignal?.aborted) return;
	reportError("roam-mcp", `Unexpected failure in ${operation}`, ctx);
}

/** Validate the wire envelope before ever resolving or dispatching a tool. */
export async function respond(
	request: HttpRequest,
	ctx: Ctx,
	entries: (requested?: string, thing?: ThingId) => Promise<Map<string, Entry>>,
	dispatch: (entry: Entry, args: JsonValue) => Promise<unknown>,
): Promise<HttpResponse> {
	if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
		return { kind: "error", status: 415 };
	let message: JsonValue;
	try {
		message = await request.json(MAX_BYTES);
	} catch (error) {
		if (error instanceof HttpFailure && error.status === 413) return { kind: "error", status: 413 };
		return failure(null, -32700, "Parse error", 400);
	}
	if (
		!object(message) ||
		message.jsonrpc !== "2.0" ||
		typeof message.method !== "string" ||
		"error" in message ||
		"result" in message
	)
		return failure(null, -32600, "Invalid request", 400);
	const { id, method, params = {} } = message;
	if (id === undefined) {
		// A notification must never execute a mutation, even if its method is tools/call.
		return { kind: "html", status: 202, headers, body: "" };
	}
	if (typeof id !== "string" && (typeof id !== "number" || !Number.isSafeInteger(id)))
		return failure(null, -32600, "Invalid id", 400);
	const invalid = () => failure(id, -32602, "Invalid params");
	if (!object(params) || (params._meta !== undefined && !object(params._meta))) return invalid();
	const protocol = request.headers.get("mcp-protocol-version");
	const meta = params._meta ?? {};
	const revision = meta["io.modelcontextprotocol/protocolVersion"];
	if (revision !== undefined && revision !== STATELESS_PROTOCOL_VERSION)
		return failure(id, -32022, "Unsupported MCP protocol version", 400);
	if (protocol === STATELESS_PROTOCOL_VERSION || revision === STATELESS_PROTOCOL_VERSION) {
		if (
			protocol !== revision ||
			request.headers.get("mcp-method") !== method ||
			(method === "tools/call" && request.headers.get("mcp-name") !== params.name)
		)
			return failure(id, -32020, "MCP header mismatch", 400);
		if (
			!clientInfo(meta["io.modelcontextprotocol/clientInfo"]) ||
			!object(meta["io.modelcontextprotocol/clientCapabilities"])
		)
			return invalid();
	} else if (protocol !== null && !versions.includes(protocol))
		return failure(id, -32022, "Unsupported MCP protocol version", 400);
	const success = (result: unknown): HttpResponse => {
		if (!isJsonValue(result)) {
			reportError("roam-mcp", "Non-JSON response from the server", ctx);
			return failure(id, -32603, "Invalid server result");
		}
		return { kind: "json", headers, value: { jsonrpc: "2.0", id, result } };
	};
	switch (method) {
		case "initialize": {
			const version = params.protocolVersion;
			if (typeof version !== "string" || !object(params.capabilities) || !clientInfo(params.clientInfo))
				return invalid();
			return success({
				protocolVersion: versions.includes(version) ? version : versions[0],
				capabilities,
				serverInfo,
				instructions,
			});
		}
		case "server/discover":
			if (revision !== STATELESS_PROTOCOL_VERSION) return invalid();
			return success({
				supportedVersions: [STATELESS_PROTOCOL_VERSION, ...versions],
				capabilities,
				instructions,
				_meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
			});
		case "ping":
			return success({});
		case "tools/list":
		case "tools/call":
			break;
		default:
			return failure(id, -32601, "Method not found");
	}
	if (method === "tools/list" && params.cursor !== undefined) return invalid();
	const { name, arguments: args = {} } = params;
	let entry: Entry | undefined;
	try {
		if (method === "tools/list")
			return success({ tools: Array.from((await entries()).values(), (entry) => entry.tool) });
		if (typeof name !== "string" || !object(args)) return invalid();
		// The entry still validates the complete input and checks the target again before dispatch.
		const thing = typeof args.thing === "string" ? (args.thing as ThingId) : undefined;
		entry = (await entries(name, thing)).get(name);
	} catch (error) {
		unexpected(error, "tool discovery", ctx);
		return failure(id, -32603, "Workspace unavailable");
	}
	if (!entry) return failure(id, -32602, "Unknown or unavailable tool");
	try {
		const structuredContent = await dispatch(entry, args);
		return success({ content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent });
	} catch (error) {
		if (error instanceof InvalidArguments) return invalid();
		unexpected(error, entry.tool.name, ctx);
		// Plugin errors may contain user data or internal paths. Never forward them to the client.
		return success({
			isError: true,
			content: [
				{ type: "text", text: "Roam could not complete this call. Check the target, permissions and arguments." },
			],
		});
	}
}

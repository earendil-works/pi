// Wire rules of the stateless MCP revision (2026-07-28): request metadata, result types, and the
// `server/discover` result.
import { isObject, JSON_RPC_ERROR_CODES, McpError } from "./jsonrpc.ts";
import type {
	ClientCapabilities,
	DiscoverResult,
	Implementation,
	InputRequest,
	LoggingLevel,
	STATELESS_PROTOCOL_VERSION,
	SubscriptionFilter,
} from "./types.ts";

/** Error code of a request whose `Mcp-*` headers do not match its body (MCP 2026-07-28). */
export const HEADER_MISMATCH_ERROR_CODE = -32020;

/**
 * Error codes MCP 2026-07-28 reserves: header mismatch, missing required client capability, and
 * unsupported protocol version. Only servers of that revision send them.
 */
export const STATELESS_ERROR_CODES: readonly number[] = [HEADER_MISMATCH_ERROR_CODE, -32021, -32022];

/** What every stateless request declares about the client in its `_meta`. */
export interface StatelessRequestMeta {
	protocolVersion: typeof STATELESS_PROTOCOL_VERSION;
	clientInfo: Implementation;
	clientCapabilities: ClientCapabilities;
	logLevel: LoggingLevel | undefined;
}

/** `params` with the stateless request metadata added to its `_meta`, keeping the `_meta` keys it has. */
export function withStatelessMeta(
	params: Record<string, unknown> | undefined,
	meta: StatelessRequestMeta,
): Record<string, unknown> {
	return {
		...params,
		_meta: {
			...(isObject(params?._meta) ? params._meta : {}),
			"io.modelcontextprotocol/protocolVersion": meta.protocolVersion,
			"io.modelcontextprotocol/clientInfo": meta.clientInfo,
			"io.modelcontextprotocol/clientCapabilities": meta.clientCapabilities,
			...(meta.logLevel === undefined ? {} : { "io.modelcontextprotocol/logLevel": meta.logLevel }),
		},
	};
}

/** A result of a stateless request, by `resultType`. */
export type StatelessResult =
	| { kind: "complete"; result: unknown }
	| { kind: "input_required"; inputRequests: Record<string, InputRequest>; requestState: string | undefined }
	/** A result type an MCP extension defines (`upload_required`, say); the whole result, unchecked. */
	| { kind: "extension"; resultType: string; result: Record<string, unknown> };

/**
 * Read the `resultType` of a stateless result (wire input). A result without one is complete; other
 * result types than the base protocol's are left to the caller, which knows the extensions it supports.
 */
export function readStatelessResult(method: string, value: unknown): StatelessResult {
	if (!isObject(value)) throw invalid(`Invalid MCP ${method} result`);
	const { resultType, inputRequests, requestState } = value;
	if (resultType === undefined || resultType === "complete") return { kind: "complete", result: value };
	if (typeof resultType !== "string") throw invalid(`Unsupported MCP ${method} result type: ${String(resultType)}`);
	if (resultType !== "input_required") return { kind: "extension", resultType, result: value };
	if (inputRequests !== undefined && !isInputRequests(inputRequests)) {
		throw invalid(`Invalid input requests in MCP ${method} result`);
	}
	if (requestState !== undefined && typeof requestState !== "string") {
		throw invalid(`Invalid request state in MCP ${method} result`);
	}
	if (inputRequests === undefined && requestState === undefined) {
		throw invalid(`MCP ${method} result requires input but names neither input requests nor request state`);
	}
	return { kind: "input_required", inputRequests: inputRequests ?? {}, requestState };
}

function isInputRequests(value: unknown): value is Record<string, InputRequest> {
	if (!isObject(value)) return false;
	return Object.values(value).every(
		(request) =>
			isObject(request) &&
			typeof request.method === "string" &&
			(request.params === undefined || isObject(request.params)),
	);
}

/** Validate a `server/discover` result (wire input), with the server's name and version from its `_meta`. */
export function validateDiscoverResult(value: unknown): { result: DiscoverResult; serverInfo?: Implementation } {
	if (
		!isObject(value) ||
		!Array.isArray(value.supportedVersions) ||
		!value.supportedVersions.every((version) => typeof version === "string") ||
		!isObject(value.capabilities) ||
		(value.instructions !== undefined && typeof value.instructions !== "string")
	) {
		throw invalid("Invalid MCP server/discover result");
	}
	const result = value as unknown as DiscoverResult;
	// Servers SHOULD name themselves, but need not.
	const info = isObject(value._meta) ? value._meta["io.modelcontextprotocol/serverInfo"] : undefined;
	if (!isObject(info) || typeof info.name !== "string" || typeof info.version !== "string") return { result };
	const serverInfo = {
		name: info.name,
		version: info.version,
		...(typeof info.title === "string" ? { title: info.title } : {}),
	};
	return { result, serverInfo };
}

/** The subscription a notification belongs to (`_meta`), by the id of its `subscriptions/listen` request. */
export function subscriptionIdOf(params: unknown): unknown {
	return isObject(params) && isObject(params._meta)
		? params._meta["io.modelcontextprotocol/subscriptionId"]
		: undefined;
}

const SUBSCRIPTION_FLAGS = ["toolsListChanged", "promptsListChanged", "resourcesListChanged"] as const;

/** The notification types a `notifications/subscriptions/acknowledged` agrees to (wire input); others are left out. */
export function readSubscriptionFilter(params: unknown): SubscriptionFilter {
	const value = isObject(params) ? params.notifications : undefined;
	if (!isObject(value)) return {};
	const filter: SubscriptionFilter = {};
	for (const key of SUBSCRIPTION_FLAGS) {
		if (typeof value[key] === "boolean") filter[key] = value[key];
	}
	const uris = value.resourceSubscriptions;
	if (Array.isArray(uris) && uris.every((uri) => typeof uri === "string")) filter.resourceSubscriptions = uris;
	return filter;
}

function invalid(message: string): McpError {
	return new McpError(JSON_RPC_ERROR_CODES.invalidRequest, message);
}

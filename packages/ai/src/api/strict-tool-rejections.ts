import { registerSessionResourceCleanup } from "../session-resources.ts";

/** Why Claude refused a request's strict tools, as recorded in a fallback diagnostic. */
export type StrictToolRejectionReason =
	/** The strict tools exceed Claude's limits. */
	| "strict_tool_limits_exceeded"
	/** A strict tool schema has a keyword that is not part of JSON Schema, which Claude 5.6 and later reject. */
	| "strict_tool_schema_unsupported"
	/** The reply stopped because Claude could not produce output matching a strict schema. */
	| "schema_enforcement_failed";

/**
 * Claude rejects (on the Anthropic API and on Bedrock) a request whose strict tools exceed its limits with one of these
 * messages. Observed limits: 20 strict tools, and 16 optional or union-typed parameters across all strict tools.
 */
const STRICT_TOOL_LIMIT_ERROR_MESSAGES = [
	"The compiled grammar is too large",
	"Too many strict tools (",
	"Schemas contains too many parameters with union types (",
];

// Claude 5.6 and later reject keywords outside JSON Schema in strict schemas, such as OpenAPI's `nullable`. Observed:
// "tools.create_ticket.input_schema: property 'x-order' at '#/properties/title' is not supported, because it is not
// a JSON Schema keyword. Remove it."
const STRICT_TOOL_SCHEMA_ERROR_MESSAGE = "is not supported, because it is not a JSON Schema keyword";

/** Returns why a provider error message rejects the request's strict tools, or undefined for any other error. */
export function strictToolRejectionReason(message: string): StrictToolRejectionReason | undefined {
	if (STRICT_TOOL_LIMIT_ERROR_MESSAGES.some((limitMessage) => message.includes(limitMessage))) {
		return "strict_tool_limits_exceeded";
	}
	if (message.includes(STRICT_TOOL_SCHEMA_ERROR_MESSAGE)) return "strict_tool_schema_unsupported";
	return undefined;
}

/**
 * Sessions whose strict tools Claude rejected or could not follow. Their later requests send `strict: "prefer"` tools
 * non-strict right away: the tool set rarely changes between turns, so trying strict again would only repeat the
 * failure, and switching back to strict later would rewrite the tool definitions and miss the prompt cache.
 * Shared by the Anthropic and Bedrock providers, which run the same Claude checks.
 */
const sessionsWithRejectedStrictTools = new Set<string>();
const MAX_SESSIONS_WITH_REJECTED_STRICT_TOOLS = 10_000;

/**
 * Records that Claude rejected a session's strict tools; does nothing without a session. Keeps at most
 * `MAX_SESSIONS_WITH_REJECTED_STRICT_TOOLS` sessions.
 *
 * Entries are normally freed by `cleanupSessionResources(sessionId)` when a session ends. The cap bounds memory for
 * library users that never call it; a dropped session just pays one more rejection.
 */
export function markStrictToolsRejected(sessionId: string | undefined): void {
	if (sessionId === undefined) return;
	sessionsWithRejectedStrictTools.add(sessionId);
	if (sessionsWithRejectedStrictTools.size > MAX_SESSIONS_WITH_REJECTED_STRICT_TOOLS) {
		const oldest = sessionsWithRejectedStrictTools.values().next().value;
		if (oldest !== undefined) sessionsWithRejectedStrictTools.delete(oldest);
	}
}

/** Returns true when Claude rejected the strict tools of an earlier request of this session. */
export function haveStrictToolsBeenRejected(sessionId: string | undefined): boolean {
	return sessionId !== undefined && sessionsWithRejectedStrictTools.has(sessionId);
}

registerSessionResourceCleanup((sessionId) => {
	if (sessionId) sessionsWithRejectedStrictTools.delete(sessionId);
	else sessionsWithRejectedStrictTools.clear();
});

// What a failed MCP connection says to a person: in plain words (an address that can't be reached, an HTTP status, an
// answer that isn't MCP, an error the server answered, a program that wasn't found or ended, a server that ended the
// connection, no answer in time), and the error's own words with the end of what the program wrote to its error output
// as the details the person may expand or copy. An unknown failure says Pi couldn't connect, its words in the details.
// Pi's server (`connection.ts`) and a session's worker (`file-server.ts`) both read failures here, each handing over
// pi-mcp's error classes from its own API (`McpErrors`): this module imports only types of either.

import type { MessageData, Problem } from "@earendil-works/p4/v1";
import type {
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpSessionExpiredError,
	McpTimeoutError,
} from "@earendil-works/p4/v1/worker";
import type { McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";

/** pi-mcp's error classes a failure is told apart by, as the caller's API gives them (`/v1/server`, `/v1/worker`). */
export type McpErrors = {
	readonly McpConnectionClosedError: typeof McpConnectionClosedError;
	readonly McpError: typeof McpError;
	readonly McpHttpError: typeof McpHttpError;
	readonly McpInitializeRejectedError: typeof McpInitializeRejectedError;
	readonly McpSessionExpiredError: typeof McpSessionExpiredError;
	readonly McpTimeoutError: typeof McpTimeoutError;
};

/**
 * The problem `error` is, a failed connection over a transport of `kind` whose program wrote `stderr` (`""`: none, or
 * no program), told apart by `errors`.
 */
export function problemOf(error: unknown, kind: McpTransport["kind"], stderr: string, errors: McpErrors): Problem {
	return { message: messageOf(error, kind, errors), details: detailsOf(wordsOf(error), stderr) };
}

/** The problem of a connection the server ended, whose program wrote `stderr`. */
export function closedProblem(stderr: string): Problem {
	return { message: messages.message("closed"), details: stderr.trim() };
}

/** The plain words for `error` over a transport of `kind`. */
function messageOf(error: unknown, kind: McpTransport["kind"], errors: McpErrors): MessageData {
	const {
		McpConnectionClosedError,
		McpError,
		McpHttpError,
		McpInitializeRejectedError,
		McpSessionExpiredError,
		McpTimeoutError,
	} = errors;
	// The server no longer knows the session (it restarted): it ended the connection.
	if (error instanceof McpSessionExpiredError) return messages.message("closed");
	if (error instanceof McpHttpError) {
		// A 2xx with another content type is a web page or another API, not an MCP server.
		return error.status >= 400 ? messages.message("httpStatus", error.status) : messages.message("notMcp");
	}
	if (error instanceof McpInitializeRejectedError) return messages.message("notMcp");
	if (error instanceof McpError) return messages.message("serverError");
	if (error instanceof McpTimeoutError) return messages.message("timedOut");
	if (error instanceof McpConnectionClosedError) return messages.message(kind === "stdio" ? "exited" : "closed");
	const code = codeOf(error) ?? codeOf(causeOf(error));
	if (code === "ENOENT" || code === "EACCES") return messages.message("noProgram");
	if (code !== undefined && UNREACHABLE.has(code)) return messages.message("unreachable");
	// `fetch` refuses an address it can't reach with a bare "fetch failed", its reason in the cause.
	if (error instanceof TypeError && error.message === "fetch failed") return messages.message("unreachable");
	return messages.message("connectFailed");
}

/** Node's codes of an address that can't be reached. */
const UNREACHABLE = new Set([
	"ECONNREFUSED",
	"ECONNRESET",
	"ENOTFOUND",
	"EAI_AGAIN",
	"EHOSTUNREACH",
	"ENETUNREACH",
	"ETIMEDOUT",
	"UND_ERR_CONNECT_TIMEOUT",
	"UND_ERR_SOCKET",
	"CERT_HAS_EXPIRED",
	"DEPTH_ZERO_SELF_SIGNED_CERT",
	"SELF_SIGNED_CERT_IN_CHAIN",
	"UNABLE_TO_VERIFY_LEAF_SIGNATURE",
	"ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** `error`'s own words, with its cause's (where `fetch` keeps why it failed). */
function wordsOf(error: unknown): string {
	const own = error instanceof Error ? error.message : String(error);
	const cause = causeOf(error);
	return cause instanceof Error && cause.message !== own ? `${own}: ${cause.message}` : own;
}

/** The details: the error's words, then the program's error output when it wrote some. */
function detailsOf(words: string, stderr: string): string {
	const written = stderr.trim();
	return written === "" ? words.trim() : `${words.trim()}\n\n${written}`;
}

/** `error`'s cause, if it is an error with one. */
function causeOf(error: unknown): unknown {
	return error instanceof Error ? error.cause : undefined;
}

/** A Node error's `code` (trust boundary: errors from Node and `fetch` carry it untyped). */
function codeOf(error: unknown): string | undefined {
	if (!(error instanceof Error) || !("code" in error)) return undefined;
	return typeof error.code === "string" ? error.code : undefined;
}

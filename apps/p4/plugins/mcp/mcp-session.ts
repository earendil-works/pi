// An MCP connection's life after its connect, shared by Pi's server (`connection.ts`, the MCP server things) and a
// session's worker (`file-server.ts`, the servers of `mcp.json` files): while the client is connected, the tools it
// lists (none for a server without the tools capability), listed again at each change the server announces (on the
// 2026-07-28 revision over a `subscriptions/listen` stream kept open), with the check a failed call asks for (`ping`:
// a server that doesn't answer ends the connection); and the pauses between two attempts (1 s, doubling to 60 s; from
// 1 s again after a connection that lasted a minute). Chord's own routine backoff doesn't serve: a server that is down
// would report `routine_failed` at every try, and a reconnect must skip the pause. Imported by facets of both sides, so
// it imports only types of their APIs (a value of one would load it into the other's bundle).

import { awaitWithContext, type Context, type JsonValue, sleep } from "@earendil-works/p4/v1";
import type { McpClient } from "@earendil-works/p4/v1/worker";
import type { McpTool } from "./contract.ts";

/** A tool as listed: what Read shows (`McpTool`), and its input and output schemas (if any), the JSON the server sent. */
export type ListedTool = McpTool & { readonly inputSchema: JsonValue; readonly outputSchema?: JsonValue };

/**
 * One listing of a connected server: its tools, what it says of itself (`initialize`'s `instructions`, trimmed; `""`:
 * none), and the check a call failing outside JSON-RPC asks for.
 */
export type Listing = {
	readonly tools: readonly ListedTool[];
	readonly instructions: string;
	readonly check: () => void;
};

/** How an attempt ended: the server ended the connection, or it failed. */
type Outcome = { readonly kind: "ended" } | { readonly kind: "failed"; readonly error: unknown };

/** The first pause before trying again; it doubles up to the last. */
export const FIRST_PAUSE_MS = 1_000;
const LAST_PAUSE_MS = 60_000;

/** How long a connection lasts to start the pauses over at the first. */
const STEADY_MS = 60_000;

/** How long a check waits for the server's answer. */
const CHECK_MS = 10_000;

/** How long a tools subscription that ended waits before it opens again. */
const LISTEN_PAUSE_MS = 5_000;

/**
 * While `client` is connected: lists the tools, and again at each change the server announces, telling each listing
 * (`listed`); resolves once the server ended the connection or `context` ended, rejects when a listing or a check
 * fails. `stateless` is pi-mcp's `STATELESS_PROTOCOL_VERSION` (a value of the caller's API).
 */
export async function followTools(
	client: McpClient,
	stateless: string,
	listed: (listing: Listing) => void,
	context: Context,
): Promise<void> {
	let wake = Promise.withResolvers<void>();
	let changed = false;
	let end: Outcome | undefined;
	const stop = (outcome: Outcome) => {
		end ??= outcome;
		wake.resolve();
	};
	let checking = false;
	const check = () => {
		if (checking || end !== undefined) return;
		checking = true;
		client.ping({ timeoutMs: CHECK_MS }).then(
			() => {
				checking = false;
			},
			(error: unknown) => stop({ kind: "failed", error }),
		);
	};
	const ended = () => stop({ kind: "ended" });
	const announce = () => {
		changed = true;
		wake.resolve();
	};
	const offs = [
		client.onClose(ended),
		client.onError(check),
		client.onNotification("notifications/tools/list_changed", announce),
	];
	context.abortSignal?.addEventListener("abort", ended, { once: true });
	const capability = client.serverCapabilities?.tools;
	try {
		if (client.protocolVersion === stateless && capability?.listChanged === true) {
			void subscribe(client, context, announce);
		}
		do {
			changed = false;
			// A server without the tools capability (prompts or resources only) doesn't answer `tools/list`.
			const signal = context.abortSignal;
			const tools =
				capability === undefined
					? []
					: await awaitWithContext(owned(client.listTools(signal === undefined ? {} : { signal })), context);
			listed({ tools: tools.map(toolOf), instructions: client.instructions?.trim() ?? "", check });
			while (!changed && end === undefined) {
				await wake.promise;
				wake = Promise.withResolvers<void>();
			}
		} while (end === undefined);
		if (end.kind === "failed") throw end.error;
	} finally {
		for (const off of offs) off();
		context.abortSignal?.removeEventListener("abort", ended);
	}
}

/**
 * Waits out the pause after an attempt that lasted `lasted` ms, `pause` the one due (none after a steady connection);
 * answers the next pause due, or the first when `context` ended the wait early (a reconnect, a new configuration, the
 * end: the next attempt starts at once).
 */
export async function pauseAfter(lasted: number, pause: number, context: Context): Promise<number> {
	const wait = lasted >= STEADY_MS ? FIRST_PAUSE_MS : pause;
	try {
		await sleep(wait, context);
	} catch {
		return FIRST_PAUSE_MS;
	}
	return Math.min(wait * 2, LAST_PAUSE_MS);
}

/**
 * `promise`, which a wait may leave behind (`awaitWithContext` stops waiting at an abort, the work goes on): its
 * rejection then, the client closed under it, is expected and never reported unhandled.
 */
export function owned<T>(promise: Promise<T>): Promise<T> {
	promise.catch(() => {});
	return promise;
}

/**
 * Keeps a `subscriptions/listen` stream for tool changes open on `client` (a server on the 2026-07-28 revision sends
 * them only there) until `context` ends, opening it again after it ended; `changed` after each reopening, as changes
 * in between went unannounced.
 */
async function subscribe(client: McpClient, context: Context, changed: () => void): Promise<void> {
	const signal = context.abortSignal;
	for (let opened = 0; signal?.aborted !== true; opened++) {
		try {
			const subscription = await client.listen({ toolsListChanged: true }, signal === undefined ? {} : { signal });
			if (subscription.notifications.toolsListChanged !== true) return subscription.close();
			if (opened > 0) changed();
			await subscription.closed;
		} catch {
			// A failed subscription opens again like one that ended; a server gone ends the attempt (its check).
		}
		try {
			await sleep(LISTEN_PAUSE_MS, context);
		} catch {
			return;
		}
	}
}

/** A listed tool as Pi keeps it. */
function toolOf(tool: {
	readonly name: string;
	readonly title?: string;
	readonly description?: string;
	readonly inputSchema: Record<string, unknown>;
	readonly outputSchema?: Record<string, unknown>;
}): ListedTool {
	return {
		name: tool.name,
		title: tool.title ?? "",
		description: tool.description ?? "",
		// Parsed from the server's JSON-RPC message: JSON, typed loosely by pi-mcp.
		inputSchema: tool.inputSchema as JsonValue,
		...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema as JsonValue }),
	};
}

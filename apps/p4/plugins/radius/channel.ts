// A pi-env connection's byte stream to a Radius machine (ported from p2's `radius-env.ts`): a client channel of the
// owner's to the machine's Radius server id (`wss://<gateway>/v1/servers/<id>/connect`, subprotocol
// `pi-server.client.v2`, the owner's bearer). Its first message is the head `{ type: "pi-env", token }`; then the
// agent's output arrives as binary messages, starting with `PI-ENV <token>\n`, and requests go out as binary messages:
// exactly the stream `pi-env serve` has on stdio. Closing the channel ends what the agent started for it. A refused
// upgrade says why from its own status (401: the connection's bearer refused, 404: the machine removed, 503: it is
// offline); only the status crosses into a problem: Radius's body goes to the server's log alone, any bearer in it
// redacted. Server only: the bearer never leaves it.

import type { Context } from "@earendil-works/p4/v1";
import { type Transport, type TransportEvents, WebSocket } from "@earendil-works/p4/v1/server";
import type { RadiusAccessValue } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { radiusError, redacted } from "./problems.ts";

/** The subprotocol of a Radius client channel. */
const CLIENT_SUBPROTOCOL = "pi-server.client.v2";

/** How long Radius may take to pair a channel with the machine. */
const HANDSHAKE_MS = 10_000;

/**
 * Opens machine `server`'s channel for the pi-env session `token`, its bytes and end to `events`: resolves once Radius
 * paired it with the machine and the head went out; rejects with the problem when it can't, or when `context` aborts.
 */
export async function openChannel(
	access: RadiusAccessValue | undefined,
	server: string,
	token: string,
	events: TransportEvents,
	context: Context,
): Promise<Transport> {
	if (access === undefined) throw radiusError(messages.message("notSignedIn"), "");
	const bearer = await access.token(context);
	// Ended while the bearer came: the listener below would never hear it, and the channel would open for no one.
	context.abortSignal?.throwIfAborted();
	const url = new URL(`/v1/servers/${encodeURIComponent(server)}/connect`, access.gateway);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	const socket = new WebSocket(url, CLIENT_SUBPROTOCOL, {
		headers: { authorization: `Bearer ${bearer}` },
		handshakeTimeout: HANDSHAKE_MS,
		followRedirects: false,
	});
	const abort = () => socket.terminate();
	context.abortSignal?.addEventListener("abort", abort, { once: true });
	try {
		await opened(socket, bearer);
	} finally {
		context.abortSignal?.removeEventListener("abort", abort);
	}
	socket.send(JSON.stringify({ type: "pi-env", token }));
	socket.on("message", (data: Buffer, binary) => {
		if (binary) return events.data(data);
		// The agent sends bytes only: text means something else answers on this channel.
		socket.terminate();
		events.end("Something other than pi-env answered on the machine's channel through Radius");
	});
	socket.on("close", (code) => events.end(`The channel through Radius closed (${code})`));
	return {
		write: (data) => {
			if (socket.readyState === WebSocket.OPEN) socket.send(data);
		},
		close: () => socket.close(1000),
	};
}

/** Resolves once `socket` is open; rejects with the problem its refusal or failure is. */
function opened(socket: WebSocket, bearer: string): Promise<void> {
	return new Promise((resolve, reject) => {
		socket.once("open", () => resolve());
		socket.on("error", (error: NodeJS.ErrnoException) => {
			// A refused connection to a host with several addresses is an AggregateError without a message, only a code.
			reject(radiusError(messages.message("unreachable"), error.code ?? "the connection failed"));
		});
		// With this listener `ws` leaves a refused upgrade open: read its status, log its body, then end it.
		socket.on("unexpected-response", (_request, response) => {
			const status = response.statusCode ?? 502;
			let body = "";
			response.on("data", (chunk: Buffer) => {
				if (body.length < 500) body += chunk.toString("utf8");
			});
			response.on("end", () => {
				console.warn(`radius: Radius refused a channel (${status}): ${redacted(body, bearer)}`);
				reject(refusal(status));
				socket.terminate();
			});
		});
		socket.once("close", (code) =>
			reject(radiusError(messages.message("connectFailed"), `the channel closed before it opened (${code})`)),
		);
	});
}

/** A refused upgrade's problem, from its status alone. */
function refusal(status: number): Error {
	const details = `Radius answered ${status}`;
	if (status === 401) return radiusError(messages.message("sessionEnded"), details);
	if (status === 404) return radiusError(messages.message("machineRemoved"), details);
	if (status === 503) return radiusError(messages.message("machineOffline"), details);
	return radiusError(messages.message("connectFailed"), details);
}

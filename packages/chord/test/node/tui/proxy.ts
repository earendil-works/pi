// A proxy for the TUI tests (ERNDL-1319): it stands between a launcher and the test app, forwards every request and
// pipes WebSocket upgrades through, and holds the requests for one path while the test says so. A test then decides
// when the app's answers come back, whatever the machine's load: the launcher's requests in flight are the ones held.

import { createServer, type IncomingMessage, request, type Server, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { type Duplex, pipeline } from "node:stream";

/** A proxy to the app on `port` (127.0.0.1) holding the requests for one path while `hold` is on. */
export class HoldingProxy {
	/** The proxy's address, for the launcher in place of the app's. */
	readonly url: string;
	readonly #server: Server;
	readonly #port: number;
	/** The app's `Host`, sent in place of the proxy's: the app refuses a loopback `Host` naming another port. */
	readonly #host: string;
	readonly #path: string;
	/** The upgraded sockets, both sides: the server's `closeAllConnections` no longer knows them. */
	readonly #piped = new Set<Duplex>();
	/** The held requests' forwards while holding; `undefined` while requests pass at once. */
	#held: (() => void)[] | undefined;

	/** A proxy listening on a free port, forwarding to the app on `port`, holding `path` while `hold` is on. */
	static async start(port: number, path: string): Promise<HoldingProxy> {
		const server = createServer();
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port: own } = server.address() as { port: number };
		return new HoldingProxy(server, port, path, `http://127.0.0.1:${own}`);
	}

	private constructor(server: Server, port: number, path: string, url: string) {
		this.#server = server;
		this.#port = port;
		this.#host = `127.0.0.1:${port}`;
		this.#path = path;
		this.url = url;
		server.on("request", (incoming, outgoing) => this.#request(incoming, outgoing));
		server.on("upgrade", (incoming, socket, head) => this.#upgrade(incoming, socket, head));
	}

	/** How many requests for the path wait. */
	get held(): number {
		return this.#held?.length ?? 0;
	}

	/** Holds the requests for the path from now on. */
	hold(): void {
		this.#held ??= [];
	}

	/** Forwards the held requests, and the later ones at once (after `hold`). */
	release(): void {
		const held = this.#held!;
		this.#held = undefined;
		for (const forward of held) forward();
	}

	/** Stops listening and ends every connection, the piped ones included; held requests are dropped. */
	async close(): Promise<void> {
		this.#held = undefined;
		for (const socket of this.#piped) socket.destroy();
		this.#server.closeAllConnections();
		await new Promise((resolve) => this.#server.close(resolve));
	}

	#request(incoming: IncomingMessage, outgoing: ServerResponse): void {
		const forward = (): void => {
			const upstream = request(
				{
					host: "127.0.0.1",
					port: this.#port,
					method: incoming.method,
					path: incoming.url,
					headers: { ...incoming.headers, host: this.#host },
				},
				(answer) => {
					outgoing.writeHead(answer.statusCode!, answer.headers);
					// An answer the app cuts short ends the launcher's too, rather than leaving it waiting.
					pipeline(answer, outgoing, () => {});
				},
			);
			// The app closing under a request ends the launcher's too.
			upstream.on("error", () => outgoing.destroy());
			incoming.pipe(upstream);
		};
		if (this.#held !== undefined && incoming.url === this.#path) this.#held.push(forward);
		else forward();
	}

	/** Pipes an upgrade (the launcher's link socket) to the app as raw bytes: the request's head, then both ways. */
	#upgrade(incoming: IncomingMessage, socket: Duplex, head: Buffer): void {
		const upstream = connect(this.#port, "127.0.0.1");
		const lines = [`${incoming.method} ${incoming.url} HTTP/${incoming.httpVersion}`];
		for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
			const name = incoming.rawHeaders[index]!;
			lines.push(`${name}: ${name.toLowerCase() === "host" ? this.#host : incoming.rawHeaders[index + 1]}`);
		}
		upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
		upstream.write(head);
		socket.pipe(upstream).pipe(socket);
		for (const [one, other] of [
			[socket, upstream],
			[upstream, socket],
		] as const) {
			this.#piped.add(one);
			// Either side ending, or failing, ends the other.
			one.on("close", () => {
				this.#piped.delete(one);
				other.destroy();
			});
			one.on("error", () => other.destroy());
		}
	}
}

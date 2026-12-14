// A stand-in for pi.dev's model catalogs (`/api/models/providers/<id>`) on a loopback port, whose `origin` a test hands
// its server as the catalogs' origin (`ServerRuntime.modelCatalogOrigin`): no test reaches pi.dev. It answers 404 (no
// catalog) until a case sets `answer`, and records each request it got.

import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";

/** A request the stand-in got: its path with its query, and its headers. */
export type CatalogRequest = { readonly url: URL; readonly headers: IncomingHttpHeaders };

/** An answer: a status, headers and a body (JSON when it is no string). */
export type CatalogAnswer = {
	readonly status: number;
	readonly headers?: Readonly<Record<string, string>>;
	readonly body?: unknown;
};

/** A running stand-in. */
export type CatalogStandIn = {
	/** Its origin (`http://127.0.0.1:<port>`), the server's catalogs' origin. */
	readonly origin: string;
	/** Every request so far, in order. */
	readonly requests: CatalogRequest[];
	/** How the next requests are answered (404 until set). */
	answer: (request: CatalogRequest) => CatalogAnswer | Promise<CatalogAnswer>;
	/** Stops it. */
	close(): Promise<void>;
};

/** Starts a stand-in. */
export async function catalogStandIn(): Promise<CatalogStandIn> {
	const requests: CatalogRequest[] = [];
	let answer: CatalogStandIn["answer"] = () => ({ status: 404 });
	const server = createServer((request, response) => {
		const recorded = { url: new URL(request.url ?? "/", "http://stand-in"), headers: request.headers };
		requests.push(recorded);
		void Promise.resolve(answer(recorded)).then(({ status, headers, body }) => {
			const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
			response.writeHead(status, { "content-type": "application/json", ...headers }).end(text);
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	return {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		requests,
		get answer() {
			return answer;
		},
		set answer(next) {
			answer = next;
		},
		close: async () => {
			const closed = new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve())),
			);
			server.closeAllConnections();
			await closed;
		},
	};
}

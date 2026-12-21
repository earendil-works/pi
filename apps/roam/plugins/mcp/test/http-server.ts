// The fake MCP server over HTTP (`fake-tools.ts` says what it answers), on a port of 127.0.0.1: each POST one JSON-RPC
// message answered as JSON, a notification with 202; no GET stream (405). `refuse(status)` makes it answer every
// request with that status instead (401 with a `WWW-Authenticate`, as a server asking for a sign-in), `refuse(0)`
// answers again. `stallListing` holds every `tools/list` answer until its release. `connects` counts the connects it
// answered (`initialize`). `requireBearer` answers only a request with that bearer token. Without tools
// (`withoutTools`) it offers prompts only; `more` lists more tools.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type FakeState, type FakeTool, FIRST_TOOLS, respond } from "./fake-tools.ts";

/** A running fake server: its address, how it answers, its end. */
export type HttpMcp = {
	readonly url: string;
	connects(): number;
	refuse(status: number): void;
	stallListing(): () => void;
	/** Answers only requests carrying `Authorization: Bearer <token>` from now (`undefined`: any). */
	requireBearer(token: string | undefined): void;
	/** The `Authorization` headers requests carried, in order. */
	authorizations(): readonly string[];
	close(): Promise<void>;
};

/** Starts a fake MCP server over HTTP. */
export async function httpMcp(
	options: { readonly withoutTools?: true; readonly more?: readonly FakeTool[] } = {},
): Promise<HttpMcp> {
	const state: FakeState = {
		tools: [...FIRST_TOOLS, ...(options.more ?? [])],
		...(options.withoutTools === undefined ? {} : { withoutTools: options.withoutTools }),
	};
	let refusing = 0;
	let stalled: Promise<void> | undefined;
	let bearer: string | undefined;
	const authorizations: string[] = [];
	let connects = 0;
	const server = createServer((request, response) => {
		if (request.headers.authorization !== undefined) authorizations.push(request.headers.authorization);
		if (bearer !== undefined && request.headers.authorization !== `Bearer ${bearer}`) {
			response.writeHead(401, { "www-authenticate": 'Bearer realm="fake"' }).end("refused");
			return;
		}
		if (refusing !== 0) {
			if (refusing === 401) response.setHeader("www-authenticate", 'Bearer realm="fake"');
			response.writeHead(refusing).end("refused");
			return;
		}
		if (request.method !== "POST") {
			response.writeHead(405).end();
			return;
		}
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", async () => {
			const message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
			if (message.method === "initialize") connects++;
			if (message.method === "tools/list") await stalled;
			const { reply } = respond(message, state);
			if (reply === undefined) response.writeHead(202).end();
			else response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}/mcp`,
		connects: () => connects,
		refuse: (status) => {
			refusing = status;
		},
		authorizations: () => authorizations,
		requireBearer: (token) => {
			bearer = token;
		},
		stallListing: () => {
			const held = Promise.withResolvers<void>();
			stalled = held.promise;
			return () => {
				stalled = undefined;
				held.resolve();
			};
		},
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			}),
	};
}

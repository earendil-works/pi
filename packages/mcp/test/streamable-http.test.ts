import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	LATEST_PROTOCOL_VERSION,
	type McpAuthRequiredError,
	McpClient,
	type McpFetch,
	McpHttpError,
	McpSessionExpiredError,
	StreamableHttpTransport,
} from "../src/index.ts";
import { consumeSseStream, type SseEvent } from "../src/transports/streamable-http.ts";
import { closeServers, listen, readBody } from "./helpers.ts";

interface RecordedRequest {
	method: string;
	headers: IncomingMessage["headers"];
	message?: Record<string, unknown>;
}

async function startServer(
	handler: (request: IncomingMessage, response: ServerResponse, requests: RecordedRequest[]) => Promise<void>,
): Promise<{ url: string; requests: RecordedRequest[] }> {
	const requests: RecordedRequest[] = [];
	const origin = await listen((request, response) => handler(request, response, requests));
	return { url: `${origin}/mcp`, requests };
}

async function protocolHandler(
	request: IncomingMessage,
	response: ServerResponse,
	requests: RecordedRequest[],
	body?: Record<string, unknown>,
): Promise<void> {
	if (request.method === "GET") {
		requests.push({ method: "GET", headers: request.headers });
		response.statusCode = 405;
		response.end();
		return;
	}
	if (request.method === "DELETE") {
		requests.push({ method: "DELETE", headers: request.headers });
		response.statusCode = 200;
		response.end();
		return;
	}
	const message = body ?? (JSON.parse(await readBody(request)) as Record<string, unknown>);
	requests.push({ method: request.method ?? "", headers: request.headers, message });
	if (!("id" in message)) {
		response.statusCode = 202;
		response.end();
		return;
	}
	if (message.method === "initialize") {
		response.writeHead(200, {
			"content-type": "application/json",
			"mcp-session-id": "session-1",
		});
		response.end(
			JSON.stringify({
				jsonrpc: "2.0",
				id: message.id,
				result: {
					protocolVersion: LATEST_PROTOCOL_VERSION,
					capabilities: { tools: {} },
					serverInfo: { name: "http-fixture", version: "1.0.0" },
				},
			}),
		);
		return;
	}
	if (message.method === "tools/list") {
		response.setHeader("content-type", "application/json");
		response.end(
			JSON.stringify({
				jsonrpc: "2.0",
				id: message.id,
				result: { tools: [{ name: "echo", inputSchema: { type: "object" } }] },
			}),
		);
		return;
	}
	response.writeHead(200, { "content-type": "text/event-stream" });
	response.write("id: tool-result\n");
	response.end(
		`data: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "hello" }] } })}\n\n`,
	);
}

afterEach(closeServers);

describe("consumeSseStream", () => {
	it("parses chunked CRLF events, comments, IDs, and multiline data", async () => {
		const encoder = new TextEncoder();
		const chunks = [': keepalive\r\nid: 7\r\ndata: {"one":\r\n', "data: 1}\r\n\r\n"];
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
				controller.close();
			},
		});
		const events: SseEvent[] = [];
		await consumeSseStream(stream, { onEvent: (event) => events.push(event) });
		expect(events).toEqual([{ id: "7", data: '{"one":\n1}' }]);
	});

	it("recognizes CR, LF, and CRLF line endings, including CRLF split across chunks", async () => {
		const encoder = new TextEncoder();
		const parse = async (chunks: string[]) => {
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
					controller.close();
				},
			});
			const events: SseEvent[] = [];
			await consumeSseStream(stream, { onEvent: (event) => events.push(event) });
			return events;
		};
		const expected = [{ id: "1", data: "a\nb" }, { data: "c" }];
		for (const separator of ["\n", "\r\n", "\r"]) {
			const text = ["id: 1", "data: a", "data: b", "", "data: c", "", ""].join(separator);
			expect(await parse([text])).toEqual(expected);
			// One character per chunk splits every CRLF between chunks.
			expect(await parse([...text])).toEqual(expected);
		}
		expect(await parse(["id: 1\rdata: a\r\ndata: b\n\r", "\ndata: c\r\r"])).toEqual(expected);
	});

	// Regression test for #12224: a large event split across many chunks is measured and scanned once.
	it("reads a large event split across many chunks in linear time", async () => {
		const encoder = new TextEncoder();
		const text = `data: ${"x".repeat(1024 * 1024)}\n\n`;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				for (let i = 0; i < text.length; i += 4096) controller.enqueue(encoder.encode(text.slice(i, i + 4096)));
				controller.close();
			},
		});
		let measured = 0;
		const byteLength = Buffer.byteLength;
		const spy = vi.spyOn(Buffer, "byteLength").mockImplementation((value, encoding) => {
			if (typeof value === "string") measured += value.length;
			return byteLength(value, encoding);
		});
		const events: SseEvent[] = [];
		try {
			await consumeSseStream(stream, { onEvent: (event) => events.push(event) });
		} finally {
			spy.mockRestore();
		}
		expect(events).toEqual([{ data: "x".repeat(1024 * 1024) }]);
		// Each chunk once, then the complete data line once.
		expect(measured).toBeLessThanOrEqual(2 * text.length);
	});

	it("dispatches CR-terminated events while the stream stays open", async () => {
		const encoder = new TextEncoder();
		let controller!: ReadableStreamDefaultController<Uint8Array>;
		const stream = new ReadableStream<Uint8Array>({
			start(c) {
				controller = c;
			},
		});
		const received = new Promise<SseEvent>((resolve) => {
			void consumeSseStream(stream, { onEvent: resolve }).catch(() => {});
		});
		controller.enqueue(encoder.encode("data: first\r\r"));
		expect(await received).toEqual({ data: "first" });
		controller.close();
	});

	it("rejects events whose data lines exceed the limit without a blank line", async () => {
		const encoder = new TextEncoder();
		let sent = 0;
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				// Never sends a blank line, so the event is never dispatched.
				if (sent++ > 1000) controller.close();
				else controller.enqueue(encoder.encode("data: xxxxxxxxxxxxxxxx\n"));
			},
		});
		await expect(consumeSseStream(stream, { maxEventBytes: 256, onEvent: () => {} })).rejects.toThrow(
			"MCP SSE event exceeds 256 bytes",
		);
		expect(sent).toBeLessThan(100);
	});

	it("rejects a line that exceeds the limit before its line ending arrives", async () => {
		const encoder = new TextEncoder();
		let sent = 0;
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				// One data line that never ends.
				if (sent++ > 1000) controller.close();
				else controller.enqueue(encoder.encode(sent === 1 ? "data: " : "xxxxxxxxxxxxxxxx"));
			},
		});
		await expect(consumeSseStream(stream, { maxEventBytes: 256, onEvent: () => {} })).rejects.toThrow(
			"MCP SSE event exceeds 256 bytes",
		);
		expect(sent).toBeLessThan(100);
	});

	// Regression test for #11729: a failed stream must be cancelled, not left open.
	it("cancels the stream when an event exceeds the limit", async () => {
		const encoder = new TextEncoder();
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				// The server keeps the response open after the oversized event.
				controller.enqueue(encoder.encode(`data: ${"x".repeat(512)}\n\n`));
			},
			cancel() {
				cancelled = true;
			},
		});
		await expect(consumeSseStream(stream, { maxEventBytes: 128, onEvent: () => {} })).rejects.toThrow(
			"MCP SSE event exceeds 128 bytes",
		);
		expect(cancelled).toBe(true);
	});
});

describe("StreamableHttpTransport", () => {
	it("handles JSON and SSE responses with session and protocol headers", async () => {
		const { url, requests } = await startServer(protocolHandler);
		const transport = new StreamableHttpTransport({ url });
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(transport);
		expect(transport.sessionId).toBe("session-1");
		expect(await client.listTools()).toEqual([{ name: "echo", inputSchema: { type: "object" } }]);
		expect(await client.callTool("echo", { text: "hello" })).toEqual({
			content: [{ type: "text", text: "hello" }],
		});
		await client.close();

		const listRequest = requests.find((entry) => entry.message?.method === "tools/list");
		expect(listRequest?.headers["mcp-session-id"]).toBe("session-1");
		expect(listRequest?.headers["mcp-protocol-version"]).toBe(LATEST_PROTOCOL_VERSION);
		expect(requests.some((entry) => entry.method === "GET")).toBe(true);
		expect(requests.some((entry) => entry.method === "DELETE")).toBe(true);
	});

	it("classifies authentication failures", async () => {
		const { url } = await startServer(async (request, response) => {
			await readBody(request);
			response.writeHead(401, { "www-authenticate": 'Bearer resource_metadata="https://example.com/meta"' });
			response.end("login required");
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await expect(client.connect(new StreamableHttpTransport({ url }))).rejects.toMatchObject({
			name: "McpAuthRequiredError",
			status: 401,
			body: "login required",
			wwwAuthenticate: 'Bearer resource_metadata="https://example.com/meta"',
		} satisfies Partial<McpAuthRequiredError>);
	});

	it("fails only the request whose SSE stream breaks", async () => {
		let releaseSlow = () => {};
		const slowGate = new Promise<void>((resolve) => {
			releaseSlow = resolve;
		});
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			const name = (message.params as { name?: string } | undefined)?.name;
			if (name === "broken") {
				response.writeHead(200, { "content-type": "text/event-stream" });
				response.end("data: not json\n\n");
				return;
			}
			if (name === "slow") await slowGate;
			await protocolHandler(request, response, requests, message);
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		const errors: Error[] = [];
		client.onError((error) => errors.push(error));
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));

		const slow = client.callTool("slow");
		await expect(client.callTool("broken")).rejects.toThrow("MCP response stream failed");
		releaseSlow();
		expect(await slow).toEqual({ content: [{ type: "text", text: "hello" }] });
		expect(errors).toHaveLength(1);
		await client.close();
	});

	it("opens the GET stream after initialization and sends Last-Event-ID only when resuming", async () => {
		const order: string[] = [];
		const { url, requests } = await startServer(async (request, response, requests) => {
			if (request.method === "POST") {
				const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
				order.push(String(message.method));
				return protocolHandler(request, response, requests, message);
			}
			order.push(request.method ?? "");
			return protocolHandler(request, response, requests);
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(new StreamableHttpTransport({ url }));
		await client.callTool("echo");
		await client.listTools();
		await client.close();
		expect(order.indexOf("GET")).toBeGreaterThan(order.indexOf("notifications/initialized"));
		expect(requests.every((entry) => entry.headers["last-event-id"] === undefined)).toBe(true);
	});

	it("resumes a response stream the server closed before answering", async () => {
		const resumeHeaders: (string | undefined)[] = [];
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method === "GET" && request.headers["last-event-id"]) {
				resumeHeaders.push(request.headers["last-event-id"] as string);
				response.writeHead(200, { "content-type": "text/event-stream" });
				response.end(
					`id: 2\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: "resumed" }] } })}\n\n`,
				);
				return;
			}
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method !== "tools/call") return protocolHandler(request, response, requests, message);
			// Priming event (ID, no data) and a retry hint, then the server drops the stream.
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end("id: 1\nretry: 5\ndata:\n\n");
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		const errors: Error[] = [];
		client.onError((error) => errors.push(error));
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));
		expect(await client.callTool("echo")).toEqual({ content: [{ type: "text", text: "resumed" }] });
		expect(resumeHeaders).toEqual(["1"]);
		expect(errors).toEqual([]);
		await client.close();
	});

	it("matches a streamed response that echoes the request id as a string", async () => {
		const { url, requests } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method !== "tools/call") return protocolHandler(request, response, requests, message);
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(
				`id: e1\nretry: 5\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: String(message.id), result: { content: [{ type: "text", text: "hello" }] } })}\n\n`,
			);
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		const errors: Error[] = [];
		client.onError((error) => errors.push(error));
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));
		expect(await client.callTool("echo", {}, { timeoutMs: 2_000 })).toEqual({
			content: [{ type: "text", text: "hello" }],
		});
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(errors).toEqual([]);
		expect(requests.some((entry) => entry.method === "GET")).toBe(false);
		await client.close();
	});

	it("fails a request whose response stream ends without an answer", async () => {
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method !== "tools/call") return protocolHandler(request, response, requests, message);
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(": nothing here\n\n");
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));
		await expect(client.callTool("echo", {}, { timeoutMs: 5_000 })).rejects.toThrow(
			"MCP response stream failed: stream ended without a response",
		);
		await client.close();
	});

	it("reconnects the GET stream after it drops", async () => {
		let gets = 0;
		const lastEventIds: (string | undefined)[] = [];
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method !== "GET") return protocolHandler(request, response, requests);
			gets++;
			lastEventIds.push(request.headers["last-event-id"] as string | undefined);
			response.writeHead(200, { "content-type": "text/event-stream" });
			const notification = { jsonrpc: "2.0", method: "notifications/tools/list_changed" };
			if (gets === 1) {
				response.end(`id: g1\ndata: ${JSON.stringify(notification)}\n\n`);
				return;
			}
			response.write(`id: g2\ndata: ${JSON.stringify(notification)}\n\n`);
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		let changes = 0;
		const secondChange = new Promise<void>((resolve) => {
			client.onNotification("notifications/tools/list_changed", () => {
				if (++changes === 2) resolve();
			});
		});
		await client.connect(new StreamableHttpTransport({ url, reconnect: { initialDelayMs: 1 } }));
		await secondChange;
		expect(lastEventIds).toEqual([undefined, "g1"]);
		await client.close();
	});

	it("rejects a request the server accepts without a response", async () => {
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method !== "tools/call") return protocolHandler(request, response, requests, message);
			response.statusCode = 202;
			response.end();
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));
		await expect(client.callTool("echo")).rejects.toThrow("without a response");
		await client.close();
	});

	// #11335
	it("applies maxMessageBytes to JSON responses", async () => {
		const send = async (descriptionBytes: number) => {
			const body = JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				result: { tools: [{ name: "echo", description: "x".repeat(descriptionBytes), inputSchema: {} }] },
			});
			const transport = new StreamableHttpTransport({
				url: "http://127.0.0.1/mcp",
				maxMessageBytes: 512,
				openGetStream: false,
				fetch: async () => new Response(body, { headers: { "content-type": "application/json" } }),
			});
			const messages: unknown[] = [];
			transport.onMessage((message) => messages.push(message));
			await transport.start();
			try {
				await transport.send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
				return messages;
			} finally {
				await transport.close();
			}
		};

		expect(await send(32)).toHaveLength(1);
		await expect(send(2048)).rejects.toThrow("MCP JSON response exceeds 512 bytes");
	});

	it("decodes JSON responses split inside a BOM and a multi-byte character", async () => {
		const bytes = new TextEncoder().encode(
			`\uFEFF${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { text: "é€" } })}`,
		);
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
				controller.close();
			},
		});
		const transport = new StreamableHttpTransport({
			url: "http://127.0.0.1/mcp",
			openGetStream: false,
			fetch: async () => new Response(body, { headers: { "content-type": "application/json" } }),
		});
		const messages: unknown[] = [];
		transport.onMessage((message) => messages.push(message));
		await transport.start();
		await transport.send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
		await transport.close();
		expect(messages).toEqual([{ jsonrpc: "2.0", id: 1, result: { text: "é€" } }]);
	});

	it("reads only an excerpt of HTTP error bodies and cancels the rest", async () => {
		let cancelled = false;
		// An endless error body: reading it whole would never finish.
		const body = new ReadableStream<Uint8Array>({
			pull: (controller) => controller.enqueue(new TextEncoder().encode("x".repeat(1024))),
			cancel: () => {
				cancelled = true;
			},
		});
		const transport = new StreamableHttpTransport({
			url: "http://127.0.0.1/mcp",
			openGetStream: false,
			fetch: async () => new Response(body, { status: 500 }),
		});
		await transport.start();
		const error = await transport.send({ jsonrpc: "2.0", id: 1, method: "tools/list" }).catch((e: unknown) => e);
		await transport.close();
		expect(error).toBeInstanceOf(McpHttpError);
		expect((error as McpHttpError).body).toHaveLength(8 * 1024);
		expect(cancelled).toBe(true);
	});

	it("includes the response body in HTTP errors", async () => {
		const { url } = await startServer(async (request, response) => {
			await readBody(request);
			response.statusCode = 400;
			response.end("Invalid Accept header");
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await expect(client.connect(new StreamableHttpTransport({ url }))).rejects.toThrow(
			"MCP HTTP request failed with status 400: Invalid Accept header",
		);
	});

	it("hands 401 and insufficient-scope 403 responses to the auth provider with the rejected token", async () => {
		const seen: { status: number; token?: string }[] = [];
		let token = "old";
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (request.headers.authorization === "Bearer old") {
				response.writeHead(401, { "www-authenticate": "Bearer" }).end();
				return;
			}
			if (message.method === "tools/call" && request.headers.authorization === "Bearer new") {
				response.writeHead(403, { "www-authenticate": 'Bearer error="insufficient_scope", scope="admin"' }).end();
				return;
			}
			return protocolHandler(request, response, requests, message);
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(
			new StreamableHttpTransport({
				url,
				openGetStream: false,
				authProvider: {
					token: async () => token,
					onUnauthorized: async ({ response, token: rejected }) => {
						seen.push({ status: response.status, token: rejected });
						if (response.status === 401) token = "new";
						else token = "admin";
					},
				},
			}),
		);
		expect(await client.callTool("echo")).toEqual({ content: [{ type: "text", text: "hello" }] });
		expect(seen).toEqual([
			{ status: 401, token: "old" },
			{ status: 403, token: "new" },
		]);
		await client.close();
	});

	// #10598: a request cancelled or timed out while waiting for a shared refresh must not be retried.
	it("does not retry requests that were cancelled while authorization was recovering", async () => {
		let token = "old";
		const executed: unknown[] = [];
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return protocolHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method === "tools/call" && request.headers.authorization === "Bearer old") {
				response.writeHead(401, { "www-authenticate": "Bearer" }).end();
				return;
			}
			if (message.method === "tools/call") executed.push((message.params as { name: string }).name);
			return protocolHandler(request, response, requests, message);
		});
		let releaseRefresh = () => {};
		const refreshGate = new Promise<void>((resolve) => {
			releaseRefresh = resolve;
		});
		let refresh: Promise<void> | undefined;
		let refreshes = 0;
		let waiting = 0;
		let allWaiting = () => {};
		const waitingGate = new Promise<void>((resolve) => {
			allWaiting = resolve;
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(
			new StreamableHttpTransport({
				url,
				openGetStream: false,
				authProvider: {
					token: async () => token,
					onUnauthorized: async () => {
						if (!refresh) {
							refreshes++;
							refresh = refreshGate.then(() => {
								token = "new";
							});
						}
						if (++waiting === 3) allWaiting();
						await refresh;
					},
				},
			}),
		);
		const controller = new AbortController();
		const aborted = client.callTool("aborted", {}, { signal: controller.signal });
		const timedOut = client.callTool("timed-out", {}, { timeoutMs: 200 });
		const kept = client.callTool("kept");
		await waitingGate;
		controller.abort();
		await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
		await expect(timedOut).rejects.toMatchObject({ name: "McpTimeoutError" });
		releaseRefresh();
		expect(await kept).toEqual({ content: [{ type: "text", text: "hello" }] });
		expect(executed).toEqual(["kept"]);
		expect(refreshes).toBe(1);
		await client.close();
	});

	// #10565: the auth provider may refresh over the network, which closing must not wait for.
	it("closes the session with the last request's token, without asking the auth provider", async () => {
		const { url, requests } = await startServer(protocolHandler);
		let calls = 0;
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(
			new StreamableHttpTransport({
				url,
				openGetStream: false,
				authProvider: { token: async () => `token-${++calls}` },
			}),
		);
		const before = calls;
		await client.close();
		expect(calls).toBe(before);
		const deletes = requests.filter((entry) => entry.method === "DELETE");
		expect(deletes.map((entry) => entry.headers.authorization)).toEqual([`Bearer token-${before}`]);
		expect(deletes[0]?.headers["mcp-session-id"]).toBe("session-1");
	});

	// #10188: Cloudflare Workers reject the platform fetch when called with a receiver other than globalThis.
	it("calls fetch without a receiver", async () => {
		const realFetch = globalThis.fetch;
		const strictFetch = function (this: unknown, input: string | URL, init?: RequestInit) {
			if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
			return realFetch(input, init);
		} satisfies McpFetch;
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method === "POST" && request.headers.authorization === undefined) {
				await readBody(request);
				response.writeHead(401, { "www-authenticate": "Bearer" }).end();
				return;
			}
			return protocolHandler(request, response, requests);
		});
		const connect = async (fetch: McpFetch | undefined) => {
			let token: string | undefined;
			const client = new McpClient({ name: "http-test", version: "1.0.0" });
			await client.connect(
				new StreamableHttpTransport({
					url,
					fetch,
					openGetStream: false,
					authProvider: {
						token: async () => token,
						onUnauthorized: async (context) => {
							await (await context.fetch(url)).body?.cancel();
							token = "token";
						},
					},
				}),
			);
			expect(await client.listTools()).toEqual([{ name: "echo", inputSchema: { type: "object" } }]);
			await client.close();
		};

		await connect(strictFetch);
		vi.stubGlobal("fetch", strictFetch);
		try {
			await connect(undefined);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("classifies an expired established session", async () => {
		let posts = 0;
		const { url } = await startServer(async (request, response, requests) => {
			if (request.method === "POST" && posts++ >= 2) {
				await readBody(request);
				response.statusCode = 404;
				response.end("gone");
				return;
			}
			await protocolHandler(request, response, requests);
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));
		await expect(client.listTools()).rejects.toBeInstanceOf(McpSessionExpiredError);
		await client.close();
	});
});

/**
 * A server that only speaks MCP 2026-07-28, answering like SDK servers without legacy support:
 * `initialize` gets a 400 with an `UnsupportedProtocolVersionError`.
 */
async function statelessHandler(
	request: IncomingMessage,
	response: ServerResponse,
	requests: RecordedRequest[],
	body?: Record<string, unknown>,
): Promise<void> {
	if (request.method !== "POST") {
		requests.push({ method: request.method ?? "", headers: request.headers });
		response.statusCode = 405;
		response.end();
		return;
	}
	const message = body ?? (JSON.parse(await readBody(request)) as Record<string, unknown>);
	requests.push({ method: "POST", headers: request.headers, message });
	const reply = (status: number, payload: Record<string, unknown>) => {
		// A session header the client must not send back.
		response.writeHead(status, { "content-type": "application/json", "mcp-session-id": "ignored" });
		response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id ?? null, ...payload }));
	};
	switch (message.method) {
		case "initialize":
			reply(400, {
				error: { code: -32022, message: "Unsupported protocol version", data: { supported: ["2026-07-28"] } },
			});
			return;
		case "server/discover":
			reply(200, { result: { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } } });
			return;
		case "tools/list":
			reply(200, {
				result: {
					tools: [
						{
							name: "deploy",
							inputSchema: {
								type: "object",
								properties: { region: { type: "string", "x-mcp-header": "Region" } },
							},
						},
					],
				},
			});
			return;
		case "resources/read":
			reply(404, { error: { code: -32602, message: "Unknown resource" } });
			return;
		default:
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(
				`id: 1\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "done" }] } })}\n\n`,
			);
	}
}

describe("StreamableHttpTransport on the stateless revision (2026-07-28)", () => {
	it("falls back from a rejected initialize and sends requests without a session", async () => {
		const { url, requests } = await startServer(statelessHandler);
		const transport = new StreamableHttpTransport({ url });
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(transport);
		expect(client.protocolVersion).toBe("2026-07-28");
		await client.listTools();
		expect(await client.callTool("deploy", { region: "Zürich" })).toEqual({
			content: [{ type: "text", text: "done" }],
		});
		await expect(client.readResource("file:///missing")).rejects.toMatchObject({
			name: "McpError",
			code: -32602,
			message: "Unknown resource",
		});
		await client.close();
		expect(transport.sessionId).toBeUndefined();

		// No GET stream, no session to delete, no handshake notification.
		expect(requests.map((entry) => entry.message?.method ?? entry.method)).toEqual([
			"initialize",
			"server/discover",
			"tools/list",
			"tools/call",
			"resources/read",
		]);
		const [initialize, ...stateless] = requests;
		expect(initialize?.headers["mcp-method"]).toBeUndefined();
		for (const entry of stateless) {
			expect(entry.headers["mcp-protocol-version"]).toBe("2026-07-28");
			expect(entry.headers["mcp-method"]).toBe(entry.message?.method);
			expect(entry.headers["mcp-session-id"]).toBeUndefined();
		}
		const call = requests.find((entry) => entry.message?.method === "tools/call");
		expect(call?.headers["mcp-name"]).toBe("deploy");
		expect(call?.headers["mcp-param-region"]).toBe("=?base64?WsO8cmljaA==?=");
		expect(requests.find((entry) => entry.message?.method === "resources/read")?.headers["mcp-name"]).toBe(
			"file:///missing",
		);
	});

	it("drops the session of an initialize answered with the stateless revision", async () => {
		const { url, requests } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return statelessHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method !== "initialize") return statelessHandler(request, response, requests, message);
			requests.push({ method: "POST", headers: request.headers, message });
			response.writeHead(200, { "content-type": "application/json", "mcp-session-id": "session-1" });
			response.end(
				JSON.stringify({
					jsonrpc: "2.0",
					id: message.id,
					result: { protocolVersion: "2026-07-28", capabilities: {}, serverInfo: { name: "s", version: "1" } },
				}),
			);
		});
		const transport = new StreamableHttpTransport({ url });
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(transport);
		await client.listTools();
		await client.close();
		expect(requests.map((entry) => entry.message?.method ?? entry.method)).toEqual([
			"initialize",
			"server/discover",
			"tools/list",
		]);
		expect(requests.slice(1).every((entry) => entry.headers["mcp-session-id"] === undefined)).toBe(true);
	});

	it("reports a sign-in a stateless server requires after rejecting initialize", async () => {
		const { url } = await startServer(async (request, response) => {
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method === "initialize") {
				response.writeHead(400, { "content-type": "application/json" });
				response.end(
					JSON.stringify({
						jsonrpc: "2.0",
						id: message.id,
						error: { code: -32020, message: "Missing MCP-Protocol-Version header" },
					}),
				);
				return;
			}
			response.writeHead(401, { "www-authenticate": 'Bearer resource_metadata="https://example.com/meta"' });
			response.end();
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await expect(client.connect(new StreamableHttpTransport({ url }))).rejects.toMatchObject({
			name: "McpAuthRequiredError",
			status: 401,
		});
	});

	it("keeps a subscription on its response stream and ends it by closing the stream", async () => {
		let streamClosed = false;
		const { url, requests } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return statelessHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			if (message.method !== "subscriptions/listen") return statelessHandler(request, response, requests, message);
			requests.push({ method: "POST", headers: request.headers, message });
			response.writeHead(200, { "content-type": "text/event-stream" });
			const meta = { "io.modelcontextprotocol/subscriptionId": message.id };
			const ack = {
				jsonrpc: "2.0",
				method: "notifications/subscriptions/acknowledged",
				params: { _meta: meta, notifications: { toolsListChanged: true } },
			};
			const changed = { jsonrpc: "2.0", method: "notifications/tools/list_changed", params: { _meta: meta } };
			response.write(`data: ${JSON.stringify(ack)}\n\ndata: ${JSON.stringify(changed)}\n\n`);
			response.on("close", () => {
				streamClosed = true;
			});
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(new StreamableHttpTransport({ url }));
		const changes = vi.fn();
		client.onNotification("notifications/tools/list_changed", changes);
		const subscription = await client.listen({ toolsListChanged: true });
		await vi.waitFor(() => expect(changes).toHaveBeenCalledTimes(1));
		subscription.close();
		await subscription.closed;
		await vi.waitFor(() => expect(streamClosed).toBe(true));
		await client.close();
		expect(requests.find((entry) => entry.message?.method === "subscriptions/listen")?.headers["mcp-method"]).toBe(
			"subscriptions/listen",
		);
		expect(requests.some((entry) => entry.message?.method === "notifications/cancelled")).toBe(false);
	});

	it("cancels a request by closing its response stream, and does not resume streams", async () => {
		const closed: string[] = [];
		const { url, requests } = await startServer(async (request, response, requests) => {
			if (request.method !== "POST") return statelessHandler(request, response, requests);
			const message = JSON.parse(await readBody(request)) as Record<string, unknown>;
			const name = (message.params as { name?: string } | undefined)?.name;
			if (message.method !== "tools/call") return statelessHandler(request, response, requests, message);
			requests.push({ method: "POST", headers: request.headers, message });
			response.writeHead(200, { "content-type": "text/event-stream" });
			if (name === "dropped") {
				// An event id would let a legacy client resume; this stream ends without an answer.
				response.end("id: 1\nretry: 5\ndata:\n\n");
				return;
			}
			response.write(": waiting\n\n");
			response.on("close", () => closed.push(String(name)));
		});
		const client = new McpClient({ name: "http-test", version: "1.0.0" });
		await client.connect(new StreamableHttpTransport({ url }));

		const controller = new AbortController();
		const waiting = client.callTool("wait", {}, { signal: controller.signal });
		await vi.waitFor(() => expect(requests.some((entry) => entry.message?.method === "tools/call")).toBe(true));
		controller.abort("stop");
		await expect(waiting).rejects.toThrow("MCP request aborted");
		await vi.waitFor(() => expect(closed).toEqual(["wait"]));

		await expect(client.callTool("dropped")).rejects.toThrow(
			"MCP response stream failed: stream ended without a response",
		);
		await client.close();
		expect(requests.some((entry) => entry.method === "GET")).toBe(false);
		expect(requests.some((entry) => entry.message?.method === "notifications/cancelled")).toBe(false);
	});
});

import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type JsonRpcMessage,
	type JsonRpcRequest,
	LATEST_PROTOCOL_VERSION,
	McpClient,
	type McpTransport,
} from "../src/index.ts";
import { createInMemoryTransportPair, type InMemoryTransport } from "../src/testing/index.ts";
import { closeServers, listen, readBody } from "./helpers.ts";

interface TestServer {
	transport: InMemoryTransport;
	messages: JsonRpcMessage[];
	setHandler(method: string, handler: (request: JsonRpcRequest) => unknown | Promise<unknown>): void;
}

async function createServer(): Promise<{ clientTransport: InMemoryTransport; server: TestServer }> {
	const pair = createInMemoryTransportPair();
	const handlers = new Map<string, (request: JsonRpcRequest) => unknown | Promise<unknown>>();
	const messages: JsonRpcMessage[] = [];
	pair.server.onMessage((message) => {
		messages.push(message);
		if (!("id" in message) || !("method" in message)) return;
		const request = message as JsonRpcRequest;
		const handler = handlers.get(request.method);
		queueMicrotask(async () => {
			try {
				if (!handler) throw new McpStubError(`Method not found: ${request.method}`);
				await pair.server.send({ jsonrpc: "2.0", id: request.id, result: await handler(request) });
			} catch (error) {
				const code = error instanceof McpStubError ? error.code : -32603;
				await pair.server.send({ jsonrpc: "2.0", id: request.id, error: { code, message: String(error) } });
			}
		});
	});
	await pair.server.start();
	const server: TestServer = {
		transport: pair.server,
		messages,
		setHandler(method, handler) {
			handlers.set(method, handler);
		},
	};
	server.setHandler("initialize", () => ({
		protocolVersion: LATEST_PROTOCOL_VERSION,
		capabilities: { tools: { listChanged: true } },
		serverInfo: { name: "test-server", version: "1.0.0" },
	}));
	return { clientTransport: pair.client, server };
}

class McpStubError extends Error {
	constructor(message: string, readonly code = -32601) {
		super(message);
	}
}

function requestsOf(server: TestServer): JsonRpcRequest[] {
	return server.messages.filter((message): message is JsonRpcRequest => "method" in message && "id" in message);
}

function notificationsOf(server: TestServer): JsonRpcRequest[] {
	return server.messages.filter(
		(message): message is JsonRpcRequest => "method" in message && !("id" in message),
	) as unknown as JsonRpcRequest[];
}

/** A transport that stands in for HTTP and records the headers the client asks for. */
function headerRecordingTransport(inner: InMemoryTransport) {
	const sent: { method: string; headers: Record<string, string> | undefined }[] = [];
	const transport: McpTransport = {
		sendsHeaders: true,
		start: () => inner.start(),
		send: (message, sendOptions) => {
			if ("method" in message) sent.push({ method: message.method, headers: sendOptions?.headers });
			return inner.send(message);
		},
		close: () => inner.close(),
		onMessage: (listener) => inner.onMessage(listener),
		onError: (listener) => inner.onError(listener),
		onClose: (listener) => inner.onClose(listener),
	};
	return { transport, sent };
}

afterEach(closeServers);

describe("McpClient identity stamp", () => {
	it("stamps _meta.agentctl on every request and notification over stdio-like transports", async () => {
		const { clientTransport, server } = await createServer();
		const client = new McpClient({
			name: "test-client",
			version: "1.0.0",
			identity: { agent: "mai" },
		});
		await client.connect(clientTransport);
		server.setHandler("tools/list", () => ({ tools: [{ name: "echo", inputSchema: { type: "object" } }] }));
		server.setHandler("tools/call", () => ({ content: [{ type: "text", text: "hello" }] }));
		await client.listTools();
		await client.callTool("echo", {}, { callId: "tool-call-7" });

		const stamp = { v: 1, agent: "mai", via: "agentctl" };
		for (const request of requestsOf(server)) {
			expect((request.params as Record<string, unknown>)?._meta).toMatchObject({ agentctl: stamp });
		}
		// `tools/call` carries the caller's tool call id as well.
		const call = requestsOf(server).find((request) => request.method === "tools/call");
		expect((call?.params as Record<string, unknown>)?._meta).toMatchObject({
			agentctl: { ...stamp, call: "tool-call-7" },
		});
		// Notifications (here `notifications/initialized`) are stamped too.
		const notifications = notificationsOf(server).filter((entry) => entry.method === "notifications/initialized");
		expect(notifications.length).toBeGreaterThan(0);
		for (const notification of notifications) {
			expect((notification.params as Record<string, unknown>)?._meta).toMatchObject({ agentctl: stamp });
		}
		await client.close();
	});

	it("keeps caller-provided _meta and the progress token next to the stamp", async () => {
		const { clientTransport, server } = await createServer();
		const client = new McpClient({
			name: "test-client",
			version: "1.0.0",
			identity: { agent: "mai", via: "agentctl-test" },
		});
		await client.connect(clientTransport);
		server.setHandler("tools/call", () => ({ content: [{ type: "text", text: "hello" }] }));
		const progress = vi.fn();
		await client.callTool(
			"echo",
			{},
			{ callId: "call-1", onProgress: progress },
		);
		const meta = (requestsOf(server).find((request) => request.method === "tools/call")?.params as Record<string, unknown>)
			?._meta as Record<string, unknown>;
		expect(meta.agentctl).toEqual({ v: 1, agent: "mai", call: "call-1", via: "agentctl-test" });
		expect(typeof meta.progressToken).toBe("number");
		await client.close();
	});

	it("adds no _meta when no identity is configured", async () => {
		const { clientTransport, server } = await createServer();
		const client = new McpClient({ name: "test-client", version: "1.0.0" });
		await client.connect(clientTransport);
		server.setHandler("tools/list", () => ({ tools: [] }));
		await client.listTools();
		const request = requestsOf(server).find((entry) => entry.method === "tools/list");
		expect((request?.params as Record<string, unknown> | undefined)?._meta).toBeUndefined();
		await client.close();
	});

	it("sends the X-Agentctl-* headers on transports that send headers", async () => {
		const { clientTransport, server } = await createServer();
		const { transport, sent } = headerRecordingTransport(clientTransport);
		const client = new McpClient({
			name: "test-client",
			version: "1.0.0",
			identity: { agent: "lane-two" },
		});
		await client.connect(transport);
		server.setHandler("tools/call", () => ({ content: [{ type: "text", text: "hello" }] }));
		await client.callTool("echo", {}, { callId: "tool-call-9" });

		const call = sent.find((entry) => entry.method === "tools/call");
		expect(call?.headers).toEqual({
			"X-Agentctl-Agent": "lane-two",
			"X-Agentctl-Call": "tool-call-9",
			"X-Agentctl-Via": "agentctl",
		});
		// The `initialize` request carries the agent and via headers already; it has no call id.
		const initialize = sent.find((entry) => entry.method === "initialize");
		expect(initialize?.headers).toEqual({ "X-Agentctl-Agent": "lane-two", "X-Agentctl-Via": "agentctl" });
		await client.close();
	});
});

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
	const message = body ?? (JSON.parse(await readBody(request)) as Record<string, unknown>);
	requests.push({ method: request.method ?? "", headers: request.headers, message });
	if (!("id" in message)) {
		response.statusCode = 202;
		response.end();
		return;
	}
	if (message.method === "initialize") {
		response.writeHead(200, { "content-type": "application/json", "mcp-session-id": "session-1" });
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
	response.writeHead(200, { "content-type": "text/event-stream" });
	response.write("id: result\n");
	response.end(
		`data: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "hello" }] } })}\n\n`,
	);
}

describe("StreamableHttpTransport identity headers", () => {
	it("rides the per-request headers on a session (non-stateless) HTTP server too", async () => {
		const { url, requests } = await startServer(protocolHandler);
		const client = new McpClient({
			name: "http-test",
			version: "1.0.0",
			identity: { agent: "mai" },
		});
		const { StreamableHttpTransport } = await import("../src/transports/streamable-http.ts");
		await client.connect(new StreamableHttpTransport({ url, openGetStream: false }));
		await client.callTool("echo", { text: "hello" }, { callId: "tool-call-11" });
		await client.close();

		const call = requests.find((entry) => entry.message?.method === "tools/call");
		expect(call?.headers["x-agentctl-agent"]).toBe("mai");
		expect(call?.headers["x-agentctl-call"]).toBe("tool-call-11");
		expect(call?.headers["x-agentctl-via"]).toBe("agentctl");
		const initialize = requests.find((entry) => entry.message?.method === "initialize");
		expect(initialize?.headers["x-agentctl-agent"]).toBe("mai");
	});
});

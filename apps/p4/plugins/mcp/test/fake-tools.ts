// The fake MCP server the mcp plugin's tests connect to, its answers only: `respond` answers one JSON-RPC message the
// way a server of protocol 2025-06-18 does, with the tools it lists (`echo` at first). `echo` answers its `text`;
// `where` answers the folder the server runs in; `grow` lists a tool more (`grown`), and the server then says its tools
// changed; `quit` answers, then the program ends. The HTTP server (`http-server.ts`) and the program
// (`stdio-server.ts`) carry the answers.

/** A tool the fake server lists. */
type FakeTool = { readonly name: string; readonly description: string; readonly inputSchema: object };

/** The fake server's tools, changed by `grow`. */
export type FakeState = { tools: readonly FakeTool[] };

/** What a message asks of the server: the answer to send (none for a notification), and what follows it. */
export type Response = { readonly reply?: object; readonly after?: "listChanged" | "quit" };

/** The tools the fake server lists at first. */
export const FIRST_TOOLS: readonly FakeTool[] = [
	{
		name: "echo",
		description: "Answers its text.",
		inputSchema: { type: "object", properties: { text: { type: "string" } } },
	},
];

/** The fake server's answer to `message` (parsed JSON-RPC). */
export function respond(
	message: { id?: unknown; method?: string; params?: { name?: string; arguments?: { text?: string } } },
	state: FakeState,
): Response {
	if (message.id === undefined) return {};
	const ok = (result: object) => ({ jsonrpc: "2.0", id: message.id, result });
	switch (message.method) {
		case "initialize":
			return {
				reply: ok({
					protocolVersion: "2025-06-18",
					capabilities: { tools: { listChanged: true } },
					serverInfo: { name: "fake", version: "1.0.0" },
				}),
			};
		case "ping":
			return { reply: ok({}) };
		case "tools/list":
			return { reply: ok({ tools: state.tools }) };
		case "tools/call":
			switch (message.params?.name) {
				case "echo":
					return { reply: ok({ content: [{ type: "text", text: String(message.params.arguments?.text) }] }) };
				case "where":
					return { reply: ok({ content: [{ type: "text", text: process.cwd() }] }) };
				case "grow":
					state.tools = [
						...state.tools,
						{ name: "grown", description: "Grown.", inputSchema: { type: "object" } },
					];
					return { reply: ok({ content: [] }), after: "listChanged" };
				case "quit":
					return { reply: ok({ content: [] }), after: "quit" };
				default:
					return { reply: ok({ content: [{ type: "text", text: "no such tool" }], isError: true }) };
			}
		default:
			return { reply: { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "not found" } } };
	}
}

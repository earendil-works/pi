// A pi extension that registers a scenario's fake MCP servers as the MCP extension registers real ones (same names,
// namespaces, schemas and results, exposure `codemode`), answering from the scenario's handlers. `lab.ts` loads it with
// `-e` and names the scenario module in `LAB_SCENARIO`.

import type { CallToolResult } from "../../mcp/src/index.ts";
import { createMcpToolName } from "../../mcp/src/index.ts";
import type { ExtensionAPI } from "../../coding-agent/src/core/extensions/types.ts";
import { createMcpToolDefinition } from "../../coding-agent/src/extensions/mcp/tools.ts";
import { loadServers, namespaceOf } from "./catalog.ts";
import type { Scenario } from "./scenario.ts";

export default async function labExtension(pi: ExtensionAPI): Promise<void> {
	const path = process.env.LAB_SCENARIO;
	if (path === undefined) throw new Error("LAB_SCENARIO names no scenario module");
	// The scenario is chosen per run, so it is imported by path.
	const scenario = ((await import(path)) as { default: Scenario }).default;
	const servers = [...(scenario.catalog ? loadServers(scenario.catalog) : []), ...(scenario.servers ?? [])];
	for (const server of servers) {
		const namespace = namespaceOf(server);
		for (const tool of server.tools) {
			const handler = scenario.handlers?.[`${server.name}/${tool.name}`];
			pi.registerTool(
				createMcpToolDefinition({
					server: server.name,
					tool: tool as Parameters<typeof createMcpToolDefinition>[0]["tool"],
					name: createMcpToolName(server.name, tool.name),
					exposure: "deferred",
					namespace,
					timeoutMs: 30_000,
					getClient: async () => ({
						callTool: async (_name, args): Promise<CallToolResult> => {
							if (handler === undefined) throw new Error(`MCP server "${server.name}" is not connected.`);
							try {
								const value = await handler(args);
								return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value as Record<string, unknown> };
							} catch (error) {
								return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
							}
						},
					}),
				}),
			);
		}
	}
}

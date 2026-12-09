// The real MCP catalog: the tool lists of 42 public MCP servers (`catalog/<server>.json`: the server's name, its
// `initialize` instructions and its `tools/list`), and how pi names and groups their tools.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mcpNamespace, mcpServerSummary } from "../../mcp/src/index.ts";

/** An MCP tool as `tools/list` returns it. */
export type McpToolSpec = {
	name: string;
	title?: string;
	description?: string;
	inputSchema: Record<string, unknown>;
	outputSchema?: Record<string, unknown>;
	annotations?: Record<string, unknown>;
};

/** An MCP server: its name, its `initialize` instructions, and its tools. */
export type McpServerSpec = { name: string; instructions?: string; tools: readonly McpToolSpec[] };

/** Where the catalog's server files are; `LAB_CATALOG_DIR` overrides it. */
export const CATALOG_DIR = process.env.LAB_CATALOG_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "catalog");

/** The catalog's servers: all of them, or those named. */
export function loadServers(which: "all" | readonly string[]): McpServerSpec[] {
	const names =
		which === "all"
			? readdirSync(CATALOG_DIR)
					.filter((file) => file.endsWith(".json"))
					.map((file) => file.slice(0, -5))
			: which;
	return names.map((name) => {
		const raw = JSON.parse(readFileSync(join(CATALOG_DIR, `${name}.json`), "utf8")) as McpServerSpec;
		return { name: raw.name, instructions: raw.instructions || undefined, tools: raw.tools };
	});
}

/** Characters of a server's summary, as pi's MCP extension cuts it. */
const SUMMARY_CHARS = 250;

/** The namespace pi gives a server's tools: `mcp__<server>`, its summary, its instructions. */
export function namespaceOf(server: McpServerSpec) {
	const summary = mcpServerSummary(undefined, server.instructions);
	const description = summary.length <= SUMMARY_CHARS ? summary : `${summary.slice(0, SUMMARY_CHARS - 1).trimEnd()}…`;
	return {
		name: mcpNamespace(server.name),
		aliases: [server.name],
		...(description ? { description } : {}),
		...(server.instructions ? { instructions: server.instructions } : {}),
	};
}

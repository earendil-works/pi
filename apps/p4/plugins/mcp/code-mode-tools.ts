// How an MCP server's tools look in code mode on a session's worker, for the MCP server things (`worker.ts`) and the
// servers of `mcp.json` files (`file-tools.ts`) alike: a server's name as the part of its tools' names (`namePart`,
// with a short hash after it where another server has that part, `hashedPart`), its namespace (`namespaceOf`: its
// name, its one-line summary and its instructions), a tool's declaration (`toolShape`: its description, its input
// schema as its parameters, its output schema typing its structured output) and its answer (`answerOf`: the server's
// `CallToolResult` as model content, and whole, but its `_meta`, for scripts).

import { createHash } from "node:crypto";
import type { JsonValue } from "@earendil-works/p4/v1";
import {
	type CallToolResult,
	createMcpResultSchema,
	mcpServerSummary,
	normalizeMcpInputSchema,
	type ToolNamespace,
	toMcpModelContent,
} from "@earendil-works/p4/v1/worker";
import type { McpTool } from "./contract.ts";

/**
 * A server's name as a name part: everything but letters and digits as `_`, as pi names MCP tools, one `_` at most in
 * a row and none at the ends (a `__` would read as the namespace's end), at most `MAX_PART` characters (a tool's name
 * keeps its namespace whole when pi-mcp shortens it to 64).
 */
export function namePart(name: string): string {
	const part = name
		.replace(/[^A-Za-z0-9]+/g, "_")
		.replace(/^_|_$/g, "")
		.slice(0, MAX_PART)
		.replace(/_$/, "");
	return part === "" ? "server" : part;
}

/** The longest server part of a tool's name. */
const MAX_PART = 30;

/**
 * `plain` with a short hash of `seed` after it (6 hex digits, 2 more while that is in `taken`), added to `taken`: a
 * part no other server has, stable whatever else is held.
 */
export function hashedPart(plain: string, seed: string, taken: Set<string>): string {
	const hash = createHash("sha256").update(seed).digest("hex");
	let length = 6;
	while (taken.has(`${plain}_${hash.slice(0, length)}`)) length += 2;
	const part = `${plain}_${hash.slice(0, length)}`;
	taken.add(part);
	return part;
}

/** The longest summary a server's namespace shows, as in pi. */
const MAX_SUMMARY_CHARS = 250;

/**
 * The namespace of server `name` whose tools' names start with `part`: `mcp__<part>`, its name and one-line summary
 * (from `description`, what its configuration says of it, `""`: nothing, else its instructions), and its instructions.
 */
export function namespaceOf(part: string, name: string, description: string, instructions: string): ToolNamespace {
	const summary = [...mcpServerSummary(description === "" ? undefined : description, instructions)];
	const line =
		summary.length <= MAX_SUMMARY_CHARS
			? summary.join("")
			: `${summary
					.slice(0, MAX_SUMMARY_CHARS - 1)
					.join("")
					.trimEnd()}…`;
	return {
		name: `mcp__${part}`,
		description: line === "" ? `The MCP server "${name}".` : `The MCP server "${name}": ${line}`,
		...(instructions === "" ? {} : { instructions }),
	};
}

/** Whether `value`, a server's JSON, is a JSON object (trust boundary: what the server listed). */
export function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Tool `tool` of server `server` as code mode declares it: its description, its input schema (`schema`) as its
 * parameters, and the schema of its structured output (its own output schema, `output`, types `structuredContent`).
 */
export function toolShape(server: string, tool: McpTool, schema: Record<string, unknown>, output: unknown) {
	return {
		description: tool.description.trim() || tool.title.trim() || `The MCP tool ${tool.name} of ${server}.`,
		parameters: normalizeMcpInputSchema(schema),
		structuredOutputSchema: createMcpResultSchema(isObject(output) ? output : undefined),
	};
}

/** The answer of tool `tool` of server `server` to a script: `called`, the server's result, as code mode takes it. */
export async function answerOf(server: string, tool: string, called: unknown) {
	// The server's answer to `tools/call`, as pi-mcp's client gave it (its result schema checked it).
	const result = called as CallToolResult;
	const content = await toMcpModelContent(server, result);
	if (result.isError === true && !content.some((block) => block.type === "text" && block.text.trim() !== "")) {
		content.push({ type: "text", text: `The MCP tool ${server}/${tool} failed.` });
	}
	const { _meta: _dropped, ...whole } = result;
	return {
		output: content,
		isError: result.isError === true,
		// The result arrived as JSON; its types are interfaces, without the index signature `JsonValue` asks for.
		structuredOutput: whole as unknown as JsonValue,
	};
}

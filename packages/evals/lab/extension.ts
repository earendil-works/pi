// A pi extension that registers a scenario's fake MCP servers as the MCP extension registers real ones (same names,
// namespaces, schemas and results, exposure `codemode` unless the scenario offers a tool directly), answering from the
// scenario's handlers. `lab.ts` loads it with `-e` and names the scenario module in `LAB_SCENARIO`.
//
// `LAB_PRESENTATION` changes what the model reads about tools offered directly that scripts can call too:
// - `declared` (default): pi's own presentation, each such tool's description ends in what a script call resolves to.
// - `none`: that ending is cut, as Durable presents them (its `codemode` section leaves out the tools the model is
//   offered, and their descriptions say nothing about scripts).
// - `hint`: `none`, and the codemode tool's description says that `api()` shows what they resolve to.
// - `pointer`: the ending of each such tool's description points to `api()` instead of naming the fields.
// - `typed`: a shorter ending (`Scripts get …`), only for tools that do not resolve to a string.
// - `rule`: no endings; one sentence in the codemode tool's description names the shapes, MCP tools as one `mcp__*`.
// - `feedback`: no endings; a failed script's result says what the tools it called resolve to.
// - `compact`: `typed` naming the script member: ``In scripts: `tools.bash()` resolves to …``.
// - `unwrap`: no endings, and fake MCP tools resolve in scripts to their structured content (else their text) and
//   reject on errors, instead of the whole `CallToolResult`.

import type { CallToolResult } from "../../mcp/src/index.ts";
import { createMcpToolName } from "../../mcp/src/index.ts";
import type { TSchema } from "typebox";
import type { AgentMessage } from "../../agent/src/types.ts";
import type { ImageContent, JsonValue, TextContent } from "../../ai/src/types.ts";
import type { ExtensionAPI, ToolDefinition } from "../../coding-agent/src/core/extensions/types.ts";
import { createMcpToolDefinition, type McpToolDetails } from "../../coding-agent/src/extensions/mcp/tools.ts";
import { loadServers, namespaceOf } from "./catalog.ts";
import type { Scenario } from "./scenario.ts";

export default async function labExtension(pi: ExtensionAPI): Promise<void> {
	const path = process.env.LAB_SCENARIO;
	if (path === undefined) throw new Error("LAB_SCENARIO names no scenario module");
	// The scenario is chosen per run, so it is imported by path.
	const scenario = ((await import(path)) as { default: Scenario }).default;
	const presentation = process.env.LAB_PRESENTATION ?? "declared";
	if (!PRESENTATIONS.has(presentation)) throw new Error(`LAB_PRESENTATION: no presentation ${presentation}`);
	// What each offered tool resolves to in scripts, as the declared endings say; `feedback` reports it after failures.
	const shapes = new Map<string, string>();
	if (presentation !== "declared")
		pi.on("context_with_system", (event) => ({ messages: present(event.messages, presentation, shapes) }));
	if (presentation === "feedback")
		pi.on("tool_result", (event) => (event.toolName === "codemode" ? explainFailure(event.content, shapes) : undefined));
	const servers = [...(scenario.catalog ? loadServers(scenario.catalog) : []), ...(scenario.servers ?? [])];
	for (const server of servers) {
		const namespace = namespaceOf(server);
		for (const tool of server.tools) {
			const handler = scenario.handlers?.[`${server.name}/${tool.name}`];
			const definition = createMcpToolDefinition({
				server: server.name,
				tool: tool as Parameters<typeof createMcpToolDefinition>[0]["tool"],
				name: createMcpToolName(server.name, tool.name),
				exposure: scenario.direct?.includes(`${server.name}/${tool.name}`) ? "direct" : "deferred",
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
			});
			pi.registerTool(presentation === "unwrap" ? unwrapped(definition, tool.outputSchema) : definition);
		}
	}
}

const PRESENTATIONS = new Set(["declared", "none", "hint", "pointer", "typed", "compact", "rule", "feedback", "unwrap"]);

/** The ending pi's codemode tool gives the descriptions of tools offered directly (`describeScriptCall`). */
const SCRIPT_CALL = /\n\nCodemode: `tools\.(\w+)\(args\)` resolves to ([\s\S]*)\.$/;

/** What `describeScriptCall` says of tools that resolve to their text. */
const TEXT_SHAPE = "a string";

/** Where the codemode tool's description names the tools the model is offered. */
const OFFERED = "the tools you are offered, ";
const OFFERED_HINT = 'the tools you are offered (`api("<name>")` shows what they resolve to in scripts), ';

/** The fields of an MCP tool's result, the start of every MCP tool's shape whatever its structured content. */
const MCP_SHAPE = "`{ content, structuredContent?, isError? }`";

/**
 * The messages with the tool declarations `presentation` asks for. Records in `shapes` what each offered tool
 * resolves to, read from the endings it cuts.
 */
function present(messages: AgentMessage[], presentation: string, shapes: Map<string, string>): AgentMessage[] {
	return messages.map((message) => {
		if (message.role !== "system" || message.toolsAdded === undefined) return message;
		const offered = message.toolsAdded.map((tool) => {
			const match = SCRIPT_CALL.exec(tool.description);
			if (match === null) return tool;
			const [ending, id, shape] = match as unknown as [string, string, string];
			shapes.set(tool.name, shape);
			const base = tool.description.slice(0, -ending.length);
			if (presentation === "pointer")
				return { ...tool, description: `${base}\n\nCodemode: \`await api("${tool.name}")\` shows what \`tools.${id}(args)\` resolves to.` };
			if (presentation === "typed" && shape !== TEXT_SHAPE)
				return { ...tool, description: `${base}\n\nScripts get ${shape}.` };
			if (presentation === "compact" && shape !== TEXT_SHAPE)
				return { ...tool, description: `${base}\n\nIn scripts: \`tools.${id}()\` resolves to ${shape}.` };
			return { ...tool, description: base };
		});
		const toolsAdded = offered.map((tool) => {
			if (tool.name !== "codemode") return tool;
			if (presentation === "hint") return { ...tool, description: tool.description.replace(OFFERED, OFFERED_HINT) };
			if (presentation === "rule") return { ...tool, description: `${tool.description}\n${shapeRule(shapes)}` };
			return tool;
		});
		return { ...message, toolsAdded };
	});
}

/** One sentence naming what the offered tools resolve to in scripts, all MCP tools in one entry. */
function shapeRule(shapes: ReadonlyMap<string, string>): string {
	const entries = [...shapes].filter(([name, shape]) => shape !== TEXT_SHAPE && !name.startsWith("mcp__"));
	const parts = entries.map(([name, shape]) => `\`${name}\` to ${shape}`);
	if ([...shapes.keys()].some((name) => name.startsWith("mcp__"))) parts.push(`MCP tools (\`mcp__*\`) to ${MCP_SHAPE}`);
	return `In scripts, the tools you are offered resolve to text, except: ${parts.join("; ")}.`;
}

/** Calls listed in a failed script's result, which also says what scripts get from those that resolve to values. */
const CALLS_BEFORE_FAILURE = /Tool calls made before the failure \(they are not undone\): (.*)/;

/** A failed script's result followed by what its calls resolve to; `undefined` for other results. */
function explainFailure(content: (TextContent | ImageContent)[], shapes: ReadonlyMap<string, string>) {
	const text = content.map((block) => (block.type === "text" ? block.text : "")).join("");
	const calls = CALLS_BEFORE_FAILURE.exec(text)?.[1];
	if (!text.startsWith("Script failed") || calls === undefined) return undefined;
	const names = new Set([...calls.matchAll(/(\w+) \(/g)].map((match) => match[1]!));
	const known = [...names].flatMap((name) => {
		const shape = shapes.get(name);
		return shape === undefined || shape === TEXT_SHAPE ? [] : [`\`tools.${name}()\` resolves to ${shape}`];
	});
	if (known.length === 0) return undefined;
	return { content: [...content, { type: "text" as const, text: `\n${known.join("; ")}.` }] };
}

/**
 * An MCP tool that resolves in scripts to its structured content, else its text (parsed when it is JSON), and
 * rejects with its text on errors: what a model expects that knows only the text a direct call shows.
 */
function unwrapped(definition: ToolDefinition<TSchema, McpToolDetails>, outputSchema: Record<string, unknown> | undefined) {
	return {
		...definition,
		// A JSON schema object, which is what TypeBox schemas are at runtime; `{}` is any value.
		outputSchema: (outputSchema ?? {}) as unknown as TSchema,
		async execute(...args: Parameters<typeof definition.execute>) {
			const result = await definition.execute(...args);
			const { structuredContent: whole, ...rest } = result;
			if (result.isError) return rest;
			const envelope = whole as { structuredContent?: JsonValue } | undefined;
			const text = result.content.map((block) => (block.type === "text" ? block.text : "")).join("");
			return { ...rest, structuredContent: envelope?.structuredContent ?? parseJson(text) ?? text };
		},
	};
}

function parseJson(text: string): JsonValue | undefined {
	try {
		return JSON.parse(text) as JsonValue;
	} catch {
		return undefined;
	}
}

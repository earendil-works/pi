/**
 * The `codemode` tool: the model writes JavaScript that calls other tools. Scripts use `tools`,
 * `ALL_TOOLS`, `text()`, `image()`, `exit()`, `store()`/`load()`, `console.*`, and `return <value>`,
 * may start with a `// @options:` line, and reach the model catalog, classifiers, and image models
 * through `models.*`. Results start with a "Script completed" or "Script failed" header.
 *
 * Scripts can call the agent loop's nested tools: active `direct` tools and every `codemode` or
 * `deferred` tool. Nested calls run through the agent loop's tool pipeline (`ctx.executeTool`), so
 * validation, `tool_call`/`tool_result` hooks, and permission checks apply exactly as for direct
 * calls. Only the script's output reaches the model; nested results do not.
 *
 * Nested results are handed to the script as follows:
 * - A tool that declares `outputSchema` resolves to its `structuredContent`, also for error
 *   results that carry one.
 * - Any other tool resolves to its text content as one string.
 * - A failed, blocked, or invalid call rejects with an Error carrying the tool's error text.
 *
 * A script that fails returns a normal error result that keeps its partial output, followed by
 * "Script error:" and the error. `store(key, value)` and `load(key)` keep JSON values across
 * calls; successful scripts append their writes to the session as `codemode-store` custom entries,
 * so each branch sees the values written on its own path.
 */

import { join } from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { CodemodeJsonSchema, CodemodeTool } from "@earendil-works/pi-codemode";
import { renderToolOutputType, resolveSchemaRef, toCodemodeIdentifier } from "@earendil-works/pi-codemode/declarations";
import { CODEMODE_DESCRIPTION, codemodeSection } from "@earendil-works/pi-codemode/discovery";
import { CODEMODE_SOURCE_GRAMMAR } from "@earendil-works/pi-codemode/source";
import { type Static, Type } from "typebox";
import { getDocsPath } from "../../config.ts";
import type {
	ToolDefinition,
	ToolInfo,
	ToolLoadout,
	ToolLoadoutChanges,
	ToolNamespace,
} from "../../core/extensions/types.ts";
import type { ModelRegistry } from "../../core/model-registry.ts";
import { SETTINGS_DEFAULTS } from "../../core/settings-defaults.ts";
import type { CodemodeMode } from "../../core/settings-manager.ts";
import { type TypeBoxAgentTool, wrapToolDefinition } from "../../core/tools/tool-definition-wrapper.ts";
import { loadCodemodeExecutor } from "./execute.lazy.ts";
import { codemodeRenderers } from "./renderer.ts";

export const CODEMODE_TOOL_NAME = "codemode";

/** Custom entry type holding one script's `store()` writes: {@link CodemodeStoreEntryData}. */
export const CODEMODE_STORE_ENTRY_TYPE = "codemode-store";

export interface CodemodeStoreEntryData {
	set: Record<string, unknown>;
	delete: string[];
}

/** The part of the model registry that scripts reach through `models`. */
export type CodemodeModelRuntime = Pick<
	ModelRegistry,
	"getModelsOfType" | "getAvailableOfType" | "getModelOfType" | "classify" | "generateImages"
>;

export interface CodemodeToolOptions {
	/** Namespace of a tool, for `api()` and `searchTools()`. */
	getToolNamespace?: (toolName: string) => ToolNamespace | undefined;
	/** Prompt guidelines of every tool, by tool name, shown with declarations by `api()`, `describeTool()` and `ALL_TOOLS`. */
	getToolGuidelines?: () => ReadonlyMap<string, readonly string[]>;
	/**
	 * Expose the `models` namespace to scripts, backed by the session's model registry
	 * (`ctx.modelRegistry`). Without it, `models` is not declared.
	 */
	models?: boolean;
	/**
	 * Persists `store()` writes as a session custom entry. Without it, writes last only for the
	 * current script; `load()` still reads entries already on the branch.
	 */
	appendEntry?: (customType: string, data: CodemodeStoreEntryData) => void;
	/** How the tool presents the loadout while active (the `codemode.mode` setting). Default: `on`. */
	getMode?: () => CodemodeMode;
	/**
	 * The direct tools active when the last `codemode` section was written. Mode `only` hides only these, since the
	 * section lists no other (a direct MCP server connecting meanwhile, a tool activated during a run). Unset or
	 * undefined: every active direct tool.
	 */
	getListedTools?: () => ReadonlySet<string> | undefined;
}

const TEXT_OUTPUT_SCHEMA: CodemodeJsonSchema = { type: "string" };

export const codemodeSchema = Type.Object({
	code: Type.String({
		description: "Raw JavaScript source.",
	}),
});

export type CodemodeToolInput = Static<typeof codemodeSchema>;

export type CodemodeNestedCallStatus = "running" | "ok" | "error" | "cancelled";

export interface CodemodeNestedCall {
	/** Tool call id of the nested call, `<codemode call id>/<n>`. */
	id: string;
	name: string;
	/** Compact JSON of the arguments, truncated for display. */
	args: string;
	status: CodemodeNestedCallStatus;
	durationMs?: number;
	/** Error text, truncated for display. */
	error?: string;
	/** Cost in USD of a `models.*` call that reported usage. */
	cost?: number;
}

export interface CodemodeToolDetails {
	calls: CodemodeNestedCall[];
	/** Temp file with the full text output, when the output was truncated. */
	fullOutputPath?: string;
}

export const codemodeToolSystemPromptContribution = {
	snippet: "Run JavaScript that calls other tools",
	guidelines: [
		"Use codemode to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls.",
	],
} as const;

/** The reference for scripts: globals, tool results, `store()`, the `models` API, and limits. */
export const CODEMODE_DOCS_PATH = join(getDocsPath(), "codemode.md");

/** The fixed part of the description; the details live in {@link CODEMODE_DOCS_PATH}. */
function describeScripts(models: boolean): string {
	const reference = `When a script does not work as described: ${CODEMODE_DOCS_PATH}.`;
	return models
		? `${CODEMODE_DESCRIPTION}\n\`models\`: classifiers and image generation, described in the same file. ${reference}`
		: `${CODEMODE_DESCRIPTION}\n${reference}`;
}

/**
 * What a script sees of a tool: its description followed by its prompt guidelines, which the system
 * prompt only has for declared tools. Tools without an output schema resolve to their text output.
 */
export function toCodemodeDeclaration(
	tool: Pick<AgentTool<any>, "name" | "description" | "parameters" | "outputSchema">,
	guidelines: readonly string[] = [],
): Omit<CodemodeTool, "execute"> {
	const bullets = guidelines.flatMap((guideline) => (guideline.trim() ? [`- ${guideline.trim()}`] : []));
	return {
		name: tool.name,
		description: bullets.length > 0 ? `${tool.description.trim()}\n\n${bullets.join("\n")}` : tool.description,
		inputSchema: tool.parameters as CodemodeJsonSchema,
		outputSchema: (tool.outputSchema as CodemodeJsonSchema | undefined) ?? TEXT_OUTPUT_SCHEMA,
	};
}

/** Tools a script may call: every given tool except the codemode tool itself. */
export function getCodemodeCallableTools(tools: readonly AgentTool<any>[]): AgentTool<any>[] {
	return tools.filter((tool) => tool.name !== CODEMODE_TOOL_NAME);
}

/**
 * The `codemode` prompt section: the namespaces of the tools scripts can call, one line each, and the names of the
 * other tools, with declarations within `budget` (estimated tokens). It lists the tools without `direct` exposure;
 * with mode `only` also the active `direct` tools, with their declarations whatever the budget, since requests leave
 * those out. Deferred tools are not named, but their namespaces are listed. Listed tools carry their prompt
 * guidelines, which the system prompt only has for declared tools. Listing by exposure, not by the active set, keeps
 * the section unchanged when `tool_search` loads a tool.
 */
export function createCodemodeSection(
	tools: readonly ToolInfo[],
	active: ReadonlySet<string>,
	mode: CodemodeMode,
	budget: number,
): string | undefined {
	const hidden = (tool: ToolInfo) => mode === "only" && tool.exposure === "direct" && active.has(tool.name);
	const listed = tools.filter((tool) => tool.exposure === "codemode" || tool.exposure === "deferred" || hidden(tool));
	const namespaces = new Map(
		listed.flatMap((tool) => (tool.namespace ? [[tool.namespace.name, tool.namespace] as const] : [])),
	);
	return codemodeSection(
		{
			tools: listed
				.filter((tool) => tool.exposure !== "deferred")
				.map((tool) => ({
					...toCodemodeDeclaration(tool, tool.promptGuidelines),
					namespace: tool.namespace?.name,
				})),
			namespaces: [...namespaces.values()],
		},
		budget,
		new Set(listed.filter(hidden).map((tool) => tool.name)),
	);
}

/**
 * The field names of an object schema, `{ output, exit_code, full_output_path? }`, with the fields of
 * object-typed fields `depth` levels deep: `{ content, structuredContent?: { results } }`, and the
 * value of `const` fields: `{ action: "start", id }`. Undefined for other schemas. Local `$ref`s resolve
 * against `root`.
 */
function describeFields(schema: unknown, root: CodemodeJsonSchema, depth: number): string | undefined {
	const resolved = followRef(schema, root);
	if (typeof resolved !== "object" || resolved === null) return undefined;
	const { type, properties, required } = resolved as Record<string, unknown>;
	if (type !== "object" || typeof properties !== "object" || properties === null) return undefined;
	const requiredNames = new Set(Array.isArray(required) ? required : []);
	const fields = Object.entries(properties).map(([name, field]) => {
		const constValue = (followRef(field, root) as Record<string, unknown> | null)?.const;
		const nested =
			constValue !== undefined
				? JSON.stringify(constValue)
				: depth > 0
					? describeFields(field, root, depth - 1)
					: undefined;
		return `${name}${requiredNames.has(name) ? "" : "?"}${nested ? `: ${nested}` : ""}`;
	});
	return `{ ${fields.join(", ")} }`;
}

/**
 * What a script call resolves to, in one line: `a string`, the field names of an object (see
 * {@link describeFields}), the field names of each object in a union, the rendered type when it
 * fits on one line, or a pointer to `api()` for anything longer. The full type of a large
 * schema would otherwise be sent with every request (#11501).
 */
function describeOutput(name: string, schema: CodemodeJsonSchema | undefined): string {
	const type = renderToolOutputType(schema);
	if (type === "string") return "a string";
	const fields =
		schema === undefined ? undefined : (describeFields(schema, schema, 1) ?? describeUnionFields(schema, schema));
	if (fields) return `\`${fields}\``;
	if (!type.includes("\n")) return `\`${type}\``;
	return `a value; \`await api(${JSON.stringify(name)})\` shows its type`;
}

/**
 * The field names of each variant of an `anyOf`/`oneOf` whose variants are all objects, joined by
 * `|`.
 */
function describeUnionFields(schema: unknown, root: CodemodeJsonSchema): string | undefined {
	const resolved = followRef(schema, root);
	if (typeof resolved !== "object" || resolved === null) return undefined;
	const { anyOf, oneOf } = resolved as Record<string, unknown>;
	const variants = anyOf ?? oneOf;
	if (!Array.isArray(variants) || variants.length === 0) return undefined;
	const described = variants.map((variant) => describeFields(variant, root, 0));
	return described.every((fields) => fields !== undefined) ? described.join(" | ") : undefined;
}

/**
 * The subschema the local `$ref` chain of `schema` names in `root`, so MCP output schemas that put their models in
 * `$defs` still show field names. Remote, missing, and cyclic references stop at the schema holding them.
 */
function followRef(schema: unknown, root: CodemodeJsonSchema): unknown {
	const seen = new Set<unknown>();
	let current = schema;
	while (typeof current === "object" && current !== null && !seen.has(current)) {
		const ref = (current as Record<string, unknown>).$ref;
		if (typeof ref !== "string") break;
		const target = resolveSchemaRef(ref, root);
		if (target === undefined) break;
		seen.add(current);
		current = target;
	}
	return current;
}

/**
 * A declared tool's description followed by how scripts call it and what the call resolves to. The
 * arguments are the tool's declared parameters, so they are not repeated.
 */
function describeScriptCall(tool: AgentTool<any>): string {
	return `${tool.description.trim()}\n\nCodemode: \`tools.${toCodemodeIdentifier(tool.name)}(args)\` resolves to ${describeOutput(tool.name, toCodemodeDeclaration(tool).outputSchema)}.`;
}

/**
 * How the codemode tool presents tools that are both declared and callable from scripts:
 * - `on`: their descriptions say how scripts call them; the `codemode` section lists only tools without `direct`
 *   exposure.
 * - `only`: requests leave out the declarations of active `direct` tools; the `codemode` section lists them.
 */
function prepareCodemodeLoadout(loadout: ToolLoadout, options: CodemodeToolOptions): ToolLoadoutChanges {
	const mode = options.getMode?.() ?? SETTINGS_DEFAULTS.codemode.mode;
	const callable = new Set(getCodemodeCallableTools(loadout.callable).map((tool) => tool.name));
	const declared = loadout.declared.filter((tool) => callable.has(tool.name));
	if (mode === "only") {
		const listed = options.getListedTools?.();
		return {
			hiddenDeclarations: declared
				.filter((tool) => loadout.getExposure(tool.name) === "direct" && (listed?.has(tool.name) ?? true))
				.map((tool) => tool.name),
		};
	}
	return { descriptions: Object.fromEntries(declared.map((tool) => [tool.name, describeScriptCall(tool)])) };
}

/** Script globals that list or look up tools and namespaces, which the script may then call by any name. */
const DISCOVERY_GLOBALS = /\b(api\s*\(|(searchTools|describeNamespace|describeTool|ALL_TOOLS)\b)/;

/**
 * The tools a script may call (`ToolDefinition.reachesTools`): every tool when it uses a discovery
 * global, else the words of its source with dotted chains joined by `__`, as the sandbox resolves
 * them, so `tools.mcp__docs__search`, `tools.mcp.docs.search` and `tools["mcp__docs__" + name]`
 * all name the `mcp__docs` namespace.
 */
function getScriptReach(code: unknown): "all" | readonly string[] {
	if (typeof code !== "string") return [];
	if (DISCOVERY_GLOBALS.test(code)) return "all";
	return (code.match(/\w+(?:\s*\.\s*\w+)*/g) ?? []).map((chain) => chain.replace(/\s*\.\s*/g, "__"));
}

export function createCodemodeToolDefinition(
	options: CodemodeToolOptions = {},
): ToolDefinition<typeof codemodeSchema, CodemodeToolDetails | undefined> {
	return {
		name: CODEMODE_TOOL_NAME,
		label: CODEMODE_TOOL_NAME,
		description: describeScripts(options.models === true),
		promptSnippet: codemodeToolSystemPromptContribution.snippet,
		promptGuidelines: [...codemodeToolSystemPromptContribution.guidelines],
		parameters: codemodeSchema,
		// Scripts must not start other scripts.
		exposure: "model-only",
		prepareLoadout: (loadout) => prepareCodemodeLoadout(loadout, options),
		reachesTools: (input) => getScriptReach(input.code),
		// Capable models write the script as raw text instead of a JSON-escaped string.
		constrainedSampling: { type: "grammar", variants: { openai_lark: CODEMODE_SOURCE_GRAMMAR } },
		// The sandbox (worker, QuickJS wasm) loads on the first call, not at startup.
		execute: async (toolCallId, params, signal, onUpdate, ctx) =>
			(await loadCodemodeExecutor()).executeCodemode(toolCallId, params, signal, onUpdate, ctx, options),
		...codemodeRenderers,
	};
}

/** Create the codemode tool as an AgentTool. The script can call whatever tools the agent loop provides. */
export function createCodemodeTool(options: CodemodeToolOptions = {}): TypeBoxAgentTool<typeof codemodeSchema> {
	const definition = createCodemodeToolDefinition(options);
	const tool = wrapToolDefinition(definition);
	Object.assign(tool, { promptSnippet: definition.promptSnippet, promptGuidelines: definition.promptGuidelines });
	return tool;
}

/**
 * What the model reads about code mode: the tool's fixed description (the script environment and `api()`, which looks
 * up APIs), and the `codemode` prompt section, which says what the tools the model is offered resolve to in scripts
 * and lists the namespaces of the other tools scripts can call, one line each, and the names of the other tools, with
 * declarations only within a token budget (none by default). Every
 * selected extension's namespace is listed whether or not it has tools yet, so the section stays the same when an
 * extension's deferred tools come and go (an MCP server connecting); the tool's description never changes.
 */
import type { CodemodeJsonSchema } from "@earendil-works/pi-codemode";
import { renderToolSample } from "@earendil-works/pi-codemode/declarations";
import {
	CODEMODE_DESCRIPTION,
	type DiscoveryCatalog,
	offeredToolsLine,
	codemodeSection as renderCodemodeSection,
} from "@earendil-works/pi-codemode/discovery";
import type { Agent, Extension, ToolNamespace, ToolRegistration } from "../harness/types.ts";
import { CODEMODE_INTERNAL_PREFIX, MODELS_DESCRIPTION } from "./models.ts";

/**
 * Default token budget of the tool declarations in the `codemode` section: none, so the section lists namespaces and
 * tool names, and scripts look up APIs with `api()`.
 */
export const DEFAULT_CODEMODE_INLINE_BUDGET = 0;

const TEXT_OUTPUT_SCHEMA: CodemodeJsonSchema = { type: "string" };

/** The code mode tool's description: the script environment and its globals, the same for every conversation. */
export function codemodeDescription(models: boolean): string {
	return models ? `${CODEMODE_DESCRIPTION}\n\n${MODELS_DESCRIPTION}` : CODEMODE_DESCRIPTION;
}

/** What a script sees of a tool: its declaration. Tools without an output schema resolve to their text output. */
export function declarationOf(tool: ToolRegistration): {
	name: string;
	description: string;
	inputSchema: CodemodeJsonSchema;
	outputSchema: CodemodeJsonSchema;
} {
	return {
		name: tool.name,
		description: tool.description,
		inputSchema: tool.parameters as CodemodeJsonSchema,
		outputSchema: (tool.structuredOutputSchema as CodemodeJsonSchema | undefined) ?? TEXT_OUTPUT_SCHEMA,
	};
}

/** `toolSample` of a tool: its description and TypeScript declaration. */
export function sampleOf(tool: ToolRegistration): string {
	return renderToolSample(declarationOf(tool));
}

/**
 * What `api()` and the other discovery globals answer from for `agent`: the tools its scripts can call, each in its
 * extension's namespace, and the namespaces its extensions declare. A subagent tool can hand a child
 * `discover(discoveryCatalog(agent), "api", namespaces)` so it starts with the APIs its task needs.
 */
export function discoveryCatalog(agent: Agent): DiscoveryCatalog {
	const namespaces = namespacesOf(agent.extensions);
	return {
		tools: agent.callable
			.filter((tool) => !tool.name.startsWith(CODEMODE_INTERNAL_PREFIX))
			.map((tool) => ({ ...declarationOf(tool), namespace: namespaces.get(tool.name)?.name })),
		namespaces: declaredNamespaces(agent.extensions),
	};
}

/**
 * The namespace of each tool the extensions bring, by tool name: its own `namespace`, else its extension's. A tool
 * several extensions name belongs to the first one's (with none when it and the first declare none).
 */
export function namespacesOf(extensions: readonly Extension[]): ReadonlyMap<string, ToolNamespace> {
	const namespaces = new Map<string, ToolNamespace>();
	const seen = new Set<string>();
	for (const extension of extensions)
		for (const tool of extension.tools ?? []) {
			if (seen.has(tool.name)) continue;
			seen.add(tool.name);
			const namespace = tool.namespace ?? extension.namespace;
			if (namespace !== undefined) namespaces.set(tool.name, namespace);
		}
	return namespaces;
}

/**
 * The namespaces the extensions declare, theirs and their tools' own, by name (the first declaration of a name wins),
 * sorted by name.
 */
export function declaredNamespaces(extensions: readonly Extension[]): readonly ToolNamespace[] {
	const byName = new Map<string, ToolNamespace>();
	const declare = (namespace: ToolNamespace | undefined) => {
		if (namespace !== undefined && !byName.has(namespace.name)) byName.set(namespace.name, namespace);
	};
	for (const { namespace, tools } of extensions) {
		declare(namespace);
		for (const tool of tools ?? []) declare(tool.namespace);
	}
	return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The `codemode` section: what the `offered` tools (offered to the model, callable by scripts too) resolve to in
 * scripts when that is not their text, which their declarations do not say (see `offeredToolsLine` of pi-codemode);
 * then the names of the `tools` scripts can call that have no namespace, then every namespace the selected
 * `extensions` declare, by name, one line each with its description, and tool declarations as far as `budget` allows
 * (see `codemodeSection` of pi-codemode). The text changes only with the namespaces and the tools. `undefined`
 * without any of them.
 */
export function codemodeSection(
	tools: readonly ToolRegistration[],
	extensions: readonly Extension[],
	budget: number,
	offered: readonly ToolRegistration[] = [],
): string | undefined {
	const namespaces = namespacesOf(extensions);
	const parts = [
		offeredToolsLine(offered.map(declarationOf)),
		renderCodemodeSection(
			{
				tools: tools.map((tool) => ({ ...declarationOf(tool), namespace: namespaces.get(tool.name)?.name })),
				namespaces: declaredNamespaces(extensions),
			},
			budget,
		),
	].filter((part) => part !== undefined);
	return parts.length === 0 ? undefined : parts.join("\n");
}

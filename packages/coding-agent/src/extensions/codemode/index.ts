/**
 * The `codemode` tool as an extension. The CLI loads it as a built-in extension; SDK users
 * add `createCodemodeExtension()` to their extension factories.
 *
 * `codemode` is registered inactive. Activate it with `--tools`, the `defaultTools` setting, or
 * `setActiveTools()`; the MCP extension activates it when MCP tools are only reachable from scripts.
 * While it is active, every prompt lists the tools and namespaces scripts can call in the `codemode`
 * section, as they are when the prompt starts, pending namespaces (`pi.registerPendingNamespace()`) as
 * connecting; pi appends the section when it changed.
 */

import type { ExtensionAPI, ExtensionFactory } from "../../core/extensions/types.ts";
import { SETTINGS_DEFAULTS } from "../../core/settings-defaults.ts";
import type { CodemodeMode } from "../../core/settings-manager.ts";
import { CODEMODE_TOOL_NAME, createCodemodeSection, createCodemodeToolDefinition } from "./tool.ts";

export interface CodemodeExtensionOptions {
	/** Overrides the `codemode.mode` setting. */
	mode?: CodemodeMode;
	/** Overrides the `codemode.inlineBudget` setting. */
	inlineBudget?: number;
	/** Expose the model catalog and classifiers to scripts as `models`. Default: `true`. */
	models?: boolean;
}

function readMode(pi: ExtensionAPI): CodemodeMode {
	return pi.getSettings().codemode?.mode === "only" ? "only" : SETTINGS_DEFAULTS.codemode.mode;
}

function readInlineBudget(pi: ExtensionAPI): number {
	const budget = pi.getSettings().codemode?.inlineBudget;
	return typeof budget === "number" && Number.isFinite(budget) && budget >= 0
		? budget
		: SETTINGS_DEFAULTS.codemode.inlineBudget;
}

export function createCodemodeExtension(options: CodemodeExtensionOptions = {}): ExtensionFactory {
	return (pi) => {
		const getMode = () => options.mode ?? readMode(pi);
		// The direct tools active when the last `codemode` section was written; undefined before the first.
		let listed: ReadonlySet<string> | undefined;
		pi.registerTool({
			...createCodemodeToolDefinition({
				appendEntry: (customType, data) => pi.appendEntry(customType, data),
				models: options.models ?? true,
				getPendingNamespaces: () => pi.getPendingNamespaces(),
				getToolNamespace: (name) => pi.getAllTools().find((tool) => tool.name === name)?.namespace,
				getToolGuidelines: () =>
					new Map(pi.getAllTools().map((tool) => [tool.name, tool.promptGuidelines ?? []] as const)),
				getMode,
				getListedTools: () => listed,
			}),
			defaultActive: false,
		});
		pi.on("before_agent_start", (event) => {
			const { sections } = event.systemPromptOptions;
			const active = new Set(pi.getActiveTools());
			const tools = pi.getAllTools();
			listed = new Set(
				tools.filter((tool) => tool.exposure === "direct" && active.has(tool.name)).map((tool) => tool.name),
			);
			const section = active.has(CODEMODE_TOOL_NAME)
				? createCodemodeSection(
						tools,
						pi.getPendingNamespaces(),
						active,
						getMode(),
						options.inlineBudget ?? readInlineBudget(pi),
					)
				: undefined;
			if (section) sections[CODEMODE_TOOL_NAME] = section;
			else delete sections[CODEMODE_TOOL_NAME];
		});
	};
}

export default createCodemodeExtension();

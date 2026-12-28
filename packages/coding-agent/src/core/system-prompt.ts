/**
 * System prompt construction and project context loading
 */

import { getSystemMessageText } from "@earendil-works/pi-ai";
import { getDocsPath, getExamplesPath, getReadmePath } from "../config.ts";
import { formatSkillsForPrompt, type Skill } from "./skills.ts";

export interface BuildSystemPromptOptions {
	/** Custom system prompt (replaces the default prefix). */
	customPrompt?: string;
	/** Exact full prompt replacement set by a before_agent_start handler. */
	forceSystemPrompt?: string;
	/** Tools to include in prompt. Default: [read, bash, edit, write]. */
	selectedTools?: string[];
	/**
	 * Selected tools whose declarations requests leave out (`prepareLoadout` hidden declarations).
	 * They are reachable only through another tool, so the tool list and rules leave them out too.
	 */
	hiddenTools?: string[];
	/** Optional one-line tool snippets keyed by tool name. */
	toolSnippets?: Record<string, string>;
	/** Guideline bullets contributed by each tool, keyed by tool name. */
	toolGuidelines?: Record<string, string[]>;
	/** Additional guideline bullets appended to the default system prompt rules. */
	promptGuidelines?: string[];
	/** Text appended from user configuration before project context, skills, and cwd. */
	appendSystemPrompt?: string;
	/** Additional XML-wrapped prompt sections keyed by tag name. */
	sections?: Record<string, string>;
	/**
	 * Model the prompt is sent to, rendered as the `model` section. Agent sessions set it from the
	 * request's model, so it follows model switches.
	 */
	model?: SystemPromptModel;
	/** Working directory. */
	cwd: string;
	/** Pre-loaded context files. */
	contextFiles?: Array<{ path: string; content: string }>;
	/** Pre-loaded skills. */
	skills?: Skill[];
}

/** Identity of the model a system prompt is sent to. */
export interface SystemPromptModel {
	id: string;
	name: string;
	provider: string;
}

export type NormalizedBuildSystemPromptOptions = BuildSystemPromptOptions & {
	selectedTools: string[];
	hiddenTools: string[];
	toolSnippets: Record<string, string>;
	toolGuidelines: Record<string, string[]>;
	promptGuidelines: string[];
	appendSystemPrompt: string;
	sections: Record<string, string>;
	contextFiles: Array<{ path: string; content: string }>;
	skills: Skill[];
};

/**
 * Ordered system prompt sections, keyed by name. `preamble` is untagged text; every other
 * section is wrapped in a tag of the same name so the model can match later updates to it.
 * These become `SystemMessage.sections` in the transcript.
 */
export type SystemPromptSections = Record<string, string>;

const SYSTEM_PROMPT_SECTION_NAME = /^[a-z][a-z0-9_-]*$/;
/** Normalize prompt input into the mutable, collection-complete shape exposed to extensions. */
export function normalizeBuildSystemPromptOptions(input: BuildSystemPromptOptions): NormalizedBuildSystemPromptOptions {
	return {
		customPrompt: input.customPrompt,
		forceSystemPrompt: input.forceSystemPrompt,
		selectedTools: [...(input.selectedTools ?? ["read", "bash", "edit", "write"])],
		hiddenTools: [...(input.hiddenTools ?? [])],
		toolSnippets: { ...(input.toolSnippets ?? {}) },
		toolGuidelines: Object.fromEntries(
			Object.entries(input.toolGuidelines ?? {}).map(([name, guidelines]) => [name, [...guidelines]]),
		),
		promptGuidelines: [...(input.promptGuidelines ?? [])],
		appendSystemPrompt: input.appendSystemPrompt ?? "",
		sections: { ...(input.sections ?? {}) },
		model: input.model ? { ...input.model } : undefined,
		cwd: input.cwd,
		contextFiles: (input.contextFiles ?? []).map((file) => ({ ...file })),
		skills: (input.skills ?? []).map((skill) => ({ ...skill })),
	};
}

function renderProjectContext(contextFiles: Array<{ path: string; content: string }>): string {
	return [
		"Project-specific instructions and guidelines:",
		...contextFiles.map(
			({ path, content }) => `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
		),
	].join("\n\n");
}

const BASH_FILE_OPERATION_RULE = "Use bash for file operations like ls, rg, find";
const POWERSHELL_FILE_OPERATION_RULE = "Use PowerShell for file operations like listing, searching, and finding files";
const BOTH_SHELLS_FILE_OPERATION_RULE =
	"Use bash or PowerShell for file operations like listing, searching, and finding files";

function buildRules(
	selectedTools: string[],
	toolGuidelines: Record<string, string[]>,
	promptGuidelines: string[],
): string {
	const rules: string[] = [];
	const seen = new Set<string>();
	const addRule = (rule: string): void => {
		const normalized = rule.trim();
		if (!normalized || seen.has(normalized)) return;
		seen.add(normalized);
		rules.push(normalized);
	};

	const hasBash = selectedTools.includes("bash");
	const hasPowerShell = selectedTools.includes("powershell");
	const hasGrep = selectedTools.includes("grep");
	const hasFind = selectedTools.includes("find");
	const hasLs = selectedTools.includes("ls");

	if ((hasBash || hasPowerShell) && !hasGrep && !hasFind && !hasLs) {
		if (hasBash && hasPowerShell) {
			addRule(BOTH_SHELLS_FILE_OPERATION_RULE);
		} else if (hasPowerShell) {
			addRule(POWERSHELL_FILE_OPERATION_RULE);
		} else {
			addRule(BASH_FILE_OPERATION_RULE);
		}
	}

	for (const name of selectedTools) {
		for (const rule of toolGuidelines[name] ?? []) addRule(rule);
	}
	for (const rule of promptGuidelines) addRule(rule);
	addRule("Be concise in your responses");
	addRule("Show file paths clearly when working with files");
	return rules.map((rule) => `- ${rule}`).join("\n");
}

function renderModel({ id, name, provider }: SystemPromptModel): string {
	const details = name === id ? `provider: ${provider}` : `id: ${id}, provider: ${provider}`;
	return `You are powered by the model ${name} (${details}).`;
}

/** Build the ordered, independently replaceable sections of the structured system prompt. */
export function buildSystemPromptSections(input: BuildSystemPromptOptions): SystemPromptSections {
	const options = normalizeBuildSystemPromptOptions(input);
	const {
		customPrompt,
		selectedTools,
		hiddenTools,
		toolSnippets,
		toolGuidelines,
		promptGuidelines,
		appendSystemPrompt,
		sections: customSections,
		model,
		cwd,
		contextFiles,
		skills,
	} = options;

	for (const name of Object.keys(customSections)) {
		if (!SYSTEM_PROMPT_SECTION_NAME.test(name) || name === "preamble") {
			throw new Error(`Invalid system prompt section name: ${name}`);
		}
	}

	const declaredTools = selectedTools.filter((name) => !hiddenTools.includes(name));
	const promptSections: Record<string, string> = {};
	if (customPrompt) {
		promptSections.preamble = customPrompt;
	} else {
		promptSections.preamble =
			"You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.";
		const visibleTools = declaredTools.filter((name) => !!toolSnippets[name]);
		const tools =
			visibleTools.length > 0 ? visibleTools.map((name) => `- ${name}: ${toolSnippets[name]}`).join("\n") : "(none)";
		promptSections.tools = `${tools}\n\nAdditional tools may be available.`;
		promptSections.rules = buildRules(declaredTools, toolGuidelines, promptGuidelines);
		promptSections.docs = `Pi documentation (read only when the user asks about the harness itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: ${getReadmePath()}
- Additional docs: ${getDocsPath()}
- Examples: ${getExamplesPath()} (extensions, custom tools, SDK)
- When reading pi docs or examples, resolve docs/... under Additional docs and examples/... under Examples, not the current working directory
- When asked about: extensions (docs/extensions.md, examples/extensions/), themes (docs/themes.md), skills (docs/skills.md), prompt templates (docs/prompt-templates.md), TUI components (docs/tui.md), keybindings (docs/keybindings.md), SDK integrations (docs/sdk.md), custom providers (docs/custom-provider.md), adding models (docs/models.md), packages (docs/packages.md), environment variables (docs/environment-variables.md), MCP servers (docs/mcp.md), codemode scripts and non-LLM models such as classifiers and image models (docs/codemode.md)
- Before implementing harness changes, read the relevant docs and examples in full, following related cross-references.`;
	}

	if (appendSystemPrompt) promptSections.addendum = appendSystemPrompt;
	if (contextFiles.length > 0) promptSections.project_context = renderProjectContext(contextFiles);
	// A hidden reader is still reachable through another tool, so skills stay but the hint names no tool.
	const readers = ["read", "bash"] as const;
	const skillFileReadTool =
		readers.find((tool) => declaredTools.includes(tool)) ??
		(readers.some((tool) => selectedTools.includes(tool)) ? "indirect" : undefined);
	if (skillFileReadTool && skills.length > 0) {
		const skillsPrompt = formatSkillsForPrompt(skills, skillFileReadTool).trim();
		if (skillsPrompt) promptSections.skills = skillsPrompt;
	}
	// Some models (Qwen4) reason far less on agent turns when the prompt does not name them.
	if (model) promptSections.model = renderModel(model);
	promptSections.cwd = cwd.replace(/\\/g, "/");
	for (const [name, content] of Object.entries(customSections)) {
		if (content) promptSections[name] = content;
	}

	const sections: SystemPromptSections = { preamble: promptSections.preamble };
	for (const [name, content] of Object.entries(promptSections)) {
		if (name !== "preamble") sections[name] = `<${name}>\n${content}\n</${name}>`;
	}
	return sections;
}

export interface ProjectHiddenToolSectionsOptions {
	/** Names of tools whose declarations requests leave out. */
	hiddenTools: readonly string[];
	/** Names of tools still declared to the model (hidden tools excluded). */
	declaredTools: readonly string[];
	/** Guideline bullets contributed by each tool, keyed by tool name. */
	toolGuidelines?: Record<string, readonly string[]>;
	/** Additional guideline bullets appended to the default system prompt rules. */
	promptGuidelines?: readonly string[];
}

/**
 * Remove hidden tool declarations from prompt sections recorded before the loadout hid them.
 * The tool list drops their entries, rules drop their guideline bullets (unless a declared tool or
 * prompt guideline carries the same bullet), and the skills hint names no hidden file reader.
 */
export function projectHiddenToolSections(
	sections: Record<string, string | null>,
	options: ProjectHiddenToolSectionsOptions,
): Record<string, string | null> {
	const hidden = new Set(options.hiddenTools);
	if (hidden.size === 0) return sections;

	const hiddenPrefixes = [...hidden].map((name) => `- ${name}:`);
	const hiddenGuidelines = new Set<string>();
	const visibleGuidelines = new Set<string>();
	const addGuidelines = (target: Set<string>, names: Iterable<string>): void => {
		for (const name of names) {
			for (const guideline of options.toolGuidelines?.[name] ?? []) {
				const trimmed = guideline.trim();
				if (trimmed) target.add(trimmed);
			}
		}
	};
	addGuidelines(hiddenGuidelines, hidden);
	addGuidelines(visibleGuidelines, options.declaredTools);
	for (const guideline of options.promptGuidelines ?? []) {
		const trimmed = guideline.trim();
		if (trimmed) visibleGuidelines.add(trimmed);
	}

	const projectTools = (section: string): string =>
		section
			.split("\n")
			.filter((line) => !hiddenPrefixes.some((prefix) => line.startsWith(prefix)))
			.join("\n");

	const projectRules = (section: string): string => {
		const lines: string[] = [];
		for (const line of section.split("\n")) {
			if (!line.startsWith("- ")) {
				lines.push(line);
				continue;
			}
			const rule = line.slice(2).trim();
			if (hiddenGuidelines.has(rule) && !visibleGuidelines.has(rule)) continue;
			if (rule === BOTH_SHELLS_FILE_OPERATION_RULE) {
				const hideBash = hidden.has("bash");
				const hidePowerShell = hidden.has("powershell");
				if (hideBash && hidePowerShell) continue;
				if (hideBash) {
					lines.push(`- ${POWERSHELL_FILE_OPERATION_RULE}`);
					continue;
				}
				if (hidePowerShell) {
					lines.push(`- ${BASH_FILE_OPERATION_RULE}`);
					continue;
				}
			} else if (
				(rule === BASH_FILE_OPERATION_RULE && hidden.has("bash")) ||
				(rule === POWERSHELL_FILE_OPERATION_RULE && hidden.has("powershell"))
			) {
				continue;
			}
			lines.push(line);
		}
		return lines.join("\n");
	};

	const readHint = "Use the read tool to load a skill's file when the task matches its description.";
	const bashHint = "Use bash to load a skill's file when the task matches its description.";
	const genericHint = "Load a skill's file when the task matches its description.";
	const projectSkills = (section: string): string => {
		const declared = new Set(options.declaredTools);
		return section
			.split("\n")
			.map((line) => {
				if (line === readHint && hidden.has("read")) {
					return declared.has("bash") ? bashHint : genericHint;
				}
				if (line === bashHint && hidden.has("bash")) {
					return declared.has("read") ? readHint : genericHint;
				}
				return line;
			})
			.join("\n");
	};

	let changed = false;
	const projected: Record<string, string | null> = {};
	for (const [name, value] of Object.entries(sections)) {
		let next = value;
		if (value !== null) {
			if (name === "tools") next = projectTools(value);
			else if (name === "rules") next = projectRules(value);
			else if (name === "skills") next = projectSkills(value);
		}
		if (next !== value) changed = true;
		projected[name] = next;
	}
	return changed ? projected : sections;
}

/**
 * The complete prompt state for `input`. A forced prompt is opaque and lives in `content`
 * with no sections; otherwise `content` is empty and the structured sections carry the prompt.
 */
export function buildSystemPromptState(input: BuildSystemPromptOptions): {
	content: string;
	sections?: SystemPromptSections;
} {
	if (input.forceSystemPrompt !== undefined) return { content: input.forceSystemPrompt };
	return { content: "", sections: buildSystemPromptSections(input) };
}

/** Build the system prompt text, rendered exactly as the transcript's system message replays it. */
export function buildSystemPrompt(input: BuildSystemPromptOptions): string {
	return getSystemMessageText({ role: "system", ...buildSystemPromptState(input), timestamp: 0 });
}

/**
 * Diff the sections the model currently has (replayed from the transcript, so never null)
 * against the desired ones. Returns a `SystemMessage.sections` patch, or undefined when
 * nothing changed.
 */
export function diffSystemPromptSections(
	previous: Record<string, string | null>,
	current: SystemPromptSections,
): Record<string, string | null> | undefined {
	const patch: Record<string, string | null> = {};
	for (const [name, text] of Object.entries(current)) {
		if (previous[name] !== text) patch[name] = text;
	}
	for (const name of Object.keys(previous)) {
		if (current[name] === undefined) patch[name] = null;
	}
	return Object.keys(patch).length > 0 ? patch : undefined;
}

import { type AssistantMessage, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { CODEMODE_SOURCE_GRAMMAR } from "@earendil-works/pi-codemode/source";
import {
	defineExtension,
	defineTool,
	type Extension,
	MemoryStorage,
	type ToolNamespace,
	type ToolRegistration,
} from "@earendil-works/pi-durable";
import { num, obj, str } from "@earendil-works/pi-schema";
import { describe, expect, it } from "vitest";
import { createCodemodeExtension } from "../src/codemode/codemode.ts";
import { codemodeDescription, codemodeSection, namespacesOf } from "../src/codemode/describe.ts";
import { allEntries, chatSetup, openChat } from "./chat-support.ts";
import { context } from "./session-support.ts";

function tool(name: string, description: string, extra: Partial<ToolRegistration> = {}): ToolRegistration {
	return defineTool({
		name,
		description,
		parameters: obj({ path: str({ description: "File path" }) }),
		execute: async () => ({ output: [] }),
		...extra,
	});
}

const GITHUB: ToolNamespace = {
	name: "mcp__github",
	description: "GitHub MCP server",
	instructions: "Pass repositories as owner/name.",
};

/** An extension bringing `tools`, in `namespace` when given. */
function extension(name: string, tools: ToolRegistration[], namespace?: ToolNamespace): Extension {
	return defineExtension({ name, tools, ...(namespace ? { namespace } : {}) });
}

describe("code mode description and section", () => {
	it("keeps the tool description the same for every conversation", () => {
		const text = codemodeDescription(false);
		expect(text).toContain("`await tools.<name>(args)`");
		expect(text).toContain("`return await api(...)`");
		expect(text).not.toContain("searchTools");
		expect(text).not.toContain("`models`");
		expect(codemodeDescription(true)).toContain("`models`");
	});

	it("puts a tool in its extension's namespace; the first extension naming a tool wins", () => {
		const issues = tool("list_issues", "List issues.");
		const shared = tool("read", "Read a file.");
		const map = namespacesOf([extension("coding", [shared]), extension("github", [issues, shared], GITHUB)]);
		expect(map.get("list_issues")).toBe(GITHUB);
		// `read` came first from an extension without a namespace: ungrouped.
		expect(map.has("read")).toBe(false);
		expect(
			namespacesOf([extension("github", [issues, shared], GITHUB), extension("coding", [shared])]).get("read"),
		).toBe(GITHUB);
	});

	it("puts a tool in its own namespace over its extension's, and lists the tools' namespaces too", () => {
		const SLACK: ToolNamespace = { name: "mcp__slack", description: "Slack MCP server" };
		const issues = tool("list_issues", "List issues.", { namespace: GITHUB });
		const channels = tool("list_channels", "List channels.", { namespace: SLACK });
		const other = tool("other", "Another tool.");
		const extensions = [extension("mcp", [issues, channels, other], { name: "mcp", description: "MCP" })];
		const map = namespacesOf(extensions);
		expect(map.get("list_issues")).toBe(GITHUB);
		expect(map.get("list_channels")).toBe(SLACK);
		expect(map.get("other")?.name).toBe("mcp");
		const section = codemodeSection([issues, channels, other], extensions, 0)!;
		expect(section).toContain("- mcp__github: GitHub MCP server");
		expect(section).toContain("- mcp__slack: Slack MCP server");
	});

	it("lists each namespace in one line, then the names of the other tools", () => {
		const read = tool("read", "Read a file.");
		const issues = tool("list_issues", "List issues.");
		const section = codemodeSection(
			[read, issues],
			[extension("coding", [read]), extension("github", [issues], GITHUB)],
			0,
		)!;
		expect(section).toBe(
			'Tools scripts can call: read\nNamespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:\n- mcp__github: GitHub MCP server',
		);
	});

	it("with a budget, lists ungrouped tools first, then each namespace's line, then its declarations", () => {
		const read = tool("read", "Read a file.");
		const issues = tool("list_issues", "List issues.");
		const section = codemodeSection(
			[read, issues],
			[extension("coding", [read]), extension("github", [issues], GITHUB)],
			3000,
		)!;
		expect(section).toContain("### `read`\nRead a file.");
		expect(section).toContain("read(args: {");
		expect(section).toContain("- mcp__github: GitHub MCP server");
		// Instructions only through api() and describeNamespace().
		expect(section).not.toContain("owner/name");
		expect(section).not.toContain("Tools scripts can call:");
		expect(section.indexOf("### `read`")).toBeLessThan(section.indexOf("- mcp__github"));
		expect(section.indexOf("- mcp__github")).toBeLessThan(section.indexOf("### `list_issues`"));
		expect(section).toContain("Promise<string>");
	});

	it("starts with what offered tools resolve to in scripts, saying nothing of those that resolve to text", () => {
		const read = tool("read", "Read a file.");
		const bash = tool("bash", "Run a command.", { structuredOutputSchema: obj({ output: str(), exitCode: num() }) });
		const extensions = [extension("coding", [read, bash])];
		expect(codemodeSection([], extensions, 0, [read, bash])).toBe(
			"In scripts, the tools you are offered resolve to text, except: `tools.bash()` to `{ output, exitCode }`.",
		);
		expect(codemodeSection([], extensions, 0, [read])).toBeUndefined();
	});

	it("lists a namespace without tools, and nothing without tools and namespaces", () => {
		const section = codemodeSection([], [extension("github", [], GITHUB)], 0)!;
		expect(section).toContain("- mcp__github: GitHub MCP server");
		expect(codemodeSection([], [extension("coding", [])], 3000)).toBeUndefined();
	});

	it("keeps the section identical before and after a namespace's (deferred) tools appear", () => {
		const read = tool("read", "Read a file.");
		const before = codemodeSection([read], [extension("coding", [read]), extension("github", [], GITHUB)], 0);
		// The server connected: its tools are installed, deferred, and callable by scripts.
		const issues = tool("list_issues", "List issues.", { deferred: true });
		const extensions = [extension("coding", [read]), extension("github", [issues], GITHUB)];
		// The section's caller passes the non-deferred callable tools (deferred ones are found with api()).
		const after = codemodeSection([read], extensions, 0);
		expect(after).toBe(before);
	});

	it("lists what fits the budget, every namespace before any is complete, with no counts in headings", () => {
		const github = Array.from({ length: 30 }, (_, index) => tool(`tool${index}`, "x".repeat(200)));
		const read = tool("read", "Read a file.");
		const extensions = [extension("coding", [read]), extension("github", github, GITHUB)];
		const section = codemodeSection([read, ...github], extensions, 400)!;
		expect(section).toContain("### `read`");
		expect(section).toContain("- mcp__github: GitHub MCP server");
		expect(section).not.toContain("tool29");
		expect(section).not.toContain("not listed)");
	});

	it("renders the section from the conversation's extensions and callable tools into the system prompt", async () => {
		const setup = chatSetup();
		setup.registry.install(createCodemodeExtension({ sandbox: new CodemodeSandbox() }));
		const bash = tool("bash", "Run a command.", { structuredOutputSchema: obj({ output: str(), exitCode: num() }) });
		setup.registry.install({
			name: "tools",
			tools: [tool("read", "Read a file."), bash, tool("grep", "Search files.", { callers: ["tools"] })],
		});
		setup.registry.install({
			name: "mcp:github",
			namespace: GITHUB,
			tools: [
				tool("list_issues", "List issues.", { callers: ["tools"] }),
				tool("get_issue", "Get an issue.", { deferred: true }),
			],
		});
		setup.faux.setResponses([fauxAssistantMessage([fauxText("hi")]) as AssistantMessage]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const system = (await allEntries(root)).find((entry) => entry.kind === "pi.system")!;
		const sections = (system.model![0] as { sections?: Record<string, string> }).sections!;
		expect(sections.codemode).toBe(
			'<codemode>\nIn scripts, the tools you are offered resolve to text, except: `tools.bash()` to `{ output, exitCode }`.\nTools scripts can call: grep\nNamespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:\n- mcp__github: GitHub MCP server\n</codemode>',
		);
		// The model is offered `read` and `bash` already, but not what `bash` resolves to in scripts; deferred tools are
		// found with api(); `list_issues` is in its namespace; the code mode tool itself is not callable from scripts.
		// The tool declaration carries the script grammar; pi-ai applies it only for models that support it.
		const tools = (system.model![0] as { toolsAdded?: { name: string; constrainedSampling?: unknown }[] })
			.toolsAdded!;
		expect(tools.find((candidate) => candidate.name === "codemode")?.constrainedSampling).toEqual({
			type: "grammar",
			variants: { openai_lark: CODEMODE_SOURCE_GRAMMAR },
		});
		await harness.close(context);
	});
});

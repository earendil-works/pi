import { describe, expect, it } from "vitest";
import {
	codemodeSection,
	type DiscoveryCatalog,
	type DiscoveryGlobal,
	type DiscoveryTool,
	discover,
	namedNamespaces,
	offeredToolsLine,
} from "../src/discovery.ts";

describe("discover", () => {
	const content = {
		title: "McpContent",
		type: "object",
		properties: { type: { enum: ["text", "image"] }, text: { type: "string" } },
		required: ["type"],
	};
	const result = (structured: Record<string, unknown>) => ({
		type: "object",
		properties: { content: { type: "array", items: content }, structuredContent: structured },
		required: ["content"],
	});
	const catalog: DiscoveryCatalog = {
		namespaces: [
			{ name: "mcp__github", description: "GitHub", instructions: "Repositories are owner/name." },
			{ name: "billing", description: "Invoices", aliases: ["money"] },
		],
		tools: [
			{
				name: "mcp__github__get_release",
				namespace: "mcp__github",
				description: "Get the latest release of a repository. Drafts are left out.",
				inputSchema: {
					type: "object",
					properties: { repo: { type: "string", description: "Repository, e.g. octo/cat." } },
					required: ["repo"],
				},
				outputSchema: result({
					type: "object",
					properties: {
						tag: { type: "string" },
						author: { type: "object", properties: { login: { type: "string" } } },
					},
				}),
			},
			{
				name: "mcp__github__list_issues",
				namespace: "mcp__github",
				description: "List issues of a repository.",
				inputSchema: {
					type: "object",
					properties: { repo: { type: "string" }, state: { enum: ["open", "closed"] } },
				},
				outputSchema: result({}),
			},
			{
				name: "list_invoices",
				namespace: "billing",
				description: "List invoices of an account.\nPages hold 10; pass next_cursor for the next page.",
				inputSchema: {
					type: "object",
					properties: { account: { type: "string", description: "Account slug" } },
					required: ["account"],
				},
				outputSchema: { type: "object", properties: { amount: { type: "integer", description: "Cents" } } },
			},
			{
				name: "read",
				description: "Read a file.",
				inputSchema: { type: "object", properties: { path: { type: "string" } } },
			},
		],
	};
	const api = (...args: unknown[]) => discover(catalog, "api", args) as string;

	it("shows a small namespace whole, under its header, in any spelling", () => {
		const text = api("GitHub");
		expect(text).toBe(api("mcp__github"));
		expect(text).toContain("// mcp__github\n// Repositories are owner/name.");
		expect(text).toContain("// Get the latest release of a repository. Drafts are left out.");
		expect(text).toContain(
			"tools.mcp__github__get_release(args: { repo: string /* Repository, e.g. octo/cat */ }): Promise<{ content: McpContent[]; structuredContent?: { tag?: string; author?: { login?: string } } }>;",
		);
		// A titled type is declared once per answer.
		expect(text.match(/type McpContent = /g)).toHaveLength(1);
		expect(api("money")).toContain("tools.list_invoices(");
	});

	it("shows a large namespace as an index of its tool names", () => {
		const many: DiscoveryCatalog = {
			namespaces: [{ name: "big" }],
			tools: Array.from({ length: 300 }, (_, index) => ({
				name: `big__tool_${index}`,
				namespace: "big",
				description: `Tool number ${index} does a thing with a long description of what exactly it does.`,
				inputSchema: { type: "object", properties: { id: { type: "string" } } },
			})),
		};
		const text = discover(many, "api", ["big"]) as string;
		expect(text).toMatch(
			/^\/\/ big\n\/\/ 300 tools, called as tools\.big__<name>\(args\)\. Signatures, several names at once: api\("tool_0", "tool_1"\); search: api\(\{ query: "what you want to do", namespace: "big" \}\)\.\ntool_0, tool_1, /,
		);
		// An object that is neither a search nor a namespace says what api() takes.
		expect(discover(many, "api", [{ tool: "tool_7" }])).toBe(
			"// api() takes tool and namespace names, { query, namespace?, limit? } and { namespace }",
		);
		expect(discover(many, "api", ["tool_7"])).toContain("tools.big__tool_7(");
	});

	it("shows tools by name with their whole description and field notes", () => {
		const text = api("billing.list_invoices");
		expect(text).toBe(api("list_invoices"));
		expect(text).toContain("// List invoices of an account.\n// Pages hold 10; pass next_cursor for the next page.");
		expect(text).toContain("Promise<{ amount?: number /* Cents */ }>");
	});

	it("never shows a titled type with less detail than a use asks for", () => {
		const note = `The item's name, ${"long ".repeat(40)}end.`;
		const item = { title: "Item", type: "object", properties: { name: { type: "string", description: note } } };
		const shop: DiscoveryCatalog = {
			namespaces: [],
			tools: [
				{
					name: "shop_create",
					description: "Create an item.",
					inputSchema: { type: "object", properties: { item } },
				},
			],
		};
		// The search hit shows short notes; the tool asked for by name in the same answer shows them whole.
		const text = discover(shop, "api", [{ query: "create item" }, "shop_create"]) as string;
		expect(text).toContain(`${note.slice(0, -1)} */`);
	});

	it("finds a tool by its name within its namespace, and every tool a spelling fits", () => {
		const tool = (name: string) => ({ name, namespace: "notes", description: `${name}.` });
		const notes: DiscoveryCatalog = {
			namespaces: [{ name: "notes" }],
			tools: [tool("notes__list"), tool("notes__read")],
		};
		const find = (name: string) => discover(notes, "api", [name]) as string;
		for (const name of ["notes.list", "Notes/list", "notes__list", "list"]) {
			expect(find(name)).toBe("// notes\n// notes__list.\ntools.notes__list(args: unknown): Promise<unknown>;");
		}
		// The tool a spelling names by its full name wins: `tools.notes.list()` calls `notes__list`, not `list`.
		const withList = discover({ ...notes, tools: [...notes.tools, tool("list")] }, "api", ["notes.list"]) as string;
		expect(withList).toContain("tools.notes__list(");
		expect(withList).not.toContain("tools.list(");
		// A bare name that fits tools of several namespaces shows them all.
		const books = { name: "books__list", namespace: "books", description: "books__list." };
		const shelves: DiscoveryCatalog = {
			namespaces: [...notes.namespaces, { name: "books" }],
			tools: [...notes.tools, books],
		};
		const both = discover(shelves, "api", ["list"]) as string;
		expect(both).toContain("tools.notes__list(");
		expect(both).toContain("tools.books__list(");
		// `_` is no separator: `notes.list` does not name `notes_list`.
		const single = { ...notes, tools: [tool("notes_list")] };
		expect(discover(single, "api", ["notes.list"])).toContain('// no namespace or tool named "notes.list"');
	});

	it("searches, showing the first hits as signatures and the rest one line each", () => {
		const text = api({ query: "repository issues release invoices file" });
		expect(text).toContain('// best matches for "repository issues release invoices file"');
		expect(text).toContain('// full signatures: api("<name>")');
		expect(text).toMatch(/\n\w+\([a-z?, ]*\) — /);
		expect(api("latest release")).toContain('// no namespace or tool named "latest release"; searching instead');
		expect(api({ namespace: "billing" })).toBe(api("billing"));
		// A search within a namespace small enough to show whole shows it whole.
		expect(api({ query: "invoices", namespace: "billing" })).toBe(api("billing"));
		expect(api({ query: "x", namespace: "nope" })).toBe('// no namespace named "nope"');
	});

	it("shows a search hit's short description whole", () => {
		expect(api({ query: "invoices account", limit: 1 })).toContain(
			"// List invoices of an account.\n// Pages hold 10; pass next_cursor for the next page.",
		);
	});

	it("outlines outputs in search hits", () => {
		const text = api({ query: "latest release", limit: 1 });
		expect(text).toContain("structuredContent?: { tag?: string; author?: {…} }");
	});

	it("leaves the namespace's own text out when searching within it", () => {
		// Every github tool shares the word "repositories" of the instructions; within the namespace it decides nothing.
		const found = discover(catalog, "searchTools", ["drafts", { namespace: "github" }]) as { name: string }[];
		expect(found.map((tool) => tool.name)).toEqual(["mcp__github__get_release"]);
		expect(discover(catalog, "searchTools", ["owner name", { namespace: "github" }])).toEqual([]);
	});

	it("keeps answering searchTools(), describeTool() and describeNamespace()", () => {
		expect(discover(catalog, "describeTool", ["read"])).toContain("codemode tool declaration:");
		expect(discover(catalog, "describeTool", ["nope"])).toBeUndefined();
		expect(discover(catalog, "describeNamespace", ["money"])).toEqual({
			name: "billing",
			description: "Invoices",
			tools: ["list_invoices"],
		});
		expect(() => discover(catalog, "searchTools", [1])).toThrow("searchTools() expects a query string");
	});
});

describe("codemodeSection", () => {
	const tool = (name: string, description: string, namespace?: string): DiscoveryTool => ({
		name,
		description,
		inputSchema: { type: "object", properties: {} },
		outputSchema: { type: "string" },
		...(namespace ? { namespace } : {}),
	});
	const catalog: DiscoveryCatalog = {
		tools: [
			tool("read_notes", "Read notes."),
			...["a", "b", "c"].map((suffix) => tool(`mcp__github__${suffix}`, `GitHub ${suffix}.`, "mcp__github")),
			tool("mcp__docs__search", "Search docs.", "mcp__docs"),
			tool("mcp__docs__long", "Long ".repeat(200), "mcp__docs"),
		],
		namespaces: [
			{ name: "mcp__github", description: "GitHub server", instructions: "Long usage guide." },
			{ name: "mcp__docs" },
		],
	};

	it("lists tool names and namespaces, without instructions, with a zero budget", () => {
		expect(codemodeSection(catalog, 0)).toBe(
			'Tools scripts can call: read_notes\nNamespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:\n- mcp__docs\n- mcp__github: GitHub server',
		);
	});

	it("fills the budget round-robin, cheapest first", () => {
		// Each small declaration costs about 42 tokens: one tool per group, then one more.
		const section = codemodeSection(catalog, 170) ?? "";
		expect(section).toContain("### `read_notes`");
		expect(section).not.toContain("Tools scripts can call:");
		expect(section).toContain("- mcp__docs\n\n### `mcp__docs__search`");
		expect(section).not.toContain("### `mcp__docs__long`");
		expect(section).toContain("- mcp__github: GitHub server\n\n### `mcp__github");
		expect(codemodeSection(catalog, 170)).toBe(section);
	});

	it("shortens namespace descriptions to fit, keeping every name", () => {
		const many: DiscoveryCatalog = {
			tools: [],
			namespaces: Array.from({ length: 100 }, (_, index) => ({ name: `ns${index}`, description: "x".repeat(400) })),
		};
		const lines = (codemodeSection(many, 0) ?? "").split("\n").slice(1);
		expect(lines).toHaveLength(100);
		expect(lines.join("\n").length).toBeLessThanOrEqual(4096);
		expect(lines[99]).toMatch(/^- ns99: x+…$/);
	});

	it("marks a pending namespace without tools as connecting, in the section, api() and searches", () => {
		const note = "connecting: its tools are not listed yet; a call to one by name waits for it";
		const pending: DiscoveryCatalog = {
			tools: [tool("mcp__docs__search", "Search.", "mcp__docs")],
			namespaces: [
				{ name: "mcp__blender", description: "Blender", pending: true },
				// Pending with a tool already there: not marked.
				{ name: "mcp__docs", pending: true },
			],
		};
		const section = codemodeSection(pending, 0) ?? "";
		expect(section).toContain(`- mcp__blender (${note}): Blender`);
		expect(section).toMatch(/^- mcp__docs$/m);
		expect(discover(pending, "api", ["mcp__blender"])).toBe(`// mcp__blender (${note})`);
		expect(discover(pending, "api", [{ query: "search" }])).toContain(
			"// not searched, still connecting: mcp__blender; look again in a later script, or call a tool by name",
		);
	});

	it("names the namespaces a lookup reads, not those a search across namespaces would", () => {
		const named = (global: DiscoveryGlobal, args: unknown[]) =>
			namedNamespaces(catalog, global, args).map((namespace) => namespace.name);
		expect(named("api", ["docs", "mcp__docs__search", { query: "q" }])).toEqual(["mcp__docs"]);
		expect(named("api", [{ query: "q", namespace: "github" }])).toEqual(["mcp__github"]);
		expect(named("api", ["Docs.Search"])).toEqual(["mcp__docs"]);
		expect(named("api", ["search the docs"])).toEqual([]);
		expect(named("searchTools", ["q"])).toEqual([]);
		expect(named("searchTools", ["q", { namespace: "docs" }])).toEqual(["mcp__docs"]);
		expect(named("describeTool", ["mcp__docs__search"])).toEqual(["mcp__docs"]);
		expect(named("describeNamespace", ["GitHub"])).toEqual(["mcp__github"]);
	});

	it("shows inline tools whatever the budget, and nothing for an empty catalog", () => {
		const section = codemodeSection(catalog, 0, new Set(["mcp__docs__long"])) ?? "";
		expect(section).toContain("- mcp__docs\n\n### `mcp__docs__long`");
		expect(section).not.toContain("### `mcp__docs__search`");
		expect(codemodeSection({ tools: [], namespaces: [] }, 1000)).toBeUndefined();
	});
});

describe("offeredToolsLine", () => {
	const mcpResult = {
		type: "object",
		properties: { content: { type: "array" }, structuredContent: {}, isError: { type: "boolean" } },
		required: ["content"],
	};

	it("names the script call and result of tools that do not resolve to text, sharing entries of the same shape", () => {
		const line = offeredToolsLine([
			{ name: "read", outputSchema: { type: "string" } },
			{
				name: "bash",
				outputSchema: {
					type: "object",
					properties: { output: { type: "string" }, exitCode: { type: "number" } },
					required: ["output", "exitCode"],
				},
			},
			{ name: "mcp__billing__list_invoices", outputSchema: mcpResult },
			{ name: "mcp__dev-radius__search", outputSchema: mcpResult },
		]);
		expect(line).toBe(
			"In scripts, the tools you are offered resolve to text, except: `tools.bash()` to `{ output, exitCode }`; `tools.mcp__billing__list_invoices()`, `tools.mcp__dev_radius__search()` to `{ content, structuredContent?, isError? }`.",
		);
	});

	it("says nothing when every tool resolves to text", () => {
		expect(offeredToolsLine([{ name: "edit", outputSchema: { type: "string" } }])).toBeUndefined();
		expect(offeredToolsLine([])).toBeUndefined();
	});
});

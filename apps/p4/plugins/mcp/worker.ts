// The mcp plugin on a session's worker: the MCP servers' tools in code mode, named as pi names MCP tools (the one
// exception to the harness's naming rule, names.md). Every MCP server the agents hold with Use gives one tool per tool
// it lists, `mcp__<server>__<tool>` (pi-mcp's `createMcpToolName`: everything but letters, digits and `_` as `_`, a
// hash after a name too long), in a namespace of its own, `mcp__<server>`, with the server's one-line summary and its
// instructions, naming the server's thing (its row's `toolsIn`). `<server>` is the server's name; of servers whose
// names give the same, the nearest keeps it and each other one gets a short hash of its id after it, stable whatever
// else is held; two tools whose names would meet both get pi-mcp's hash, whatever the listing's order. A tool's
// parameters are its input schema (behind code mode only: no model API reads it), its answer the server's
// `CallToolResult`. A rename, a new listing or new instructions give the part again. A call goes through the server's
// thing (`call`, Use), checked again: it waits out `loading`, then runs only while the reference is live, grants Use,
// and the server still lists the tool.
import { createHash } from "node:crypto";
import {
	type Context,
	defineFacet,
	forbidden,
	type JsonValue,
	type NativeWatchable,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	type CallToolResult,
	createMcpResultSchema,
	createMcpToolName,
	type HarnessTool,
	type HeldThing,
	mcpServerSummary,
	normalizeMcpInputSchema,
	type ToolNamespace,
	thingHarness,
	toMcpModelContent,
} from "@earendil-works/p4/v1/worker";
import { againWhen } from "@earendil-works/p4/v1/worker/harness";
import { McpServerKind, type McpTool } from "./contract.ts";

/** An MCP server the agents hold. */
type Held = HeldThing<typeof McpServerKind>;

/** A held server with Use: the thing, its reference with Use, and its part of the tool names. */
type Server = {
	readonly held: Held;
	readonly use: NonNullable<ReturnType<typeof withUse>>;
	readonly part: string;
};

export default defineFacet((_host, self) => {
	thingHarness(self, McpServerKind, (things) => {
		const servers = serversOf(things);
		if (servers.length === 0) return {};
		const listed = servers.flatMap((server) => {
			const schemas = server.use.inputSchemas.value;
			return server.use.tools.value.flatMap((tool) => {
				const schema = schemas[tool.name];
				return isObject(schema) ? [{ server, tool, schema, plain: createMcpToolName(server.part, tool.name) }] : [];
			});
		});
		// A name two tools would share (`a-b` and `a_b`) gets pi-mcp's hash for both, whatever the listing's order: a
		// relisting never hands a script's name to another tool.
		const shared = new Set<string>();
		const seen = new Set<string>();
		for (const { plain } of listed) (seen.has(plain) ? shared : seen).add(plain);
		const namespaces = new Map(servers.map((server) => [server, namespaceOf(server)] as const));
		const tools = listed.map(({ server, tool, schema, plain }) => {
			const name = shared.has(plain) ? createMcpToolName(server.part, tool.name, () => true) : plain;
			return mcpTool(server, tool, name, namespaces.get(server)!, schema);
		});
		const followed: NativeWatchable<unknown>[] = servers.flatMap(({ held, use }) => [
			held.ref.name,
			use.inputSchemas,
			use.instructions,
		]);
		// A server's name, its schemas (made anew at each listing, with its tools) and its instructions, compared by
		// identity: a change gives the part again.
		return { tools, again: againWhen(followed, (value) => value) };
	});
});

/** `held`'s reference with Use, while it is live and grants it. */
function withUse(held: Held) {
	return withTicks(held.ref, "use");
}

/**
 * The held servers with Use, each with its part of the tool names: its name as a name part; of servers whose names give
 * the same part, the nearest (held last) keeps it, each other one gets a short hash of its id after it, longer while
 * that would be another server's part (one named `Fake_066d1e`), so no two servers share a namespace.
 */
function serversOf(things: readonly Held[]): Server[] {
	const using = things.flatMap((held) => {
		// Offered by the grant as published (`granted`), read through the reference while it has Use now.
		const use = held.granted.has("use") ? withUse(held) : undefined;
		return use === undefined ? [] : [{ held, use, plain: namePart(held.ref.name.value) }];
	});
	const nearest = new Map(using.map(({ held, plain }) => [plain, held.thing] as const));
	const taken = new Set(nearest.keys());
	return using.map(({ held, use, plain }) => {
		if (nearest.get(plain) === held.thing) return { held, use, part: plain };
		const hash = createHash("sha256").update(held.thing).digest("hex");
		let length = 6;
		while (taken.has(`${plain}_${hash.slice(0, length)}`)) length += 2;
		const part = `${plain}_${hash.slice(0, length)}`;
		taken.add(part);
		return { held, use, part };
	});
}

/**
 * A server's name as a name part: everything but letters and digits as `_`, as pi names MCP tools, one `_` at most in
 * a row and none at the ends (a `__` would read as the namespace's end), at most `MAX_PART` characters (a tool's name
 * keeps its namespace whole when pi-mcp shortens it to 64).
 */
function namePart(name: string): string {
	const part = name
		.replace(/[^A-Za-z0-9]+/g, "_")
		.replace(/^_|_$/g, "")
		.slice(0, MAX_PART)
		.replace(/_$/, "");
	return part === "" ? "server" : part;
}

/** The longest server part of a tool's name. */
const MAX_PART = 30;

/** The longest summary a server's namespace shows, as in pi. */
const MAX_SUMMARY_CHARS = 250;

/** `server`'s namespace: `mcp__<server>`, its name and one-line summary, and its instructions. */
function namespaceOf({ held, use, part }: Server): ToolNamespace {
	const instructions = use.instructions.value;
	const summary = [...mcpServerSummary(undefined, instructions)];
	const line =
		summary.length <= MAX_SUMMARY_CHARS
			? summary.join("")
			: `${summary
					.slice(0, MAX_SUMMARY_CHARS - 1)
					.join("")
					.trimEnd()}…`;
	const name = held.ref.name.value;
	return {
		name: `mcp__${part}`,
		description: line === "" ? `The MCP server "${name}".` : `The MCP server "${name}": ${line}`,
		...(instructions === "" ? {} : { instructions }),
	};
}

/** Whether `value`, a server's JSON, is a JSON object (trust boundary: what the server listed). */
function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Tool `tool` of `server` as a tool behind code mode, named `name` in `namespace`: its parameters the tool's input
 * schema, its call through the server's thing (checked again at the call), its answer the server's result.
 */
function mcpTool(
	{ held, use }: Server,
	tool: McpTool,
	name: string,
	namespace: ToolNamespace,
	schema: Record<string, unknown>,
): HarnessTool {
	const server = held.ref.name.value;
	const output = use.outputSchemas.value[tool.name];
	return {
		name,
		namespace,
		thing: held.thing,
		description: tool.description.trim() || tool.title.trim() || `The MCP tool ${tool.name} of ${server}.`,
		parameters: normalizeMcpInputSchema(schema),
		// The tool's own output schema types its `structuredContent` for scripts (a server's JSON: an object, or none).
		structuredOutputSchema: createMcpResultSchema(isObject(output) ? output : undefined),
		execute: async (args, _api, context) => {
			// Loading (a link down a moment, a reload) says nothing about access: the call waits until it settles; in every
			// other state but live the grant is only its last value: refused.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			const use = held.ref.state.value.kind === "live" ? withUse(held) : undefined;
			if (use === undefined) throw forbidden(`mcp: the tools of MCP server "${server}" are no longer given here`);
			// A call the model emitted before the server listed other tools: refused once the tool is gone.
			if (use.inputSchemas.value[tool.name] === undefined) {
				throw forbidden(`mcp: MCP server "${server}" no longer lists the tool ${tool.name}`);
			}
			// Durable checked `args` against `parameters`, an object schema; its type can't follow a runtime schema.
			const called = await use.call({ tool: tool.name, arguments: args as Record<string, unknown> }, context);
			// The server's answer to `tools/call`, as pi-mcp's client gave it (its result schema checked it).
			const result = called as CallToolResult;
			const content = await toMcpModelContent(server, result);
			if (result.isError === true && !content.some((block) => block.type === "text" && block.text.trim() !== "")) {
				content.push({ type: "text", text: `The MCP tool ${server}/${tool.name} failed.` });
			}
			const { _meta: _dropped, ...whole } = result;
			return {
				output: content,
				isError: result.isError === true,
				// The result arrived as JSON; its types are interfaces, without the index signature `JsonValue` asks for.
				structuredOutput: whole as unknown as JsonValue,
			};
		},
	};
}

/** Waits until `state` leaves `loading`; rejects only with `context`'s abort reason. */
async function settled(state: Held["ref"]["state"], context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}

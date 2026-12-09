// The mcp plugin on a session's worker: the MCP servers' tools in code mode. Every MCP server the agents hold with Use
// gives one tool per tool it lists, behind code mode in the kind's namespace (`pi__mcp__server`), named after the
// server and the tool (`pi__mcp__server__<server>_<tool>`: kebab-case words of the server's name and the tool's, a
// short hash after one that two would share), its parameters the tool's input schema (one model APIs refuse is left
// out), its answer the server's `CallToolResult`. The tools list is followed, not only the grant: the part's `again`
// gives the part again when a server lists other tools. A call goes through the server's thing (`call`, Use), checked
// again: it waits out `loading`, then runs only while the reference is live and grants Use.

import { createHash } from "node:crypto";
import {
	agentTool,
	type Context,
	defineFacet,
	forbidden,
	type JsonValue,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	againWhen,
	type CallToolResult,
	createMcpResultSchema,
	type HarnessTool,
	type HeldThing,
	isMcpInputSchemaDeclarable,
	normalizeMcpInputSchema,
	thingHarness,
	toMcpModelContent,
} from "@earendil-works/p4/v1/worker";
import { McpServerKind, type McpTool } from "./contract.ts";

/** An MCP server the agents hold. */
type Held = HeldThing<typeof McpServerKind>;

/** A server's tool to offer: its server, its name there, and the verb it is installed under. */
type Offered = { readonly held: Held; readonly server: string; readonly tool: McpTool; readonly verb: string };

export default defineFacet((_host, self) => {
	thingHarness(self, McpServerKind, (things) => {
		const using = things.filter((held) => held.granted.has("use"));
		const uses = using.flatMap((held) => {
			const use = withTicks(held.ref, "use");
			return use === undefined ? [] : [{ held, use }];
		});
		if (uses.length === 0) return {};
		const offered = verbsOf(
			uses.flatMap(({ held, use }) => use.tools.value.map((tool) => ({ held, server: held.ref.name.value, tool }))),
		);
		const schemas = new Map(uses.map(({ held, use }) => [held.thing, use.inputSchemas.value]));
		return {
			description: "The tools of the MCP servers this session may use: one tool per tool of each server.",
			instructions:
				"Each tool is named after its MCP server and the server's own tool name (`<server>_<tool>`), and takes " +
				"the arguments that tool's input schema says. A tool answers the server's result: its `content` blocks " +
				"and, when the server gives one, `structuredContent`; `isError` says the tool failed.",
			tools: offered.flatMap((entry) => {
				const schema = schemas.get(entry.held.thing)?.[entry.tool.name];
				return isObject(schema) && isMcpInputSchemaDeclarable(schema) ? [mcpTool(entry, schema)] : [];
			}),
			// Each server's schemas, made anew at each listing (with its tools), compared by identity: a new listing gives
			// the part again.
			again: againWhen(
				uses.map(({ use }) => use.inputSchemas),
				(value) => value,
			),
		};
	});
});

/**
 * Each tool with its verb: the kebab-case words of its server's name and its own, starting with a letter; a verb two
 * tools would share gets a short hash of its server and tool after it, so no verb depends on the list's order.
 */
function verbsOf(tools: readonly Omit<Offered, "verb">[]): Offered[] {
	const plain = tools.map(({ server, tool }) => {
		const words = `${kebab(server)}-${kebab(tool.name)}`;
		return /^[a-z]/.test(words) ? words : `mcp-${words}`;
	});
	const counts = new Map<string, number>();
	for (const verb of plain) counts.set(verb, (counts.get(verb) ?? 0) + 1);
	return tools.map((entry, at) => {
		const verb = plain[at]!;
		if (counts.get(verb) === 1) return { ...entry, verb };
		const hash = createHash("sha256").update(`${entry.held.thing}\n${entry.tool.name}`).digest("hex").slice(0, 8);
		return { ...entry, verb: `${verb}-${hash}` };
	});
}

/** `text` as kebab-case words: lower-case letters and digits, one hyphen between words. */
function kebab(text: string): string {
	return (
		text
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "") || "tool"
	);
}

/** Whether `value`, a server's JSON, is a JSON object (trust boundary: what the server listed). */
function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Tool `tool` of server `held` as a tool behind code mode: its parameters the tool's input schema, its call through the
 * server's thing (checked again at the call), its answer the server's result.
 */
function mcpTool({ held, server, tool, verb }: Offered, schema: Record<string, unknown>): HarnessTool {
	const about = tool.description.trim() || tool.title.trim() || `The tool ${tool.name}.`;
	return {
		name: agentTool(McpServerKind.name, verb),
		description: `${about} (MCP server "${server}", its tool ${tool.name}.)`,
		parameters: normalizeMcpInputSchema(schema),
		structuredOutputSchema: createMcpResultSchema(undefined),
		execute: async (args, _api, context) => {
			// Loading (a link down a moment, a reload) says nothing about access: the call waits until it settles; in every
			// other state but live the grant is only its last value: refused.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`mcp: the tools of MCP server "${server}" are no longer given here`);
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

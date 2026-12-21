// The tools of the `mcp.json` files' servers in code mode (`fileTools`), named beside the MCP server things' tools.
// The server things name theirs first: a file server whose part a thing has gets a short hash of its name after it,
// stable whatever else runs. One namespace serves that name at every location; a call goes to the server at the calling
// conversation's location now: another location's server never answers for it.

import { forbidden } from "@earendil-works/pi-roam/v1";
import { conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import type { ToolNamespace } from "@earendil-works/pi-roam/v1/worker";
import type { HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { answerOf, hashedPart, isObject, namePart, namespaceOf, toolShape } from "./code-mode-tools.ts";
import type { FileServerRun } from "./file-server.ts";
import type { FileServers, PlacedRun } from "./file-servers.ts";
import type { ListedTool } from "./mcp-session.ts";

/** One tool of a server, before its name is final: its server's part, the tool's name there, and the tool once named. */
export type ToolEntry = {
	readonly part: string;
	readonly tool: string;
	readonly make: (name: string) => HarnessTool;
};

/** What `files`' servers give now: their tools, and the namespaces of those whose tools are still coming. */
export type FileTools = { readonly entries: readonly ToolEntry[]; readonly pending: readonly ToolNamespace[] };

/**
 * The tools of `files`' servers now, each a `ToolEntry`, and the pending namespaces, their parts chosen beside `taken`
 * (the server things' parts, which this adds the file servers' to).
 */
export function fileTools(files: FileServers, taken: Set<string>): FileTools {
	const groups = new Map<string, PlacedRun[]>();
	for (const placed of files.runs()) {
		if (placed.run.listing === undefined && !placed.run.starting) continue;
		const plain = namePart(placed.run.server.name);
		groups.set(plain, [...(groups.get(plain) ?? []), placed]);
	}
	// Every plain part is taken before any hash is chosen, so no hash lands on another file server's plain part.
	const plains = [...groups.keys()].filter((plain) => !taken.has(plain));
	const parts = new Map<string, string>();
	for (const plain of plains) parts.set(plain, plain);
	for (const plain of plains) taken.add(plain);
	for (const plain of groups.keys())
		if (!parts.has(plain)) parts.set(plain, hashedPart(plain, `file:${plain}`, taken));
	const entries: ToolEntry[] = [];
	const pending: ToolNamespace[] = [];
	for (const [plain, placed] of groups) {
		const listed = placed.filter(({ run }) => run.listing !== undefined);
		const part = parts.get(plain)!;
		if (listed.length > 0) entries.push(...groupEntries(files, plain, part, listed));
		else {
			const { server } = placed[0]!.run;
			pending.push({ ...namespaceOf(part, server.name, server.description, ""), pending: true });
		}
	}
	return { entries, pending };
}

/** The entries of the servers of name part `plain` (`placed`, each listed), named with `part`. */
function groupEntries(files: FileServers, plain: string, part: string, placed: readonly PlacedRun[]): ToolEntry[] {
	const first = placed[0]!.run;
	const namespace = namespaceOf(part, first.server.name, first.server.description, first.listing?.instructions ?? "");
	const declared = new Map<string, ListedTool>();
	for (const { run } of placed) {
		for (const tool of run.listing?.tools ?? []) if (!declared.has(tool.name)) declared.set(tool.name, tool);
	}
	return [...declared.values()].flatMap((tool): ToolEntry[] => {
		const schema = tool.inputSchema;
		if (!isObject(schema)) return [];
		const server = first.server.name;
		return [
			{
				part,
				tool: tool.name,
				make: (name) => ({
					name,
					namespace,
					...toolShape(server, tool, schema, tool.outputSchema),
					execute: async (args, api, context) => {
						const location = await files.harness?.location(conversationKey(api.conversationId), context);
						const run = location === undefined ? undefined : runOf(files, location, plain);
						if (location === undefined || run === undefined) {
							throw forbidden(
								`mcp: the MCP server "${server}" of mcp.json does not run where this conversation works${location === undefined ? "" : ` (${location.folder})`}`,
							);
						}
						// Listed at another location, this one's tools are still coming: its first attempt decides.
						if (run.starting) {
							await run.settled(context);
							// Withdrawn while it waited (a switch turned off, the location left): it answers no call.
							if (runOf(files, location, plain) !== run) {
								throw forbidden(
									`mcp: the MCP server "${server}" of mcp.json no longer runs where this conversation works`,
								);
							}
						}
						// A call the model emitted before the server listed other tools: refused once the tool is gone.
						if (!(run.listing?.tools ?? []).some((listed) => listed.name === tool.name)) {
							throw forbidden(`mcp: the MCP server "${server}" no longer lists the tool ${tool.name}`);
						}
						// Durable checked `args` against `parameters`, an object schema; its type can't follow a runtime schema.
						const called = await run.call(tool.name, args as Record<string, unknown>, context);
						return answerOf(run.server.name, tool.name, called);
					},
				}),
			},
		];
	});
}

/** The server of name part `plain` running at `location` now. */
function runOf(files: FileServers, location: Location, plain: string): FileServerRun | undefined {
	return files.runsAt(location).find((run) => namePart(run.server.name) === plain);
}

// The mcp plugin on a session's worker: the MCP servers' tools in code mode, from the MCP server things the agents hold
// and from the servers of `mcp.json` files, in one naming; and the kinds' own tools (`agent-tools.ts`,
// `files-agent-tools.ts`).
//
// Tools are named as pi names MCP tools (`mcp__<server>__<tool>`), the one exception to the harness's naming rule
// (names.md); a thing's `<server>` is its alias (its name unless set). Of servers whose aliases give the same, the
// nearest keeps it and each other one gets a short hash of its id, stable whatever else is held; a file server keeps its
// name's part unless a thing has it. Two tools whose names would meet both get pi-mcp's hash, whatever the listing's
// order.
//
// A tool's parameters are its input schema, behind code mode only: no model API reads it. A thing's call is checked
// again through the server's thing (`call`, Use): it runs only while the reference is live, grants Use, and the server
// still lists the tool. A server whose tools are still coming gives its namespace marked pending: a call waits until
// they are listed, or fails once the first attempt failed. The nearest MCP files thing held tells the file servers its
// switches and sign-ins (none held: none run); objects of their own give them the machine part's starter and fetcher,
// and the server's side of their sign-ins (`McpFileAuth`).

import {
	type Context,
	contribute,
	defineFacet,
	forbidden,
	type NativeWatchable,
	until,
	untilAborted,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { createMcpToolName, type ToolNamespace, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { MachineFetches, MachineProcesses } from "@earendil-works/pi-roam/v1/worker/environments";
import {
	againAll,
	againWhen,
	type CodeModeTool,
	type HarnessPart,
	type HeldThing,
	HeldThings,
	managedHeld,
	type OpenHarness,
	SessionHarness,
	switchedTools,
	switchesTools,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SERVERS, serverTools } from "./agent-tools.ts";
import { answerOf, hashedPart, isObject, namePart, namespaceOf, toolShape } from "./code-mode-tools.ts";
import { MCP_SERVER_SWITCHES, McpServerKind, McpServerToolsKind, type McpTool } from "./contract.ts";
import { McpFileAuth } from "./file-auth.ts";
import { serveFileReport } from "./file-report.ts";
import { FileServers } from "./file-servers.ts";
import { fileTools, type ToolEntry } from "./file-tools.ts";
import { FILES_TOOLS } from "./files-agent-tools.ts";
import { McpFilesKind } from "./files-kind.ts";
import { firstConnect } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpSettingsServers } from "./settings-servers.ts";

/** An MCP server the agents hold. */
type Held = HeldThing<typeof McpServerKind>;

/** A held server with Use: the thing, its reference with Use, and its part of the tool names. */
type Server = {
	readonly held: Held;
	readonly use: NonNullable<ReturnType<typeof withUse>>;
	readonly part: string;
};

export default defineFacet((host, self) => {
	// The facet's file servers (a reload's facet has its own): the parts read them, an object of their own follows the
	// open harness for them (a registry is read from an object's `self`).
	const files = new FileServers();
	thingHarness(self, McpServerKind, (things) => {
		const servers = serversOf(things);
		const taken = new Set(servers.map(({ part }) => part));
		const fromFiles = fileTools(files, taken);
		const entries = [...servers.flatMap(thingEntries), ...fromFiles.entries];
		// A name two tools would share (`a-b` and `a_b`) gets pi-mcp's hash for both, whatever the listing's order: a
		// relisting never hands a script's name to another tool.
		const plainOf = (entry: ToolEntry) => createMcpToolName(entry.part, entry.tool);
		const shared = new Set<string>();
		const seen = new Set<string>();
		for (const entry of entries) {
			const plain = plainOf(entry);
			(seen.has(plain) ? shared : seen).add(plain);
		}
		const tools = entries.map((entry) => {
			const plain = plainOf(entry);
			return entry.make(shared.has(plain) ? createMcpToolName(entry.part, entry.tool, () => true) : plain);
		});
		const followed: NativeWatchable<unknown>[] = servers.flatMap(({ held, use }) => [
			held.ref.name,
			use.alias,
			use.inputSchemas,
			use.instructions,
		]);
		// A server's name and alias, its schemas (made anew at each listing, with its tools) and its instructions,
		// compared by identity: a change gives the part again; so does a file server's start, stop or listing.
		const named = againWhen(followed, (value) => value);
		// A first connect that fails: the server's tools are no longer coming.
		const connected = againWhen(
			servers.map(({ use }) => use.status),
			(status) => firstConnect(status),
		);
		const again: NonNullable<HarnessPart["again"]> = (refresh) => {
			const stops = [named(refresh), connected(refresh), files.onTools(refresh)];
			return () => {
				for (const stop of stops) stop();
			};
		};
		// Ready once the file servers at the conversations' locations started and connected or failed once, at most 1 s
		// for the connects: a server slow to start gives its tools at a later request (`FileServers.ready`).
		const namespaces = [...servers.flatMap(pendingNamespace), ...fromFiles.pending];
		return { tools, namespaces, again, ready: (context) => files.ready(context) };
	});
	// The tools that set servers up, through the MCP server tools in effect (the servers' own tools, above, don't go with
	// them), and the mcp.json switches' (make, read, set).
	switchedTools(self, McpServerToolsKind, serverTools, SERVERS);
	switchesTools(self, McpServerToolsKind, {
		namespace: SERVERS,
		makes: "a server",
		names: MCP_SERVER_SWITCHES,
		seed: "MCP server tools",
	});
	thingTools(self, McpFilesKind, FILES_TOOLS);
	thingHarness(self, McpFilesKind, (things) => {
		// An `override` kind: the nearest held applies (held nearest last), the ones above it don't.
		const nearest = things.at(-1);
		const read = withTicks(nearest?.ref, "read");
		files.want(
			nearest === undefined || read === undefined
				? undefined
				: {
						thing: nearest.thing,
						switches: { machineFile: read.machineFile.value, projectFile: read.projectFile.value },
						signIns: read.signIns.value,
					},
		);
		const managed = managedHeld(things);
		if (read === undefined || managed.again === undefined) return managed;
		const changed = againWhen<unknown, unknown>([read.machineFile, read.projectFile, read.signIns], (value) => value);
		return { ...managed, again: againAll(managed.again, changed) };
	});
	serveFileReport(host, files);
	// The machine part's starter from an object of its own: a worker without the environments plugin (a test's) still
	// follows the locations, its servers' starts refused until a starter is there.
	contribute(host, mcpPlugin.id("file-starter"), (part) => {
		const starter = part.registry(MachineProcesses);
		const fetcher = part.registry(MachineFetches);
		part.onLive(async (ctx) => {
			files.attachStarter(() => starter.value);
			files.attachFetcher(() => fetcher.value);
			try {
				await untilAborted(ctx);
			} finally {
				files.attachStarter(undefined);
				files.attachFetcher(undefined);
			}
		});
	});
	// The sign-ins of the servers by URL, on the server, from an object of its own: held for the worker's life.
	contribute(host, mcpPlugin.id("file-auth"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const auth = part.get(McpFileAuth, { session: runtime.value.session });
		part.onLive(async (ctx) => {
			files.attachAuth(auth);
			try {
				await untilAborted(ctx);
			} finally {
				files.attachAuth(undefined);
			}
		});
	});
	// The Settings servers that replace entries by URL, on the server: their keys followed for the worker's life (none
	// known, `null`, until the first answer: no server by URL starts before it).
	contribute(host, mcpPlugin.id("settings-servers"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const settings = part.get(McpSettingsServers, { session: runtime.value.session });
		part.onLive(async (ctx) => {
			const keys = await settings.keys.watch(ctx);
			try {
				files.take(keys.value);
				keys.start(async (call) => {
					if (call.kind === "value") files.take(call.value);
				});
				await untilAborted(ctx);
			} finally {
				files.take(null);
				await keys.stop();
			}
		});
	});
	contribute(host, mcpPlugin.id("file-servers"), (part) => {
		const harnesses = part.registry(SessionHarness);
		const held = part.registry(HeldThings);
		part.onLive(async (ctx) => {
			let stop: (() => Promise<unknown>) | undefined;
			// Each harness the worker opens (a reload's new one): its locations followed, the earlier one's let go.
			const follow = async (open: OpenHarness | undefined) => {
				await stop?.();
				stop = undefined;
				files.attach(open);
				if (open === undefined) return files.sync({});
				const watch = await open.locations.watch(ctx);
				stop = () => watch.stop();
				files.sync(watch.value);
				watch.start(async (call) => {
					if (call.kind === "value") files.sync(call.value);
				});
			};
			const opened = await harnesses.watch(ctx);
			// What the agents hold changed: a machine's Work given or taken back changes where programs may run.
			const holding = await held.watch(ctx);
			try {
				opened.start(async () => follow(harnesses.value));
				holding.start(async () => files.refresh());
				await follow(harnesses.value);
				await untilAborted(ctx);
			} finally {
				await opened.stop();
				await holding.stop();
				await stop?.();
				await files.close();
			}
		});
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
		// The alias names the tools; `""` follows the thing's name.
		return use === undefined ? [] : [{ held, use, plain: namePart(use.alias.value || held.ref.name.value) }];
	});
	const nearest = new Map(using.map(({ held, plain }) => [plain, held.thing] as const));
	const taken = new Set(nearest.keys());
	return using.map(({ held, use, plain }) => ({
		held,
		use,
		part: nearest.get(plain) === held.thing ? plain : hashedPart(plain, held.thing, taken),
	}));
}

/** `server`'s namespace marked pending while its tools are still coming: none listed yet, on its first connect. */
function pendingNamespace({ held, use, part }: Server): ToolNamespace[] {
	if (use.tools.value.length > 0 || !firstConnect(use.status.value)) return [];
	return [{ ...namespaceOf(part, held.ref.name.value, "", use.instructions.value), pending: true }];
}

/** The tools `server` lists, each a `ToolEntry` (those whose input schema is no object left out). */
function thingEntries(server: Server): ToolEntry[] {
	const { held, use, part } = server;
	const namespace = namespaceOf(part, held.ref.name.value, "", use.instructions.value);
	const schemas = use.inputSchemas.value;
	return use.tools.value.flatMap((tool) => {
		const schema = schemas[tool.name];
		return isObject(schema)
			? [{ part, tool: tool.name, make: (name: string) => ({ ...mcpTool(server, tool, schema), name, namespace }) }]
			: [];
	});
}

/**
 * Tool `tool` of `server` as a tool behind code mode, but its name and namespace: its parameters the tool's input
 * schema, its call through the server's thing (checked again at the call), its answer the server's result.
 */
function mcpTool(
	{ held, use }: Server,
	tool: McpTool,
	schema: Record<string, unknown>,
): Omit<CodeModeTool, "name" | "namespace"> {
	const server = held.ref.name.value;
	return {
		thing: held.thing,
		...toolShape(server, tool, schema, use.outputSchemas.value[tool.name]),
		execute: async (args, _api, context) => {
			// Loading (a link down a moment, a reload) says nothing about access: the call waits until it settles; in
			// every other state but live the grant is only its last value: refused.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			const use = held.ref.state.value.kind === "live" ? withUse(held) : undefined;
			if (use === undefined) throw forbidden(`mcp: the tools of MCP server "${server}" are no longer given here`);
			// A call the model emitted before the server listed other tools: refused once the tool is gone.
			if (use.inputSchemas.value[tool.name] === undefined) {
				throw forbidden(`mcp: MCP server "${server}" no longer lists the tool ${tool.name}`);
			}
			// Durable checked `args` against `parameters`, an object schema; its type can't follow a runtime schema.
			const called = await use.call({ tool: tool.name, arguments: args as Record<string, unknown> }, context);
			return answerOf(server, tool.name, called);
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

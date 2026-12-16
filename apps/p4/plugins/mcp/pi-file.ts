// This Pi's `mcp.json` and its administrator's, kept as MCP server things (`keepThingsFrom`, target §4 "Kept things"):
// one `pi.mcp.server` per entry, in Pi, kept by this plugin from its layer. An entry is checked (`pi-file-config.ts`),
// its stdio folder placed on This device (an entry with one waits while This device isn't set up: its seed's arrival
// is a wake), and its input checked against the kind's before anything is written. A changed entry's thing keeps its
// id, roles and shares: its transport changes through `McpSignIns.setTransport`, the one writer, fenced by the file's
// generation (another address needs signing in again); the thing's name stays as people renamed it. Reasons never quote
// a value.

import {
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	isChordError,
	type JsonValue,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import {
	type KeptEntry,
	keepThingsFrom,
	keptEntry,
	type LayerEntry,
	type LayerValue,
	OneThing,
	Things,
} from "@earendil-works/p4/v1/server";
import { McpServerKind, type McpTransport } from "./contract.ts";
import { entryPointer } from "./file-entries.ts";
import { McpFile, placedTransport } from "./own.server.ts";
import { layerEntriesOf, type PiFileEntry } from "./pi-file-config.ts";
import { mcpPlugin } from "./plugin.ts";
import { McpSignIns } from "./sign-ins.ts";

/** This Pi's mcp.json as its schema reads it: the raw entries by name. */
type McpFileValue = { readonly mcpServers?: Readonly<Record<string, unknown>> };

/** Who places a file's stdio folder: the server (a file's servers are the Pi's). */
const SERVER = { kind: "server" } as const;

/** What a server kept from the file is made by: this plugin. */
const BY = { kind: "plugin", plugin: mcpPlugin.name } as const;

/** Keeps this Pi's and its administrator's mcp.json servers in step, for the host's life (the file's head). */
export function serveMcpPiFile(host: FacetHost<P4Principal>): void {
	contribute(host, mcpPlugin.id("keeper"), (self) => {
		const signIns = self.get(McpSignIns, {});
		const things = self.get(Things, {});
		// This Device's seeded id (`""` on a fresh Pi until it is made): a stdio folder needs it placed.
		const device = self.get(OneThing, { kind: ThisDevice.name }).thing;
		/** Entry `entry` of layer `layer` prepared: placed, its update the store's fenced write. */
		const prepared = async (
			name: string,
			entry: Extract<PiFileEntry, { kind: "server" }>,
			layer: LayerValue<McpFileValue, McpFileValue>["layer"],
			ctx: Ctx<P4Principal>,
			context: Context,
		): Promise<LayerEntry> => {
			const { transport } = entry.input;
			if (transport.kind === "stdio" && transport.folder !== undefined && device.value === "")
				return { kind: "waiting", reason: "This device isn't set up yet" };
			let placed: McpTransport;
			try {
				placed = await placedTransport(transport, await things.pi({}, context), SERVER, ctx, context);
			} catch (error) {
				// Cancelled by a newer state: the pass ends quietly.
				if (context.abortSignal?.aborted === true) throw error;
				return { kind: "refused", reason: placementReason(error) };
			}
			const kept: KeptEntry = keptEntry(McpServerKind, {
				key: name,
				name,
				input: entry.input,
				prepared: { transport: placed },
				layer,
				update: async (thing, generation, context) => {
					const writer = { kind: "keeper", keeper: mcpPlugin.name, file: McpFile.name, generation } as const;
					const result = await signIns.setTransport({ server: thing, transport: placed, writer }, context);
					// A live thing whose document is missing is no success: reported not applied.
					if (result === "gone") throw new Error("its stored data is missing");
				},
			});
			return entry.notApplied.length === 0
				? { kind: "entry", entry: kept }
				: {
						kind: "entry",
						entry: kept,
						note: `${entry.notApplied.join(" and ")} aren't applied to this Pi's servers`,
					};
		};
		keepThingsFrom(self, McpFile, {
			keeper: mcpPlugin.name,
			reporter: mcpPlugin.id("keeper"),
			kinds: [McpServerKind.name],
			dependencies: [device],
			by: async () => BY,
			pointer: entryPointer,
			rawEntries: ({ value }) => rawOf(value),
			entries: async (read, ctx, context) => {
				const entries = new Map<string, LayerEntry>();
				for (const [name, entry] of layerEntriesOf(rawOf(read.value)))
					entries.set(
						name,
						entry.kind === "server" ? await prepared(name, entry, read.layer, ctx, context) : entry,
					);
				return entries;
			},
		});
	});
}

/** A layer's raw entries by name. */
function rawOf(value: McpFileValue): Readonly<Record<string, JsonValue>> {
	// The file's reader parsed it from JSON: its raw subtrees are JSON.
	return (value.mcpServers ?? {}) as Readonly<Record<string, JsonValue>>;
}

/** Why a folder couldn't be placed, value-free: the refusal's message key, never its text (it may quote the path). */
function placementReason(error: unknown): string {
	const key = isChordError(error)
		? (error.details as { readonly message?: { readonly key?: unknown } } | undefined)?.message?.key
		: undefined;
	return typeof key === "string"
		? `its folder can't be used on This device (${key})`
		: "its folder can't be used on This device";
}

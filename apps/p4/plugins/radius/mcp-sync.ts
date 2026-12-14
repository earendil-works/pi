// Radius's MCP server the plugin keeps in Pi (`McpSync`, server code of this plugin only; how it is kept:
// `kept-thing.ts`): an MCP server (the mcp plugin's kind) named "radius", made by this plugin at Radius's MCP address,
// signed in through the Pi's sign-in to Radius: the plugin's sign-in source (`McpSignInSources`, "pi.radius"), whose
// requests carry the sign-in's fresh token and whose address is the gateway's `/mcp`, so the token goes nowhere else.
// Its deletion reaches the plugin through the source (`gone`). Made under the key `pi.radius.mcp` (qualified: the kind is
// the mcp plugin's), it comes back under the same id when it is made again.

import { bool, contribute, type FacetHost, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { McpServerId, McpServerKind } from "@earendil-works/p4/v1/mcp";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { McpSignInSources } from "@earendil-works/p4/v1/server/mcp";
import { RadiusAccess } from "./contract.server.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

/** The MCP sync: whether it is `on`, `setOn` (answered once Pi follows it), and `gone` (the server was deleted). */
export const McpSync = radiusPlugin.local("mcp-sync", {
	version: 1,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		gone: method(obj({ thing: McpServerId })),
	},
});

/** The switch, and where the plugin's MCP server is. */
const Served = radiusPlugin.document("mcp-server", {
	schema: Kept,
	version: 1,
	initial: FIRST_KEPT,
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** The plugin's sign-in source's name. */
const SOURCE = "pi.radius";

/** What the plugin names its MCP server (its tools' names start `mcp__radius__`). */
const NAME = "radius";

/**
 * The key the plugin's MCP server is made under: its id derives from it (`thingIdFor`). Qualified with the plugin's name:
 * the kind is the mcp plugin's, and another maker of it may keep one under a key of its own.
 */
export const MCP_KEY = radiusPlugin.id("mcp");

/** Radius's MCP address at gateway `gateway`. */
function mcpUrl(gateway: string): string {
	return `${gateway.replace(/\/+$/, "")}/mcp`;
}

/** Serves `McpSync` on `host`, and contributes the plugin's sign-in source. */
export function serveMcpSync(host: FacetHost<P4Principal>): void {
	host.serve(McpSync, (_params, self) => {
		const things = self.get(Things, {});
		const access = self.registry(RadiusAccess);
		const keeping = keepOne(self, self.document(Served), "MCP server", async (ctx) => {
			const gateway = access.value?.gateway;
			// A pass makes one only while connected.
			if (gateway === undefined) return undefined;
			const workspace = await things.pi({}, ctx);
			const input = { transport: { kind: "http" as const, url: mcpUrl(gateway) }, source: SOURCE };
			const by = { kind: "plugin", plugin: radiusPlugin.name } as const;
			return (await makeThing(things, McpServerKind, { workspace, name: NAME, input, by, key: MCP_KEY }, ctx)).thing;
		});
		return {
			on: keeping.on,
			setOn: ({ on }, ctx) => keeping.setOn(on, ctx),
			gone: ({ thing }, ctx) => keeping.gone(thing, ctx),
		};
	});
	contribute(host, radiusPlugin.id("mcp-source"), (object) => {
		const access = object.registry(RadiusAccess);
		const sync = object.get(McpSync, {});
		object.contribute(McpSignInSources, [
			{
				source: SOURCE,
				maker: radiusPlugin.name,
				label: messages.message("mcpSource"),
				signedOut: messages.message("mcpSignedOut"),
				url: () => (access.value === undefined ? undefined : mcpUrl(access.value.gateway)),
				token: async (context) => access.value?.token(context),
				changes: access,
				gone: async (server, ctx) => {
					await sync.gone({ thing: server }, ctx);
				},
			},
		]);
	});
}

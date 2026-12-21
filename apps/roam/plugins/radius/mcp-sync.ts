// Radius's MCP server the plugin keeps in Pi (`McpSync`): an MCP server named "radius", signed in through the Pi's
// sign-in to Radius (the sign-in source "pi.radius"). The source's address is the gateway's `/mcp`, so the sign-in's
// token goes nowhere else. Made under the qualified key `pi.radius.mcp` (the kind is the mcp plugin's), it comes back
// under the same id when made again. The source gives no address and no token while the account's `tools` switch is
// off or a lock on the account is being applied or held closed (`effectsOpen`): a kept server restored while its
// removal waits isn't usable meanwhile.

import { bool, contribute, type FacetHost, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { McpServerId, McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { effectsOpen, LockedKeeps, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { McpSignInSources } from "@earendil-works/pi-roam/v1/server/mcp";
import { RadiusAccess } from "./contract.server.ts";
import { RadiusAccount } from "./contract.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

/**
 * The MCP sync: whether it is `on`, `setOn` (answered once Pi follows it), `writeSwitch` (answered once written, Pi
 * following after), and `gone` (the server was deleted).
 */
export const McpSync = radiusPlugin.local("mcp-sync", {
	version: 1,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		writeSwitch: method(obj({ on: bool() })),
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
export function serveMcpSync(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(McpSync, (_params, self) => {
		const things = self.get(Things, {});
		const access = self.registry(RadiusAccess);
		const keeping = keepOne(self, self.document(Served), "tools", McpServerKind.name, "MCP server", async (ctx) => {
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
			writeSwitch: ({ on }, ctx) => keeping.writeSwitch(on, ctx),
			gone: ({ thing }, ctx) => keeping.gone(thing, ctx),
		};
	});
	contribute(host, radiusPlugin.id("mcp-source"), (object) => {
		const access = object.registry(RadiusAccess);
		const sync = object.get(McpSync, {});
		// The access while the server may be used: the `tools` switch on and no lock on the account being applied or
		// held closed; a change of any of the three is a change of the source.
		const open = effectsOpen(object, RadiusAccount.name);
		const usable = () => (sync.on.value && open.value ? access.value : undefined);
		const changes = object.writable(0);
		const changed = () => changes.set(changes.value + 1);
		object.on(access, changed);
		object.on(sync.on, changed);
		object.on(open, changed);
		object.contribute(McpSignInSources, [
			{
				source: SOURCE,
				maker: radiusPlugin.name,
				label: messages.message("mcpSource"),
				signedOut: messages.message("mcpSignedOut"),
				url: () => {
					const now = usable();
					return now === undefined ? undefined : mcpUrl(now.gateway);
				},
				token: async (context) => usable()?.token(context),
				changes,
				gone: async (server, ctx) => {
					await sync.gone({ thing: server }, ctx);
				},
			},
		]);
	});

	// While the account's `tools` switch is locked on, its server is kept: device policy refuses its removal, and a
	// removal or archive of a workspace holding it, until the lock goes (target §4, "Kept on by a lock").
	contribute(host, radiusPlugin.id("mcp-kept"), (object) =>
		object.contribute(LockedKeeps, {
			kind: McpServerKind.name,
			key: MCP_KEY,
			lock: { kind: RadiusAccount.name, field: "tools" },
		}),
	);
}

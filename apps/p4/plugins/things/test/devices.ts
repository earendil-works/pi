// The interface tests' interface (target §7): devices, a machine's shape. The interface declares a plain status, Use
// (people, giving `doUse`) and Work (agents), with their default ticks. Two kinds implement it, from two plugins:
// `test.local` (the interface owner's plugin, made only by it: its one thing) and `test.remote` (its own plugin: an
// address in its own store, kept by its `making` and cleared by its `deleted`, behind its own Edit tick). What their
// objects were built for is recorded, and what the hooks ran.

import {
	BACKGROUND_CONTEXT,
	constant,
	defineFacet,
	editor,
	eq,
	type Facet,
	method,
	obj,
	oneOf,
	type P4Principal,
	type PluginFacet,
	participant,
	plugin,
	queries,
	query,
	str,
	ThingId,
	until,
	viewer,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { KindHooks } from "../contract.server.ts";
import { thingInterface } from "../thing-interface.ts";
import { thingServer } from "../thing-server.ts";
import type { World } from "./world.ts";

const testNames = plugin("test");

/** The remote device's own plugin name, apart from the local one's: the kind view names each by its declarer. */
const remoteNames = plugin("test-remote");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** The device interface: a plain status, Use giving `doUse` (people, Participant), Work for agents (Viewer). */
export const Device = testNames.interface("device", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	methods: { doUse: method(undefined, str()) },
	ticks: {
		use: { label: label("use"), for: "people", gives: ["doUse"], atLeast: participant },
		work: { label: label("work"), for: "agents", atLeast: viewer },
	},
});

/** The local device: made only by its plugin (its one thing). */
export const Local = testNames.thing("local", {
	implements: Device,
	version: 1,
	ticks: {},
	seed: { name: "Local", input: {} },
});

/** A remote device's address: its own data, in its plugin's store. */
export const Address = obj({ host: str({ min: 1 }) });

/** A remote device: its address under its own Edit tick (Editor), made by people (Editors) with an address. */
export const Remote = remoteNames.thing("remote", {
	implements: Device,
	version: 1,
	views: [ids.view("test.remote")],
	make: { atLeast: editor, for: "people" },
	state: { address: str() },
	methods: { setAddress: method(Address) },
	ticks: { edit: { label: label("edit"), for: "people", gives: ["address", "setAddress"], atLeast: editor } },
	input: obj({ address: Address }),
});

/** What the device kinds' objects were built for: `<kind> <thing>` per build. */
export const DEVICE_BUILDS: string[] = [];

/** What the device hooks ran, in order. */
export const DEVICE_HOOKS: string[] = [];

/** The device interface's owner plugin: the interface registered, and the local device served. */
export const DEVICES: PluginFacet<P4Principal> = {
	name: "test-devices",
	facet: defineFacet((host) => {
		thingInterface(host, Device);
		thingServer(host, Local, {
			implement: ({ thing }) => {
				DEVICE_BUILDS.push(`${Local.name} ${thing}`);
				return { status: constant("ready" as const), doUse: async () => `local ${thing}` };
			},
			deleted: async (thing) => void DEVICE_HOOKS.push(`local deleted ${thing}`),
		});
	}),
};

/** The remote devices' addresses, by thing: the remote plugin's own table. */
const Addresses = testNames.table("remote-addresses", {
	version: 1,
	columns: { thing: ThingId, host: str() },
	key: ["thing"],
});

/** The remote plugin's store: its addresses by thing, and their writes. */
export const RemoteStore = testNames.local("remote-store", {
	version: 1,
	params: {},
	members: {
		addresses: queries(obj({ thing: ThingId, host: str() }), { one: obj({ thing: ThingId }) }),
		put: method(obj({ thing: ThingId, host: str() })),
		clear: method(obj({ thing: ThingId })),
	},
});

/** The remote device's plugin: its store, and its kind with its address kept there (its hooks recorded). */
export const REMOTE: PluginFacet<P4Principal> = {
	name: "test-remote",
	facet: defineFacet((host) => {
		host.serve(RemoteStore, (_params, self) => {
			const rows = self.table(Addresses);
			return {
				// The key.
				addresses: self.queries(
					rows,
					{ map: ({ thing, host: at }) => ({ thing, host: at }) },
					{
						one: ({ thing }: { thing: ThingId }) => query(Addresses).where((r) => eq(r.thing, thing)),
					},
				),
				put: (row, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, row);
						return null;
					}, ctx),
				clear: ({ thing }, ctx) =>
					self.tx(async (tx) => {
						tx.delete(rows, { thing });
						return null;
					}, ctx),
			};
		});
		thingServer(host, Remote, {
			implement: ({ thing, self }) => {
				DEVICE_BUILDS.push(`${Remote.name} ${thing}`);
				const store = self.get(RemoteStore, {});
				const row = self.liveQuery(store.addresses.one, { thing }, { first: 1 });
				const address = self.derive([row], ([{ rows }]) => rows[0]?.host ?? "");
				return {
					status: constant("ready" as const),
					doUse: async () => `remote ${address.value} ${thing}`,
					address: () => address,
					setAddress: async ({ host: at }, ctx) => store.put({ thing, host: at }, ctx),
				};
			},
			making: async ({ thing, input }, ctx) => {
				DEVICE_HOOKS.push(`remote making ${thing} ${input.address.host}`);
				await (await ctx.get(RemoteStore, {})).put({ thing, host: input.address.host }, ctx);
			},
			deleted: async (thing, ctx) => {
				DEVICE_HOOKS.push(`remote deleted ${thing}`);
				await (await ctx.get(RemoteStore, {})).clear({ thing }, ctx);
			},
		});
	}),
};

/** The remote device's plugin uninstalled: a facet contributing nothing. */
export const NO_REMOTE = defineFacet(() => {});

/** A plugin slot of a world with nothing in it yet: a plugin a test loads into it later (`reloadKind`). */
export const EMPTY = defineFacet(() => {});

/**
 * Reloads plugin `plugin` of world `w` with `facet` and waits until the server's hooks registry shows the new code's
 * kind `kind` (or its absence): a kind's hooks are its contributor's, in the registry once that object is live again,
 * just after the reload.
 */
export async function reloadKind(
	w: World,
	plugin: string,
	facet: Facet<P4Principal>,
	kind = Remote.name,
): Promise<void> {
	const hooks = await w.host.registry(KindHooks, BACKGROUND_CONTEXT);
	const entry = () => hooks.value.get(kind)?.value;
	const before = entry();
	await w.reload(plugin, BACKGROUND_CONTEXT, facet);
	await until(hooks, () => entry() !== before, BACKGROUND_CONTEXT);
}

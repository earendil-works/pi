// The family tests' family (target §7): devices, a machine's shape. The family declares Use and Edit (people) and Work
// (agents), a status everyone let in reads (`unavailable` while the thing's family member isn't installed), its config
// under Edit and `setConfig` writing it; its server part `connect(thing, ctx)` and `describe(ctx)`. Two family members
// from two plugins: `test.local` (the family's own plugin, no config, the family's one thing) and `test.remote` (its
// own plugin, an address as config its make input carries, at version 2 with a `migrate` from version 1's `{ name }`;
// `REMOTE_V1` is that plugin at version 1, for a downgrade). What the family's object was built with is recorded, and
// what the hooks ran.

import {
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	defineFacet,
	type Facet,
	type FacetHost,
	method,
	obj,
	oneOf,
	type P4Principal,
	type PluginFacet,
	str,
	unknown,
	until,
} from "@earendil-works/p4/v1";
import { defineThingFamily, FamilyMemberRegistries, familyMemberParts } from "../family.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import type { World } from "./world.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });

/**
 * What a device family member supplies on the server: a connection to one of its things, and a description of itself.
 */
export type DeviceServer = {
	connect(thing: string, ctx: Context): Promise<string>;
	describe(ctx: Context): Promise<string>;
};

/** The device family. */
export const Device = defineThingFamily("test.device", {
	version: 1,
	makers: "people",
	state: { status: oneOf("ready", "unavailable"), config: unknown() },
	methods: { setConfig: method(obj({ config: unknown() })), doUse: method(undefined, str()) },
	ticks: {
		use: { label: label("use"), for: "people", gives: ["doUse"] },
		work: { label: label("work"), for: "agents" },
		edit: { label: label("edit"), for: "people", gives: ["config", "setConfig"] },
	},
	defaultTicks: { everyone: ["use"], agents: ["work"] },
	one: { familyMember: "test.local", name: "Local", input: {} },
	familyMembers: familyMemberParts<{
		server: DeviceServer;
		worker: { readonly shell: string };
		page: { readonly title: string };
	}>(),
});

/** The local device: no config, made only by its plugin (the family's one thing). */
export const Local = Device.familyMember("test.local", {
	version: 1,
	makers: "plugin",
	config: obj({}),
	input: obj({}),
});

/** A remote device's address: its config, which its make input carries. */
export const Address = obj({ host: str({ min: 1 }) });

/** A remote device, at version 2: version 1's config was `{ name }`. */
export const Remote = Device.familyMember("test.remote", {
	version: 2,
	makers: "people",
	config: Address,
	input: obj({ config: Address }),
	migrate: (old) => ({ host: (old as { readonly name: string }).name }),
});

/** Version 1 of the remote device's config: a name (version 2's `migrate` reads it as the host). */
export const Named = obj({ name: str({ min: 1 }) });

/** The remote device as its first version declared it: what a downgrade installs again. */
export const RemoteV1 = Device.familyMember("test.remote", {
	version: 1,
	makers: "people",
	config: Named,
	input: obj({ config: Named }),
});

/** What the device family's object was built for: `<thing> <bound|none>` per build. */
export const DEVICE_BUILDS: string[] = [];

/** What the device hooks ran, in order. */
export const DEVICE_HOOKS: string[] = [];

/** Serves the device family on `host` (its object recording what it was built with, its `deleted` recorded). */
export function serveDevices(host: FacetHost<P4Principal>): void {
	thingServer(host, Device, {
		implement: (args) => {
			DEVICE_BUILDS.push(`${args.thing} ${args.familyMember === undefined ? "none" : "bound"}`);
			const { thing, familyMember } = args;
			return {
				status: constant(familyMember === undefined ? "unavailable" : "ready"),
				config: () => args.config,
				setConfig: ({ config }, ctx) => args.writeConfig(config, ctx),
				doUse: async (ctx) => {
					if (familyMember === undefined) throw new Error("test: no family member");
					return familyMember.connect(thing, ctx);
				},
			};
		},
		deleted: async (thing) => void DEVICE_HOOKS.push(`family deleted ${thing}`),
	});
}

/** The device family's plugin: the family served, and the local device's server part. */
export const DEVICES: PluginFacet<P4Principal> = {
	name: "test-devices",
	facet: defineFacet((host) => {
		serveDevices(host);
		thingFamilyMemberServer(host, Local, {
			connect: async (_config, thing) => `local ${thing}`,
			describe: async () => "local",
		});
	}),
};

/** The remote device's plugin: its server part (its config handed in first), its hooks recorded. */
export const REMOTE: PluginFacet<P4Principal> = {
	name: "test-remote",
	facet: defineFacet((host) =>
		thingFamilyMemberServer(host, Remote, {
			connect: async (config, thing) => `remote ${config.host} ${thing}`,
			describe: async (config) => `remote ${config.host}`,
			making: async ({ thing, input }) => void DEVICE_HOOKS.push(`remote making ${thing} ${input.config.host}`),
			deleted: async (thing) => void DEVICE_HOOKS.push(`remote deleted ${thing}`),
		}),
	),
};

/** The remote device's plugin at version 1 (a downgrade): its server part, its `deleted` recorded as version 1's. */
export const REMOTE_V1 = defineFacet((host) =>
	thingFamilyMemberServer(host, RemoteV1, {
		connect: async (config, thing) => `remote v1 ${config.name} ${thing}`,
		describe: async (config) => `remote v1 ${config.name}`,
		deleted: async (thing) => void DEVICE_HOOKS.push(`remote v1 deleted ${thing}`),
	}),
);

/** The remote device's plugin uninstalled: a facet contributing nothing. */
export const NO_REMOTE = defineFacet(() => {});

/** A plugin slot of a world with nothing in it yet: a plugin a test loads into it later (`reloadMember`). */
export const EMPTY = defineFacet(() => {});

/**
 * Reloads plugin `plugin` of world `w` with `facet` and waits until the server's family-member registry shows the new
 * code's device member `familyMember` (or its absence): a member's entry is its object's contribution, in the
 * registry once that object is live again, just after the reload.
 */
export async function reloadMember(
	w: World,
	plugin: string,
	facet: Facet<P4Principal>,
	familyMember = "test.remote",
): Promise<void> {
	const members = await w.host.registry(FamilyMemberRegistries.server, BACKGROUND_CONTEXT);
	const entry = () => members.value.get(Device.name)?.get(familyMember)?.value;
	const before = entry();
	await w.reload(plugin, BACKGROUND_CONTEXT, facet);
	await until(members, () => entry() !== before, BACKGROUND_CONTEXT);
}

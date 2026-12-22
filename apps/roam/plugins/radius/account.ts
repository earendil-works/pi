// The Radius thing on the server (`thingServer`): the Pi's sign-in to Radius, its machines and switches as Manage shows
// them. Every change (signing in or out, a switch, enrolling or adding a machine, adding This device to Radius) is an
// owner's, since the sign-in is the owner's; anyone else with Manage sees it all. Device policy may set and lock its
// four switches (`policy`).

import {
	bool,
	type Ctx,
	type FacetHost,
	forbidden,
	type MessageData,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { type Applied, thingServer } from "@earendil-works/pi-roam/v1/server";
import type { AccountSwitch } from "./account-lock.ts";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import { type DeviceAgent, RadiusAccount } from "./contract.ts";
import { RadiusDeviceAgent } from "./device-agent.ts";
import { McpSync } from "./mcp-sync.ts";
import { messages } from "./messages.ts";
import { ownerOnly } from "./owner.ts";
import { ProviderSync } from "./provider-sync.ts";
import { RadiusApi } from "./radius-api.ts";
import { RadiusRemote } from "./remote.ts";
import { RadiusSync } from "./sync.ts";
import { replaceDevice, setDevice } from "./this-device.ts";

/**
 * What refusing anyone but an owner says: for the sign-in, the machines in Pi, the tools, remote access, the Pi's name
 * at Radius and This device at Radius.
 */
const SIGN_IN_OWNER_ONLY = messages.message("ownerOnly");
const MACHINES_OWNER_ONLY = messages.message("ownerOnlyMachines");
const MODELS_OWNER_ONLY = messages.message("ownerOnlyModels");
const TOOLS_OWNER_ONLY = messages.message("ownerOnlyTools");
const REMOTE_OWNER_ONLY = messages.message("ownerOnlyRemote");
const NAME_OWNER_ONLY = messages.message("ownerOnlyName");
const DEVICE_OWNER_ONLY = messages.message("ownerOnlyDevice");

/** Serves the Radius thing on `host`. */
export function serveAccount(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, RadiusAccount, {
		// Manage gives every member: built only for a caller holding it, a person (Manage is for people).
		implement: ({ caller, self }) => {
			const signIn = self.get(RadiusAccountSignIn, {});
			const sync = self.get(RadiusSync, {});
			const api = self.get(RadiusApi, {});
			const provider = self.get(ProviderSync, {});
			const mcp = self.get(McpSync, {});
			const remote = self.get(RadiusRemote, {});
			const device = self.get(RadiusDeviceAgent, {});
			const person = caller.kind === "person" ? caller.person : undefined;
			/** The caller, an owner, or a refusal saying `message`. */
			const owner = async (message: MessageData, ctx: Ctx<PiRoamPrincipal>) => {
				if (person === undefined) throw forbidden("radius: only an owner may", { message });
				await ownerOnly(person, message, ctx);
				return person;
			};
			return {
				account: () => signIn.account,
				sync: () => sync.on,
				listing: () => sync.listing,
				// Read whole: the owner's machines at Radius are few, and every one is shown.
				machines: () => self.list("machines", sync.rows).value,
				models: () => provider.on,
				tools: () => mcp.on,
				remote: () => remote.on,
				remoteStatus: () => remote.status,
				remoteName: () => remote.name,
				device: () => device.device,
				signIn: async ({ attempt }, ctx) =>
					signIn.signIn({ person: await owner(SIGN_IN_OWNER_ONLY, ctx), attempt }, ctx),
				signOut: async (_args, ctx) => {
					await owner(SIGN_IN_OWNER_ONLY, ctx);
					return signIn.signOut({}, ctx);
				},
				setSync: async (args, ctx) => {
					await owner(MACHINES_OWNER_ONLY, ctx);
					return sync.setOn(args, ctx);
				},
				addMachine: async (args, ctx) => {
					await owner(MACHINES_OWNER_ONLY, ctx);
					return sync.add(args, ctx);
				},
				enroll: async (args, ctx) => {
					await owner(MACHINES_OWNER_ONLY, ctx);
					const enrollment = await api.enroll(args, ctx);
					await sync.wake({}, ctx);
					return enrollment;
				},
				setModels: async (args, ctx) => {
					await owner(MODELS_OWNER_ONLY, ctx);
					return provider.setOn(args, ctx);
				},
				setTools: async (args, ctx) => {
					await owner(TOOLS_OWNER_ONLY, ctx);
					return mcp.setOn(args, ctx);
				},
				setRemote: async (args, ctx) => {
					await owner(REMOTE_OWNER_ONLY, ctx);
					return remote.setOn(args, ctx);
				},
				setRemoteName: async (args, ctx) => {
					await owner(NAME_OWNER_ONLY, ctx);
					return remote.setName(args, ctx);
				},
				setDevice: async ({ on }, ctx) => {
					await owner(DEVICE_OWNER_ONLY, ctx);
					return setDevice(device, sync, on, ctx);
				},
				replaceDevice: async (_args, ctx) => {
					await owner(DEVICE_OWNER_ONLY, ctx);
					return replaceDevice(device, sync, ctx);
				},
				manageDevice: async (_args, ctx) => {
					await owner(DEVICE_OWNER_ONLY, ctx);
					return device.manage({}, ctx);
				},
			};
		},
		accepts: { 1: { state: { device: deviceAgentV1 } } },
		// Pi's switches from the files (device policy's values and lock): booleans, as stored. A push writes each given
		// switch store-only (its pass woken, not awaited); a lock withholds no tick, it keeps the switch's value.
		policy: {
			value: {
				fields: SWITCHES,
				read: async (_account, ctx) => ({
					sync: (await ctx.get(RadiusSync, {})).on.value,
					models: (await ctx.get(ProviderSync, {})).on.value,
					tools: (await ctx.get(McpSync, {})).on.value,
					remote: (await ctx.get(RadiusRemote, {})).on.value,
				}),
				apply: async (_account, switches, ctx) => {
					const applied: { -readonly [K in AccountSwitch]?: Applied } = {};
					for (const field of SWITCH_NAMES) {
						const on = switches[field];
						if (on === undefined) continue;
						// Store-only writes: each pass woken, not awaited (remote access waits on no pass).
						if (field === "remote") await (await ctx.get(RadiusRemote, {})).setOn({ on }, ctx);
						else await (await ctx.get(SWITCH_OBJECTS[field], {})).writeSwitch({ on }, ctx);
						applied[field] = WRITTEN;
					}
					return applied;
				},
			},
			lock: { withholds: [] },
		},
	});
}

/** Agent `device` as version 1 of the Radius thing has it: without its judgement. */
function deviceAgentV1(device: DeviceAgent) {
	switch (device.kind) {
		case "on": {
			const { manager: _, ...v1 } = device;
			return v1;
		}
		case "revoked": {
			const { removable: _, ...v1 } = device;
			return v1;
		}
		default:
			return device;
	}
}

/** The account's switches device policy may set and lock (`account-lock.ts`'s fields). */
const SWITCHES = { sync: bool(), models: bool(), tools: bool(), remote: bool() };

/** The switches in the order a push writes them. */
const SWITCH_NAMES = ["sync", "models", "tools", "remote"] as const satisfies readonly AccountSwitch[];

/** The object each switch with a store-only write (`writeSwitch`) belongs to. */
const SWITCH_OBJECTS = { sync: RadiusSync, models: ProviderSync, tools: McpSync } as const;

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

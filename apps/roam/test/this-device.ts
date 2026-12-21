// This device's environments and programs as the environments plugin gives them on a session's worker (its
// `MachineEnvs` entry, in the mode this process's variables decide: on Node, or through pi-env's daemon), for tests that
// start programs where the agents work with no agent around them (the servers of `mcp.json` files): the plugin's worker
// facet, built as a Pi builds it, on a harness world (`harness-world.ts`). `reload` renews the facet: the programs it
// started are lost, as after a lost daemon connection, and the next entry starts new ones.

import { type Context, type FolderPath, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { builtInPlugin, ids, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import {
	type MachineEnvironment,
	MachineEnvs,
	type MachineProcessStarter,
} from "@earendil-works/pi-roam/v1/worker/environments";
import { harnessWorld, holdingOf, ModelProviderKind, PROVIDER, SETTINGS } from "./harness-world.ts";

/** This device's environments and programs on a test worker. */
export type ThisDevicePrograms = {
	/** The environment at `folder`. */
	env(folder: FolderPath, context: Context): Promise<ExecutionEnv>;
	/** Starts a program in an environment's folder, as This device's entry starts one. */
	readonly starter: MachineProcessStarter;
	/** Renews the environments plugin's facet: its programs end, the next entry starts new ones. */
	reload(context: Context): Promise<void>;
	close(context: Context): Promise<void>;
};

/** This device's thing and its place: the entry reads neither (it is the machine the worker runs on). */
const MACHINE = ids.thing("this-device", ThisDevice);
const WORKSPACE = ids.workspace("w1");

/** Starts the environments plugin's worker facet on a test worker; This device's environments and programs there. */
export async function thisDevicePrograms(context: Context): Promise<ThisDevicePrograms> {
	const environments = await pluginFacet(builtInPlugin("environments"), "worker", context);
	// The fixture's holding and settings, so the harness opens ready (nothing here asks it for more).
	const world = await harnessWorld(context, {
		facets: [environments],
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
		settings: SETTINGS,
	});
	const entries = await world.host.registry(MachineEnvs, context);
	/** This device's entry now (after a reload, the new facet's once it is there). */
	const entry = async (ctx: Context): Promise<MachineEnvironment> =>
		(await until(entries, (byKind) => byKind.has(ThisDevice.name), ctx)).get(ThisDevice.name)!;
	return {
		env: async (folder, ctx) => (await entry(ctx)).env(MACHINE, WORKSPACE, { machine: MACHINE, folder }, ctx),
		starter: {
			start: async (env, options, ctx) =>
				(await entry(ctx)).process(
					MACHINE,
					WORKSPACE,
					{ machine: MACHINE, folder: ids.folder(env.cwd) },
					options,
					ctx,
				),
		},
		reload: (ctx) => world.reload(environments.name, ctx),
		close: (ctx) => world.close(ctx),
	};
}

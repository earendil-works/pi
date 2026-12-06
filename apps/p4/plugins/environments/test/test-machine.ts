// The environments tests' second machine kind: `test.box`, implementing `@earendil-works/p4-environments.machine` from
// a plugin of its own, made by people, with an Edit tick of its own (giving its `label`, no member of the interface),
// as an SSH host would; its server facet (`BOXES`), and a worker facet contributing a stand-in environment for it to
// `MachineEnvs` (`BOX_ENVS`), what the machine part hands on unchanged.

import {
	constant,
	defineFacet,
	MachineV1,
	obj,
	type P4Principal,
	type PluginFacet,
	plugin,
	str,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { type ExecutionEnv, MachineEnvs } from "@earendil-works/p4/v1/worker";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A box: a machine kind of another plugin, with its own Edit tick. */
export const TestBox = testNames.thing("box", {
	implements: MachineV1,
	version: 1,
	makers: "people",
	state: { label: str() },
	ticks: { edit: { label: label("edit"), for: "people", gives: ["label"] } },
	input: obj({}),
});

/** The box plugin's server facet: a box is ready, its label constant. */
export const BOXES: PluginFacet<P4Principal> = {
	name: "test-boxes",
	facet: defineFacet((host) => {
		thingServer(host, TestBox, {
			implement: () => ({ status: constant("ready" as const), label: () => constant("a box") }),
		});
	}),
};

/** What a box's environment is in these tests: a stand-in naming where it was asked for. */
export type BoxEnv = { readonly box: string; readonly cwd: string };

/** The box plugin's worker facet: the box kind's environment, a stand-in naming the thing and the folder. */
export const BOX_ENVS: PluginFacet<P4Principal> = {
	name: "test-boxes",
	facet: defineFacet((_host, self) => {
		self.contribute(MachineEnvs, [
			{
				kind: TestBox.name,
				// A stand-in: the machine part only hands it on, so no member of `ExecutionEnv` is ever called.
				env: async (thing, { folder }) => ({ box: thing, cwd: folder }) as BoxEnv as unknown as ExecutionEnv,
			},
		]);
	}),
};

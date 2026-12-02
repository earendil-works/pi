// The environments plugin on a session's worker: the machine kinds' environments (`MachineEnvs`, composed here by
// kind), This device's registration and its entry (a Node environment in the location's folder: the worker runs on
// the device the server runs on), and the owner's interface-wide harness part over the held machines of every kind.
// The part gives the execution environment at a location on a machine the agent holds with Work, from that machine's
// kind's entry, and a prompt section saying where tools run. It never names a kind: a held machine whose kind has no
// entry here (an SSH host until its worker side exists) gives no environment, and the prompt says so. A location on a
// machine not held (deleted, hidden, Work withheld) has none either, and nothing falls back (things-decisions 116).

import { type ComposeContext, type Context, contribute, defineFacet, type RegistryTable } from "@earendil-works/p4/v1";
import {
	type HarnessLocation,
	type HarnessPart,
	type HarnessSession,
	type InterfaceHeld,
	NodeExecutionEnv,
	type PromptSection,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import { MachineV1, ThisDevice } from "./contract.ts";
import { type MachineEnvironment, MachineEnvs } from "./contract.worker.ts";

/** A machine the agent holds, of any kind. */
type Machine = InterfaceHeld<typeof MachineV1>;

export default defineFacet((host, self) => {
	host.serve(MachineEnvs, { compose: envsByKind });
	thingHarness(self, ThisDevice);
	self.contribute(MachineEnvs, [
		{ kind: ThisDevice.name, env: async (_thing, { folder }) => new NodeExecutionEnv({ cwd: folder }) },
	]);
	// The part reads `MachineEnvs`: a registry is read from an object's `self` (a facet's setup only contributes), so the
	// part comes from a host-lifetime object of its own.
	contribute(host, "environments.machine-part", (part) => {
		const envs = part.registry(MachineEnvs);
		thingHarness(part, MachineV1, (things, session) => machinePart(things, session, envs));
	});
});

/**
 * The part over `things`: a held machine works for a location when its grant (as published) has Work and its kind has
 * an entry in `envs` now; both are read at each use (a grant change calls the part again; a call under way finishes).
 */
function machinePart(
	things: readonly Machine[],
	session: HarnessSession,
	envs: { readonly value: ReadonlyMap<string, MachineEnvironment> },
): HarnessPart {
	if (things.length === 0) return {};
	const working = (machine: string) =>
		things.find((held) => held.thing === machine && held.granted.has("work") && envs.value.has(held.kind));
	return {
		prompt: whereSection(session, working),
		env: async (location: HarnessLocation, context: Context) => {
			const held = working(location.machine);
			return held === undefined ? undefined : envs.value.get(held.kind)!.env(held.thing, location, context);
		},
	};
}

/**
 * The section telling the agent where its tools run, read at each prompt: the machine the calling conversation works
 * on (its location), or that no machine is available.
 */
function whereSection(session: HarnessSession, working: (machine: string) => Machine | undefined): PromptSection {
	return {
		key: "machine",
		render: async ({ conversationId, env }, context) => {
			if (env === undefined) return "No machine is available here: commands cannot run.";
			const location = await session.location(conversationId, context);
			const held = location === undefined ? undefined : working(location.machine);
			return held === undefined ? undefined : `Tools run on ${held.ref.name.value}, in ${env.cwd}.`;
		},
	};
}

/** `MachineEnvs`' value: every contribution's entries by kind, in plugin order; a kind taken already is reported. */
function envsByKind(
	table: RegistryTable<readonly MachineEnvironment[]>,
	{ report }: ComposeContext,
): ReadonlyMap<string, MachineEnvironment> {
	const byKind = new Map<string, MachineEnvironment>();
	const owners = new Map<string, string>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const owner = owners.get(entry.kind);
			if (owner !== undefined) {
				report({ message: `the environment of "${entry.kind}" is contributed twice`, plugins: [owner, plugin] });
				continue;
			}
			owners.set(entry.kind, plugin);
			byKind.set(entry.kind, entry);
		}
	}
	return byKind;
}

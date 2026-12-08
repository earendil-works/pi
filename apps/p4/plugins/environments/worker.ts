// The environments plugin on a session's worker: the machine kinds' environments (`MachineEnvs`, composed here by
// kind), This device's registration and its entry (an environment in the location's folder: the worker runs on the
// device the server runs on; in the mode the setup decided, `local-mode.ts`, on one daemon connection per worker where
// the mode has one, closed with the entry's object), and the owner's interface-wide harness part over the held machines
// of every kind.
// The part gives the execution environment at a location on a machine the agent holds with Work, from that machine's
// kind's entry (its published grant offers it, its reference decides at the call), and a prompt section saying where
// tools run: the machine and folder of the request's own environment; while the machine the conversation works on is
// held but its reference still loads (a cold worker's first request), the line the model read last stays, never "no
// machine" and then the real line (a section changed back and forth costs the prompt cache). It never names a kind: a held machine whose kind
// has no entry here (its plugin has no worker side) gives no environment, and the prompt says so. A location
// on a machine not held (deleted, hidden, Work withheld: no tick, not held) has none either, and nothing falls back
// (things-decisions 116).

import {
	type ComposeContext,
	type Context,
	contribute,
	conversationKey,
	defineFacet,
	type KindName,
	type RegistryTable,
	type ThingId,
} from "@earendil-works/p4/v1";
import {
	Connection,
	type ConversationId,
	type ExecutionEnv,
	type HarnessLocation,
	type HarnessPart,
	type InterfaceHeld,
	LocalExecutionEnv,
	NodeExecutionEnv,
	type PromptSection,
	piEnvDaemons,
	RemoteExecutionEnv,
	SessionHarness,
	shownText,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import { MachineV1, ThisDevice } from "./contract.ts";
import { type MachineEnvironment, MachineEnvs } from "./contract.worker.ts";
import { localMode, thisDeviceEnvs } from "./local-mode.ts";
import { environmentsPlugin } from "./plugin.ts";

/** A machine the agent holds, of any kind. */
type Machine = InterfaceHeld<typeof MachineV1>;

export default defineFacet((host, self) => {
	const mode = localMode(piEnvDaemons().local);
	host.serve(MachineEnvs, { compose: envsByKind });
	thingHarness(self, ThisDevice);
	// This device's entry comes from an object of its own, which owns the worker's daemon connection.
	contribute(host, environmentsPlugin.id("this-device-env"), (part) => {
		const envs = part.open(
			async () => thisDeviceEnvs(mode, { Connection, NodeExecutionEnv, LocalExecutionEnv, RemoteExecutionEnv }),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{ kind: ThisDevice.name, env: async (_thing, _workspace, { folder }) => envs.value.at(folder) },
		]);
	});
	// The part reads `MachineEnvs`: a registry is read from an object's `self` (a facet's setup only contributes), so the
	// part comes from a host-lifetime object of its own.
	contribute(host, environmentsPlugin.id("machine-part"), (part) => {
		const envs = part.registry(MachineEnvs);
		const harness = part.registry(SessionHarness);
		// Where a conversation works now (the run's pinned location during a run): none before the harness is open.
		const locationOf = async (conversation: ConversationId, context: Context) =>
			harness.value?.location(conversationKey(conversation), context);
		// Each environment the part gave, with the name of the machine it is on: the prompt names the machine of the
		// request's own environment (Durable resolves it before the sections), never a location read again.
		const given = new WeakMap<ExecutionEnv, string>();
		thingHarness(part, MachineV1, (things) => machinePart(things, envs, given, locationOf));
	});
});

/**
 * The part over `things`: the prompt section always (with no machine it says commands cannot run; `locationOf` tells
 * a machine still loading from none), and with a machine held, `env`. A held machine works for a location when its grant as published has Work and its kind has an entry in
 * `envs` now (what the part offers); its reference decides at the call (live, with Work now: a grant taken back since,
 * or the reference withdrawn, gives none; a call already running finishes).
 */
function machinePart(
	things: readonly Machine[],
	envs: { readonly value: ReadonlyMap<KindName, MachineEnvironment> },
	given: WeakMap<ExecutionEnv, string>,
	locationOf: LocationOf,
): HarnessPart {
	const working = (machine: ThingId) =>
		things.find((held) => held.thing === machine && held.granted.has("work") && envs.value.has(held.kind));
	const loading = async (conversation: ConversationId, context: Context) => {
		const location = await locationOf(conversation, context);
		return location !== undefined && working(location.machine)?.ref.state.value.kind === "loading";
	};
	const prompt = whereSection(given, loading);
	if (things.length === 0) return { prompt };
	return {
		prompt,
		env: async (location: HarnessLocation, context: Context) => {
			const held = working(location.machine);
			if (held === undefined || held.ref.state.value.kind !== "live" || !held.ref.granted.has("work"))
				return undefined;
			const env = await envs.value.get(held.kind)!.env(held.thing, held.workspace, location, context);
			given.set(env, held.ref.name.value);
			return env;
		},
	};
}

/** What the agent reads when no machine gives it an environment. */
const NO_MACHINE = "No machine is available here: commands cannot run.";

/** Where a conversation works now, if it has a place (`OpenHarness.location`). */
type LocationOf = (conversation: ConversationId, context: Context) => Promise<HarnessLocation | undefined>;

/**
 * The section telling the agent where its tools run, read at each request: the machine and folder of the request's
 * environment when this part gave it; with none, the line shown last while the conversation's machine is `loading`
 * (else, and at a conversation's first request, that no machine is available); nothing for another part's.
 */
function whereSection(
	given: WeakMap<ExecutionEnv, string>,
	loading: (conversation: ConversationId, context: Context) => Promise<boolean>,
): PromptSection {
	return {
		key: "machine",
		render: async ({ env, shown, conversationId }, context) => {
			if (env === undefined) {
				const kept = (await loading(conversationId, context)) ? shownText(shown, "machine") : undefined;
				return kept ?? NO_MACHINE;
			}
			const machine = given.get(env);
			return machine === undefined ? undefined : `Tools run on ${machine}, in ${env.cwd}.`;
		},
	};
}

/** `MachineEnvs`' value: every contribution's entries by kind, in plugin order; a kind taken already is reported. */
function envsByKind(
	table: RegistryTable<readonly MachineEnvironment[]>,
	{ report }: ComposeContext,
): ReadonlyMap<KindName, MachineEnvironment> {
	const byKind = new Map<KindName, MachineEnvironment>();
	const owners = new Map<KindName, string>();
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

// The environments plugin on a session's worker: the machine kinds' environments (`MachineEnvs`, composed here by
// kind), This device's registration and its entry (an environment in the location's folder and programs started there:
// the worker runs on the device the server runs on; in the mode the setup decided, `local-mode.ts`, on one daemon
// connection per worker where the mode has one, closed with the entry's object), the owner's interface-wide harness
// part over the held machines of every kind, and its starter of programs (`MachineProcesses`): a program starts where
// an environment the part gave runs, through its machine kind's entry, while that machine still lets the agents work
// there (its reference live with Work at the start, as for the environment), so no other plugin checks the machine
// rule or names a kind.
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
	defineFacet,
	forbidden,
	type KindName,
	type RegistryTable,
	type ThingId,
} from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import {
	Connection,
	type ConversationId,
	type ExecutionEnv,
	LocalExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	type PromptSection,
	piEnvDaemons,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import {
	type HarnessLocation,
	type HarnessPart,
	type InterfaceHeld,
	SessionHarness,
	shownText,
	thingHarness,
} from "@earendil-works/p4/v1/worker/harness";
import { MachineV1, ThisDevice } from "./contract.ts";
import {
	type MachineEnvironment,
	MachineEnvs,
	type MachineProcess,
	MachineProcesses,
	type MachineProcessOptions,
	type MachineProcessStarter,
} from "./contract.worker.ts";
import { localMode, thisDeviceEnvs } from "./local-mode.ts";
import { environmentsPlugin } from "./plugin.ts";

/** A machine the agent holds, of any kind. */
type Machine = InterfaceHeld<typeof MachineV1>;

export default defineFacet((host, self) => {
	const mode = localMode(piEnvDaemons().local);
	host.serve(MachineEnvs, { compose: envsByKind });
	host.serve(MachineProcesses, { compose: theStarter });
	thingHarness(self, ThisDevice);
	// This device's entry comes from an object of its own, which owns the worker's daemon connection.
	contribute(host, environmentsPlugin.id("this-device-env"), (part) => {
		const envs = part.open(
			async () =>
				thisDeviceEnvs(mode, { Connection, NodeExecutionEnv, LocalExecutionEnv, RemoteExecutionEnv, openProcess }),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: ThisDevice.name,
				env: async (_thing, _workspace, { folder }) => envs.value.at(folder),
				process: (_thing, _workspace, { folder }, options) => envs.value.process(folder, options),
			},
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
		// Each environment the part gave, with the name of the machine it is on and how a program starts there: the
		// prompt names the machine of the request's own environment (Durable resolves it before the sections), never a
		// location read again; a program starts where an environment runs.
		const given = new WeakMap<ExecutionEnv, Given>();
		thingHarness(part, MachineV1, (things) => machinePart(things, envs, given, locationOf));
		part.contribute(MachineProcesses, {
			start: async (env, options, context) => {
				const at = given.get(env);
				if (at === undefined)
					throw new Error("environments: a program starts only where a machine's environment runs");
				return at.start(options, context);
			},
		});
	});
});

/** An environment the part gave: the name of its machine, and a program started in its folder there. */
type Given = {
	readonly machine: string;
	start(options: MachineProcessOptions, context: Context): Promise<MachineProcess>;
};

/** The machine kinds' entries on this worker, by kind, live. */
type Entries = { readonly value: ReadonlyMap<KindName, MachineEnvironment> };

/**
 * The part over `things`: the prompt section always (with no machine it says commands cannot run; `locationOf` tells
 * a machine still loading from none), and with a machine held, `env`. A held machine works for a location when its grant as published has Work and its kind has an entry in
 * `envs` now (what the part offers); its reference decides at the call (live, with Work now: a grant taken back since,
 * or the reference withdrawn, gives none; a call already running finishes).
 */
function machinePart(
	things: readonly Machine[],
	envs: Entries,
	given: WeakMap<ExecutionEnv, Given>,
	locationOf: LocationOf,
): HarnessPart {
	const working = (machine: ThingId) =>
		things.find((held) => held.thing === machine && held.granted.has("work") && envs.value.has(held.kind));
	const loading = async (conversation: ConversationId, context: Context) => {
		const location = await locationOf(conversation, context);
		return location !== undefined && working(location.machine)?.ref.state.value.kind === "loading";
	};
	const prompt = [whereSection(given, loading)];
	if (things.length === 0) return { prompt };
	return {
		prompt,
		env: async (location: HarnessLocation, context: Context) => {
			const held = working(location.machine);
			if (held === undefined || !worksNow(held)) return undefined;
			const env = await envs.value.get(held.kind)!.env(held.thing, held.workspace, location, context);
			given.set(env, {
				machine: held.ref.name.value,
				start: (options, context) => startOn(held, envs, location, options, context),
			});
			return env;
		},
	};
}

/** Whether held machine `held` lets the agents work there now: its reference live, granting Work. */
function worksNow(held: Machine): boolean {
	return held.ref.state.value.kind === "live" && held.ref.granted.has("work");
}

/**
 * A program started at `location` on held machine `held` through its kind's entry now: refused once the machine no
 * longer lets the agents work there, or its kind has no entry on this worker any more.
 */
async function startOn(
	held: Machine,
	envs: Entries,
	location: HarnessLocation,
	options: MachineProcessOptions,
	context: Context,
): Promise<MachineProcess> {
	const entry = envs.value.get(held.kind);
	if (entry === undefined || !worksNow(held))
		throw forbidden(`environments: machine ${held.thing} no longer lets the agents work in ${location.folder}`);
	return entry.process(held.thing, held.workspace, location, options, context);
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
	given: WeakMap<ExecutionEnv, Given>,
	loading: (conversation: ConversationId, context: Context) => Promise<boolean>,
): PromptSection {
	return {
		key: "machine",
		render: async ({ env, shown, conversationId }, context) => {
			if (env === undefined) {
				const kept = (await loading(conversationId, context)) ? shownText(shown, "machine") : undefined;
				return kept ?? NO_MACHINE;
			}
			const machine = given.get(env)?.machine;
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

/**
 * `MachineProcesses`' value: the machine part's one starter, or one refusing every start while it is not live (a
 * reload). The registry is public, so another plugin's contribution is reported and the first by plugin name kept.
 */
function theStarter(table: RegistryTable<MachineProcessStarter>, { report }: ComposeContext): MachineProcessStarter {
	const [first, ...more] = table;
	if (more.length > 0) {
		report({
			message: "only the environments plugin's machine part starts programs",
			plugins: table.map(({ plugin }) => plugin),
		});
	}
	return first?.value ?? NO_STARTER;
}

/** The starter while the machine part is not live: every start refused, so its caller tries again. */
const NO_STARTER: MachineProcessStarter = {
	start: () => Promise.reject(new Error("environments: no program starts while the machine part restarts")),
};

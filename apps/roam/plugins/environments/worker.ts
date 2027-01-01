// The environments plugin on a session's worker: the machine kinds' environments, This device, the harness part.
// This device's entry runs here because the worker runs on the device the server runs on: one daemon connection per
// worker where the mode has one; its requests are the plain fetch. A program starts, and a request leaves, only while
// its machine still lets the agents work there (its reference live with Work at the start or the request), and so is a
// machine's uploads folder named (`MachineUploads`), so no other plugin checks the machine rule or names a kind.
//
// While the machine the conversation works on is held but its reference still loads (a cold worker's first request),
// the prompt keeps the line the model read last, never "no machine" and then the real line: a section changed back and
// forth costs the prompt cache. A location on a machine not held has no environment, and nothing falls back.

import {
	type ComposeContext,
	type Context,
	contribute,
	defineFacet,
	forbidden,
	type KindName,
	type RegistryTable,
	type RegistryValue,
	type ThingId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	Connection,
	type ConversationId,
	DaemonCommandsExecutionEnv,
	type ExecutionEnv,
	envPathsOn,
	LocalExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	type PromptSection,
	piEnvDaemons,
	RemoteExecutionEnv,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type HarnessLocation,
	type HarnessPart,
	type InterfaceHeld,
	SessionHarness,
	shownText,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Machine, type MachineFetch, ThisDevice } from "./contract.ts";
import {
	type MachineEnvironment,
	MachineEnvs,
	type MachineFetcher,
	MachineFetches,
	type MachineProcess,
	MachineProcesses,
	type MachineProcessOptions,
	type MachineProcessStarter,
	type MachineUploader,
	MachineUploads,
} from "./contract.worker.ts";
import { localMode, thisDeviceEnvs } from "./local-mode.ts";
import { plainFetch } from "./own.ts";
import { environmentsPlugin } from "./plugin.ts";

/** A machine the agent holds, of any kind. */
type HeldMachine = InterfaceHeld<typeof Machine>;

export default defineFacet((host, self) => {
	const mode = localMode(piEnvDaemons().local, process.platform);
	host.serve(MachineEnvs, { compose: envsByKind });
	host.serve(MachineProcesses, { compose: theStarter });
	host.serve(MachineFetches, { compose: theFetcher });
	host.serve(MachineUploads, { compose: theUploader });
	thingHarness(self, ThisDevice);
	// This device's entry comes from an object of its own, which owns the worker's daemon connection.
	contribute(host, environmentsPlugin.id("this-device-env"), (part) => {
		const envs = part.open(
			async () =>
				thisDeviceEnvs(mode, {
					Connection,
					DaemonCommandsExecutionEnv,
					NodeExecutionEnv,
					LocalExecutionEnv,
					RemoteExecutionEnv,
					openProcess,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: ThisDevice.name,
				env: async (_thing, _workspace, { folder }) => envs.value.at(folder),
				process: (_thing, _workspace, { folder }, options) => envs.value.process(folder, options),
				// The worker runs on This device: its requests already leave from it.
				fetch: (_thing, _workspace, input, init) => plainFetch(input, init),
				// This device's own environment places the uploads, below the home its environments resolve `~` to.
				uploads: async (_thing, _workspace, context) => {
					const home = await envs.value.at(ROOT).absolutePath("~", context);
					if (!home.ok) throw home.error;
					return envPathsOn(process.platform, process.env, home.value).uploads;
				},
			},
		]);
	});
	// The part reads `MachineEnvs`: a registry is read from an object's `self` (a facet's setup only contributes), so
	// the part comes from a host-lifetime object of its own.
	contribute(host, environmentsPlugin.id("machine-part"), (part) => {
		const envs = part.registry(MachineEnvs);
		const harness = part.registry(SessionHarness);
		const runtime = part.registry(WorkerRuntime);
		// A kind's entry asks its server objects as the worker (`chord`), also for a caller whose context is not the
		// harness's (the AGENTS.md loads' and the mcp.json servers' own, a mention's call): every call carries this
		// worker's host.
		const hosted = (context: Context) => withChordHost(runtime.value.host, context);
		// Where a conversation works now: none before the harness is open.
		const locationOf = async (conversation: ConversationId, context: Context) =>
			harness.value?.location(conversationKey(conversation), context);
		// Each environment the part gave, with the name of the machine it is on and how a program starts there: the
		// prompt names the machine of the request's own environment (Durable resolves it before the sections), never a
		// location read again; a program starts where an environment runs.
		const given = new WeakMap<ExecutionEnv, Given>();
		thingHarness(part, Machine, (things) => machinePart(things, envs, given, locationOf, hosted));
		part.contribute(MachineProcesses, {
			start: async (env, options, context) => {
				const at = given.get(env);
				if (at === undefined)
					throw new Error("environments: a program starts only where a machine's environment runs");
				return at.start(options, context);
			},
		});
		part.contribute(MachineFetches, {
			fetch: (env, context) => async (input, init) => {
				const at = given.get(env);
				if (at === undefined)
					throw new Error("environments: a request leaves only from where a machine's environment runs");
				const signal = init?.signal;
				// The request's own end ends what it looks up first too.
				return at.fetch(input, init, signal ? withAbortSignal(signal, context) : context);
			},
		});
		part.contribute(MachineUploads, {
			folder: async (env, context) => {
				const at = given.get(env);
				if (at === undefined) throw new Error("environments: only a machine's environment has an uploads folder");
				return at.uploads(context);
			},
		});
	});
});

/** Where This device's environment resolves `~` from: any folder does. */
const ROOT = "/";

/**
 * An environment the part gave: the name of its machine, a program started in its folder there, a request sent from
 * it, and its uploads folder.
 */
type Given = {
	readonly machine: string;
	start(options: MachineProcessOptions, context: Context): Promise<MachineProcess>;
	fetch(input: Parameters<MachineFetch>[0], init: RequestInit | undefined, context: Context): Promise<Response>;
	uploads(context: Context): Promise<string>;
};

/** The machine kinds' entries on this worker, by kind, live. */
type Entries = RegistryValue<ReadonlyMap<KindName, MachineEnvironment>>;

/**
 * The part over `things`: the prompt section always (with no machine it says commands cannot run; `locationOf` tells
 * a machine still loading from none), and with a machine held, `env`. A held machine works for a location when its
 * grant as published has Work and its kind has an entry in `envs` (This device waits through a reload). Its reference
 * decides at the call (live, with Work now: a grant taken back since, or the reference withdrawn, gives none; a call
 * already running finishes). An entry gets the caller's context with the worker's host in it (`hosted`).
 */
function machinePart(
	things: readonly HeldMachine[],
	envs: Entries,
	given: WeakMap<ExecutionEnv, Given>,
	locationOf: LocationOf,
	hosted: (context: Context) => Context,
): HarnessPart {
	const working = (machine: ThingId) => things.find((held) => held.thing === machine && held.granted.has("work"));
	const loading = async (conversation: ConversationId, context: Context) => {
		const location = await locationOf(conversation, context);
		const held = location === undefined ? undefined : working(location.machine);
		return held !== undefined && envs.value.has(held.kind) && held.ref.state.value.kind === "loading";
	};
	const prompt = [whereSection(given, loading)];
	if (things.length === 0) return { prompt };
	return {
		prompt,
		env: async (location: HarnessLocation, context: Context) => {
			const held = working(location.machine);
			if (held === undefined || !worksNow(held)) return undefined;
			let entry = envs.value.get(held.kind);
			while (entry === undefined) {
				// Only This device is ours: its successor opens once the old daemon exits. Another kind's
				// plugin may not be installed. Read again at use: another reload or a lost grant can race the wait.
				if (held.kind !== ThisDevice.name) return undefined;
				await until(envs, (entries) => entries.has(held.kind), context);
				if (!worksNow(held)) return undefined;
				entry = envs.value.get(held.kind);
			}
			const env = await entry.env(held.thing, held.workspace, location, hosted(context));
			given.set(env, {
				machine: held.ref.name.value,
				start: (options, context) => startOn(held, envs, location, options, hosted(context)),
				fetch: (input, init, context) => fetchOn(held, envs, input, init, hosted(context)),
				uploads: (context) => uploadsOn(held, envs, hosted(context)),
			});
			return env;
		},
	};
}

/** Whether held machine `held` lets the agents work there now: its reference live, granting Work. */
function worksNow(held: HeldMachine): boolean {
	return held.ref.state.value.kind === "live" && held.ref.granted.has("work");
}

/**
 * A program started at `location` on held machine `held` through its kind's entry now: refused once the machine no
 * longer lets the agents work there, or its kind has no entry on this worker now.
 */
async function startOn(
	held: HeldMachine,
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

/**
 * A request sent from held machine `held` through its kind's entry now: refused once the machine no longer lets the
 * agents work there, or its kind has no entry on this worker any more.
 */
async function fetchOn(
	held: HeldMachine,
	envs: Entries,
	input: Parameters<MachineFetch>[0],
	init: RequestInit | undefined,
	context: Context,
): Promise<Response> {
	const entry = envs.value.get(held.kind);
	if (entry === undefined || !worksNow(held))
		throw forbidden(`environments: machine ${held.thing} no longer lets the agents work there`);
	return entry.fetch(held.thing, held.workspace, input, init, context);
}

/**
 * The uploads folder of held machine `held` through its kind's entry now: refused once the machine no longer lets the
 * agents work there, or its kind has no entry on this worker any more.
 */
async function uploadsOn(held: HeldMachine, envs: Entries, context: Context): Promise<string> {
	const entry = envs.value.get(held.kind);
	if (entry === undefined || !worksNow(held))
		throw forbidden(`environments: machine ${held.thing} no longer lets the agents work there`);
	return entry.uploads(held.thing, held.workspace, context);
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
 * `MachineFetches`' value: the machine part's one fetcher, or one whose requests are all refused while it is not live
 * (a reload). Another plugin's contribution is reported and the first by plugin name kept.
 */
function theFetcher(table: RegistryTable<MachineFetcher>, { report }: ComposeContext): MachineFetcher {
	const [first, ...more] = table;
	if (more.length > 0) {
		report({
			message: "only the environments plugin's machine part sends requests from machines",
			plugins: table.map(({ plugin }) => plugin),
		});
	}
	return first?.value ?? NO_FETCHER;
}

/** The fetcher while the machine part is not live: every request refused, so its caller tries again. */
const NO_FETCHER: MachineFetcher = {
	fetch: () => () => Promise.reject(new Error("environments: no request leaves while the machine part restarts")),
};

/**
 * `MachineUploads`' value: the machine part's one uploader, or one refusing every folder while it is not live (a
 * reload). Another plugin's contribution is reported and the first by plugin name kept.
 */
function theUploader(table: RegistryTable<MachineUploader>, { report }: ComposeContext): MachineUploader {
	const [first, ...more] = table;
	if (more.length > 0) {
		report({
			message: "only the environments plugin's machine part names machines' uploads folders",
			plugins: table.map(({ plugin }) => plugin),
		});
	}
	return first?.value ?? NO_UPLOADER;
}

/** The uploader while the machine part is not live: every folder refused, so its caller tries again. */
const NO_UPLOADER: MachineUploader = {
	folder: () => Promise.reject(new Error("environments: no uploads folder while the machine part restarts")),
};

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

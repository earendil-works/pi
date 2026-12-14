// How This device runs, on the server and on a session's worker alike (target §7): on Node by default, for speed, with
// `listFiles` through pi-env's daemon where one is found (`LocalExecutionEnv`), without it where none is; with
// `P4_LOCAL_PI_ENV=1`, wholly through the daemon (`RemoteExecutionEnv`), so every test can run the path remote machines
// take, on any machine, without SSH. Kept terminals need the daemon: in its two modes they go through its connection.
// Decided once per facet load, in its setup: the flag without a daemon throws there, so the plugin fails to load and the
// server refuses to start rather than quietly falling back to Node. Both facets make This device's environments here
// (`thisDeviceEnvs`), from the classes their own API gives: this module is imported by both, so it imports neither
// API's values, only types (which load nothing). Programs with plain pipes start through the daemon's `process`
// operation where the mode has a daemon connection, else on Node (`node-process.ts`).

import type {
	Connection,
	ExecutionEnv,
	LocalExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "./contract.worker.ts";
import { NodeProcesses } from "./node-process.ts";

/** How This device runs: on Node, Node with the daemon's `listFiles`, or wholly through the daemon. */
export type LocalMode =
	| { readonly kind: "node" }
	| { readonly kind: "listing"; readonly daemon: string }
	| { readonly kind: "pi-env"; readonly daemon: string };

/**
 * pi-env's and Node's environment classes, and pi-env's program start, as a facet's own API gives them (`/v1/server`,
 * `/v1/worker`: the same values).
 */
export type EnvClasses = {
	readonly Connection: typeof Connection;
	readonly NodeExecutionEnv: typeof NodeExecutionEnv;
	readonly LocalExecutionEnv: typeof LocalExecutionEnv;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
};

/**
 * This device's environments and programs in one mode: one environment per folder, all on one daemon connection where
 * the mode has one.
 */
export type ThisDeviceEnvs = {
	/** The environment in folder `cwd`. */
	at(cwd: string): ExecutionEnv;
	/** Starts a program in folder `cwd` (`MachineEnvironment.process`): through the daemon where there is one. */
	process(cwd: string, options: MachineProcessOptions): Promise<MachineProcess>;
	/** Resolves once they can be used: wholly through the daemon, once it answered `hello`; else at once. */
	ready(signal: AbortSignal | undefined): Promise<void>;
	/**
	 * Ends the daemon connection, where there is one, and the programs started: an environment of it fails from then on.
	 */
	close(): void;
	/** The daemon connection, where the mode has one: what This device's kept terminals go through. */
	readonly connection: Connection | undefined;
};

/** Why the flag without a daemon refuses the start, and how to get one. */
const NO_DAEMON =
	"environments: P4_LOCAL_PI_ENV=1 needs a pi-env daemon for this machine: set P4_PI_ENV_DAEMONS to a directory laid " +
	"out as pi-env's bin/, or run `npm run build:daemon` in packages/env";

/**
 * The mode `P4_LOCAL_PI_ENV` and this machine's daemon (`piEnvDaemons().local`) give; throws under the flag when there
 * is none.
 */
export function localMode(daemon: string | undefined): LocalMode {
	// A trust boundary: the process's environment, set where the Pi starts.
	if (process.env.P4_LOCAL_PI_ENV === "1") {
		if (daemon === undefined) throw new Error(NO_DAEMON);
		return { kind: "pi-env", daemon };
	}
	return daemon === undefined ? { kind: "node" } : { kind: "listing", daemon };
}

/**
 * The file namespace This device's daemon environments share with Node's (`FileSystem.id`): the same files, as
 * `NodeExecutionEnv`'s own id says.
 */
const THIS_DEVICE_FILES = "node:local";

/**
 * This device's environments in `mode`, made of `classes`: a daemon connection, where the mode has one, starts the
 * daemon at its first request.
 */
export function thisDeviceEnvs(mode: LocalMode, classes: EnvClasses): ThisDeviceEnvs {
	switch (mode.kind) {
		case "node": {
			const programs = new NodeProcesses();
			return {
				at: (cwd) => new classes.NodeExecutionEnv({ cwd }),
				process: (cwd, options) => programs.start(cwd, options),
				ready: async () => {},
				close: () => programs.close(),
				connection: undefined,
			};
		}
		case "listing": {
			const connection = new classes.Connection({ command: [mode.daemon] });
			return {
				at: (cwd) => new classes.LocalExecutionEnv({ cwd, connection }),
				process: (cwd, options) => classes.openProcess(connection, { ...options, cwd }),
				ready: async () => {},
				close: () => connection.close(),
				connection,
			};
		}
		case "pi-env": {
			const connection = new classes.Connection({ command: [mode.daemon] });
			return {
				at: (cwd) => new classes.RemoteExecutionEnv({ connection, id: THIS_DEVICE_FILES, cwd }),
				process: (cwd, options) => classes.openProcess(connection, { ...options, cwd }),
				ready: async (signal) => void (await connection.info(signal)),
				close: () => connection.close(),
				connection,
			};
		}
	}
}

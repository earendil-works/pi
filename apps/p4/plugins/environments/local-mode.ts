// How This device runs, on the server and on a session's worker alike (target §7): on Node by default, for speed, with
// `listFiles` through pi-env's daemon where one is found (`LocalExecutionEnv`), without it where none is; with
// `P4_LOCAL_PI_ENV=1`, wholly through the daemon (`RemoteExecutionEnv`), so every test can run the path remote machines
// take, on any machine, without SSH. Decided once per facet load, in its setup: the flag without a daemon throws there,
// so the plugin fails to load and the server refuses to start rather than quietly falling back to Node. Both facets make
// This device's environments here (`thisDeviceEnvs`), from the classes their own API gives: this module is imported by
// both, so it imports neither API's values, only types (which load nothing).

import type {
	Connection,
	ExecutionEnv,
	LocalExecutionEnv,
	NodeExecutionEnv,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/worker";

/** How This device runs: on Node, Node with the daemon's `listFiles`, or wholly through the daemon. */
export type LocalMode =
	| { readonly kind: "node" }
	| { readonly kind: "listing"; readonly daemon: string }
	| { readonly kind: "pi-env"; readonly daemon: string };

/**
 * pi-env's and Node's environment classes as a facet's own API gives them (`/v1/server`, `/v1/worker`: the same
 * classes).
 */
export type EnvClasses = {
	readonly Connection: typeof Connection;
	readonly NodeExecutionEnv: typeof NodeExecutionEnv;
	readonly LocalExecutionEnv: typeof LocalExecutionEnv;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
};

/** This device's environments in one mode: one per folder, all on one daemon connection where the mode has one. */
export type ThisDeviceEnvs = {
	/** The environment in folder `cwd`. */
	at(cwd: string): ExecutionEnv;
	/** Resolves once they can be used: wholly through the daemon, once it answered `hello`; else at once. */
	ready(signal: AbortSignal | undefined): Promise<void>;
	/** Ends the daemon connection, where there is one: an environment of it fails from then on. */
	close(): void;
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
		case "node":
			return { at: (cwd) => new classes.NodeExecutionEnv({ cwd }), ready: async () => {}, close: () => {} };
		case "listing": {
			const connection = new classes.Connection({ command: [mode.daemon] });
			return {
				at: (cwd) => new classes.LocalExecutionEnv({ cwd, connection }),
				ready: async () => {},
				close: () => connection.close(),
			};
		}
		case "pi-env": {
			const connection = new classes.Connection({ command: [mode.daemon] });
			return {
				at: (cwd) => new classes.RemoteExecutionEnv({ connection, id: THIS_DEVICE_FILES, cwd }),
				ready: async (signal) => void (await connection.info(signal)),
				close: () => connection.close(),
			};
		}
	}
}

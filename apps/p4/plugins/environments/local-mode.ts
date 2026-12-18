// How This device runs, on the server and on a session's worker alike (target §7): what goes through this machine's
// pi-env daemon and what runs on Node.
//
// | Mode       | When                   | Files      | Commands (`exec`) | Listing, search, programs, kept terminals    |
// | ---------- | ---------------------- | ---------- | ----------------- | -------------------------------------------- |
// | `node`     | no daemon, not Windows | Node       | Node              | Node (a walk, its programs), no kept terminals |
// | `listing`  | a daemon, not Windows  | Node       | Node              | the daemon                                   |
// | `commands` | Windows                | Node       | the daemon        | the daemon                                   |
// | `pi-env`   | `PI_ROAM_LOCAL_PI_ENV=1`    | the daemon | the daemon        | the daemon                                   |
//
// Windows and the flag need a daemon. Files stay on Node: the daemon's file calls copy Node's, a round trip slower. Windows needs the daemon for everything
// that starts a process: Node can't end what a command started there (`taskkill /T` misses a process whose parent
// exited), the daemon's job object per command ends all of it. The flag runs the path remote machines take, so every
// test can run it on any machine without SSH. Decided once per facet load, in its setup: a required daemon that is
// missing throws there, so the server refuses to start rather than quietly falling back to Node.
//
// Both facets import this module, so it imports neither API's values, only types (which load nothing).

import type {
	Connection,
	DaemonCommandsExecutionEnv,
	ExecutionEnv,
	ExecutionError,
	LocalExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "./contract.worker.ts";
import { NodeProcesses } from "./node-process.ts";

/** How This device runs (the table above). */
export type LocalMode =
	| { readonly kind: "node" }
	| { readonly kind: "listing"; readonly daemon: string }
	| { readonly kind: "commands"; readonly daemon: string }
	| { readonly kind: "pi-env"; readonly daemon: string };

/**
 * pi-env's and Node's environment classes, and pi-env's program start, as a facet's own API gives them (`/v1/server`,
 * `/v1/worker`: the same values).
 */
export type EnvClasses = {
	readonly Connection: typeof Connection;
	readonly DaemonCommandsExecutionEnv: typeof DaemonCommandsExecutionEnv;
	readonly ExecutionError: typeof ExecutionError;
	readonly NodeExecutionEnv: typeof NodeExecutionEnv;
	readonly LocalExecutionEnv: typeof LocalExecutionEnv;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
};

/**
 * This device's environments and programs in one mode: one environment per folder, all on one daemon connection where
 * the mode has one. Every environment starts programs (`process`): through the daemon where the mode has one, else on
 * Node (`NodeProcesses`).
 */
export type ThisDeviceEnvs = {
	/** The environment in folder `cwd`. */
	at(cwd: string): ExecutionEnv;
	/** Starts a program in folder `cwd` (`MachineEnvironment.process`): through the daemon where there is one. */
	process(cwd: string, options: MachineProcessOptions): Promise<MachineProcess>;
	/** Resolves once they can be used: where commands go through the daemon, once it answered `hello`; else at once. */
	ready(signal: AbortSignal | undefined): Promise<void>;
	/**
	 * Ends the daemon connection, where there is one, and the programs started: an environment of it fails from then on.
	 */
	close(): void;
	/** The daemon connection, where the mode has one: what This device's kept terminals go through. */
	readonly connection: Connection | undefined;
};

/** How to get a daemon, for the refusals of a start that needs one. */
const GET_ONE =
	"set PI_ROAM_PI_ENV_DAEMONS to a directory laid out as pi-env's bin/, or run `npm run build:daemon` in packages/env";

/** Why the flag without a daemon refuses the start. */
const FLAG_NEEDS_DAEMON = `environments: PI_ROAM_LOCAL_PI_ENV=1 needs a pi-env daemon: ${GET_ONE}`;

/** Why Windows without a daemon refuses the start. */
const WINDOWS_NEEDS_DAEMON = `environments: This device on Windows needs a pi-env daemon to run commands and programs: ${GET_ONE}`;

/**
 * The mode `PI_ROAM_LOCAL_PI_ENV`, this machine's daemon (`piEnvDaemons().local`) and its platform give; throws where the
 * mode needs a daemon and there is none.
 */
export function localMode(daemon: string | undefined, platform: NodeJS.Platform): LocalMode {
	// A trust boundary: the process's environment, set where the Pi starts.
	if (process.env.PI_ROAM_LOCAL_PI_ENV === "1") {
		if (daemon === undefined) throw new Error(FLAG_NEEDS_DAEMON);
		return { kind: "pi-env", daemon };
	}
	if (platform === "win32") {
		if (daemon === undefined) throw new Error(WINDOWS_NEEDS_DAEMON);
		return { kind: "commands", daemon };
	}
	return daemon === undefined ? { kind: "node" } : { kind: "listing", daemon };
}

/**
 * The file namespace This device's daemon environments share with Node's (`FileSystem.id`): the same files, as
 * `NodeExecutionEnv`'s own id says.
 */
const THIS_DEVICE_FILES = "node:local";

/** Why a mode that runs commands on Node is refused on Windows. */
const NODE_COMMANDS_ON_WINDOWS =
	"environments: This device on Windows runs commands and programs only through pi-env's daemon, not in mode";

/**
 * This device's environments in `mode`, made of `classes`: a daemon connection, where the mode has one, starts the
 * daemon at its first request. On Windows a mode that runs commands on Node throws: `localMode` never picks one there,
 * and a change that lets one through fails loudly instead of leaking what its commands start.
 */
export function thisDeviceEnvs(mode: LocalMode, classes: EnvClasses): ThisDeviceEnvs {
	if (process.platform === "win32" && (mode.kind === "node" || mode.kind === "listing")) {
		throw new Error(`${NODE_COMMANDS_ON_WINDOWS} ${mode.kind}`);
	}
	if (mode.kind === "node") {
		const programs = new NodeProcesses();
		return {
			at: (cwd) => withNodePrograms(new classes.NodeExecutionEnv({ cwd }), programs, classes.ExecutionError),
			process: (cwd, options) => programs.start(cwd, options),
			ready: async () => {},
			close: () => programs.close(),
			connection: undefined,
		};
	}
	const connection = new classes.Connection({ command: [mode.daemon] });
	return {
		at: (cwd) => daemonEnv(mode, connection, classes, cwd),
		process: (cwd, options) => classes.openProcess(connection, { ...options, cwd }),
		ready: async (signal) => {
			// Listing alone can wait for its first use: files and commands work without the daemon.
			if (mode.kind !== "listing") await connection.info(signal);
		},
		close: () => connection.close(),
		connection,
	};
}

/**
 * `env` with `process` through `programs` (Node's own starts, in a process group each), as the daemon's environments
 * have it: a start that fails is `spawn_error` (the folder or the program missing), `unknown` after `programs` closed.
 */
function withNodePrograms(
	env: NodeExecutionEnv,
	programs: NodeProcesses,
	Failure: typeof ExecutionError,
): ExecutionEnv {
	const start: ExecutionEnv["process"] = async (options, context) => {
		if (context.abortSignal?.aborted) return { ok: false, error: new Failure("aborted", "aborted") };
		const cwd = await env.absolutePath(options.cwd || env.cwd, context);
		if (!cwd.ok) return { ok: false, error: new Failure("spawn_error", cwd.error.message, cwd.error) };
		try {
			return { ok: true, value: await programs.start(cwd.value, options) };
		} catch (error) {
			const cause = error instanceof Error ? error : new Error(String(error));
			// A trust boundary: Node's spawn fails with its error code; `NodeProcesses` refuses a start with none.
			const code = "code" in cause ? "spawn_error" : "unknown";
			return { ok: false, error: new Failure(code, cause.message, cause) };
		}
	};
	return Object.assign(env, { process: start });
}

/** This device's environment in folder `cwd` in a mode with a daemon, on its `connection`. */
function daemonEnv(
	mode: Exclude<LocalMode, { kind: "node" }>,
	connection: Connection,
	classes: EnvClasses,
	cwd: string,
): ExecutionEnv {
	switch (mode.kind) {
		case "listing":
			return new classes.LocalExecutionEnv({ cwd, connection });
		case "commands":
			return new classes.DaemonCommandsExecutionEnv({ cwd, connection });
		case "pi-env":
			return new classes.RemoteExecutionEnv({ connection, id: THIS_DEVICE_FILES, cwd });
	}
}

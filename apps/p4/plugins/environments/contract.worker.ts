// The environments plugin's contract for worker facets (`@earendil-works/p4/v1/worker/environments`, target §7, §19):
// the machine interface's registries on session workers, for worker facets of any plugin: each machine kind's execution
// environment and programs, keyed by kind (`MachineEnvs`), and starting a program where an environment the owner's part
// gave runs (`MachineProcesses`). The owner's interface-wide harness part (`worker.ts`) asks the entry of a held
// machine's kind for the environment at a location on it, so the part never names a kind; a kind with no entry on this
// worker gives no environment. The first by plugin name keeps a kind contributed twice; the second is reported.

import type { Context, KindName, WorkspaceId } from "@earendil-works/p4/v1";
import type { ExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { HarnessLocation } from "@earendil-works/p4/v1/worker/harness";
import type { MachineId } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/**
 * A program to start with plain pipes (one speaking a protocol on stdin and stdout, an MCP server): its program and
 * arguments, run directly without a shell (on Windows a batch file such as `npx.cmd` needs `cmd.exe /c`), variables
 * added to the machine's environment variables (`env`), and where its output goes, raw bytes in order. pi-env's
 * `openProcess` options without the folder, so a kind passes them on as they are.
 */
export type MachineProcessOptions = {
	readonly argv: readonly string[];
	readonly env?: Readonly<Record<string, string>>;
	readonly onStdout: (bytes: Uint8Array) => void;
	readonly onStderr?: (bytes: Uint8Array) => void;
};

/**
 * A program running on a machine (pi-mcp's `McpPipe`, pi-env's `RemoteProcess`). When it exits, whatever it started
 * in its process group is killed with it, so a wrapper such as `npx` that exits leaves nothing running.
 */
export type MachineProcess = {
	/** Writes to its stdin, in order; dropped once stdin is closed or the program ended. */
	write(data: Uint8Array | string): void;
	/** Closes its stdin after what was written before. */
	closeStdin(): void;
	/** Kills it and its process group. */
	close(): void;
	/** Its exit code; rejects when it was lost (its machine's connection closed) and after `close()`. */
	readonly exited: Promise<number>;
};

/**
 * A machine kind's native side on a session's worker, for its machine `machine` held by the session's agent with Work
 * in `workspace` (where a kind's own server objects admit the agent): the execution environment at `location` on it,
 * and a program started in `location`'s folder there (rejects when it can't start: the folder or the program missing,
 * the machine unreachable).
 */
export type MachineEnvironment = {
	readonly kind: KindName;
	env(machine: MachineId, workspace: WorkspaceId, location: HarnessLocation, context: Context): Promise<ExecutionEnv>;
	process(
		machine: MachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess>;
};

/** The machine kinds' environments on this worker, by kind name. */
export const MachineEnvs = environmentsPlugin.registry<
	readonly MachineEnvironment[],
	ReadonlyMap<KindName, MachineEnvironment>
>(
	"envs",
	// 2: an entry's `process`.
	{ version: 2 },
);

/**
 * Starting programs where the agents work: `start` runs a program in the folder of `env`, an environment the harness
 * gave for a location (`OpenHarness.env`, asked just before: one the machine part gave in an earlier life is refused),
 * on its machine, while the machine still lets the agents work there (its reference live with Work now, its kind's
 * entry on this worker). Refused for an environment the machine part did not give, and when the machine no longer lets
 * the agents work there. A program already running is not stopped when Work goes: its starter decides that.
 */
export type MachineProcessStarter = {
	start(env: ExecutionEnv, options: MachineProcessOptions, context: Context): Promise<MachineProcess>;
};

/**
 * The machine part's starter. Contributor: the environments plugin's machine part, the one that knows which
 * environments it gave. Consumers: plugins starting programs where the agents work (stdio MCP servers on the worker),
 * none built yet.
 */
export const MachineProcesses = environmentsPlugin.registry<MachineProcessStarter, MachineProcessStarter>("processes", {
	version: 1,
});

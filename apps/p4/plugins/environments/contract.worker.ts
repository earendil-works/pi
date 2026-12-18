// The environments plugin's contract for worker facets (`@earendil-works/p4/v1/worker/environments`, target §7, §19).
// The owner's harness part asks the entry of a held machine's kind for its environment. A missing entry gives none,
// except that This device's own entry is awaited through a reload. Programs start and HTTP requests leave only where an
// environment the part gave runs (`MachineProcesses`, `MachineFetches`). Of a kind contributed twice, the first by
// plugin name keeps it; the second is reported.

import type { Context, KindName, WorkspaceId } from "@earendil-works/p4/v1";
import type { ExecutionEnv, TerminalProfiles } from "@earendil-works/p4/v1/worker";
import type { HarnessLocation } from "@earendil-works/p4/v1/worker/harness";
import type { MachineFetch, MachineId } from "./contract.ts";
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
 * its string commands run in the terminal profile whose id is `profile` (the machine's chosen shell for commands, its
 * reference's `shell`; `undefined`: its daemon's default shell, and This device without a daemon runs them on Node in
 * bash), a program started in `location`'s folder there (rejects when it can't start: the folder or the program missing,
 * the machine unreachable), an HTTP request sent from it (`MachineFetch`'s arguments; rejects as `fetch` does, and
 * when the machine can't be reached), its uploads folder (`MachineHost.uploads` on the server; rejects when the
 * machine can't be reached), and its shells as its daemon knows them now (`undefined` where it has no daemon; rejects
 * when the machine can't be reached or its daemon has no shells' list): what the prompt names the machine's default
 * shell for commands by.
 */
export type MachineEnvironment = {
	readonly kind: KindName;
	env(
		machine: MachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		profile: string | undefined,
		context: Context,
	): Promise<ExecutionEnv>;
	process(
		machine: MachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess>;
	fetch(
		machine: MachineId,
		workspace: WorkspaceId,
		input: Parameters<MachineFetch>[0],
		init: RequestInit | undefined,
		context: Context,
	): Promise<Response>;
	uploads(machine: MachineId, workspace: WorkspaceId, context: Context): Promise<string>;
	shells(machine: MachineId, workspace: WorkspaceId, context: Context): Promise<TerminalProfiles | undefined>;
};

/** The machine kinds' environments on this worker, by kind name. */
export const MachineEnvs = environmentsPlugin.registry<
	readonly MachineEnvironment[],
	ReadonlyMap<KindName, MachineEnvironment>
>(
	"envs",
	// An entry has `process`, `fetch`, `uploads` and `shells`; `env` takes the profile commands run in.
	{ version: 5 },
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

/**
 * HTTP requests from where the agents work: `fetch(env, context)` answers a fetch (`MachineFetch`) whose requests
 * leave from the machine of `env`, an environment the harness gave for a location (`OpenHarness.env`, as for
 * `MachineProcesses`), each request sent while the machine still lets the agents work there (its reference live with
 * Work at that request, its kind's entry on this worker) and refused otherwise; `context` bounds what a request looks
 * up first (a remote machine's target), a request's own `signal` the request.
 */
export type MachineFetcher = {
	fetch(env: ExecutionEnv, context: Context): MachineFetch;
};

/**
 * The machine part's fetcher. Contributor: the environments plugin's machine part, as for `MachineProcesses`.
 * Consumers: plugins sending requests from where the agents work (the MCP servers of `mcp.json` files named by URL).
 */
export const MachineFetches = environmentsPlugin.registry<MachineFetcher, MachineFetcher>("fetches", { version: 1 });

/**
 * The uploads folder where the agents work: `folder(env, context)` answers the full path of the uploads folder on the
 * machine of `env`, an environment the harness gave for a location (as for `MachineProcesses`), while the machine still
 * lets the agents work there (refused otherwise). One folder per session below it, made by its writer when missing.
 */
export type MachineUploader = {
	folder(env: ExecutionEnv, context: Context): Promise<string>;
};

/**
 * The machine part's uploads folders. Contributor: the environments plugin's machine part, as for `MachineProcesses`.
 * Consumers: plugins writing files for the session where the agents work (the model tools' images).
 */
export const MachineUploads = environmentsPlugin.registry<MachineUploader, MachineUploader>("uploads", { version: 1 });

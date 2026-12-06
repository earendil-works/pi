// What the tests of the whole share besides `/v1/testing`'s `testServer`: the probe's directory (a plugin under test
// that drives a session's worker), the agents probe's (the route's `SessionAccess` as a test sets it, in the sessions
// plugin's place), a test person and letting a
// principal in on a session (`letIn`), a single-file worker plugin serving one value (`constantPlugin`), and for
// launched processes (the command's and the release's tests, the bench) a foreground `p4 server` (`launch`), a
// process's children (`childrenOf`), whether a process lives (`alive`) and when it started (`startOf`, to kill only
// that one).

import { type ChildProcess, spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { type Context, type Host, type P4Principal, plugin, Session, SessionId, str } from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ProbeAgents } from "./plugins/probe/contract.ts";

/** The probe (`test/plugins/probe/`): a test server's plugin under test (`testServer({ plugins: [PROBE] })`). */
export const PROBE = fileURLToPath(new URL("./plugins/probe/", import.meta.url));

/**
 * The agents probe (`test/plugins/agents-probe/`): `SessionAccess` from the probe's answers (`letIn`, `shut`), in the
 * sessions plugin's place: `testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: WITHOUT_SESSIONS })`.
 */
export const AGENTS_PROBE = fileURLToPath(new URL("./plugins/agents-probe/", import.meta.url));

/**
 * What a test server with the agents probe leaves out: the sessions plugin, the other server of `SessionAccess`, and
 * the coding plugin, which builds on it (its project kind reads the sessions plugin's nearest defaults).
 */
export const WITHOUT_SESSIONS = ["sessions", "coding"] as const;

/** A person the tests sign in as. */
export const ANN: P4Principal = { kind: "person", person: ids.person("ann"), name: "Ann" };

/**
 * Lets `principal` in on session `session`'s agent thing on the server `host` (the agents probe's `SessionAccess`), so
 * the route admits it to that session's worker; `ticks` default to Read and Send.
 */
export function letIn(
	host: Host<P4Principal>,
	session: SessionId,
	principal: P4Principal,
	context: Context,
	ticks: readonly string[] = ["read", "send"],
): Promise<null> {
	return host.root(
		async (ctx) =>
			(await ctx.get(ProbeAgents, {})).letIn({ session, callerKey: callerKey(principal), ticks: [...ticks] }, ctx),
		context,
	);
}

/** Takes `principal` out of session `session`'s agent thing again: the route cuts its holds on the worker off. */
export function shut(
	host: Host<P4Principal>,
	session: SessionId,
	principal: P4Principal,
	context: Context,
): Promise<null> {
	return host.root(
		async (ctx) => (await ctx.get(ProbeAgents, {})).shut({ session, callerKey: callerKey(principal) }, ctx),
		context,
	);
}

/** Whether process `pid` lives. */
export function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** A `p4 server` launched in the foreground: its pid and port, once it printed them. */
export type Launched = {
	readonly pid: number;
	readonly port: number;
	readonly dataDir: string;
	/** Its exit code once it exited (`null` when a signal ended it). */
	readonly exited: Promise<number | null>;
	/** Sends it `signal` unless it exited: never to another process that has its pid by now. */
	kill(signal: NodeJS.Signals): void;
	stop(): Promise<void>;
};

/**
 * Launches `p4 server` on `dataDir` on a free port, `command` being Node's arguments that run `p4` (a checkout's
 * `COMMAND`, or an installed release's `p4.js`), with `env` (this process's by default); resolves once it printed its
 * port. `stderr` gets its standard error (this process's by default).
 */
export async function launch(
	command: readonly string[],
	dataDir: string,
	env: NodeJS.ProcessEnv = process.env,
	options: { readonly stderr?: (text: string) => void } = {},
): Promise<Launched> {
	const child = spawn(process.execPath, [...command, "server", "--dir", dataDir, "--port", "0"], {
		stdio: ["ignore", "pipe", options.stderr === undefined ? "inherit" : "pipe"],
		env,
	});
	child.stderr?.on("data", (chunk: Buffer) => options.stderr?.(chunk.toString()));
	const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
	const port = await new Promise<number>((resolve, reject) => {
		let out = "";
		child.stdout?.on("data", (chunk: Buffer) => {
			out += chunk.toString();
			// The whole line: a chunk may end inside the number.
			const found = /port (\d+)(?:\.|\n)/.exec(out);
			if (found !== null) resolve(Number(found[1]));
		});
		child.once("exit", (code) => reject(new Error(`p4 server exited with ${code}`)));
	});
	// Node signals a child only until it reaped its exit.
	return {
		pid: child.pid!,
		port,
		dataDir,
		exited,
		kill: (signal) => void child.kill(signal),
		stop: () => stop(child),
	};
}

/** Stops `child` with `SIGTERM` and waits for its exit. */
async function stop(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once("exit", resolve));
	child.kill("SIGTERM");
	await exited;
}

/**
 * When process `pid` started (its start time in `/proc/<pid>/stat`), which a later process given the same pid does not
 * share; `undefined` when it is gone or the system has no `/proc` (a cleanup then leaves it to `p4 stop`).
 */
export async function startOf(pid: number): Promise<string | undefined> {
	const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => undefined);
	// The fields after the command's closing parenthesis, from the third (the state) on: the start time is the 22nd.
	return stat?.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
}

/** The children of process `pid`, each with its command line (`/proc/*\/stat`: Android has no `children` file). */
export async function childrenOf(pid: number): Promise<{ readonly pid: number; readonly args: readonly string[] }[]> {
	const children: { pid: number; args: string[] }[] = [];
	for (const entry of await readdir("/proc")) {
		if (!/^\d+$/.test(entry)) continue;
		// A process may exit while it is read: it is none of the children then.
		const stat = await readFile(`/proc/${entry}/stat`, "utf8").catch(() => "");
		if (Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) !== pid) continue;
		const command = await readFile(`/proc/${entry}/cmdline`, "utf8").catch(() => "");
		children.push({ pid: Number(entry), args: command.split("\0").filter((arg) => arg !== "") });
	}
	return children;
}

/** The contract of a plugin `constantPlugin` writes: one value on a session's worker. */
export function constantContract(name: string) {
	return plugin(name).remote(name, {
		version: 1,
		params: { session: SessionId },
		hostAddress: ({ session }) => Session({ session }),
		state: { value: str() },
	});
}

/**
 * The source of single-file worker plugin `name` (`<name>.worker.ts`, written into a root) serving
 * `constantContract(name)` with `value`: a test writes it again with another value and applies it.
 */
export function constantPlugin(name: string, value: string): string {
	return `import {
	constant,
	defineFacet,
	plugin,
	Session,
	SessionId,
	str,
} from "@earendil-works/p4/v1";
const Constant = plugin(${JSON.stringify(name)}).remote(${JSON.stringify(name)}, {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { value: str() },
});
export default defineFacet((host) => {
	host.serve(Constant, () => ({ value: constant(${JSON.stringify(value)}) }));
});
`;
}

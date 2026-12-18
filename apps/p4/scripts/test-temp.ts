// The test and mutation runners' temporary folders, and the processes a run leaves in them. esbuild lists every
// ancestor folder of a file it bundles in full, once per build: under a crowded system temporary folder a server spent
// a second or more per plugin doing so.
//
// A launched copy's supervisor detaches into a session of its own, out of reach of the job's process group, and would
// outlive a job that timed out or a run that was stopped, with its server and workers. So before a run's folder goes,
// every process the run launched ends, chosen by evidence of that launch only, never because something merely names
// the folder (a person's shell, editor or `tail -f` in it):
// - on Linux, its environment: `TMPDIR`, `TEMP` or `TMP` (set by `setTestTemp`, inherited by everything a run starts)
//   or `P4_TEST_JOB` (the runner's mark of each job) at or under the run's folder;
// - a launched copy's supervisor: Node running `src/supervisor.ts` (`dist/supervisor.js` in a release) with a data
//   folder under the run's folder (`bin.ts` `startedOn`), the only evidence `ps` gives on macOS;
// - the descendants of those;
// never a process with a controlling terminal: a run's are all detached.
// Each is signalled only while its pid still has the start the scan saw: SIGTERM once (also across the runner's own
// stops of a job's process group), SIGKILL after the grace. Windows reaps nothing.
//
// A folder is stale once the runner that made it is gone (its `owner` file: pid and start), or, without that file, a
// day after its last change; the next run's start ends its processes and removes it. A folder whose processes did not
// all end stays for the next start to try again.

import { execFileSync } from "node:child_process";
import {
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

const A_DAY_MS = 24 * 60 * 60 * 1000;

/** How long the processes of a run get to end on SIGTERM before SIGKILL, and then for the SIGKILL. */
export const GRACE_MS = 5000;
const KILL_MS = 2000;

/** The file in a run's folder naming the runner that made it: `<pid> <start>`. */
const OWNER = "owner";

/** The environment variables whose value marks a process as launched by a run (Linux). */
const RUN_VARIABLES = ["TMPDIR", "TEMP", "TMP", "P4_TEST_JOB"];

/** A process as a scan sees it. */
export interface Seen {
	readonly pid: number;
	readonly ppid: number;
	readonly pgid: number;
	/** Its start time, as the system says it: a pid reused by a later process has another. */
	readonly start: string;
	/** Whether it has a controlling terminal. */
	readonly tty: boolean;
	/** Its command line's arguments (only when asked; where `ps` gives only the whole line, its words). */
	readonly args: readonly string[];
	/** Its environment's `name=value` entries (Linux), none where the system doesn't say them. */
	readonly env: readonly string[];
}

/** What the reaper reads and signals: this system's processes (a test gives a stand-in). */
export interface ProcessTable {
	/** This user's live processes (no zombies); their arguments only `withArgs`. */
	list(withArgs: boolean): Seen[];
	/** The starts of those of `pids` alive now (no zombies). */
	startsOf(pids: readonly number[]): Map<number, string>;
	signal(pid: number, signal: NodeJS.Signals): void;
}

/**
 * Gives this runner and its children a temporary folder of their own until exit, after ending the processes of stale
 * runs and removing their folders. SIGINT and SIGTERM call `stop` (the runner's stop of its jobs) and exit, so the exit
 * handler ends the run's processes then too.
 */
export function setTestTemp(stop?: () => void, table: ProcessTable = PROCESSES): string {
	const rootPath = join(userCacheFolder(), "p4-tests");
	mkdirSync(rootPath, { recursive: true });
	// Its real path once: an entry under it is never followed anywhere else.
	const root = realpathSync(rootPath);
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		// A real folder only: a link named like a run could point anywhere.
		if (!entry.isDirectory() || !entry.name.startsWith("run-")) continue;
		const folder = join(root, entry.name);
		if (isStale(folder, table)) endRun(folder, { table, says: console.error });
	}
	const folder = mkdtempSync(join(root, "run-"));
	writeFileSync(join(folder, OWNER), `${process.pid} ${startOf(process.pid, table) ?? "-"}\n`);
	// Also what this process stopped itself (its jobs' groups, a timed-out job's leftovers) and may still be ending.
	process.once("exit", () => endRun(folder, { table, says: console.error, before: terminated }));
	const stopped = (): void => {
		stop?.();
		process.exit(124);
	};
	process.on("SIGINT", stopped);
	process.on("SIGTERM", stopped);
	for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = folder;
	return folder;
}

/**
 * Whether the run that made `folder` is over: its owner is no longer that process, or (no owner file, or one this
 * system can't check) the folder is a day old.
 */
function isStale(folder: string, table: ProcessTable): boolean {
	// Another run may remove it meanwhile.
	const info = lstatSync(folder, { throwIfNoEntry: false });
	if (!info?.isDirectory()) return false;
	let owner: string | undefined;
	try {
		owner = readFileSync(join(folder, OWNER), "utf8");
	} catch {
		// None yet (a run that just made its folder is fresh) or none at all (an older runner's).
	}
	const [pid, start] = owner?.trim().split(" ") ?? [];
	if (/^\d+$/.test(pid ?? "") && start !== undefined && start !== "-") return startOf(Number(pid), table) !== start;
	return Date.now() - info.mtimeMs > A_DAY_MS;
}

/**
 * Ends the processes the run of `folder` launched (see the file's head), then removes the folder unless some did not
 * end. Synchronous, so an `exit` handler can run it. Returns the processes left.
 */
export function endRun(
	folder: string,
	{
		table = PROCESSES,
		graceMs = GRACE_MS,
		says,
		before = new Map(),
	}: {
		table?: ProcessTable;
		graceMs?: number;
		says?: (line: string) => void;
		/** Processes this process sent SIGTERM before, pid to start: targets too, not sent another. */
		before?: Map<number, string>;
	} = {},
): Seen[] {
	const ending = new Ending(table, (seen) => launchedBy(seen, folder), {
		withArgs: true,
		sent: before,
		takesSent: true,
	});
	const left = ending.untilGone(graceMs);
	if (ending.found.size > left.length)
		says?.(`p4 tests: ended ${count(ending.found.size - left.length)} the run left under ${folder}`);
	if (left.length > 0) {
		says?.(
			`p4 tests: ${count(left.length)} under ${folder} did not end (pids ${left.map((seen) => seen.pid).join(", ")}); ` +
				"the folder stays for the next run to try again",
		);
		return left;
	}
	rmSync(folder, { recursive: true, force: true });
	return left;
}

/**
 * Starts ending what a stopped job left running outside its process group (a launched copy's supervisor), by its
 * `P4_TEST_JOB` (Linux only: elsewhere no process says its environment, and the run's end ends them): SIGTERM now,
 * SIGKILL with `kill` once the grace is over. What is still alive when the run ends, the run's end takes over.
 */
export function endJobLeftovers(marker: string, table: ProcessTable = PROCESSES): { found: number; kill(): void } {
	if (process.platform !== "linux" && table === PROCESSES) return { found: 0, kill: () => {} };
	const entry = `P4_TEST_JOB=${marker}`;
	const ending = new Ending(table, (seen) => seen.env.includes(entry), {
		withArgs: false,
		sent: terminated,
		takesSent: false,
	});
	const found = ending.sweep().length;
	return { found, kill: () => ending.kill(ending.sweep()) };
}

/**
 * Signals the process group `pgid` (a job's), counting its members as sent SIGTERM so no sweep sends them another (a
 * second SIGTERM ends a Node process that handles the first with `process.once`).
 */
export function signalGroup(pgid: number, signal: NodeJS.Signals, table: ProcessTable = PROCESSES): void {
	if (signal === "SIGTERM")
		for (const seen of table.list(false)) if (seen.pgid === pgid) terminated.set(seen.pid, seen.start);
	table.signal(-pgid, signal);
}

/** The processes this one sent SIGTERM, pid to start: every sweep and stop of this process shares them. */
const terminated = new Map<number, string>();

/** An ending of the processes `picks` chooses, their descendants and those it found before, by identity. */
class Ending {
	/** Every process this ending found alive, pid to start. */
	readonly found = new Map<number, string>();

	private readonly table: ProcessTable;
	private readonly picks: (seen: Seen) => boolean;
	/** Whether `picks` reads the processes' arguments. */
	private readonly withArgs: boolean;
	/** Processes sent SIGTERM (by this process), kept up to date: never sent another. */
	private readonly sent: Map<number, string>;
	/** Whether those are targets too while they live (the run's end), or only this ending's own (a job's). */
	private readonly takesSent: boolean;

	constructor(
		table: ProcessTable,
		picks: (seen: Seen) => boolean,
		{ withArgs, sent, takesSent }: { withArgs: boolean; sent: Map<number, string>; takesSent: boolean },
	) {
		this.table = table;
		this.picks = picks;
		this.withArgs = withArgs;
		this.sent = sent;
		this.takesSent = takesSent;
	}

	/** The targets alive now; SIGTERM to those not sent it yet. */
	sweep(): Seen[] {
		const all = this.table.list(this.withArgs);
		const children = new Map<number, Seen[]>();
		for (const seen of all) {
			const siblings = children.get(seen.ppid);
			if (siblings === undefined) children.set(seen.ppid, [seen]);
			else siblings.push(seen);
		}
		const picked = new Map<number, Seen>();
		const pick = (seen: Seen): void => {
			if (seen.tty || seen.pid === process.pid || picked.has(seen.pid)) return;
			picked.set(seen.pid, seen);
			for (const child of children.get(seen.pid) ?? []) pick(child);
		};
		for (const seen of all) {
			const known =
				this.found.get(seen.pid) === seen.start || (this.takesSent && this.sent.get(seen.pid) === seen.start);
			if (known || this.picks(seen)) pick(seen);
		}
		const alive = [...picked.values()];
		for (const seen of alive) this.found.set(seen.pid, seen.start);
		this.signal(
			alive.filter((seen) => this.sent.get(seen.pid) !== seen.start),
			"SIGTERM",
		);
		return alive;
	}

	kill(alive: readonly Seen[]): void {
		this.signal(alive, "SIGKILL");
	}

	/**
	 * Sweeps until two sweeps in a row find nothing (a process may start a child as it exits), SIGKILL after `graceMs`;
	 * returns those left after the SIGKILL's time.
	 */
	untilGone(graceMs: number): Seen[] {
		const began = Date.now();
		let empty = 0;
		for (;;) {
			const alive = this.sweep();
			if (alive.length === 0) {
				if (++empty === 2) return [];
				continue;
			}
			empty = 0;
			const elapsed = Date.now() - began;
			if (elapsed >= graceMs + KILL_MS) return alive;
			if (elapsed >= graceMs) this.kill(alive);
			sleep(100);
		}
	}

	/** Signals each of `targets` whose pid still has the start the sweep saw. */
	private signal(targets: readonly Seen[], signal: NodeJS.Signals): void {
		if (targets.length === 0) return;
		const now = this.table.startsOf(targets.map((seen) => seen.pid));
		for (const seen of targets) {
			if (now.get(seen.pid) !== seen.start) continue;
			if (signal === "SIGTERM") this.sent.set(seen.pid, seen.start);
			this.table.signal(seen.pid, signal);
		}
	}
}

/** The start of process `pid` as this system says it; none when it is gone (or a zombie), or on Windows. */
export function startOf(pid: number, table: ProcessTable = PROCESSES): string | undefined {
	return table.startsOf([pid]).get(pid);
}

/** Whether the run of `folder` launched `seen`, by its environment or as a launched copy's supervisor. */
function launchedBy(seen: Seen, folder: string): boolean {
	const under = (path: string): boolean => path === folder || path.startsWith(folder + sep);
	for (const entry of seen.env) {
		const equals = entry.indexOf("=");
		if (RUN_VARIABLES.includes(entry.slice(0, equals)) && under(entry.slice(equals + 1))) return true;
	}
	const entry = seen.args.findIndex(
		(arg) => arg.endsWith(`${sep}src${sep}supervisor.ts`) || arg.endsWith(`${sep}dist${sep}supervisor.js`),
	);
	return entry !== -1 && under(seen.args[entry + 1] ?? "");
}

function count(processes: number): string {
	return `${processes} process${processes === 1 ? "" : "es"}`;
}

/** Linux: from `/proc`, which says the environment of this user's own processes only. */
const PROC: ProcessTable = {
	list(withArgs) {
		const all: Seen[] = [];
		for (const name of readdirSync("/proc")) {
			if (!/^\d+$/.test(name)) continue;
			try {
				const fields = statFields(readFileSync(`/proc/${name}/stat`, "utf8"));
				if (fields[0] === "Z" || fields[0] === "X") continue;
				all.push({
					pid: Number(name),
					ppid: Number(fields[1]),
					pgid: Number(fields[2]),
					start: fields[19],
					tty: fields[4] !== "0",
					env: readFileSync(`/proc/${name}/environ`, "utf8").split("\0"),
					args: withArgs ? readFileSync(`/proc/${name}/cmdline`, "utf8").split("\0") : [],
				});
			} catch {
				// Another user's (its environment can't be read), or it ended between the listing and the reads.
			}
		}
		return all;
	},
	startsOf(pids) {
		const starts = new Map<number, string>();
		for (const pid of pids) {
			try {
				const fields = statFields(readFileSync(`/proc/${pid}/stat`, "utf8"));
				if (fields[0] !== "Z" && fields[0] !== "X") starts.set(pid, fields[19]);
			} catch {
				// Gone.
			}
		}
		return starts;
	},
	signal: kill,
};

/** `/proc/<pid>/stat`'s fields after the command's name (which may hold spaces and parentheses): state, ppid, pgrp, session, tty_nr, ..., starttime (the 20th). */
function statFields(stat: string): string[] {
	return stat.slice(stat.lastIndexOf(")") + 2).split(" ");
}

/** macOS and other systems with `ps`: no environments, the command line as one string (best effort). */
const PS: ProcessTable = {
	list() {
		const uid = process.getuid?.();
		const all: Seen[] = [];
		for (const line of ps(["-axww", "-o", "uid=,pid=,ppid=,pgid=,tty=,stat=,lstart=,command="])) {
			// lstart is five words in the C locale: "Mon Dec  1 10:00:00 2025".
			const match =
				/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
			if (!match || Number(match[1]) !== uid || match[6].startsWith("Z")) continue;
			all.push({
				pid: Number(match[2]),
				ppid: Number(match[3]),
				pgid: Number(match[4]),
				tty: match[5] !== "??" && match[5] !== "-",
				start: match[7],
				args: match[8].split(/\s+/),
				env: [],
			});
		}
		return all;
	},
	startsOf(pids) {
		const starts = new Map<number, string>();
		for (const line of ps(["-o", "pid=,stat=,lstart=", "-p", pids.join(",")])) {
			const match = /^\s*(\d+)\s+(\S+)\s+(.*\S)\s*$/.exec(line);
			if (match && !match[2].startsWith("Z")) starts.set(Number(match[1]), match[3]);
		}
		return starts;
	},
	signal: kill,
};

/** `ps`'s lines in the C locale (its dates in English); none when it fails. */
function ps(args: readonly string[]): string[] {
	try {
		return execFileSync("ps", args, {
			encoding: "utf8",
			env: { ...process.env, LC_ALL: "C" },
			timeout: 10_000,
			maxBuffer: 64 * 1024 * 1024,
		}).split("\n");
	} catch {
		// `ps -p` exits 1 when none of the pids lives.
		return [];
	}
}

/** Windows: no reaping. */
const NONE: ProcessTable = { list: () => [], startsOf: () => new Map(), signal: () => {} };

const PROCESSES = process.platform === "linux" ? PROC : process.platform === "win32" ? NONE : PS;

function kill(pid: number, signal: NodeJS.Signals): void {
	try {
		process.kill(pid, signal);
	} catch {
		// It ended already.
	}
}

/** Blocks for `ms`: the `exit` handler that ends a run's processes can't wait on a timer. */
function sleep(ms: number): void {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** The user's cache folder: %LOCALAPPDATA% on Windows, ~/Library/Caches on macOS, $XDG_CACHE_HOME or ~/.cache elsewhere. */
function userCacheFolder(): string {
	if (process.platform === "win32") return process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
	if (process.platform === "darwin") return join(homedir(), "Library", "Caches");
	return process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
}

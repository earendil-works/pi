// The test and mutation runners' temporary folders, and the processes a run leaves in them. esbuild lists every
// ancestor folder of a file it bundles in full, once per build: under a crowded system temporary folder a server spent
// a second or more per plugin doing so.
//
// A launched copy's supervisor detaches into a session of its own, out of reach of the job's process group, and would
// outlive a job that timed out or a run that was stopped, with its server and workers. So before a run's folder goes,
// every process the run launched ends, chosen by evidence of that launch only, never because something merely names
// the folder (a person's shell, editor or `tail -f` in it):
// - on Linux, its environment: `TMPDIR`, `TEMP` or `TMP` (set by `setTestTemp`, inherited by everything a run starts)
//   at or under the run's folder, or `PI_ROAM_TEST_JOB` naming one of its jobs (`<folder>/job-<n>`, the runner's mark);
// - a launched copy's supervisor, by its whole command line as `bin.ts` `startedOn` launches it (`install.ts`
//   `filesOf`): Node, its flags, `src/supervisor.ts` (`dist/supervisor.js` in a release), a data and a state folder
//   under the run's folder, then the server's command of the same install (`src/bin.ts` with its flags, or
//   `dist/pi-roam.js`), `server`, maybe `--port <n>`; the only evidence `ps` gives on macOS;
// - the descendants of those, reached only through processes that still have the start the scan saw;
// never a process with a controlling terminal: a run's are all detached.
// Each is signalled only while its pid still has the start the scan saw, checked right before the signal (which
// narrows a reuse of the pid, never rules it out): SIGTERM once (also across the runner's own stops of a job's process
// group), SIGKILL a grace after its SIGTERM. A sweep that can't read its candidates' starts signals no one new, and
// a run's end that couldn't check them keeps the folder; `ps` counts only when it says nothing on stderr. Windows
// reaps nothing.
//
// A folder is stale once the runner that made it is gone: its `owner` file names the runner's pid and start, and that
// pid no longer runs or has another start (on Windows, which says no start, once the pid no longer runs). An owner file
// that can't be read or has another shape, or an owner that can't be checked, keeps the folder; a folder without one
// (an older runner's) is stale a day after its last change. The next run's start ends a stale run's processes and
// removes its folder; a folder whose processes did not all end stays for the next start to try again.

import { spawnSync } from "node:child_process";
import {
	chmodSync,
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
import { hostNameOf } from "../src/api/v1/shared/host-name.ts";
import { isListenHost } from "../src/listen-hosts.ts";

const A_DAY_MS = 24 * 60 * 60 * 1000;

/** How long the processes of a run get to end on SIGTERM before SIGKILL, and then for the SIGKILL. */
export const GRACE_MS = 5000;
const KILL_MS = 2000;

/** How soon a timed-out job's escalation tries again when it couldn't tell which processes are alive. */
const UNKNOWN_RETRY_MS = 1000;

/** The file in a run's folder naming the runner that made it: `<pid> <start>`, the start as `startOf` says it. */
const OWNER = "owner";

/** An owner file's line: the pid, then the start (Linux: a number; `ps`: five words in the C locale; Windows: `-`). */
const OWNER_LINE = /^(\d+) (-|\d+|[A-Z][a-z]{2} [A-Z][a-z]{2} +\d{1,2} \d\d:\d\d:\d\d \d{4})\n?$/;

/** The environment variables whose value at or under a run's folder marks a process as launched by it (Linux). */
const RUN_VARIABLES = ["TMPDIR", "TEMP", "TMP"];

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
	/** This user's live processes (no zombies); their arguments only `withArgs`. Throws when it can't list them. */
	list(withArgs: boolean): Seen[];
	/** The starts of those of `pids` alive now (no zombies); `undefined` when it can't tell. */
	startsOf(pids: readonly number[]): Map<number, string> | undefined;
	signal(pid: number, signal: NodeJS.Signals): void;
}

/**
 * Gives this runner and its children a temporary folder of their own until exit, after ending the processes of stale
 * runs and removing their folders. SIGINT and SIGTERM call `stop` (the runner's stop of its jobs) and exit, so the exit
 * handler ends the run's processes then too.
 */
export function setTestTemp(stop?: () => void, table: ProcessTable = PROCESSES): string {
	const rootPath = join(userCacheFolder(), "pi-roam-tests");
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
 * Whether the run that made `folder` is over: its owner is gone (see the file's head). Anything unclear (an owner file
 * it can't read or of another shape, an owner it can't check) keeps the folder.
 */
function isStale(folder: string, table: ProcessTable): boolean {
	// Another run may remove it meanwhile.
	const info = lstatSync(folder, { throwIfNoEntry: false });
	if (!info?.isDirectory()) return false;
	let owner: string;
	try {
		owner = readFileSync(join(folder, OWNER), "utf8");
	} catch (error) {
		// None: an older runner's folder, or one a run just made (fresh, so kept).
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return Date.now() - info.mtimeMs > A_DAY_MS;
		return false;
	}
	const line = OWNER_LINE.exec(owner);
	if (line === null) return false;
	const pid = Number(line[1]);
	if (line[2] === "-") return !pidRuns(pid);
	const now = table.startsOf([pid]);
	return now !== undefined && now.get(pid) !== line[2];
}

/** Whether a process `pid` runs, whoever it is (Windows, which says no start). */
function pidRuns(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		// Only an answer that no such process exists says it is gone.
		return (error as NodeJS.ErrnoException).code !== "ESRCH";
	}
}

/**
 * Ends the processes the run of `folder` launched (see the file's head), then removes the folder unless some did not
 * end or it couldn't tell. Synchronous, so an `exit` handler can run it. Returns the processes left; `undefined` when
 * it couldn't list or check them (the folder kept).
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
		/** Processes this process sent SIGTERM before: targets too, not sent another, SIGKILL a grace after their SIGTERM. */
		before?: Map<number, Terminated>;
	} = {},
): Seen[] | undefined {
	const ending = new Ending(table, (seen) => launchedBy(seen, folder), {
		withArgs: true,
		sent: before,
		takesSent: true,
	});
	let left: Seen[] | undefined;
	try {
		left = ending.untilGone(graceMs);
	} catch (error) {
		says?.(
			`Pi Roam tests: could not list the processes under ${folder} (${error}); the folder stays for the next run`,
		);
		return undefined;
	}
	if (left === undefined) {
		says?.(`Pi Roam tests: could not check the processes under ${folder}; the folder stays for the next run`);
		return undefined;
	}
	if (ending.found.size > left.length)
		says?.(`Pi Roam tests: ended ${count(ending.found.size - left.length)} the run left under ${folder}`);
	if (left.length > 0) {
		says?.(
			`Pi Roam tests: ${count(left.length)} under ${folder} did not end (pids ${left.map((seen) => seen.pid).join(", ")}); ` +
				"the folder stays for the next run to try again",
		);
		return left;
	}
	removed(folder);
	return left;
}

/**
 * Removes `folder`, also where a test that was killed left folders in it read-only: every other run's start removes it
 * too and would stop there.
 */
function removed(folder: string): void {
	try {
		rmSync(folder, { recursive: true, force: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EACCES") throw error;
		const writable = (dir: string): void => {
			chmodSync(dir, 0o700);
			for (const entry of readdirSync(dir, { withFileTypes: true }))
				if (entry.isDirectory()) writable(join(dir, entry.name));
		};
		writable(folder);
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * Starts ending what a stopped job left running outside its process group (a launched copy's supervisor), by its
 * `PI_ROAM_TEST_JOB` (Linux only: elsewhere no process says its environment, and the run's end ends them): SIGTERM now
 * (`sent`: how many it sent). `escalate`, once the grace is over, sends SIGTERM to any found since and SIGKILL to
 * those whose SIGTERM is `graceMs` old; it returns how long until the next is due (`undefined`: none waits). What is
 * still alive when the run ends, the run's end takes over.
 */
export function endJobLeftovers(
	marker: string,
	table: ProcessTable = PROCESSES,
	graceMs = GRACE_MS,
): { sent: number; escalate(): number | undefined } {
	if (process.platform !== "linux" && table === PROCESSES) return { sent: 0, escalate: () => undefined };
	const entry = `PI_ROAM_TEST_JOB=${marker}`;
	const ending = new Ending(table, (seen) => seen.env.includes(entry), {
		withArgs: false,
		sent: terminated,
		takesSent: false,
	});
	ending.sweep();
	return {
		sent: ending.terms,
		escalate: () => {
			const alive = ending.sweep();
			// Can't tell now: again a while later.
			if (alive === undefined) return UNKNOWN_RETRY_MS;
			return ending.escalate(alive, graceMs, Date.now());
		},
	};
}

/**
 * Signals the process group `pgid` (a job's), counting its members as sent SIGTERM so no sweep sends them another (a
 * second SIGTERM ends a Node process that handles the first with `process.once`).
 */
export function signalGroup(pgid: number, signal: NodeJS.Signals, table: ProcessTable = PROCESSES): void {
	try {
		if (signal === "SIGTERM")
			for (const seen of table.list(false))
				if (seen.pgid === pgid) terminated.set(seen.pid, { start: seen.start, at: Date.now() });
	} catch {
		// It can't list the processes: the group gets its signal all the same.
	}
	table.signal(-pgid, signal);
}

/** A process sent SIGTERM: its start, and when. */
export interface Terminated {
	readonly start: string;
	readonly at: number;
}

/** The processes this one sent SIGTERM, by pid: every sweep and stop of this process shares them. */
const terminated = new Map<number, Terminated>();

/** An ending of the processes `picks` chooses, their descendants and those it found before, by identity. */
class Ending {
	/** Every process this ending found alive, pid to start. */
	readonly found = new Map<number, string>();

	private readonly table: ProcessTable;
	private readonly picks: (seen: Seen) => boolean;
	/** Whether `picks` reads the processes' arguments. */
	private readonly withArgs: boolean;
	/** Processes sent SIGTERM (by this process), kept up to date: never sent another. */
	private readonly sent: Map<number, Terminated>;
	/** Whether those are targets too while they live (the run's end), or only this ending's own (a job's). */
	private readonly takesSent: boolean;

	constructor(
		table: ProcessTable,
		picks: (seen: Seen) => boolean,
		{ withArgs, sent, takesSent }: { withArgs: boolean; sent: Map<number, Terminated>; takesSent: boolean },
	) {
		this.table = table;
		this.picks = picks;
		this.withArgs = withArgs;
		this.sent = sent;
		this.takesSent = takesSent;
	}

	/** How many SIGTERMs this ending sent. */
	terms = 0;

	/**
	 * The targets alive now; SIGTERM to those not sent it yet. `undefined` when it can't tell (their starts can't be
	 * read): then it signals no one new.
	 */
	sweep(): Seen[] | undefined {
		const all = this.table.list(this.withArgs);
		const children = new Map<number, Seen[]>();
		for (const seen of all) {
			const siblings = children.get(seen.ppid);
			if (siblings === undefined) children.set(seen.ppid, [seen]);
			else siblings.push(seen);
		}
		const roots = all.filter(
			(seen) =>
				this.found.get(seen.pid) === seen.start ||
				(this.takesSent && this.sent.get(seen.pid)?.start === seen.start) ||
				this.picks(seen),
		);
		// The listing is no snapshot: a pid listed may have been taken by another process since, and a child listed
		// under it may be the newcomer's. Only processes that still have the start the listing saw count, and only their
		// children are taken.
		const candidates = reach(roots, children, () => true);
		if (candidates.length === 0) return [];
		const now = this.table.startsOf(candidates.map((seen) => seen.pid));
		if (now === undefined) return undefined;
		const alive = reach(roots, children, (seen) => now.get(seen.pid) === seen.start);
		for (const seen of alive) this.found.set(seen.pid, seen.start);
		this.signal(
			alive.filter((seen) => this.sent.get(seen.pid)?.start !== seen.start),
			"SIGTERM",
		);
		return alive;
	}

	/**
	 * SIGKILL to those of `alive` whose SIGTERM is `graceMs` old (one with none recorded counts from `since`); returns how
	 * long until the next is due, `undefined` when none waits.
	 */
	escalate(alive: readonly Seen[], graceMs: number, since: number): number | undefined {
		const now = Date.now();
		const due: Seen[] = [];
		let next: number | undefined;
		for (const seen of alive) {
			const sent = this.sent.get(seen.pid);
			const wait = (sent?.start === seen.start ? sent.at : since) + graceMs - now;
			if (wait <= 0) due.push(seen);
			else next = Math.min(next ?? wait, wait);
		}
		this.signal(due, "SIGKILL");
		return next;
	}

	/**
	 * Sweeps until two sweeps in a row find nothing (a process may start a child as it exits), each process getting
	 * SIGKILL `graceMs` after its SIGTERM (an earlier one's too: a timed-out job's); returns those left after the
	 * SIGKILL's time, `undefined` when the last sweep couldn't tell.
	 */
	untilGone(graceMs: number): Seen[] | undefined {
		const began = Date.now();
		let empty = 0;
		for (;;) {
			const alive = this.sweep();
			if (alive?.length === 0) {
				if (++empty === 2) return [];
				continue;
			}
			empty = 0;
			if (Date.now() - began >= graceMs + KILL_MS) return alive;
			if (alive !== undefined) this.escalate(alive, graceMs, began);
			sleep(100);
		}
	}

	/** Signals each of `targets` whose pid still has the start the sweep saw, checked right before its signal. */
	private signal(targets: readonly Seen[], signal: NodeJS.Signals): void {
		for (const seen of targets) {
			if (this.table.startsOf([seen.pid])?.get(seen.pid) !== seen.start) continue;
			if (signal === "SIGTERM") {
				this.sent.set(seen.pid, { start: seen.start, at: Date.now() });
				this.terms++;
			}
			this.table.signal(seen.pid, signal);
		}
	}
}

/**
 * The processes of `roots` and their descendants that are `valid`, through valid parents only; never one with a
 * controlling terminal, never this process.
 */
function reach(roots: readonly Seen[], children: Map<number, Seen[]>, valid: (seen: Seen) => boolean): Seen[] {
	const picked = new Map<number, Seen>();
	const pick = (seen: Seen): void => {
		if (seen.tty || seen.pid === process.pid || picked.has(seen.pid) || !valid(seen)) return;
		picked.set(seen.pid, seen);
		for (const child of children.get(seen.pid) ?? []) pick(child);
	};
	for (const seen of roots) pick(seen);
	return [...picked.values()];
}

/** The start of process `pid` as this system says it; none when it is gone (or a zombie), or on Windows. */
export function startOf(pid: number, table: ProcessTable = PROCESSES): string | undefined {
	return table.startsOf([pid])?.get(pid);
}

/** Whether the run of `folder` launched `seen`, by its environment or as a launched copy's supervisor. */
function launchedBy(seen: Seen, folder: string): boolean {
	const under = (path: string): boolean => path === folder || path.startsWith(folder + sep);
	for (const entry of seen.env) {
		const equals = entry.indexOf("=");
		const [name, value] = [entry.slice(0, equals), entry.slice(equals + 1)];
		if (RUN_VARIABLES.includes(name) && under(value)) return true;
		if (
			name === "PI_ROAM_TEST_JOB" &&
			value.startsWith(folder + sep) &&
			/^job-\d+$/.test(value.slice(folder.length + 1))
		)
			return true;
	}
	return isCopyOf(seen.args, under);
}

/**
 * The flags `startedOn` hands a launched server, in its order, each with whether a value is one it may have: the
 * command's own rules (a `--public-host` as the command makes it, `hostNameOf`'s form).
 */
const SERVER_FLAGS: readonly (readonly [string, (value: string) => boolean])[] = [
	["--port", (value) => /^\d+$/.test(value)],
	["--host", isListenHost],
	["--public-host", (value) => hostNameOf(value) === value],
];

/**
 * Whether `args` is the command line of a launched copy's supervisor whose data and state folders are `under` a run's
 * (see the file's head): `node [flags] <root>/src/supervisor.ts <data> <state> [flags] <root>/src/bin.ts server
 * [--port <n>] [--host <address>] [--public-host <name>]` (`startedOn`'s flags, in its order), or a release's
 * `node <root>/dist/supervisor.js <data> <state> <root>/dist/pi-roam.js server ...`.
 */
function isCopyOf(args: readonly string[], under: (path: string) => boolean): boolean {
	if (!/(^|[\\/])node(\.exe)?$/.test(args[0] ?? "")) return false;
	let at = 1;
	while (args[at]?.startsWith("--")) at++;
	const entry = args[at] ?? "";
	const release = /[\\/]dist[\\/]supervisor\.js$/.test(entry);
	if (!release && !/[\\/]src[\\/]supervisor\.ts$/.test(entry)) return false;
	const [data, state] = [args[at + 1], args[at + 2]];
	if (data === undefined || state === undefined || !under(data) || !under(state)) return false;
	at += 3;
	while (args[at]?.startsWith("--")) at++;
	const server = entry.slice(0, -"supervisor.ts".length) + (release ? "pi-roam.js" : "bin.ts");
	if (args[at] !== server || args[at + 1] !== "server") return false;
	const flags = args.slice(at + 2);
	let next = 0;
	for (const [flag, value] of SERVER_FLAGS) {
		if (flags[next] === flag && value(flags[next + 1] ?? "")) next += 2;
	}
	return next === flags.length;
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
					args: withArgs ? readFileSync(`/proc/${name}/cmdline`, "utf8").split("\0").slice(0, -1) : [],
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
			} catch (error) {
				// Gone; anything else (no `/proc`) can't tell.
				if ((error as NodeJS.ErrnoException).code !== "ENOENT" && (error as NodeJS.ErrnoException).code !== "ESRCH")
					return undefined;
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
		const lines = ps(["-axww", "-o", "uid=,pid=,ppid=,pgid=,tty=,stat=,lstart=,command="], false);
		if (lines === undefined) throw new Error("ps failed");
		for (const line of lines) {
			if (line.trim() === "") continue;
			// macOS can print a signed uid (nobody is -2). lstart is five words in the C locale: "Mon Dec  1 10:00:00 2025".
			const match =
				/^\s*(-?\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)(?:\s+(.*))?$/.exec(
					line,
				);
			// A line it can't read: the listing can't be told.
			// Never the row itself: it may be another user's command line.
			if (!match) throw new Error("ps returned an unreadable process row");
			if (Number(match[1]) !== uid || match[6].startsWith("Z")) continue;
			all.push({
				pid: Number(match[2]),
				ppid: Number(match[3]),
				pgid: Number(match[4]),
				tty: match[5] !== "??" && match[5] !== "-",
				start: match[7],
				args: (match[8] ?? "").split(/\s+/),
				env: [],
			});
		}
		return all;
	},
	startsOf(pids) {
		const starts = new Map<number, string>();
		if (pids.length === 0) return starts;
		const lines = ps(["-o", "pid=,stat=,lstart=", "-p", pids.join(",")], true);
		if (lines === undefined) return undefined;
		for (const line of lines) {
			if (line.trim() === "") continue;
			const match = /^\s*(\d+)\s+(\S+)\s+(.*\S)\s*$/.exec(line);
			// A line it can't read is no answer that a process is gone.
			if (!match) return undefined;
			if (!match[2].startsWith("Z")) starts.set(Number(match[1]), match[3]);
		}
		return starts;
	},
	signal: kill,
};

/**
 * `ps`'s lines in the C locale (its dates in English); `undefined` when it failed or said anything on stderr. With
 * `noneIfSilent` (`ps -p`), an exit 1 with no output and no diagnostic is its answer that none of the pids lives.
 */
function ps(args: readonly string[], noneIfSilent: boolean): string[] | undefined {
	const run = spawnSync("ps", args, {
		encoding: "utf8",
		env: { ...process.env, LC_ALL: "C" },
		timeout: 10_000,
		maxBuffer: 64 * 1024 * 1024,
	});
	if (run.error !== undefined || run.signal !== null || (run.stderr ?? "").trim() !== "") return undefined;
	if (run.status === 0) return run.stdout.split("\n");
	if (noneIfSilent && run.status === 1 && run.stdout.trim() === "") return [];
	return undefined;
}

/** Windows: no reaping; it says no starts. */
const NONE: ProcessTable = { list: () => [], startsOf: () => undefined, signal: () => {} };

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

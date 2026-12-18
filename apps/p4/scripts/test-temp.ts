// The test and mutation runners' temporary folders. esbuild lists every ancestor folder of a file it bundles in
// full, once per build: under a crowded system temporary folder a server spent a second or more per plugin doing so.
//
// Everything a run starts lies under its folder: a launched copy's supervisor detaches into a session of its own, out
// of reach of the job's process group, and would outlive a job that timed out or a run that was stopped, with its
// server and workers. So before a run's folder goes (at the run's end, or a day later when the run was killed hard),
// every process under it ends: one whose working directory or command line lies under the folder, on Linux also one
// whose environment names it (the runner's `TMPDIR`, inherited by everything a run starts, whatever its cwd), and the
// children of each. On macOS `ps` and `lsof` say the command lines and working directories; Windows reaps nothing.

import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

const A_DAY_MS = 24 * 60 * 60 * 1000;

/** How long the processes under a folder get to end on SIGTERM before SIGKILL. */
const GRACE_MS = 5000;

/** Gives this runner and its children a temporary folder of their own until exit; cleans up old runs killed hard. */
export function setTestTemp(): string {
	const root = join(userCacheFolder(), "p4-tests");
	mkdirSync(root, { recursive: true });
	const stale: string[] = [];
	for (const entry of readdirSync(root)) {
		if (!entry.startsWith("run-")) continue;
		const path = join(root, entry);
		// Another run can end between the listing and the stat.
		const info = statSync(path, { throwIfNoEntry: false });
		if (info && Date.now() - info.mtimeMs > A_DAY_MS) stale.push(path);
	}
	if (stale.length > 0) endProcessesUnder(stale);
	for (const path of stale) rmSync(path, { recursive: true, force: true });
	const folder = mkdtempSync(join(root, "run-"));
	process.once("exit", () => {
		const ended = endProcessesUnder([folder]);
		if (ended > 0) console.error(`p4 tests: ended ${ended} process${ended === 1 ? "" : "es"} left under ${folder}`);
		rmSync(folder, { recursive: true, force: true });
	});
	for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = folder;
	return folder;
}

/** A process as a scan sees it: what tells it lies under a folder, and what tells it from a later one on its pid. */
interface Seen {
	pid: number;
	ppid: number;
	/** Its start time, as the system says it: a pid reused by a later process has another. */
	start: string;
	/** Its command line's arguments; where the system says only the whole line (`ps`), it and its words. */
	args: readonly string[];
	cwd: string | undefined;
	/** Its environment's `name=value` entries (Linux), none where the system doesn't say them. */
	env: readonly string[];
}

/**
 * Ends every process under one of `folders` (see the file's head) and their children, waiting until they are gone:
 * SIGTERM, then SIGKILL to what is left after `graceMs`. Synchronous, so an `exit` handler can run it. Returns how
 * many it signalled.
 */
export function endProcessesUnder(folders: readonly string[], graceMs = GRACE_MS): number {
	const prefixes = folderPrefixes(folders);
	return endProcesses((seen) => liesUnder(seen, prefixes), graceMs);
}

/**
 * Signals every process whose environment has `name=value` (Linux: elsewhere no process says its environment) and
 * their children. Returns how many.
 */
export function signalMarked(name: string, value: string, signal: NodeJS.Signals): number {
	const entry = `${name}=${value}`;
	const targets = withChildren(scan(), (seen) => seen.env.includes(entry));
	for (const seen of targets) kill(seen.pid, signal);
	return targets.length;
}

/** Ends the processes `matches` picks and their children (see `endProcessesUnder`). */
function endProcesses(matches: (seen: Seen) => boolean, graceMs: number): number {
	// Every process once picked stays a target while its pid has the same start: an orphaned child loses its parent.
	const targets = new Map<number, string>();
	// The processes still alive; those not seen before (a supervisor's restart of its server) get their SIGTERM, once:
	// a second one ends a Node process that handles the first with `process.once`.
	const alive = (): Seen[] => {
		const now = withChildren(scan(), (seen) => matches(seen) || targets.get(seen.pid) === seen.start);
		for (const seen of now) {
			if (targets.get(seen.pid) === seen.start) continue;
			targets.set(seen.pid, seen.start);
			kill(seen.pid, "SIGTERM");
		}
		return now;
	};
	let left = alive();
	const deadline = Date.now() + graceMs;
	while (left.length > 0 && Date.now() < deadline) {
		sleep(100);
		left = alive();
	}
	for (let round = 0; left.length > 0 && round < 20; round++) {
		for (const seen of left) kill(seen.pid, "SIGKILL");
		sleep(100);
		left = alive();
	}
	return targets.size;
}

/** The processes `matches` picks and every descendant of theirs, never this process. */
function withChildren(all: readonly Seen[], matches: (seen: Seen) => boolean): Seen[] {
	const children = new Map<number, Seen[]>();
	for (const seen of all) {
		const siblings = children.get(seen.ppid);
		if (siblings === undefined) children.set(seen.ppid, [seen]);
		else siblings.push(seen);
	}
	const picked = new Map<number, Seen>();
	const pick = (seen: Seen): void => {
		if (seen.pid === process.pid || picked.has(seen.pid)) return;
		picked.set(seen.pid, seen);
		for (const child of children.get(seen.pid) ?? []) pick(child);
	};
	for (const seen of all) if (matches(seen)) pick(seen);
	return [...picked.values()];
}

/** Each folder as given and as its real path, with a trailing separator. */
function folderPrefixes(folders: readonly string[]): string[] {
	const prefixes = new Set<string>();
	for (const folder of folders) {
		prefixes.add(folder + sep);
		try {
			prefixes.add(realpathSync(folder) + sep);
		} catch {
			// Gone already: its processes still name the path given.
		}
	}
	return [...prefixes];
}

/** Whether `seen`'s working directory, command line or (Linux) an environment value lies under one of `prefixes`. */
function liesUnder(seen: Seen, prefixes: readonly string[]): boolean {
	const under = (path: string): boolean => prefixes.some((prefix) => `${path}${sep}`.startsWith(prefix));
	// An argument or an entry names the folder anywhere in it: `--data=<folder>/copy`, `TMPDIR=<folder>`.
	const names = (text: string): boolean => prefixes.some((prefix) => `${text}${sep}`.includes(prefix));
	return (seen.cwd !== undefined && under(seen.cwd)) || seen.args.some(names) || seen.env.some(names);
}

/** This user's live processes (no zombies); none on Windows. */
function scan(): Seen[] {
	if (process.platform === "linux") return scanProc();
	if (process.platform === "win32") return [];
	return scanPs();
}

/** Linux: from `/proc`, which says the cwd and environment of this user's own processes only. */
function scanProc(): Seen[] {
	const all: Seen[] = [];
	for (const name of readdirSync("/proc")) {
		if (!/^\d+$/.test(name)) continue;
		try {
			const stat = readFileSync(`/proc/${name}/stat`, "utf8");
			// After the command's name, which may hold spaces and parentheses: state, ppid, ..., starttime (field 22).
			const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
			if (fields[0] === "Z" || fields[0] === "X") continue;
			all.push({
				pid: Number(name),
				ppid: Number(fields[1]),
				start: fields[19],
				args: readFileSync(`/proc/${name}/cmdline`, "utf8").split("\0"),
				cwd: readlinkSync(`/proc/${name}/cwd`),
				env: readFileSync(`/proc/${name}/environ`, "utf8").split("\0"),
			});
		} catch {
			// Another user's (its environment can't be read), or it ended between the listing and the reads.
		}
	}
	return all;
}

/** macOS and other systems with `ps`: the command lines, and the working directories `lsof` says (best effort). */
function scanPs(): Seen[] {
	let listing: string;
	try {
		listing = execFileSync("ps", ["-axww", "-o", "pid=,ppid=,stat=,lstart=,command="], {
			encoding: "utf8",
			timeout: 10_000,
			maxBuffer: 64 * 1024 * 1024,
		});
	} catch {
		return [];
	}
	const cwds = new Map<number, string>();
	try {
		const uid = process.getuid?.();
		const lsof = execFileSync(
			"lsof",
			["-w", "-a", "-d", "cwd", ...(uid === undefined ? [] : ["-u", `${uid}`]), "-Fpn"],
			{
				encoding: "utf8",
				timeout: 10_000,
				maxBuffer: 64 * 1024 * 1024,
			},
		);
		let pid = 0;
		for (const line of lsof.split("\n")) {
			if (line.startsWith("p")) pid = Number(line.slice(1));
			else if (line.startsWith("n")) cwds.set(pid, line.slice(1));
		}
	} catch {
		// No lsof, or it failed: the command lines still say most.
	}
	const all: Seen[] = [];
	for (const line of listing.split("\n")) {
		// lstart is five words: "Mon Dec  1 10:00:00 2025".
		const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
		if (!match || match[3].startsWith("Z")) continue;
		const pid = Number(match[1]);
		const command = match[5];
		all.push({
			pid,
			ppid: Number(match[2]),
			start: match[4],
			args: [command, ...command.split(/\s+/)],
			cwd: cwds.get(pid),
			env: [],
		});
	}
	return all;
}

function kill(pid: number, signal: NodeJS.Signals): void {
	try {
		process.kill(pid, signal);
	} catch {
		// It ended already, or it isn't ours.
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

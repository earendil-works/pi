// A stand-in session worker for the runner's tests: at its start it connects to `gate.sock` in the runner's data
// directory and reports its start and every reload there (one JSON line each). It acts when the test writes a word:
// `locked` (it says it holds the session's lock), `ready` (it says `locked`, then `ready`), `exit` (exits 1), `idle`
// (says `closed`, exits 0), `orphan` (leaves a process of its own group holding its IPC channel, as a tool's process
// may, reports that process's pid as `orphan`, then exits as `idle`), `vanish` (the same, then exits 1 unasked),
// `linger` (says `closed` and stays, deaf to `shutdown`), `stubborn` (deaf to `shutdown` and to the server's
// disconnect, as a worker whose event loop is stuck), `drop` (closes its IPC channel and lives on, deaf), `unlink`
// (closes its IPC channel and exits 0, as a worker whose heartbeat closed its link), `mute` (stops answering reloads),
// `failing` (its next `ready` or reload answer says plugin `q` failed), `throwing` (its next reload applies its first
// plugin, then answers `reload_failed`), `unclosed` (says `closed`, then exits 1, as a worker whose close failed),
// `cache` (reports the compile cache it was started with, `NODE_COMPILE_CACHE`), `excluded` (reports the plugins
// excluded on purpose it was started with); `stubborn`, `drop`, `mute`, `failing`
// and `throwing` are reported once taken (the word and a reload travel apart). As the real worker, it drops a reload
// that comes before it is ready (and reports it `dropped`), and says what it runs with `ready` and each reload's
// answer: each plugin at the digest and directory it loaded, a failed one at what it ran before (none when it never
// loaded). The plugins excluded on purpose, told apart from a reload, it reports as `excluded`. It speaks the control messages through the base's `control.ts` alone (`test/worker-control.ts`): loading
// all of `/v1/server` costs hundreds of milliseconds per fork, and the suite forks dozens of stand-ins.

import { spawn } from "node:child_process";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import type { FromWorker, PluginScript, Runs, ToWorker } from "@earendil-works/pi-roam/v1/server";
import { workerControl, workerMessage } from "../../../test/worker-control.ts";

/** A set of worker scripts: the stand-in reads only each plugin's name and directory and its script's digest. */
type Scripts = readonly PluginScript[];

let gate: Socket | undefined;
/** The set it was started with, loaded at `ready`. */
let started: Scripts = [];
/** The plugins excluded on purpose it was started with. */
let excludedAtStart: readonly string[] = [];
/** What it runs: each plugin's digest and directory, as it says with `ready` and each reload's answer. */
let runs: Runs = new Map();
let mute = false;
let ready = false;
let deaf = false;
/** What its next answer says failed (`failing`), or that its next reload throws (`throwing`). */
let next: "failing" | "throwing" | undefined;
/** The plugins its answer names failed: `q` once after `failing`. */
const failed = (): string[] => {
	const names = next === "failing" ? ["q"] : [];
	next = undefined;
	return names;
};
/** The digest of a script (`failed` for a failed build, which the rollout cases never ship). */
const digestOf = ({ built }: PluginScript): string => (built.kind === "script" ? built.digest : "failed");
/** What a worker that loaded `script` runs: its digest and its plugin's directory. */
const ranOf = (script: PluginScript) => ({ digest: digestOf(script), dir: script.plugin.dir });
/** Loads `scripts` with `failing` failing: what it runs after, and its report as Chord's workers cross one. */
const load = (scripts: Scripts, failing: readonly string[]) => {
	const after: Runs = new Map(
		scripts.flatMap((script) => {
			const kept = failing.includes(script.plugin.name) ? runs.get(script.plugin.name) : ranOf(script);
			return kept === undefined ? [] : [[script.plugin.name, kept] as const];
		}),
	);
	runs = after;
	const report = {
		plugins: { added: [], changed: [], removed: [] },
		failed: failing.map((plugin) => ({ plugin, error: { message: `${plugin}: failed` } })),
		objects: [],
	};
	return { report, runs: after };
};
const send = (message: FromWorker, sent?: () => void): void => {
	process.send?.(workerMessage(message), undefined, undefined, sent);
};
const report = (event: string, scripts: Scripts | string): void => {
	const shown = typeof scripts === "string" ? scripts : scripts.map(digestOf).join(",");
	gate?.write(`${JSON.stringify({ event, scripts: shown })}\n`);
};
/**
 * Leaves a process of its own group holding its IPC channel, as a tool's process may: the runner forks with the channel
 * as descriptor 3, passed on as the orphan's, so the server's end stays open after the exit. Its pid.
 */
const orphaned = (): number | undefined => {
	const orphan = spawn("sleep", ["60"], { detached: true, stdio: ["ignore", "ignore", "ignore", 3] });
	orphan.unref();
	return orphan.pid;
};
const commands: Record<string, () => void> = {
	locked: () => send({ kind: "locked" }),
	ready: () => {
		ready = true;
		send({ kind: "locked" });
		send({ kind: "ready", ...load(started, failed()) });
	},
	exit: () => process.exit(1),
	cache: () => report("cache", process.env.NODE_COMPILE_CACHE ?? ""),
	excluded: () => report("started-excluded", excludedAtStart.join(",")),
	idle: () => send({ kind: "closed" }, () => process.exit(0)),
	orphan: () => {
		report("orphan", String(orphaned()));
		gate?.end(() => commands.idle?.());
	},
	vanish: () => {
		report("vanish", String(orphaned()));
		gate?.end(() => process.exit(1));
	},
	linger: () => {
		deaf = true;
		send({ kind: "closed" });
	},
	stubborn: () => {
		deaf = true;
		report("stubborn", "");
	},
	drop: () => {
		deaf = true;
		report("drop", "");
		process.disconnect();
	},
	unlink: () => process.disconnect(),
	mute: () => {
		mute = true;
		report("mute", "");
	},
	failing: () => {
		next = "failing";
		report("failing", "");
	},
	throwing: () => {
		next = "throwing";
		report("throwing", "");
	},
	unclosed: () => send({ kind: "closed" }, () => process.exit(1)),
};
process.on("message", (message: unknown) => {
	const control = workerControl<ToWorker>(message);
	if (control?.kind === "start") {
		gate = connect(join(control.dir, "..", "..", "gate.sock"));
		gate.setEncoding("utf8");
		gate.on("data", (words: string) => {
			for (const word of words.split("\n").filter(Boolean)) commands[word]?.();
		});
		started = control.scripts;
		excludedAtStart = control.excluded;
		report("start", control.scripts);
	} else if (control?.kind === "reload") {
		report(ready ? "reload" : "dropped", control.scripts);
		if (!ready || mute) return;
		if (next === "throwing") {
			next = undefined;
			// It threw after it applied its first plugin, as a reload may: what it runs says so.
			const [first] = control.scripts;
			if (first !== undefined) runs = new Map([...runs, [first.plugin.name, ranOf(first)]]);
			send({ kind: "reload_failed", error: { message: "the reload threw" }, runs });
		} else send({ kind: "reloaded", ...load(control.scripts, failed()) });
	} else if (control?.kind === "excluded") report("excluded", control.names.join(","));
	else if (control?.kind === "shutdown" && !deaf) process.exit(0);
});
process.on("disconnect", () => {
	if (!deaf) process.exit(0);
});

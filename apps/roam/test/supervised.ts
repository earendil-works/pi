// A Pi a test case starts as a user does, `pi-roam start`: the server under its supervisor, detached, so nothing of it
// ends with the test's process. Its teardown is one hook registered before the start, run in order: what the case asked
// to close first (its browser), then `pi-roam stop` with the case's own HOME while the data directory and its sockets
// are still there, then a check that the supervisor, every server it ran and their session workers are gone, and only
// then the data directory goes (a stop that failed keeps it: its sockets still reach the processes). The case's HOME is
// removed after that hook (`homeEnv`'s own, registered after it), so the stop always finds it.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";
import { askServer, askSupervisor, type ServerStatus } from "../src/local-socket.ts";
import { alive, homeEnv } from "./support.ts";
import { eventually } from "./until.ts";

const run = promisify(execFile);

/** A started Pi: where it listens, its owner link, and the command against its data directory. */
export type SupervisedPi = {
	readonly dataDir: string;
	readonly origin: string;
	/** A fresh owner link (a path and fragment on `origin`). */
	readonly link: string;
	/** Runs `pi-roam <args> --dir <dataDir>` with the case's HOME: what it printed. */
	roam(...args: string[]): Promise<string>;
	/** The server's pid while one runs (`pi-roam status`), else `undefined`. */
	serverPid(): Promise<number | undefined>;
	/** Runs `close` first at the teardown, before the Pi stops (a browser on it). */
	closeFirst(close: () => Promise<void>): void;
};

/**
 * Starts the Pi on `dataDir` (made by the case, its plugins in it) with `command`, Node's arguments that run a
 * `pi-roam` (a copy's), for case `t`, and registers its teardown before the start (see the file's head). No `--port`: a
 * free one, kept as the Pi's, so a restarted server listens on it again. `askMs` bounds each socket ask and command.
 */
export async function supervisedPi(
	t: { after(fn: () => Promise<void>): void },
	command: readonly string[],
	dataDir: string,
	askMs: number,
): Promise<SupervisedPi> {
	const closers: (() => Promise<void>)[] = [];
	/** Every supervisor and server pid the case saw, and their session workers: none may outlive the teardown. */
	const seen = new Set<number>();
	let env: NodeJS.ProcessEnv | undefined;
	const roam = async (...args: string[]) =>
		(await run(process.execPath, [...command, ...args, "--dir", dataDir], { env, timeout: askMs })).stdout;
	const watch = async () => {
		const reply = await askSupervisor(dataDir, { kind: "status" }, askMs);
		if (reply.kind !== "answered" || reply.answer.kind !== "supervising") return;
		seen.add(reply.answer.pid);
		if (reply.answer.server !== null) seen.add(reply.answer.server);
		const server = await askServer(dataDir, { kind: "status" }, askMs);
		// The server's answer to `status`: its session workers' pids.
		if (server.kind === "answered") for (const worker of (server.answer as ServerStatus).workers) seen.add(worker);
	};
	t.after(async () => {
		const closed = await Promise.allSettled(closers.map((close) => close()));
		if (env === undefined) return;
		await watch();
		await roam("stop", "--wait", "5");
		await eventually(
			() => [...seen].filter(alive),
			(left) => left.length === 0,
		);
		await rm(dataDir, { recursive: true, force: true });
		for (const outcome of closed) if (outcome.status === "rejected") throw outcome.reason;
	});
	env = await homeEnv(t);
	const serverPid = async () => {
		const reply = await askServer(dataDir, { kind: "status" }, askMs);
		if (reply.kind !== "answered") return undefined;
		// The server's answer to `status`.
		const status = reply.answer as ServerStatus;
		return status.kind === "running" ? status.pid : undefined;
	};
	// Under load a copy's cold first start can pass `pi-roam start`'s 30 s; its supervisor goes on, and once the server
	// runs `pi-roam start` prints its link.
	const started = await roam("start").catch(async (error: unknown) => {
		if (!String(error).includes("did not start within")) throw error;
		await eventually(serverPid, (pid) => pid !== undefined);
		return roam("start");
	});
	const printed = /port (\d+)\. Open (http:\/\/127\.0\.0\.1:\d+)(\S+)$/m.exec(started);
	assert.ok(printed !== null, started);
	await watch();
	return {
		dataDir,
		origin: printed[2]!,
		link: printed[3]!,
		roam,
		serverPid: async () => {
			const pid = await serverPid();
			if (pid !== undefined) seen.add(pid);
			return pid;
		},
		closeFirst: (close) => void closers.push(close),
	};
}

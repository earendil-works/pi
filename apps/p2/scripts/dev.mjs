import { fork } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { serveDevChannel } from "../src/hosts/dev-channel.ts";
import { capturePublishedLogs } from "../src/runtime/logs.ts";

// Source saves never restart this process or its child. The private channel/SIGUSR2 request explicit restarts.
const root = process.cwd();
const dataDir = process.env.P2_DATA_DIR ?? join(homedir(), ".pi", "p2");
capturePublishedLogs("dev", dataDir);
const resume = JSON.parse(process.env.P2_DEV_RESUME ?? "[]");
if (!Array.isArray(resume) || !resume.every((id) => typeof id === "string")) throw new Error("Invalid dev resume list");
const running = new Set(resume);
// Detached session workers outlive a server that has to be SIGKILLed. Keep their process-group leaders so the
// supervisor can finish the old generation's teardown before starting its replacement.
const workerGroups = new Map();
const workerGenerations = new Map();
const pending = new Map();
let next = 0;
let child;
let ready;
let frozenChild;
// One reload at a time, none during a restart. A restart is always taken: it replaces a server that never answers.
let reloading = false;
let restarting = 0;
// The newest restart's number: an older one whose stop ended after a newer one began starts nothing.
let restarts = 0;
let closing = false;

function start() {
	const current = fork(resolve(root, "src/hosts/server.ts"), [], {
		cwd: root,
		stdio: ["inherit", "inherit", "inherit", "ipc"],
		execArgv: ["--import", resolve(root, "src/source.ts")],
		env: {
			...process.env,
			P2_DEV: "1",
			P2_DEV_SUPERVISOR_PID: String(process.pid),
			P2_DEV_RESUME: JSON.stringify([...running]),
		},
	});
	child = current;
	// Settles with the server's `dev-ready` or its exit, however late: a command waits for it without a deadline (a slow
	// start on a loaded machine or a phone is no failure; ERNDL-1412), and a restart ends a server that never says it.
	ready = new Promise((resolve, reject) => {
		current.on("message", (message) => {
			if (child !== current || !message || typeof message !== "object") return;
			if (message.type === "dev-ready") resolve();
			if (message.type === "dev-result") {
				const request = pending.get(message.id);
				pending.delete(message.id);
				request?.resolve(message.result);
			}
			if (
				current !== frozenChild &&
				!closing &&
				message.type === "dev-worker" &&
				typeof message.sessionId === "string" &&
				Number.isSafeInteger(message.generation) &&
				message.generation >= 0
			) {
				const previous = workerGenerations.get(message.sessionId);
				if (previous === undefined || message.generation >= previous) {
					workerGenerations.set(message.sessionId, message.generation);
					if (message.running === true && Number.isSafeInteger(message.pid) && message.pid > 0) {
						running.add(message.sessionId);
						workerGroups.set(message.sessionId, message.pid);
					} else if (message.running === false) {
						running.delete(message.sessionId);
						workerGroups.delete(message.sessionId);
					}
				}
			}
		});
		current.on("error", (error) => reject(error));
		current.on("close", (code, signal) => {
			const error = new Error(
				`Dev server exited (${code ?? signal}); fix the source and explicitly request a restart`,
			);
			reject(error);
			if (child === current) child = undefined;
			for (const request of pending.values()) request.reject(error);
			pending.clear();
			// No crash/save retry: the owner controls when another process starts.
		});
	});
	void ready.catch(() => {});
}

function isWorkerGroup(pid) {
	try {
		const lock = `CHORD2_LOCK=p2:${realpathSync(dataDir)}:worker:`;
		const environment = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
		if (!environment.some((entry) => entry.startsWith(lock))) return false;
		// /proc/<pid>/stat: fields after the parenthesized command begin with state, ppid, pgrp.
		const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
		const fields = stat.slice(stat.lastIndexOf(") ") + 2).split(" ");
		return Number(fields[2]) === pid;
	} catch {
		return false;
	}
}

async function stop() {
	const current = child;
	if (current) {
		await new Promise((done) => {
			const force = setTimeout(() => current.kill("SIGKILL"), 10_000);
			current.once("close", () => {
				clearTimeout(force);
				done();
			});
			current.kill("SIGTERM");
		});
	}
	// A graceful server close already killed these groups. If the deadline killed the server first, its detached
	// workers still own their stores and locks; kill exactly the groups that server reported before replacement.
	for (const pid of workerGroups.values()) {
		if (!isWorkerGroup(pid)) continue;
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			// The server closed it already.
		}
	}
	workerGroups.clear();
	workerGenerations.clear();
}

async function execute(command) {
	if (closing) return refused("Dev command refused: the supervisor is closing");
	if (command.action === "restart") return restart();
	if (reloading || restarting > 0) return refused("Dev command refused: another command is running");
	reloading = true;
	try {
		if (!child) throw new Error("Dev server is not running; request --restart after fixing the source");
		await ready;
		const current = child;
		// Answered with its result, or rejected by the server's exit (a restart meanwhile): no deadline.
		return await new Promise((resolve, reject) => {
			const id = ++next;
			pending.set(id, { resolve, reject });
			current.send({ type: "dev-command", id, command }, (error) => {
				if (error) {
					pending.delete(id);
					reject(error);
				}
			});
		});
	} catch (error) {
		return refused(`Reload refused: ${error.message}`);
	} finally {
		reloading = false;
	}
}

/**
 * Replaces the server, keeping its running workers: taken whatever runs, a waiting command ends with the old server's
 * exit, an older restart starts nothing. Answers once the new server is ready, or with its exit.
 */
async function restart() {
	const restart = ++restarts;
	restarting++;
	const frozen = child;
	frozenChild = frozen;
	try {
		child?.send({ type: "dev-notice", result: { ok: true, message: "Restarting server" } });
		console.log(`p2 dev: restarting backend; preserving ${running.size} running workers`);
		await stop();
		if (closing) throw new Error("The dev supervisor is closing");
		if (restart !== restarts) throw new Error("A newer restart replaced it");
		start();
		await ready;
		const result = { ok: true, message: "Restarted server" };
		child?.send({ type: "dev-notice", result });
		console.log(`p2 dev: ${result.message}`);
		return result;
	} catch (error) {
		return refused(`Restart refused: ${error.message}`);
	} finally {
		restarting--;
		if (frozenChild === frozen) frozenChild = undefined;
	}
}

/** A command's refusal, logged and told to the server's page. */
function refused(message) {
	const result = { ok: false, message };
	console.error(`p2 dev: ${message}`);
	child?.send({ type: "dev-notice", result });
	return result;
}

const closeChannel = await serveDevChannel(dataDir, execute);
async function close() {
	if (closing) return;
	closing = true;
	await stop();
	await closeChannel();
}
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => void close());
process.on("SIGUSR2", () => void execute({ action: "restart" }));
console.log(`p2 dev supervisor: ${process.pid} (explicit reload/restart controls; no automatic restarts)`);
start();
ready.catch((error) => console.error(`p2 dev: ${error.message}`));

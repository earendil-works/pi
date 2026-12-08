// Pi's private `ssh-agent`, the one place a key Pi made is usable from (`SshAccess` feeds it from the vault over stdin;
// connections ask it through `IdentityAgent`). It is tied to the server: started at the first need, its pid kept in
// `<dataDir>/ssh/agent.pid`, so a server starting after a crash stops the agent the crashed one left (an agent alive
// keeps signing), and stopped, awaited, with its object. Its socket's folder is derived from the data directory, so the
// next server finds and replaces it; it lives in the temporary folder, not the data directory, because a Unix socket's
// path is short (about 100 bytes, less on macOS), and goes when the agent exits. A key leaves it only confirmed: a
// removal is checked against the agent's list, and one that can't be confirmed stops the agent, every key with it.

import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SshHostId } from "./contract.ts";

/** Where an agent of the Pi at a data directory keeps its pid and its socket. */
export type AgentPaths = { readonly pidFile: string; readonly dir: string; readonly socket: string };

/** The agent's paths for the Pi whose data directory is `dataDir`: the same for every server of that Pi. */
export function agentPaths(dataDir: string): AgentPaths {
	const dir = join(tmpdir(), `p4-ssh-${createHash("sha256").update(dataDir).digest("hex").slice(0, 16)}`);
	return { pidFile: join(dataDir, "ssh", "agent.pid"), dir, socket: join(dir, "agent.sock") };
}

/** Why a key Pi made can't be used on this machine. */
const NO_AGENT =
	"ssh: ssh-agent is not available on this machine, and a key Pi makes needs it; use this machine's SSH setup instead";

/** How long an agent may take to make its socket, and a stale one to stop. */
const START_MS = 5_000;

/** The running agent: its process, socket, the public key of each host's key in it, and its exit. */
type Running = {
	readonly process: ChildProcess;
	readonly socket: string;
	readonly loaded: Map<SshHostId, string>;
	readonly exited: Promise<void>;
};

/** Pi's private agent, for one life of its object: see the file's head. */
export class Agent {
	readonly #paths: AgentPaths;
	#running: Promise<Running> | undefined;
	#closed = false;

	constructor(paths: AgentPaths) {
		this.#paths = paths;
	}

	/** The socket of the running agent, started if none runs. */
	async socket(): Promise<string> {
		return (await this.#runningAgent()).socket;
	}

	/** Whether host `machine`'s key with public key `publicKey` is in the running agent. */
	async holds(machine: SshHostId, publicKey: string): Promise<boolean> {
		return (await this.#runningAgent()).loaded.get(machine) === publicKey;
	}

	/** Puts host `machine`'s private key `key` (public key `publicKey`) into the agent, over `ssh-add`'s stdin. */
	async load(machine: SshHostId, publicKey: string, key: Uint8Array): Promise<void> {
		const running = await this.#runningAgent();
		await sshAdd(running.socket, ["-q", "-"], key);
		running.loaded.set(machine, publicKey);
	}

	/**
	 * Takes the key with public key `publicKey` out of the agent, confirmed by the agent's list; a removal that can't be
	 * confirmed stops the agent (the next need starts a new one). No agent running holds no key.
	 */
	async remove(machine: SshHostId, publicKey: string): Promise<void> {
		const running = await this.#running?.catch(() => undefined);
		if (running === undefined) return;
		// The removal's own failure (a key already gone) is judged by the list below.
		await sshAdd(running.socket, ["-q", "-d", "-"], new TextEncoder().encode(`${publicKey}\n`)).catch(() => {});
		const listed = await listKeys(running.socket).catch(() => undefined);
		if (listed !== undefined && !listed.includes(blobOf(publicKey))) {
			if (running.loaded.get(machine) === publicKey) running.loaded.delete(machine);
			return;
		}
		await this.#stop(running);
	}

	/** Ends the agent, awaited: the keys it held are gone with it. */
	async close(): Promise<void> {
		this.#closed = true;
		const running = await this.#running?.catch(() => undefined);
		if (running !== undefined) await this.#stop(running);
	}

	#runningAgent(): Promise<Running> {
		if (this.#closed) return Promise.reject(new Error("ssh: Pi's agent closed"));
		if (this.#running === undefined) {
			const running = startAgent(this.#paths);
			this.#running = running;
			// A failed start or an exit is not kept: the next need starts a new agent.
			running.then(
				({ exited }) => void exited.then(() => this.#forget(running)),
				() => this.#forget(running),
			);
		}
		return this.#running;
	}

	#forget(running: Promise<Running>): void {
		if (this.#running === running) this.#running = undefined;
	}

	/** Stops `running` and waits for its exit (which removes its folder and pid file). */
	async #stop(running: Running): Promise<void> {
		running.process.kill();
		await running.exited;
	}
}

/** Starts an agent at `paths`, after stopping one a crashed server left there. */
async function startAgent(paths: AgentPaths): Promise<Running> {
	await stopStale(paths.pidFile);
	await rm(paths.dir, { recursive: true, force: true });
	// Not recursive: the folder is made new, private, by this process (one left in its place fails the start).
	await mkdir(paths.dir, { mode: 0o700 });
	const child = spawn("ssh-agent", ["-D", "-a", paths.socket], { stdio: ["ignore", "ignore", "pipe"] });
	let stderr = "";
	child.stderr.on("data", (chunk: Buffer) => {
		stderr += chunk.toString("utf8");
	});
	const exited = new Promise<void>((resolve) => {
		let done = false;
		// A program that never started tells `error` and perhaps no `close`.
		const finish = async () => {
			if (done) return;
			done = true;
			await rm(paths.dir, { recursive: true, force: true });
			if ((await readPid(paths.pidFile)) === child.pid) await rm(paths.pidFile, { force: true });
			resolve();
		};
		child.once("close", finish);
		child.once("error", finish);
	});
	try {
		await new Promise<void>((resolve, reject) => {
			child.once("error", (error) => reject(new Error(NO_AGENT, { cause: error })));
			child.once("exit", () => reject(new Error(`${NO_AGENT} (it exited: ${stderr.trim()})`)));
			const started = Date.now();
			// The agent makes its socket at once and tells no other sign of being ready.
			const poll = () => {
				if (child.exitCode !== null || child.signalCode !== null) return;
				if (existsSync(paths.socket)) resolve();
				else if (Date.now() - started > START_MS)
					reject(new Error(`ssh: ssh-agent made no socket within ${START_MS / 1000} s: ${stderr.trim()}`));
				else setTimeout(poll, 10);
			};
			poll();
		});
		await mkdir(dirname(paths.pidFile), { recursive: true, mode: 0o700 });
		await writeFile(paths.pidFile, `${child.pid}\n`, { mode: 0o600 });
	} catch (error) {
		child.kill();
		await exited;
		throw error;
	}
	return { process: child, socket: paths.socket, loaded: new Map(), exited };
}

/** Stops the agent `pidFile` names, if it still runs as an ssh-agent (a pid used again by another program is left). */
async function stopStale(pidFile: string): Promise<void> {
	const pid = await readPid(pidFile);
	if (pid === undefined) return;
	if ((await commandOf(pid))?.endsWith("ssh-agent") === true) {
		process.kill(pid, "SIGTERM");
		const started = Date.now();
		while (alive(pid)) {
			if (Date.now() - started > START_MS) throw new Error(`ssh: the agent ${pid} a server left doesn't stop`);
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	}
	await rm(pidFile, { force: true });
}

/** The pid in `pidFile`; none when there is no file or no number in it. */
async function readPid(pidFile: string): Promise<number | undefined> {
	const text = await readFile(pidFile, "utf8").catch(() => "");
	const pid = Number.parseInt(text.trim(), 10);
	return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

/** The command process `pid` runs; none when no such process runs. */
function commandOf(pid: number): Promise<string | undefined> {
	return new Promise((resolve) => {
		execFile("ps", ["-p", String(pid), "-o", "comm="], (error, stdout) =>
			resolve(error === null ? stdout.trim() : undefined),
		);
	});
}

/** Whether process `pid` still runs. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** A public key's type and key, without its comment: how the agent lists it. */
function blobOf(publicKey: string): string {
	return publicKey.split(" ").slice(0, 2).join(" ");
}

/** The public keys the agent at `socket` holds (`ssh-add -L`). */
async function listKeys(socket: string): Promise<readonly string[]> {
	const { code, stdout, stderr } = await run("ssh-add", ["-L"], socket, new Uint8Array(0));
	// `ssh-add -L` exits 1 when the agent holds no key.
	if (code === 1 && /no identities/i.test(stdout + stderr)) return [];
	if (code !== 0) throw new Error(`ssh: ssh-add -L failed (${code})`);
	return stdout.split("\n").map((line) => blobOf(line.trim()));
}

/** Runs `ssh-add` against the agent at `socket` with `args`, `input` on its stdin; fails unless it succeeds. */
async function sshAdd(socket: string, args: readonly string[], input: Uint8Array): Promise<void> {
	const { code, stderr } = await run("ssh-add", args, socket, input);
	if (code !== 0) throw new Error(`ssh: ssh-add failed (${code}): ${stderr.trim()}`);
}

/** Runs `program` against the agent at `socket`: its exit code and output. */
function run(
	program: string,
	args: readonly string[],
	socket: string,
	input: Uint8Array,
): Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(program, args, {
			stdio: ["pipe", "pipe", "pipe"],
			env: { ...process.env, SSH_AUTH_SOCK: socket },
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.once("error", reject);
		child.once("close", (code) => resolve({ code, stdout, stderr }));
		child.stdin.end(input);
	});
}

// A session worker killed hard (SIGKILL: no code of its own runs, as at a crash or out of memory) leaves none of the
// servers of `mcp.json` files it started, in both of This device's modes: on Node (`PI_ROAM_PI_ENV_DAEMONS` on a folder
// without a daemon: the environments plugin's watchdog kills their groups) and through pi-env's daemon
// (`PI_ROAM_LOCAL_PI_ENV=1`: the daemon kills them when its connection drops). The server is the fake one with
// `--lingering`: it ignores its input's end and SIGTERM and has a child of its own. A stand-in worker (`files-host.ts`)
// runs it until the case kills the worker; then no process of the server's survives, and a worker started after it
// runs exactly one new server with its child, none of the earlier ones beside it. Each start of the server and of its
// child leaves a file named by its process id, so a case counts the processes alive.

import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { piEnvDaemons } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";

/** The fake server as a program, and the stand-in worker. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));
const HOST = fileURLToPath(new URL("./files-host.ts", import.meta.url));

let folder: string;
let pids: string;
/** The stand-in workers started, killed at the case's end. */
let hosts: ChildProcess[];

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-kill-")));
	pids = join(folder, "pids");
	await mkdir(pids);
	await mkdir(join(folder, "work"));
	await mkdir(join(folder, "home/.config/pi"), { recursive: true });
	await mkdir(join(folder, "no-daemons"));
	await mkdir(join(folder, "tmp"));
	const server = { command: process.execPath, args: [PROGRAM, "--pids", pids, "--lingering"] };
	await writeFile(join(folder, "home/.config/pi/mcp.json"), JSON.stringify({ mcpServers: { lingering: server } }));
	hosts = [];
});

afterEach(async () => {
	for (const host of hosts) host.kill("SIGKILL");
	// A case that failed leaves nothing behind either.
	for (const pid of await alive()) process.kill(pid, "SIGKILL");
	await rm(folder, { recursive: true, force: true });
});

/** The variables of each mode. */
const MODES = {
	node: () => ({ PI_ROAM_PI_ENV_DAEMONS: join(folder, "no-daemons"), PI_ROAM_LOCAL_PI_ENV: "" }),
	daemon: () => ({ PI_ROAM_LOCAL_PI_ENV: "1" }),
} as const;

/** Starts a stand-in worker in `mode`; resolves once its server is connected. */
async function worker(mode: keyof typeof MODES): Promise<ChildProcess> {
	const host = spawn(
		process.execPath,
		["--conditions=source", "--disable-warning=ExperimentalWarning", HOST, join(folder, "work")],
		// Its temporary folders (its test worker's store, its server's) in the case's: a worker killed hard removes none.
		{
			env: { ...process.env, HOME: join(folder, "home"), TMPDIR: join(folder, "tmp"), ...MODES[mode]() },
			stdio: ["ignore", "pipe", "inherit"],
		},
	);
	hosts.push(host);
	for await (const line of createInterface({ input: host.stdout! })) if (line === "connected") return host;
	throw new Error("the stand-in worker ended before its server connected");
}

/** Kills `host` with SIGKILL and waits for its end. */
async function killHard(host: ChildProcess): Promise<void> {
	const ended = new Promise((resolve) => host.once("exit", resolve));
	host.kill("SIGKILL");
	await ended;
}

/** The process ids of the server's processes started so far that still run. */
async function alive(): Promise<number[]> {
	return (await readdir(pids)).map(Number).filter((pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	});
}

describe("a worker killed hard", { skip: process.platform === "win32" }, () => {
	for (const mode of ["node", "daemon"] as const) {
		const skip = mode === "daemon" && piEnvDaemons().local === undefined ? "no pi-env daemon" : false;
		it(`leaves no process of its servers, and the next worker runs one server (${mode})`, { skip }, async () => {
			const first = await worker(mode);
			const before = await eventually(alive, (now) => now.length === 2);
			await killHard(first);
			await eventually(alive, (now) => now.length === 0);
			await worker(mode);
			const after = await eventually(alive, (now) => now.length === 2);
			assert.ok(
				after.every((pid) => !before.includes(pid)),
				"only the next worker's server and its child",
			);
		});
	}
});

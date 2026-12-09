// Processes a crashed server left: Pi's agent and its hosts' master connections each keep their pid in a file under
// `<dataDir>/ssh/`, so the next server stops them (an agent alive keeps signing, a master keeps a host signed in). A
// pid is stopped only while it still runs the program it was written for: a pid the system gave another program since
// is left alone.

import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";

/** How long a stale process may take to stop. */
const STOP_MS = 5_000;

/** Stops the process `pidFile` names if it still runs `program`, then removes the file. */
export async function stopStale(pidFile: string, program: string): Promise<void> {
	const pid = await readPid(pidFile);
	if (pid === undefined) return;
	if ((await commandOf(pid))?.endsWith(program) === true) {
		process.kill(pid, "SIGTERM");
		const started = Date.now();
		while (alive(pid)) {
			if (Date.now() - started > STOP_MS) throw new Error(`ssh: the ${program} ${pid} a server left doesn't stop`);
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	}
	await rm(pidFile, { force: true });
}

/** The pid in `pidFile`; none when there is no file or no number in it. */
export async function readPid(pidFile: string): Promise<number | undefined> {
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

// A server of a build from before the rename (ERNDL-1192, 4f2e95903b, 2026-12-21) still running a Pi on Windows. Those
// builds named their pipes `p4-<hash>` and proved themselves under another label (`local-pipe.ts`), so a newer
// `pi-roam` neither saw nor stopped them: `status` said "not running" while one ran, `restart` started a second
// supervisor beside it whose key replaced the old server's (cutting it off from its own build's commands too), and
// `pi-roam migrate` copied a data directory that server still wrote, then failed to swap it in. Here `pi-roam` finds such
// a server by its pipes' names and stops it as its own build would: its supervisor asked to stop (which ends the server),
// else the server itself. Only Windows: POSIX builds kept their socket files' names across the rename.

import { PRE_RENAME_PIPES, pipeHeld } from "./local-pipe.ts";
import { exchange, serverSocket, supervisorSocket } from "./local-socket.ts";

/** What a pre-rename server's stop did. */
export type PreRenameStop = "not running" | "stopped" | "killed";

/** Whether a pre-rename build's server or supervisor holds the Pi with the data directory `dataDir`. */
export async function preRenameHeld(dataDir: string): Promise<boolean> {
	if (process.platform !== "win32") return false;
	return (
		(await pipeHeld(supervisorSocket(dataDir), PRE_RENAME_PIPES)) ||
		(await pipeHeld(serverSocket(dataDir), PRE_RENAME_PIPES))
	);
}

/**
 * Stops the pre-rename server of `dataDir`, if one runs, by `deadline`: asked as its own build asks, then killed by the
 * pids it answers when it is still there. Throws when it can't be stopped, saying what to end by hand.
 */
export async function stopPreRename(dataDir: string, deadline: number): Promise<PreRenameStop> {
	if (!(await preRenameHeld(dataDir))) return "not running";
	if (await pipeHeld(supervisorSocket(dataDir), PRE_RENAME_PIPES)) {
		await ask(supervisorSocket(dataDir), { kind: "stop" }, deadline);
	} else {
		await ask(serverSocket(dataDir), { kind: "command", name: "stop" }, deadline);
	}
	if (await released(dataDir, deadline)) return "stopped";
	for (const pid of await pidsOf(dataDir)) {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Gone meanwhile.
		}
	}
	if (await released(dataDir, Date.now() + KILL_MS)) return "killed";
	throw new Error(
		`pi-roam: a server of a Pi Roam build from before 2026-12-21 holds ${dataDir} and did not stop: end its node.exe processes (Task Manager), then try again`,
	);
}

/** How long the pre-rename server's processes get to go after they were killed. */
const KILL_MS = 5000;

/** Asks the pre-rename holder of the channel `path` `request`, within `deadline`; whatever it answers is enough. */
async function ask(path: string, request: unknown, deadline: number): Promise<void> {
	await exchange(path, request, Math.max(1, deadline - Date.now()), PRE_RENAME_PIPES);
}

/** Whether the pre-rename pipes of `dataDir` are gone by `deadline`, looked for every 100 ms. */
async function released(dataDir: string, deadline: number): Promise<boolean> {
	for (;;) {
		if (!(await preRenameHeld(dataDir))) return true;
		if (Date.now() >= deadline) return false;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

/** The pids the pre-rename supervisor and server of `dataDir` answer now: the server's first. */
async function pidsOf(dataDir: string): Promise<number[]> {
	const pids: number[] = [];
	const server = await exchange(serverSocket(dataDir), { kind: "status" }, 2000, PRE_RENAME_PIPES);
	const supervisor = await exchange(supervisorSocket(dataDir), { kind: "status" }, 2000, PRE_RENAME_PIPES);
	for (const reply of [server, supervisor]) {
		if (reply.kind !== "answered") continue;
		// A trust boundary: an older build's answer, proven but of its own shape (`pid`, and a supervisor's `server`).
		const answer = reply.answer as { readonly pid?: unknown; readonly server?: unknown };
		for (const pid of [answer.server, answer.pid]) if (Number.isSafeInteger(pid)) pids.push(pid as number);
	}
	return pids;
}

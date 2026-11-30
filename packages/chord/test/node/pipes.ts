// Named pipes for tests of reads that stall (Linux): a file a build, scan or comparison reads waits on the pipe until
// the test writes it, so the test can act while the read is under way and see whether a reader still has it.

import { execFileSync } from "node:child_process";
import { closeSync, constants, openSync, readdirSync, readlinkSync, writeSync } from "node:fs";

/** Makes a named pipe at `path`. */
export function makePipe(path: string): void {
	execFileSync("mkfifo", [path]);
}

/**
 * Whether a reader has the pipe at `path` open or waits to open it (a non-blocking open for writing succeeds). The
 * probe lets a reader waiting in its open go on: it then reads the end at once.
 */
export function readerWaits(path: string): boolean {
	try {
		closeSync(openSync(path, constants.O_WRONLY | constants.O_NONBLOCK));
		return true;
	} catch {
		return false;
	}
}

/**
 * A pipe made at `path` and held open by this process for reading and writing: a reader's open does not wait, its read
 * does until `release` writes `text` and closes it (the reader then gets `text` and the end). Readers are seen without
 * touching the pipe (`readerHolds`).
 */
export function holdPipe(path: string): { release(text: string): void; close(): void } {
	makePipe(path);
	// Read and write: the open waits for no other end, and keeps a writer while the test holds it.
	let fd: number | undefined = openSync(path, "r+");
	return {
		release: (text) => {
			writeSync(fd!, text);
			closeSync(fd!);
			fd = undefined;
		},
		close: () => {
			if (fd !== undefined) closeSync(fd);
			fd = undefined;
		},
	};
}

/** Whether another process of this user has the file at `path` open (Linux: the links in its `/proc/<pid>/fd`). */
export function readerHolds(path: string): boolean {
	for (const pid of readdirSync("/proc")) {
		if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
		let fds: string[];
		try {
			fds = readdirSync(`/proc/${pid}/fd`);
		} catch {
			// Another user's, or gone.
			continue;
		}
		for (const fd of fds) {
			try {
				if (readlinkSync(`/proc/${pid}/fd/${fd}`) === path) return true;
			} catch {
				// Closed meanwhile.
			}
		}
	}
	return false;
}

/** Waits until another process holds the file at `path` open (at most 10 s). */
export async function untilHeld(path: string): Promise<void> {
	for (let tries = 0; !readerHolds(path); tries++) {
		if (tries === 1000) throw new Error(`nothing opened ${path}`);
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

/**
 * Writes `text` into the pipe at `path` once a reader has it open (a non-blocking open for writing fails until then),
 * and closes it: that reader reads `text`.
 */
export async function writeWhenRead(path: string, text: string): Promise<void> {
	for (let tries = 0; ; tries++) {
		let fd: number;
		try {
			fd = openSync(path, constants.O_WRONLY | constants.O_NONBLOCK);
		} catch (error) {
			if (tries === 300) throw error;
			await new Promise((resolve) => setTimeout(resolve, 10));
			continue;
		}
		writeSync(fd, text);
		closeSync(fd);
		return;
	}
}

/** Waits until a reader has the pipe at `path` open (at most 10 s). */
export async function untilRead(path: string): Promise<void> {
	for (let tries = 0; !readerWaits(path); tries++) {
		if (tries === 1000) throw new Error(`nothing read ${path}`);
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

/**
 * Feeds `text` to every reader that opens the pipe at `path` (a build reading it, a comparison reading it after) until
 * stopped: each read gets the same bytes. Resolves the stop once the feeding ended.
 */
export function feedPipe(path: string, text: string): { stop(): Promise<void> } {
	let stopped = false;
	const feeding = (async () => {
		while (!stopped) {
			let fd: number | undefined;
			try {
				fd = openSync(path, constants.O_WRONLY | constants.O_NONBLOCK);
			} catch {
				await new Promise((resolve) => setTimeout(resolve, 5));
				continue;
			}
			writeSync(fd, text);
			closeSync(fd);
			// Lets that reader see the end and close before the next open.
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	})();
	return {
		stop: async () => {
			stopped = true;
			await feeding;
		},
	};
}

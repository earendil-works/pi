// The server process's watch on its own event loop: a check that runs far later than it was due is time the process
// did not run (a long synchronous handler, a GC over a heap swapped out on a loaded machine). The server's own
// heartbeat counts such a pause as no silence, but the peers of its links do not: its pages close their links past
// 30 s of it, its session workers past 5 minutes (`SERVER_SILENCE_MS`). The log says why. Measured on the monotonic
// clock: a step of the wall clock is no stall.

/** How often the event loop is checked. */
export const STALL_CHECK_MS = 1000;

/** How late a check must run to be reported. */
export const STALL_MS = 5000;

/**
 * Reports with `report(ms)` each check of this process's event loop that ran at least `STALL_MS` late, by how many ms.
 * Its timer keeps nothing alive.
 */
export function watchStalls(report: (blockedMs: number) => void): void {
	let last = performance.now();
	setInterval(() => {
		const now = performance.now();
		const late = now - last - STALL_CHECK_MS;
		last = now;
		if (late >= STALL_MS) report(late);
	}, STALL_CHECK_MS).unref();
}

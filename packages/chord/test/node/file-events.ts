// Waiting for macOS FSEvents by its own deliveries instead of a fixed time, for tests that edit files a watcher follows:
// in a test file (`settleFileEvents` in plugins/support.ts) and in the processes tests start (`runStart`'s start
// scripts in app/support.ts). No vitest here: a plain Node process imports it.

import { type FSWatcher, mkdtempSync, watch } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The file events of one process, settled on demand (macOS; elsewhere watches deliver at once and in order, and
 * nothing is watched). libuv runs every directory watch of a process through one FSEvents stream, delivered in order,
 * which it starts over on its own thread at each new watch or close, dropping what it had not delivered: an edit's
 * events can come late, in more than one batch, or to a watch made after it, and an edit right after `fs.watch` can
 * come before its watch runs. Make it before the watches it settles.
 */
export class FileEvents {
	/** Watched for the object's life: flushing through it starts no stream over. */
	readonly #flusher = process.platform === "darwin" ? new Probe() : undefined;
	/** The probes `settle` watched since `release` (a close starts the stream over). */
	readonly #probes: Probe[] = [];

	/**
	 * Waits until the events of every edit made before the call were delivered, and the watches made before it deliver
	 * events: first a write to the flusher, made after the edits, arrives after their events (the other watches'
	 * callbacks have run by the next turn); then a new probe joins the stream after every watch before it, and its
	 * write's event says that stream runs (nothing is left to drop by then). Tens of milliseconds where a fixed 250 ms
	 * wait was a guess.
	 */
	async settle(): Promise<void> {
		if (this.#flusher === undefined) return;
		await this.#flusher.roundTrip();
		const live = new Probe();
		this.#probes.push(live);
		await live.roundTrip();
	}

	/** Stops watching the probes `settle` made (after a test: stopping them starts the stream over). */
	async release(): Promise<void> {
		for (const probe of this.#probes.splice(0)) await probe.close();
	}

	/** Stops watching every probe. */
	async close(): Promise<void> {
		await this.release();
		await this.#flusher?.close();
	}
}

/** How long a probe first waits for its write's event before it writes again; each wait doubles it. */
const FIRST_WAIT_MS = 5;

/** How long a probe waits in all before it goes on anyway. */
const PATIENCE_MS = 10_000;

/** A watched directory whose own writes tell when FSEvents delivered. */
class Probe {
	readonly #dir = mkdtempSync(join(tmpdir(), "chord-probe-"));
	readonly #watcher: FSWatcher = watch(this.#dir, () => this.#heard?.());
	#heard: (() => void) | undefined;

	/**
	 * Writes the probe until its event arrives (a write before its watch runs has none), then waits a turn. Each wait is
	 * twice the one before: a process watching `/` (a base's ancestors) gets every event of the machine, and a probe
	 * writing every few milliseconds while deliveries lag made them lag more, in every process.
	 */
	async roundTrip(): Promise<void> {
		let waited = 0;
		for (let attempt = 0, wait = FIRST_WAIT_MS; waited < PATIENCE_MS; attempt++, waited += wait, wait *= 2) {
			const arrived = new Promise<boolean>((resolve) => {
				this.#heard = () => resolve(true);
				setTimeout(resolve, wait, false);
			});
			await writeFile(join(this.#dir, "probe"), String(attempt));
			if (await arrived) break;
		}
		this.#heard = undefined;
		await new Promise((resolve) => setImmediate(resolve));
	}

	/** Stops watching and removes the directory. */
	async close(): Promise<void> {
		this.#watcher.close();
		await rm(this.#dir, { recursive: true, force: true });
	}
}

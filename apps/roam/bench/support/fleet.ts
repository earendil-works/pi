// A fleet of session workers for the benches that read workers' memory (`bench/harness.ts`, `bench/codemode.ts`): one
// launched `pi-roam server` with a bench plugin in its user root, a number of session workers started through the
// plugin's `<plugin>.start` command, each worker's USS sampled every 250 ms from when all started until the run ends,
// read settled by the memory test's rule (`memory.ts`), and the plugin's commands run over the data directory's socket.

import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { askServer } from "../../src/local-socket.ts";
import { childrenOf, type Launched } from "../../test/support.ts";
import { launchTracked } from "./launched.ts";
import { isSettled, SAMPLE_MS, type Sample, uss } from "./memory.ts";

/** The bench plugin a fleet's server loads: its name (its commands' prefix), its folder, and what it needs written. */
export type FleetPlugin = {
	readonly name: string;
	readonly dir: string;
	/** Writes what the plugin needs into its copy `into` before the server starts (its request code). */
	readonly prepare?: (into: string) => Promise<void>;
};

/** One launched server with session workers, each worker's USS sampled from when all started until its run ends. */
export class Fleet {
	readonly dataDir: string;
	readonly pids: readonly number[];
	/** Each worker's start until its answer (the plugin's object live, its harness resumed), ms. */
	readonly starts: readonly number[];
	readonly #server: Launched;
	readonly #samples: Map<number, Sample[]>;
	#sampling = true;
	readonly #sampled: Promise<void>;

	private constructor(server: Launched, dataDir: string, pids: readonly number[], starts: readonly number[]) {
		this.#server = server;
		this.dataDir = dataDir;
		this.pids = pids;
		this.starts = starts;
		this.#samples = new Map(pids.map((pid) => [pid, []]));
		this.#sampled = this.#sample();
	}

	/** Launches `command` on `dataDir` with `plugin` and starts `workers` workers through its `start` command. */
	static async start(
		command: readonly string[],
		dataDir: string,
		plugin: FleetPlugin,
		env: NodeJS.ProcessEnv,
		workers: number,
	): Promise<Fleet> {
		await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
		const into = join(dataDir, "plugins", plugin.name);
		await cp(plugin.dir, into, { recursive: true });
		await plugin.prepare?.(into);
		const server = await launchTracked(command, dataDir, env);
		try {
			const starts: number[] = [];
			const pids: number[] = [];
			for (let i = 0; i < workers; i++) {
				const started = performance.now();
				const answer = (await benchCommand(dataDir, `${plugin.name}.start`)) as { pid: number };
				starts.push(performance.now() - started);
				pids.push(answer.pid);
			}
			const running = (await childrenOf(server.pid)).filter(({ pid }) => pids.includes(pid));
			if (running.length !== workers) throw new Error(`bench: ${running.length} workers run, not ${workers}`);
			return new Fleet(server, dataDir, pids, starts);
		} catch (error) {
			await server.stop();
			throw error;
		}
	}

	/** Runs `fn`, then stops sampling and the server, whether `fn` returned or threw. */
	async run(fn: () => Promise<void>): Promise<void> {
		try {
			await fn();
		} finally {
			this.#sampling = false;
			await this.#sampled;
			await this.#server.stop();
		}
	}

	/**
	 * Every worker's USS (bytes) once all settled since `since` (`isSettled`), or the last samples at `by`, whichever
	 * comes first.
	 */
	async settled(since = Date.now(), by = Number.POSITIVE_INFINITY): Promise<number[]> {
		for (;;) {
			await sleep(SAMPLE_MS);
			const now = Date.now();
			if (now >= by || this.pids.every((pid) => isSettled(this.#samples.get(pid)!, since, now)))
				return this.pids.map((pid) => this.#samples.get(pid)!.at(-1)!.bytes);
		}
	}

	/** Each worker's highest sample (bytes) from `from` until `to` (on, without it). */
	peaks(from: number, to = Number.POSITIVE_INFINITY): number[] {
		return this.pids.map((pid) =>
			this.#samples
				.get(pid)!
				.reduce((peak, { t, bytes }) => (t >= from && t < to ? Math.max(peak, bytes) : peak), 0),
		);
	}

	/** Samples every worker each `SAMPLE_MS` while the run lasts. */
	async #sample(): Promise<void> {
		while (this.#sampling) {
			for (const pid of this.pids) this.#samples.get(pid)!.push({ t: Date.now(), bytes: await uss(pid) });
			await sleep(SAMPLE_MS);
		}
	}
}

/** Runs the bench plugin's command `name` over `dataDir`'s socket (at most 10 minutes); its answer, or throws. */
export async function benchCommand(dataDir: string, name: string): Promise<unknown> {
	const answer = await askServer(dataDir, { kind: "command", name }, 600_000);
	if (answer.kind !== "answered" || answer.answer.kind !== "answer")
		throw new Error(`bench: ${JSON.stringify(answer)}`);
	return answer.answer.value;
}

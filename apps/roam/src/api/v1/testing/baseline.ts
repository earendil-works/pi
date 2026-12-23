// A test server's baseline: what it holds right after its start (its databases copied, `server-rows.ts`; its files),
// taking back what a case made and changed since (`take-back.ts`), and the proof that it is all gone: every table holds
// the baseline's rows again, no session's worker runs, and no error, file or changed plugin is new. State only the
// server's memory has is not seen. For what hands a server from case to case (`kept-servers.ts`, a component test's
// page).

import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { inspect } from "node:util";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { type Host, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { OneThing, ThingKinds } from "@earendil-works/pi-roam/v1/server";
import { ServerRows } from "./server-rows.ts";
import { takeBack } from "./take-back.ts";
import type { TestServer } from "./test-server.ts";

/** How long what a case left may take to end (its sessions' workers, the removals' own jobs) before it counts as left. */
const SETTLES_MS = 5_000;

/** What a server held right after its start, and what it holds beyond it. */
export class Baseline {
	readonly #server: TestServer;
	readonly #rows: ServerRows;
	/** The files of its data directory and its home. */
	readonly #files: ReadonlySet<string>;
	readonly #copies: string;

	private constructor(server: TestServer, rows: ServerRows, files: ReadonlySet<string>, copies: string) {
		this.#server = server;
		this.#rows = rows;
		this.#files = files;
		this.#copies = copies;
	}

	/** The new server `server`'s, taken once its plugins made what they seed. */
	static async of(server: TestServer, context: Context): Promise<Baseline> {
		await seeded(server.host, context);
		await quiet(server.dataDir);
		const copies = await mkdtemp(join(tmpdir(), "pi-roam-baseline-"));
		try {
			const rows = await ServerRows.baseline(server.dataDir, copies);
			return new Baseline(server, rows, new Set(await filesOf(server, rows.files)), copies);
		} catch (error) {
			await rm(copies, { recursive: true, force: true });
			throw error;
		}
	}

	/** Removes what a case made on the server and sets back what it changed, as far as it knows how. */
	async takeBack(context: Context): Promise<void> {
		await takeBack(this.#server, this.#rows, context);
		// This device's home is empty at the baseline.
		for (const name of await readdir(this.#server.home))
			await rm(join(this.#server.home, name), { recursive: true, force: true });
	}

	/** What is still there of what was taken back, in words, once it settled; empty: the server is as at its start. */
	async left(): Promise<readonly string[]> {
		const until = performance.now() + SETTLES_MS;
		while ((await this.#settling()) && performance.now() < until)
			await new Promise((resolve) => setTimeout(resolve, 5));
		await this.#removeEmptyHosts();
		let left = await this.#left();
		// Some of it goes a moment after its owner (a session's terminals, once their programs ended): looked at again
		// while it gets less.
		for (let before = left.length + 1; left.length > 0 && left.length < before && performance.now() < until; ) {
			before = left.length;
			await quiet(this.#server.dataDir);
			left = await this.#left();
		}
		return left;
	}

	/**
	 * Removes ssh's known hosts where nothing is in them: forgetting the last host's key, as its removal does, leaves the
	 * file. One with a key in it stays, and counts as left.
	 */
	async #removeEmptyHosts(): Promise<void> {
		const path = join(this.#server.dataDir, "ssh", "known_hosts");
		const file = await stat(path).catch(() => undefined);
		if (file?.size === 0) await rm(path);
	}

	/** Lets go of the copies. */
	async close(): Promise<void> {
		this.#rows.close();
		await rm(this.#copies, { recursive: true, force: true });
	}

	/** Whether what the last case left is still going: its sessions' workers, the jobs its removals started. */
	async #settling(): Promise<boolean> {
		const workers = Object.values(await this.#server.workers(BACKGROUND_CONTEXT));
		// A removed session's worker is asked to stop: it has nothing left to keep, so it needn't be waited for.
		for (const worker of workers) if (worker.status === "stopping") kill(worker.pid);
		return workers.length > 0 || this.#rows.working();
	}

	/** What of the last case is still there, in words; empty once the server is as at its baseline. */
	async #left(): Promise<readonly string[]> {
		const { errors, pageErrors, plugins } = this.#server;
		const { dirty, install, set, base } = plugins.value;
		const workers = Object.values(await this.#server.workers(BACKGROUND_CONTEXT));
		const files = await filesOf(this.#server, this.#rows.files);
		return [
			...this.#rows.differing(),
			...(workers.length > 0 ? ["sessions' workers"] : []),
			// Failures stay the case's: no later case starts with them, or reads them as its own.
			...errors.map((error) => inspect(error)),
			...pageErrors,
			...(set || dirty.length + install.length + base.length > 0 ? ["changed plugins"] : []),
			...files.filter((file) => !this.#files.has(file)),
			...(files.length < this.#files.size ? ["files gone"] : []),
		];
	}
}

/** Waits until every kind that seeds a thing has it. */
async function seeded(host: Host<PiRoamPrincipal>, context: Context): Promise<void> {
	const { value: kinds } = await host.registry(ThingKinds, context);
	for (const [kind, { value }] of kinds) {
		if (value.seed === undefined) continue;
		const ref = await host.get(OneThing, { kind }, context);
		try {
			await until(ref.thing, (thing) => thing !== "", context);
		} finally {
			ref.release();
		}
	}
}

/** How long the store must be written nothing to count as started: a start's passes follow one another at once. */
const QUIET_MS = 30;

/**
 * Waits until the plugins' passes at the server's start ended, as the store shows it: nothing written for a moment. One
 * that writes later leaves the baseline short, so the server is never found clean: a start more, no wrong answer.
 */
async function quiet(dataDir: string): Promise<void> {
	const db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	try {
		const read = db.prepare("PRAGMA data_version");
		const version = () => (read.get() as { readonly data_version: number }).data_version;
		for (let last = version(), since = performance.now(); performance.now() - since < QUIET_MS; ) {
			await new Promise((resolve) => setTimeout(resolve, 5));
			const now = version();
			if (now === last) continue;
			last = now;
			since = performance.now();
		}
	} finally {
		db.close();
	}
}

/**
 * The files and folders of `server`'s data directory and its home, a file with its size and time: a config file, a plugin
 * of the owner's, a session's folder, a database made since. Not the databases `databases` (`ServerRows` compares them),
 * its sockets, its log and the caches of compiled code.
 */
async function filesOf(server: TestServer, databases: readonly string[]): Promise<string[]> {
	const skipped = [
		...[join("cache", "v8"), join("cache", "workers"), "logs"].map((path) => join(server.dataDir, path)),
		...databases.flatMap((name) =>
			["", "-wal", "-shm", "-journal"].map((end) => join(server.dataDir, "server", name + end)),
		),
	];
	const files: string[] = [];
	for (const root of [server.dataDir, server.home])
		for (const name of await readdir(root, { recursive: true })) {
			const path = join(root, name);
			if (skipped.some((each) => path === each || path.startsWith(`${each}${sep}`))) continue;
			// Gone since the listing: the next look says so.
			const file = await stat(path).catch(() => undefined);
			if (file === undefined || file.isSocket()) continue;
			// The runner makes its folder at a Pi's first session and keeps it: what is in it counts, not that it is there.
			if (path === join(server.dataDir, "workers")) continue;
			files.push(file.isDirectory() ? path : `${path} (${file.size} bytes, ${file.mtimeMs})`);
		}
	return files;
}

/** Ends process group `pid` (a worker leads its own), if it still runs. */
function kill(pid: number): void {
	try {
		process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL");
	} catch {
		// It exited.
	}
}

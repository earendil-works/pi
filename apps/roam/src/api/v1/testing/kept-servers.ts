// The test process's kept servers (`openPage`): a page test's server and its page's browser context serve the next page
// test with the same plugins too, once what the case before left in them is taken back and proved gone. A server's start
// and a new context's first load (no script kept, none compiled) are most of what a page case cost, and hardly any case
// changes more of a server than rows of its own.
//
// The proof: once the server started and its plugins seeded their things, its databases are copied (the baseline,
// `server-rows.ts`). When its page closes, what the case made is removed and what it changed on Pi set back
// (`take-back.ts`). Before the next case gets it, every table must hold the baseline's rows again, no session's worker
// may run, and no error, file or changed plugin may be new. Else the server closes and the next case starts one: what
// nothing takes back costs a start and never reaches another case. So does a server that a case applied on, restarted
// or stopped, one whose case failed, and one whose plugins are a case's own copies. State only the server's memory has
// is not seen: a test plugin whose server facet keeps some says so (`// roam-test: keeps state (<what>)` in its
// `server.ts`, or `keeps state by thing (<what>)`, which goes with the case's things; `test/kept-servers.test.ts` holds
// it to that), a case that leaves some otherwise asks for a server of its own (`openPage`'s `ownServer`).
//
// `PI_ROAM_KEPT_SERVERS=off` gives every page test a server of its own (is a failure a leak?); `log` prints for each
// page which server it got and why one wasn't kept.

import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, type TestContext } from "node:test";
import { inspect } from "node:util";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { type Host, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { OneThing, ThingKinds } from "@earendil-works/pi-roam/v1/server";
import { ROOT } from "../../../install.ts";
import { type Browser, renewed } from "./browser.ts";
import { isTestFile } from "./case-waits.ts";
import { ServerRows } from "./server-rows.ts";
import { takeBack } from "./take-back.ts";
import { type TestServer, type TestServerOptions, testServer } from "./test-server.ts";

/** What a page test's server starts with: what decides whether a kept one serves it. */
export type PageServerOptions = Pick<
	TestServerOptions,
	"plugins" | "shipped" | "leaveOut" | "builtIn" | "bases" | "idleMs"
> & {
	/** Why the case has a server of its own; without it, it may get a kept one. */
	readonly ownServer?: string | undefined;
};

/** A page test's server for one case. */
export type LeasedServer = {
	readonly server: TestServer;
	/** A page not used yet in the server's browser context, cleared (`renewed`); none where that has to be a new one. */
	readonly page: Browser | undefined;
	/** Ends the case's use: `page` (the case's, still open) closes, the server is kept for the next case or closed. */
	release(page: Browser | undefined, context: Context): Promise<void>;
};

/** Whether cases share servers: only a test file's, whose end closes them. */
const KEEPS = isTestFile() && process.env.PI_ROAM_KEPT_SERVERS !== "off";

/** How many servers wait for a case at most: a file going back and forth between two sets of plugins keeps both. */
const MOST = 2;

/** How long what a case left may take to end (its sessions' workers, the removals' own jobs) before the server goes. */
const SETTLES_MS = 5_000;

/** Runs a function as no case's: in the async context this module was loaded in. */
const outsideCases = AsyncLocalStorage.snapshot();

/** The servers waiting for a case, the last used last. */
const idle: KeptServer[] = [];

/** A server for a page test: a kept one whose plugins are the same, proved clean, else a new one. */
export async function leaseServer(options: PageServerOptions, context: Context): Promise<LeasedServer> {
	const { ownServer, ...serverOptions } = options;
	const alone = KEEPS ? (ownServer ?? oneCaseOnly(serverOptions)) : "none is kept";
	if (alone !== undefined) {
		note(`a server of the case's own: ${alone}`);
		return own(serverOptions, context);
	}
	const key = JSON.stringify(serverOptions, Object.keys(serverOptions).sort());
	for (;;) {
		const next = idle.findLast((each) => each.key === key);
		if (next === undefined) break;
		idle.splice(idle.indexOf(next), 1);
		const lease = await next.clean();
		if (lease === undefined) continue;
		note("a kept server");
		return lease;
	}
	note("a new server");
	const server = await testServer(serverOptions, context);
	try {
		return (await KeptServer.of(key, server, context)).lease(undefined);
	} catch (error) {
		await server.close(context);
		throw error;
	}
}

/** A server of the case's own, closed with its page. */
async function own(options: TestServerOptions, context: Context): Promise<LeasedServer> {
	const server = await testServer(options, context);
	return {
		server,
		page: undefined,
		release: async (page, ctx) => {
			try {
				await page?.close();
			} finally {
				await server.close(ctx);
			}
		},
	};
}

/**
 * Why a server with these plugins serves one case only; `undefined` when another case may get it: every plugin it loads
 * is the checkout's, which no test edits, and no test plugin keeps state of a case in the server's memory (it says so,
 * `KEEPS_STATE`; a built-in's memory follows its rows).
 */
function oneCaseOnly({ plugins = [], shipped = [], builtIn }: PageServerOptions): string | undefined {
	const dirs = plugins.map((dir) => resolve(dir));
	if (builtIn !== undefined || shipped.length > 0 || !dirs.every((dir) => dir.startsWith(`${ROOT}${sep}`)))
		return "its plugins are the case's";
	const keeping = dirs.find((dir) => {
		const facet = join(dir, "server.ts");
		return existsSync(facet) && KEEPS_STATE.test(readFileSync(facet, "utf8"));
	});
	return keeping === undefined ? undefined : `${basename(keeping)} keeps state`;
}

/** The line of a test plugin's server facet that keeps what a case did in memory ("by thing" goes with the thing). */
const KEEPS_STATE = /^\/\/ roam-test: keeps state \(/m;

/** A server the process keeps for the next page test, with the baseline it is held against. */
class KeptServer {
	readonly key: string;
	readonly #server: TestServer;
	readonly #rows: ServerRows;
	/** The files of its data directory and its home at the baseline. */
	readonly #files: ReadonlySet<string>;
	readonly #copies: string;
	/** Why it can't serve another case: what the case did, or how it ended. */
	#spent: string | undefined;
	/** What the last case left being taken back, answering its browser context's next page. */
	#next: Promise<Browser | undefined> = Promise.resolve(undefined);

	private constructor(key: string, server: TestServer, rows: ServerRows, files: ReadonlySet<string>, copies: string) {
		this.key = key;
		this.#server = server;
		this.#rows = rows;
		this.#files = files;
		this.#copies = copies;
		kept.add(this);
	}

	/** The new server `server`, its baseline taken once its plugins made what they seed. */
	static async of(key: string, server: TestServer, context: Context): Promise<KeptServer> {
		await seeded(server.host, context);
		await quiet(server.dataDir);
		const copies = await mkdtemp(join(tmpdir(), "pi-roam-baseline-"));
		try {
			const rows = await ServerRows.baseline(server.dataDir, copies);
			return new KeptServer(key, server, rows, new Set(await filesOf(server)), copies);
		} catch (error) {
			await rm(copies, { recursive: true, force: true });
			throw error;
		}
	}

	/** Its server for one case: what would leave another server than the baseline's marks it as spent. */
	lease(page: Browser | undefined): LeasedServer {
		const base = this.#server;
		const clients: Host<PiRoamPrincipal>[] = [];
		const spending =
			<A extends unknown[], R>(why: string, call: (...args: A) => R) =>
			(...args: A): R => {
				this.#spent ??= why;
				return call(...args);
			};
		return {
			server: {
				...base,
				client: async (...args) => {
					const client = await base.client(...args);
					clients.push(client);
					return client;
				},
				// It signs in whoever holds it until the server stops.
				token: spending("it gave out a token", base.token),
				apply: spending("it applied", base.apply),
				restart: spending("it restarted", base.restart),
				stop: spending("it was stopped", base.stop),
				close: spending("it was closed", base.close),
			},
			page,
			release: async (used, context) => {
				try {
					for (const client of clients.splice(0)) await client.close(context);
				} catch (error) {
					await this.close(used, context);
					throw error;
				}
				if (used === undefined || this.#spent !== undefined) return this.close(used, context);
				// The page's own close is the case's, its failure too; the rest goes on beside what follows the case, outside
				// it (its end would end its waits).
				let next: Browser | undefined;
				try {
					next = await renewed(used, `http://127.0.0.1:${base.port}`);
				} catch (error) {
					await this.close(undefined, context);
					throw error;
				}
				this.#next = outsideCases(() => this.#takenBack(next, context));
				// A failure is the next `clean`'s to tell.
				this.#next.catch(() => {});
				idle.push(this);
				if (idle.length > MOST) await idle.shift()!.close(undefined, context);
			},
		};
	}

	/**
	 * Its next case once what the last one left is gone; `undefined` when some of it stays: the server is closed then.
	 */
	async clean(): Promise<LeasedServer | undefined> {
		let page: Browser | undefined;
		try {
			page = await this.#next;
			const until = performance.now() + SETTLES_MS;
			while ((await this.#settling()) && performance.now() < until)
				await new Promise((resolve) => setTimeout(resolve, 10));
			const left = await this.#left();
			if (left.length > 0) this.#spent ??= `it still has ${left.join(", ")}`;
		} catch (error) {
			this.#spent ??= `taking back what the case left failed: ${String(error)}`;
		}
		if (this.#spent !== undefined) {
			await this.close(undefined, BACKGROUND_CONTEXT);
			return undefined;
		}
		// The case's from here on: its release takes it back.
		this.#next = Promise.resolve(undefined);
		return this.lease(page);
	}

	/** Lets it serve no other case. */
	spend(why: string): void {
		this.#spent ??= why;
	}

	/** Closes `page` (the case's) and the page made for the next case, if one was, then the server. */
	async close(page: Browser | undefined, context: Context): Promise<void> {
		if (this.#spent !== undefined) note(`a server is not kept: ${this.#spent}`);
		kept.delete(this);
		const at = idle.indexOf(this);
		if (at !== -1) idle.splice(at, 1);
		try {
			await page?.close();
			await (await this.#next.catch(() => undefined))?.close();
		} finally {
			this.#rows.close();
			await this.#server.close(context);
			await rm(this.#copies, { recursive: true, force: true });
		}
	}

	/** Takes back what the case left; answers `page`, the next case's (closed when it fails). */
	async #takenBack(page: Browser | undefined, context: Context): Promise<Browser | undefined> {
		try {
			await takeBack(this.#server.host, this.#rows, context);
			// This device's home is empty at the baseline.
			for (const name of await readdir(this.#server.home))
				await rm(join(this.#server.home, name), { recursive: true, force: true });
			return page;
		} catch (error) {
			await page?.close();
			throw error;
		}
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
		const files = await filesOf(this.#server);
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

/** Every kept server not closed yet: at the file's end the ones left close. */
const kept = new Set<KeptServer>();

if (KEEPS) {
	// A failed case may have left code running that still writes: no other case gets a server it could reach.
	afterEach((context) => {
		// Node's own (`@types/node` lacks it): `null` for a case that passed or was skipped.
		if ((context as TestContext & { readonly error: unknown }).error === null) return;
		for (const each of kept) each.spend("its case failed");
	});
	after(async () => {
		await Promise.all([...kept].map((each) => each.close(undefined, BACKGROUND_CONTEXT)));
	});
}

/** Prints `what` of a page test's server when asked (`PI_ROAM_KEPT_SERVERS=log`). */
function note(what: string): void {
	if (process.env.PI_ROAM_KEPT_SERVERS === "log") console.error(`openPage: ${what}`);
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
 * The files of `server`'s data directory and its home, each with its size and time: a config file, a plugin of the
 * owner's, a session's folder. Not its databases (`ServerRows`), its sockets, its log and the caches of compiled code.
 */
async function filesOf(server: TestServer): Promise<string[]> {
	const skipped = [join("cache", "v8"), join("cache", "node"), "logs"].map((path) => join(server.dataDir, path));
	const files: string[] = [];
	for (const root of [server.dataDir, server.home])
		for (const name of await readdir(root, { recursive: true })) {
			const path = join(root, name);
			if (DATABASE.test(path) || skipped.some((each) => path.startsWith(`${each}${sep}`))) continue;
			// Gone since the listing: the next look says so.
			const file = await stat(path).catch(() => undefined);
			if (file === undefined || file.isDirectory() || file.isSocket()) continue;
			files.push(`${path} (${file.size} bytes, ${file.mtimeMs})`);
		}
	return files;
}

/** A server's database, or a file SQLite keeps beside one. */
const DATABASE = /[/\\]server[/\\][^/\\]+\.sqlite(-wal|-shm|-journal)?$/;

/** Ends process group `pid` (a worker leads its own), if it still runs. */
function kill(pid: number): void {
	try {
		process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL");
	} catch {
		// It exited.
	}
}

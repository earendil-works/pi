// The test process's kept servers (`openPage`): a page test's server and its page's browser context serve the next page
// test with the same plugins too, once what the case before left in them is taken back and proved gone. A server's start
// and a new context's first load (no script kept, none compiled) are most of what a page case cost, and hardly any case
// changes more of a server than rows of its own.
//
// The proof (`baseline.ts`): when its page closes, what the case made is removed and what it changed set back. Before the
// next case gets it, every table must hold what it held right after the start, no session's worker may run, and no
// error, file or changed plugin may be new. Else the server closes and the next case starts one: what nothing takes back
// costs a start and never reaches another case. So does a server that a case applied on, restarted or stopped, one whose
// case failed, and one whose plugins are a case's own copies. State only the server's memory has is not seen: a test
// plugin whose server facet keeps some says so (`// roam-test: keeps state (<what>)` in its `server.ts`, or `keeps state
// by thing (<what>)`, which goes with the case's things; `test/kept-servers.test.ts` holds it to that), a case that leaves
// some otherwise asks for a server of its own (`openPage`'s `ownServer`). A case has the server on a lease
// (`server-lease.ts`), so its code still running refuses once the next case has it. A component test's server is handed
// from case to case by the same rule (`in-page/stage.ts`).
//
// `PI_ROAM_KEPT_SERVERS=off` gives every page test a server of its own (is a failure a leak?); `log` prints for each
// page which server it got and why one wasn't kept.

import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { after, afterEach, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { inOneDirectory } from "../../../files.ts";
import { INSTALLED, ROOT } from "../../../install.ts";
import { Baseline } from "./baseline.ts";
import { type Browser, renewed } from "./browser.ts";
import { caseName, isTestFile } from "./case-waits.ts";
import { checkoutPlugins } from "./checkout.ts";
import { ServerLease } from "./server-lease.ts";
import { type TestServer, type TestServerOptions, testServer } from "./test-server.ts";
import { warmWorkers } from "./worker-cache.ts";

/** What a page test's server starts with: what decides whether a kept one serves it. */
export type PageServerOptions = Pick<
	TestServerOptions,
	"plugins" | "shipped" | "leaveOut" | "builtIn" | "bases" | "idleMs"
> & {
	/** Why the case has a server of its own; without it, it may get a kept one. */
	readonly ownServer?: string | undefined;
	/** Contexts in which the page installs its worker are kept apart from those without it. */
	readonly serviceWorker?: boolean;
};

/** A page test's server for one case. */
export type LeasedServer = {
	readonly server: TestServer;
	/** A page not used yet in the server's browser context, cleared (`renewed`); none where that has to be a new one. */
	readonly page: Browser | undefined;
	/** Ends the case's use: `page` (the case's, still open) closes, the server is kept for the next case or closed. */
	release(page: Browser | undefined, context: Context): Promise<void>;
};

/** Whether the run asked for a server for each case. */
export const SERVERS_ALONE = process.env.PI_ROAM_KEPT_SERVERS === "off";

/** Whether cases share servers: only a test file's, whose end closes them. */
const KEEPS = isTestFile() && !SERVERS_ALONE;

/** How many servers wait for a case at most: a file going back and forth between two sets of plugins keeps both. */
const MOST = 2;

/** Runs a function as no case's: in the async context this module was loaded in. */
const outsideCases = AsyncLocalStorage.snapshot();

/** The servers waiting for a case, the last used last. */
const idle: KeptServer[] = [];

/** A server for a page test: a kept one whose plugins are the same, proved clean, else a new one. */
export async function leaseServer(options: PageServerOptions, context: Context): Promise<LeasedServer> {
	const { ownServer, serviceWorker: _serviceWorker, ...serverOptions } = options;
	const alone = KEEPS ? (ownServer ?? oneCaseOnly(serverOptions)) : "none is kept";
	if (alone !== undefined) {
		note(`a server of the case's own: ${alone}`);
		return own(serverOptions, context);
	}
	const key = JSON.stringify(options, Object.keys(options).sort());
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
	const server = await fresh(serverOptions, context);
	try {
		return (await KeptServer.of(key, server, context)).lease(undefined);
	} catch (error) {
		await server.close(context);
		throw error;
	}
}

/**
 * A new server with `options`, its workers sharing the run's compiled code: also one used once can. Linked only on a
 * fresh one, never at a restart.
 */
export async function fresh(options: TestServerOptions, context: Context): Promise<TestServer> {
	const server = await testServer(options, context);
	if (INSTALLED || options.bases === "recorded" || !checkoutPlugins(options)) return server;
	try {
		await warmWorkers(inOneDirectory(server.dataDir).cache);
		return server;
	} catch (error) {
		await server.close(context);
		throw error;
	}
}

/** A server of the case's own, closed with its page. */
async function own(options: PageServerOptions, context: Context): Promise<LeasedServer> {
	const server = await fresh(options, context);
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
function oneCaseOnly(options: PageServerOptions): string | undefined {
	return checkoutPlugins(options) ? keepsState(options.plugins ?? []) : "its plugins are the case's";
}

/**
 * Which of the test plugins `dirs` may keep what a case did in its server's memory; none: a server of theirs serves the
 * next case too. One of the checkout's says so in its `server.ts` (`test/kept-servers.test.ts` holds it to that); of
 * another's with a server facet only its author knows, who says `// roam-test: keeps no state` there.
 */
export function keepsState(dirs: readonly string[]): string | undefined {
	const keeping = dirs
		.map((dir) => resolve(dir))
		.find((dir) => {
			const facet = ["server.ts", "server.js"].map((name) => join(dir, name)).find((path) => existsSync(path));
			if (facet === undefined) return false;
			const source = readFileSync(facet, "utf8");
			return dir.startsWith(`${ROOT}${sep}`) ? KEEPS_STATE.test(source) : !KEEPS_NONE.test(source);
		});
	return keeping === undefined ? undefined : `${basename(keeping)} keeps state`;
}

/** The line of a test plugin's server facet that keeps what a case did in memory ("by thing" goes with the thing). */
const KEEPS_STATE = /^\/\/ roam-test: keeps state \(/m;
const KEEPS_NONE = /^\/\/ roam-test: keeps no state\b/m;

/** A server the process keeps for the next page test, with the baseline it is held against. */
class KeptServer {
	readonly key: string;
	readonly #server: TestServer;
	readonly #baseline: Baseline;
	/** Why it can't serve another case: what the case did, or how it ended. */
	#spent: string | undefined;
	/** The last case's. */
	#lease: ServerLease | undefined;
	/** What the last case left being taken back, answering its browser context's next page. */
	#next: Promise<Browser | undefined> = Promise.resolve(undefined);

	private constructor(key: string, server: TestServer, baseline: Baseline) {
		this.key = key;
		this.#server = server;
		this.#baseline = baseline;
		kept.add(this);
	}

	/** The new server `server`, its baseline taken. */
	static async of(key: string, server: TestServer, context: Context): Promise<KeptServer> {
		return new KeptServer(key, server, await Baseline.of(server, context));
	}

	/** Its server for one case (`ServerLease`), and for the case after that once `clean` says so. */
	lease(page: Browser | undefined): LeasedServer {
		const base = this.#server;
		const lease = new ServerLease(base, caseName());
		this.#lease = lease;
		return {
			server: lease.server,
			page,
			release: async (used, context) => {
				try {
					await lease.closeClients(context);
				} catch (error) {
					await this.close(used, context);
					throw error;
				}
				if (used === undefined || this.#why() !== undefined) return this.close(used, context);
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
			// The case's own hooks may read the server until here (its errors); the next case has it from here on.
			this.#lease?.end();
			const left = await this.#baseline.left();
			if (left.length > 0) this.#spent ??= `it still has ${left.join(", ")}`;
		} catch (error) {
			this.#spent ??= `taking back what the case left failed: ${String(error)}`;
		}
		if (this.#why() !== undefined) {
			await this.close(undefined, BACKGROUND_CONTEXT);
			return undefined;
		}
		// The case's from here on: its release takes it back.
		this.#next = Promise.resolve(undefined);
		return this.lease(page);
	}

	#why(): string | undefined {
		return this.#spent ?? this.#lease?.spent;
	}

	/** Lets it serve no other case. */
	spend(why: string): void {
		this.#spent ??= why;
	}

	/** Closes `page` (the case's) and the page made for the next case, if one was, then the server. */
	async close(page: Browser | undefined, context: Context): Promise<void> {
		const why = this.#why();
		if (why !== undefined) note(`a server is not kept: ${why}`);
		kept.delete(this);
		const at = idle.indexOf(this);
		if (at !== -1) idle.splice(at, 1);
		try {
			await page?.close();
			await (await this.#next.catch(() => undefined))?.close();
		} finally {
			// The baseline reads the server's databases: it lets go of them before the close removes them.
			await this.#baseline.close().finally(() => this.#server.close(context));
		}
	}

	/** Takes back what the case left; answers `page`, the next case's (closed when it fails). */
	async #takenBack(page: Browser | undefined, context: Context): Promise<Browser | undefined> {
		try {
			await this.#baseline.takeBack(context);
			return page;
		} catch (error) {
			await page?.close();
			throw error;
		}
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

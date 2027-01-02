// A service worker's scope for unit cases of Pi Roam's worker (`src/web/public/sw.js`, `test/service-worker.test.ts`): the
// real script run in a `vm` context of its own, with an in-memory Cache API (open, match, put, keys, delete, and a
// match over every cache in creation order, as CacheStorage keeps them), a network the test answers path by path
// (`answer`, `fail`, `hold`: a pending answer released later) and counts, and a clock the test moves (`fire` runs the
// timers set so far). Requests are plain objects (Node's `Request` refuses a `navigate` mode). The browser test
// (`test/installable-page.test.ts`) runs the same script in Chromium; here the network's timing and failures are the
// test's.

import { readFile } from "node:fs/promises";
import vm from "node:vm";

/** The origin the worker serves in these cases. */
export const ORIGIN = "https://pi.test";

/** A request as the worker sees it: its URL, method, mode and destination. */
export type WorkerRequest = {
	readonly url: string;
	readonly method: string;
	readonly mode: string;
	readonly destination: string;
};

/** A request's or a path's key: its absolute URL. */
const keyOf = (request: string | WorkerRequest): string =>
	new URL(typeof request === "string" ? request : request.url, ORIGIN).href;

/** One cache: responses by URL; a match answers a copy, as the Cache API does. */
class MemoryCache {
	readonly entries = new Map<string, Response>();

	async match(
		request: string | WorkerRequest,
		options?: { readonly ignoreSearch?: boolean },
	): Promise<Response | undefined> {
		const [key] = await this.keys(request, options);
		return key === undefined ? undefined : this.entries.get(key.url)?.clone();
	}

	/** The requests kept that `request` names (`ignoreSearch`: whatever follows their `?`). */
	async keys(
		request: string | WorkerRequest,
		options?: { readonly ignoreSearch?: boolean },
	): Promise<readonly { readonly url: string }[]> {
		const named = (url: string) => (options?.ignoreSearch === true ? url.replace(/\?.*$/, "") : url);
		const wanted = named(keyOf(request));
		return [...this.entries.keys()].filter((url) => named(url) === wanted).map((url) => ({ url }));
	}

	async delete(request: string | { readonly url: string }): Promise<boolean> {
		return this.entries.delete(typeof request === "string" ? keyOf(request) : request.url);
	}

	async put(request: string | WorkerRequest, response: Response): Promise<void> {
		// The Cache API refuses a response whose body was read: the worker must keep a copy it didn't read.
		if (response.bodyUsed) throw new TypeError("put: the response's body was used");
		this.entries.set(keyOf(request), response);
	}
}

/** The caches by name, in creation order. */
class MemoryCaches {
	readonly named = new Map<string, MemoryCache>();

	async open(name: string): Promise<MemoryCache> {
		let cache = this.named.get(name);
		if (cache === undefined) {
			cache = new MemoryCache();
			this.named.set(name, cache);
		}
		return cache;
	}

	async keys(): Promise<string[]> {
		return [...this.named.keys()];
	}

	async has(name: string): Promise<boolean> {
		return this.named.has(name);
	}

	async delete(name: string): Promise<boolean> {
		return this.named.delete(name);
	}

	async match(request: string | WorkerRequest): Promise<Response | undefined> {
		for (const cache of this.named.values()) {
			const hit = await cache.match(request);
			if (hit !== undefined) return hit;
		}
		return undefined;
	}
}

/** How the network answers a path: a response made per request, a failure, or one held until released. */
type Answer =
	| { readonly kind: "answer"; readonly make: () => Response }
	| { readonly kind: "fail" }
	| { readonly kind: "hold"; readonly waiting: PromiseWithResolvers<Response> };

/** The worker in its scope, the caches it kept, the network it fetched from and its clock. */
export type WorkerScope = {
	/** The worker's caches (`keptIn` lists one's paths). */
	readonly caches: MemoryCaches;
	/** The paths the worker fetched, in order. */
	readonly fetched: string[];
	/** The pending timers' delays. */
	readonly timers: readonly number[];
	/** The network answers `path` with `make()` from now on. */
	answer(path: string, make: () => Response): void;
	/** The network fails `path` from now on. */
	fail(path: string): void;
	/** The network holds `path`'s next answers until `release`. */
	hold(path: string): { release(response: Response): void };
	/** Runs the timers set so far (the worker's wait for the network has passed). */
	fire(): void;
	/** Dispatches `install` and waits for its work. */
	install(): Promise<void>;
	/** Dispatches `activate` and waits for its work; whether it claimed the pages. */
	activate(): Promise<boolean>;
	/** Whether the worker asked to take over at once (`skipWaiting`). */
	skippedWaiting(): boolean;
	/**
	 * Dispatches a fetch of `request`, made by the page at `from`, a path or another site's URL (none: no page's, a link
	 * in another app or an address typed): the answer promise (none if the worker left it alone) and its work's end.
	 */
	fetch(
		request: WorkerRequest,
		from?: string,
	): { readonly answer: Promise<Response> | undefined; readonly done: Promise<void> };
	/** The kept page's text, if one is kept. */
	shell(): Promise<string | undefined>;
};

/** A navigation of the page to `path`. */
export const navigation = (path: string): WorkerRequest => ({
	url: `${ORIGIN}${path}`,
	method: "GET",
	mode: "navigate",
	destination: "document",
});

/** A subresource GET of `path` (a script, a stylesheet, a font). */
export const subresource = (path: string, destination = "script"): WorkerRequest => ({
	url: `${ORIGIN}${path}`,
	method: "GET",
	mode: "no-cors",
	destination,
});

/** An HTML page of Pi Roam at base version `version`, naming `names` besides its base script (`/_chord/web/base.<v>.js`). */
export function appPage(version: string, names: readonly string[] = []): () => Response {
	const html = [
		"<!doctype html>",
		'<link rel="stylesheet" href="/tokens.css">',
		...names.map((name) => `<link rel="stylesheet" href="${name}">`),
		`<script defer src="/_chord/web/plugins.p${version}.js"></script>`,
		`<script type="module" src="/_chord/web/base.${version}.js"></script>`,
		'<div id="root"></div>',
	].join("\n");
	return () => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/** A text file's answer. */
export const file =
	(text: string, type = "text/javascript"): (() => Response) =>
	() =>
		new Response(text, { headers: { "Content-Type": type } });

/**
 * `response` as a browser answers a fetch of its own origin (`type: "basic"`; Node's are "default"), unless the test
 * gave it a type of its own (`typed`).
 */
function basic(response: Response): Response {
	if (!Object.hasOwn(response, "type")) Object.defineProperty(response, "type", { value: "basic" });
	return response;
}

/** `response` with the type a browser would give it (`"cors"`, `"opaque"`, …). */
export function typed(response: Response, type: ResponseType): Response {
	Object.defineProperty(response, "type", { value: type });
	return response;
}

/** The worker's source. */
const SOURCE = await readFile(new URL("../src/web/public/sw.js", import.meta.url), "utf8");

/** Chrome's on Android, where the installed app lives under a prefix. */
export const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36";

/** Starts the worker in a scope of its own, in the browser `userAgent` names (none: on no Android). */
export function workerScope(userAgent = ""): WorkerScope {
	const caches = new MemoryCaches();
	const answers = new Map<string, Answer>();
	const fetched: string[] = [];
	const timers: { readonly delay: number; readonly run: () => void }[] = [];
	const listeners = new Map<string, (event: unknown) => void>();
	const network = async (input: string | WorkerRequest): Promise<Response> => {
		const path = new URL(keyOf(input)).pathname;
		fetched.push(path);
		const answer = answers.get(path);
		if (answer === undefined) return new Response("Not found", { status: 404 });
		if (answer.kind === "fail") throw new TypeError("Failed to fetch");
		if (answer.kind === "hold") return basic(await answer.waiting.promise);
		return basic(answer.make());
	};
	let claimed = false;
	let skipped = false;
	const scope: Record<string, unknown> = {
		addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
		skipWaiting: async () => {
			skipped = true;
		},
		clients: {
			claim: async () => {
				claimed = true;
			},
			// A page's client id here is where it is; the worker finds only pages of its own origin.
			get: async (id: string) => (id.startsWith("/") ? { url: `${ORIGIN}${id}` } : undefined),
		},
		location: new URL(`${ORIGIN}/sw.js`),
		navigator: { userAgent },
		caches,
		fetch: network,
		setTimeout: (run: (...args: unknown[]) => void, delay: number, ...args: unknown[]) => {
			timers.push({ delay, run: () => run(...args) });
			return timers.length;
		},
		Response,
		URL,
	};
	scope.self = scope;
	vm.runInNewContext(SOURCE, scope, { filename: "sw.js" });
	/** Dispatches `type` with `fields`; its answer and every promise it asked to wait for, until none is added. */
	const dispatch = (type: string, fields: object) => {
		const waits: Promise<unknown>[] = [];
		let answer: Promise<Response> | undefined;
		listeners.get(type)!({
			...fields,
			respondWith: (response: Promise<Response>) => {
				answer = response;
			},
			waitUntil: (work: Promise<unknown>) => void waits.push(work),
		});
		const done = (async () => {
			await answer?.catch(() => {});
			for (let settled = 0; settled < waits.length; settled = waits.length) await Promise.all(waits);
		})();
		return { answer, done };
	};
	return {
		caches,
		fetched,
		get timers() {
			return timers.map((timer) => timer.delay);
		},
		answer: (path, make) => void answers.set(path, { kind: "answer", make }),
		fail: (path) => void answers.set(path, { kind: "fail" }),
		hold: (path) => {
			const waiting = Promise.withResolvers<Response>();
			answers.set(path, { kind: "hold", waiting });
			return { release: (response) => waiting.resolve(response) };
		},
		fire: () => {
			for (const timer of timers.splice(0)) timer.run();
		},
		install: () => dispatch("install", {}).done,
		skippedWaiting: () => skipped,
		activate: async () => {
			await dispatch("activate", {}).done;
			return claimed;
		},
		fetch: (request, from = "") => dispatch("fetch", { request, clientId: from }),
		shell: async () => (await caches.named.get("pi-roam-app-shell")?.match("/"))?.text(),
	};
}

/** The paths `scope` keeps in the cache `name` (none: no such cache). */
export function keptIn(scope: WorkerScope, name: string): readonly string[] | undefined {
	const cache = scope.caches.named.get(name);
	return cache === undefined ? undefined : [...cache.entries.keys()].map((url) => new URL(url).pathname).sort();
}

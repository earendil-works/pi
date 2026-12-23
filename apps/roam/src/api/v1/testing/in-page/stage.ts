// What a process's component tests run on: one server, one page in it with the test files' bundle, and the page's calls
// answered (`Stage`). It serves case after case while each leaves the server as it was (`baseline.ts`) and answers; one
// that hangs or leaves something is the stage's last: it closes with the page's code and its calls under way, and the
// next case gets a new one.

import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Baseline } from "../baseline.ts";
import { Browser, DESKTOP, type PageSession, pageSession, type Viewport } from "../browser.ts";
import { owner } from "../identities.ts";
import { BY } from "../kind-server.ts";
import { Place } from "../places/contract.ts";
import { TEST_PLACES } from "../test-places.ts";
import { type TestServer, testServer } from "../test-server.ts";
import { type TestThings, thingsStore } from "../things-store.ts";
import { bundled } from "./bundle.ts";
import { type CaseScope, inCase } from "./case-server.ts";
import { input } from "./input.ts";
import type { CaseFailure, ListedTest, RunReport } from "./page-tests.ts";

/** Where the page and its files are, on the test server's origin. */
export const PREFIX = "/_pi-roam/testing/";

const MIME: Readonly<Record<string, string>> = {
	".js": "text/javascript",
	".css": "text/css",
	".map": "application/json",
	".woff2": "font/woff2",
	".wasm": "application/wasm",
	".svg": "image/svg+xml",
	".png": "image/png",
};

/** The test files' bundle: its folder, each file's module by its address, the page that loads it. */
export type Bundle = { readonly folder: string; readonly urls: ReadonlyMap<string, string>; readonly html: string };

/** Bundles `files` and the plugins `own` they test into a folder of its own (`rm` it at the end). */
export async function bundleOf(files: readonly string[], own: readonly string[]): Promise<Bundle> {
	const folder = await mkdtemp(join(tmpdir(), "pi-roam-in-page-"));
	const modules = await bundled(files, own, folder);
	const urls = new Map([...modules].map(([file, name]) => [file, PREFIX + name]));
	// A chunk's stylesheet is not loaded with it: the page links every one, beside the server's own.
	const styles = (await readdir(folder)).filter((name) => name.endsWith(".css")).sort();
	const links = ["/tokens.css", ...styles.map((name) => `${PREFIX}${name}`)].map(
		(href) => `<link rel="stylesheet" href="${href}">`,
	);
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Component tests</title>${links.join("")}</head><body><script type="module" src="${PREFIX}start.js"></script></body></html>`;
	return { folder, urls, html };
}

/** How long a page's suites may take to end as another page takes its place. */
const ENDS_MS = 5_000;

/** One server and one page for case after case (see the file's head). */
export class Stage {
	readonly #server: TestServer;
	readonly #baseline: Baseline;
	readonly #browser: Browser;
	readonly #calls: PageSession;
	readonly #things: TestThings;
	/** Each file's tests as the page has them, once loaded. */
	readonly #loaded = new Map<string, Promise<ListedTest>>();
	readonly #bundle: Bundle;
	#viewport: Viewport = DESKTOP;
	#scheme: "light" | "dark" = "light";
	/** The case running now, or the last one. */
	#case: CaseScope | undefined;
	/** Why it serves no other case. */
	spent: string | undefined;

	private constructor(
		server: TestServer,
		baseline: Baseline,
		browser: Browser,
		calls: PageSession,
		things: TestThings,
		bundle: Bundle,
	) {
		this.#server = server;
		this.#baseline = baseline;
		this.#browser = browser;
		this.#calls = calls;
		this.#things = things;
		this.#bundle = bundle;
	}

	/** A new server with the test plugins `plugins`, and the bundle's page on it. */
	static async open(bundle: Bundle, plugins: readonly string[]): Promise<Stage> {
		const closers: (() => unknown)[] = [];
		try {
			const server = await testServer(
				{ plugins: [TEST_PLACES, ...plugins], facets: [{ name: "pi.test-in-page", facet: filesOf(bundle) }] },
				context,
			);
			closers.push(() => server.close(context));
			const things = await thingsStore(server.host, context);
			const baseline = await Baseline.of(server, context);
			closers.push(() => baseline.close());
			const browser = await Browser.start();
			closers.push(() => browser.close());
			await browser.size(DESKTOP);
			const calls = await pageSession(browser);
			closers.push(() => calls.close());
			const stage = new Stage(server, baseline, browser, calls, things, bundle);
			await stage.#start();
			return stage;
		} catch (error) {
			for (const close of closers.reverse()) await Promise.resolve(close()).catch(() => {});
			throw error;
		}
	}

	async #start(): Promise<void> {
		this.#calls.onEvent((message) => {
			if (message.method === "Runtime.bindingCalled")
				void this.#answer((message.params as unknown as { readonly payload: string }).payload);
		});
		await this.#calls.call("Runtime.enable", {});
		await this.#calls.call("Runtime.addBinding", { name: "__piCall" });
		// A file a server shows inline carries a policy no script runs under.
		await this.#browser.call("Page.setBypassCSP", { enabled: true });
		await this.#browser.open(`http://127.0.0.1:${this.#server.port}${PREFIX}`);
		await this.#browser.wait("(globalThis.__piTests ?? globalThis.__piStartFailed) !== undefined");
		const failed = await this.#browser.evaluate<string | null>("globalThis.__piStartFailed ?? null");
		if (failed !== null) throw new Error(`the component tests' page didn't start:\n${failed}`);
	}

	/** File `file`'s tests, loaded in the page once. */
	load(file: string): Promise<ListedTest> {
		let loading = this.#loaded.get(file);
		if (loading === undefined) {
			loading = this.#browser.evaluate<ListedTest>(
				`__piTests.loadFile(${JSON.stringify(this.#bundle.urls.get(file))})`,
			);
			this.#loaded.set(file, loading);
		}
		return loading;
	}

	/** Runs `expression` (a case, a suite's hooks), named `name`, in the page. */
	async run<T = RunReport>(name: string, expression: string): Promise<T> {
		const scope: CaseScope = { name, server: this.#server, ended: false };
		this.#case = scope;
		try {
			return await this.#browser.evaluate<T>(expression);
		} finally {
			scope.ended = true;
		}
	}

	/** Ends the suites under way in this page, before another takes its place; what failed. */
	async endSuites(): Promise<CaseFailure | null> {
		const late = Promise.withResolvers<CaseFailure>();
		const message = `the after() hooks of the page's suites took over ${ENDS_MS} ms`;
		const timer = setTimeout(() => late.resolve({ name: "Error", message, stack: "" }), ENDS_MS);
		try {
			return await Promise.race([
				this.run<CaseFailure | null>("the suites' end", "__piTests.endSuites()"),
				late.promise,
			]);
		} finally {
			clearTimeout(timer);
		}
	}

	/** What the running case waits for, what its page reported and shows. */
	stuck(): Promise<{ readonly waits: readonly string[]; readonly errors: readonly string[]; readonly text: string }> {
		return this.#browser.evaluate("__piTests.stuck()");
	}

	/**
	 * Takes back what the case left on the server and what its page's origin stores; one that leaves something is the
	 * stage's last. Rejects with what the server reported while the case ran: the case's failure.
	 */
	async clean(): Promise<void> {
		const { errors, pageErrors } = this.#server;
		if (errors.length + pageErrors.length > 0)
			throw new Error(
				`the server reported while the case ran:\n${[...errors.map((error) => inspect(error)), ...pageErrors].join("\n")}`,
			);
		try {
			const origin = `http://127.0.0.1:${this.#server.port}`;
			await this.#browser.call("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
			await this.#baseline.takeBack(context);
			const left = await this.#baseline.left();
			if (left.length > 0) this.spent ??= `it still has ${left.join(", ")}`;
		} catch (error) {
			this.spent ??= `taking back what the case left failed: ${String(error)}`;
		}
	}

	async close(): Promise<void> {
		this.#calls.close();
		await this.#browser.close();
		await this.#baseline.close().finally(() => this.#server.close(context));
	}

	/** Answers the page's call `payload` (`node-bridge.ts`). */
	async #answer(payload: string): Promise<void> {
		const { id, kind, args } = JSON.parse(payload) as {
			readonly id: number;
			readonly kind: string;
			readonly args: never[];
		};
		let answer: readonly [ok: boolean, value: unknown];
		try {
			// As the case's whose page asks: whatever the call goes on to do is that case's.
			answer = [true, await inCase(this.#case!, () => this.#answers[kind]!(...args))];
		} catch (error) {
			answer = [false, { ...(error as object), message: (error as Error).message }];
		}
		const value = JSON.stringify(answer[1]) ?? "undefined";
		// A page gone meanwhile (its case hung) has nobody waiting for it.
		await this.#calls
			.call("Runtime.evaluate", { expression: `__piAnswer(${id}, ${answer[0]}, ${value})` })
			.catch(() => {});
	}

	readonly #answers: Readonly<Record<string, (...args: never[]) => Promise<unknown>>> = {
		open: async ({
			as,
			viewport,
			colorScheme,
		}: {
			readonly as: string;
			readonly viewport: Viewport | null;
			readonly colorScheme: "light" | "dark";
		}) => {
			await this.#show(viewport ?? DESKTOP);
			if (colorScheme !== this.#scheme) await this.#browser.colorScheme(colorScheme);
			this.#scheme = colorScheme;
			// The case starts at the tab's one entry: the cases before it left theirs, and Chromium keeps 50 at most.
			await this.#browser.call("Page.resetNavigationHistory");
			return this.#server.host.root((ctx) => this.#world(as, ctx), context);
		},
		things: (method: keyof TestThings, ...args: unknown[]) =>
			(this.#things[method] as unknown as (...args: unknown[]) => Promise<unknown>)(...args, context),
		module: async (file: string, name: string, ...args: unknown[]) => {
			const functions = (await import(pathToFileURL(file).href)) as Readonly<
				Record<string, (...args: unknown[]) => Promise<unknown>>
			>;
			return functions[name]!(...args);
		},
		viewport: (viewport: Viewport) => this.#show(viewport),
		mouse: (action: "click" | "move", at: { readonly x: number; readonly y: number }) =>
			input(this.#browser).mouse(action, at),
		keys: (keys: string) => input(this.#browser).keys(keys),
		text: (text: string) => input(this.#browser).text(text),
	};

	async #show(viewport: Viewport): Promise<void> {
		const now = this.#viewport;
		if (viewport.width === now.width && viewport.height === now.height && viewport.phone === now.phone) return;
		await this.#browser.size(viewport);
		this.#viewport = viewport;
	}

	/** The case's own: Team below Pi, its person with role `as` there, and a sign-in of theirs. */
	async #world(as: string, ctx: Parameters<Parameters<TestServer["host"]["root"]>[0]>[0]) {
		const things = this.#things;
		const { pi } = things;
		const team = await things.makeWorkspace(
			{ kind: Place.name, workspace: pi, name: "Team", input: {}, by: BY },
			ctx,
		);
		const { person, name } =
			as === "owner"
				? await owner(this.#server, ctx)
				: { person: await things.createPerson({ name: "Anna", madeBy: BY }, ctx), name: "Anna" };
		if (as !== "owner" && as !== "outsider")
			await things.setRole(
				{ workspace: team, party: { kind: "person", person }, role: as as "editor", source: BY, by: BY },
				ctx,
			);
		const signIns = await ctx.get(SignIns, {});
		const { token } = await signIns.issue(
			{ person, name, provider: "test", subject: person, label: "component test", kind: "browser" },
			ctx,
		);
		return { pi, team, person, name, token };
	}
}

/** Serves the page and the bundle's files. */
function filesOf({ folder, html }: Bundle) {
	const handler = async (request: { readonly path: string }) => {
		const name = request.path.slice(PREFIX.length);
		const page = name === "";
		const bytes = page ? new TextEncoder().encode(html) : new Uint8Array(await readFile(join(folder, name)));
		return {
			kind: "bytes" as const,
			mime: page ? "text/html" : (MIME[extname(name)] ?? "application/octet-stream"),
			size: bytes.length,
			...(page ? { inline: true as const } : {}),
			read: async (offset: number, length: number) => bytes.subarray(offset, offset + length),
			headers: { "Cache-Control": "no-cache" },
		};
	};
	return defineFacet((host) =>
		contribute(host, "pi.test-in-page", (self) =>
			self.contribute(Http, { routes: { [`GET ${PREFIX}*`]: { public: true, handler } } }),
		),
	);
}

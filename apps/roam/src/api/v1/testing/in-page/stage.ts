// What a process's component tests run on: one server, one browser page, and the page's calls answered (`Stage`). Each case
// gets a new document of the bundle there (`openCase`), so nothing of another case's code is left in it; the browser
// keeps the bundle's files and their compiled code (`bundle.ts`), also for the next server where its page still answers
// (`replaced`). The server serves case after case while each leaves it as it was
// (`baseline.ts`), as `openPage`'s kept servers do (`kept-servers.ts`): one that leaves something, fails or hangs is its
// last, and the next gets a new stage.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Baseline } from "../baseline.ts";
import { Browser, DESKTOP, type PageSession, pageSession, type Viewport } from "../browser.ts";
import { owner } from "../identities.ts";
import { fresh, keepsState, SERVERS_ALONE } from "../kept-servers.ts";
import { BY } from "../kind-server.ts";
import { Place } from "../places/contract.ts";
import { ServerLease } from "../server-lease.ts";
import { TEST_PLACES } from "../test-places.ts";
import type { TestServer } from "../test-server.ts";
import { type TestThings, thingsStore } from "../things-store.ts";
import { type BundledFile, NO_ICON } from "./bundle.ts";
import { inCase } from "./case-server.ts";
import { input, type MouseButton, type MouseEventType, type Point } from "./input.ts";
import type { CaseFailure, CasePlace, ListedTest, RunReport, stuck } from "./page-tests.ts";
import { type Setup, setupOf } from "./server-setup.ts";

/** Where the page's document is, on the test server's origin. */
const PREFIX = "/_pi-roam/testing/";

/** A document of the test server's origin with nothing in it, for between two cases. */
const BLANK = `${PREFIX}blank`;

/** A browser page with nothing of a case in it, and the session its calls into this process come over. */
export type StagePage = { readonly browser: Browser; readonly calls: PageSession };

/** What a file's cases ask of their server: its test plugins, and why each has one for itself, if so. */
export type StageServer = {
	readonly plugins: readonly string[];
	readonly ownServer: string | undefined;
	/** The module that says what else it starts with (`server-setup.ts`). */
	readonly setup: string | undefined;
};

/** What a page answers of a case that hangs. */
export type Stuck = Awaited<ReturnType<typeof stuck>>;

/** How long a page may take to say where its case hangs. */
const SAYS_MS = 5_000;

let stages = 0;

/** One server and one browser page for case after case (see the file's head). */
export class Stage {
	readonly #server: TestServer;
	readonly #baseline: Baseline;
	readonly #page: StagePage;
	readonly #browser: Browser;
	readonly #calls: PageSession;
	readonly #input: ReturnType<typeof input>;
	readonly #things: TestThings;
	/** The document its server serves: the running case's file's. */
	readonly #document: { html: string };
	#viewport: Viewport = DESKTOP;
	#scheme: "light" | "dark" = "light";
	/**
	 * The case running now, or the last one: whether it runs, how many calls of its page this process still answers, and
	 * its lease of the server; `over` once it passed and nothing of it is left at work.
	 */
	#case: { running: boolean; answering: number; over: boolean; readonly lease: ServerLease } | undefined;
	#cases = 0;
	/** Which stage of the process it is: a case's own modules are loaded for it alone. */
	readonly #id = ++stages;
	/** The folder the server reads a device policy from: its set-up's, if any, until a case writes one. */
	readonly #admin: string;
	/** What it started with beside its plugins. */
	readonly #setup: Setup;
	/** Why it serves one case only, whatever that does. */
	readonly #alone: string | undefined;
	/** Why it serves no other case. */
	spent: string | undefined;

	private constructor(
		server: TestServer,
		baseline: Baseline,
		page: StagePage,
		things: TestThings,
		document: { html: string },
		admin: string,
		setup: Setup,
		alone: string | undefined,
	) {
		this.#server = server;
		this.#baseline = baseline;
		this.#page = page;
		this.#browser = page.browser;
		this.#calls = page.calls;
		this.#input = input(page.browser);
		this.#things = things;
		this.#document = document;
		this.#admin = admin;
		this.#setup = setup;
		this.#alone = alone;
	}

	/**
	 * A new server as `StageServer` says that serves the files' documents, on the browser page `page` of a stage before it
	 * or on a new one.
	 */
	static async open({ plugins, ownServer, setup: named }: StageServer, page?: StagePage): Promise<Stage> {
		const document = { html: "" };
		const closers: (() => unknown)[] = page === undefined ? [] : [() => closed(page)];
		try {
			const admin = await mkdtemp(join(tmpdir(), "pi-roam-policy-"));
			closers.push(() => rm(admin, { recursive: true, force: true }));
			const setup = await setupOf(named);
			closers.push(() => setup.close());
			const policy = Object.entries(setup.policy ?? {});
			if (policy.length > 0 && process.platform === "win32")
				throw new Error(`${named} gives a device policy, and Windows has no folder of the kind`);
			for (const [file, content] of policy)
				await writeFile(join(admin, file), JSON.stringify(content), { mode: 0o600 });
			const server = await fresh(
				{
					...setup.options,
					plugins: [TEST_PLACES, ...plugins, ...(setup.options?.plugins ?? [])],
					facets: [{ name: "pi.test-in-page", facet: documentOf(document) }],
					// Windows has no folder of the kind.
					...(process.platform === "win32" ? {} : { admin: { folder: admin } }),
				},
				context,
			);
			closers.push(() => server.close(context));
			const things = await thingsStore(server.host, context);
			const baseline = await Baseline.of(server, context);
			closers.push(() => baseline.close());
			let on = page;
			if (on === undefined) {
				const browser = await Browser.start();
				closers.push(() => browser.close());
				await browser.size(DESKTOP);
				on = { browser, calls: await pageSession(browser) };
				closers.push(() => on?.calls.close());
			}
			const stage = new Stage(
				server,
				baseline,
				on,
				things,
				document,
				admin,
				setup,
				ownServer ??
					(SERVERS_ALONE
						? "none is kept"
						: setup.reset === undefined
							? `${named} resets nothing`
							: keepsState(plugins)),
			);
			await stage.#start();
			return stage;
		} catch (error) {
			for (const close of closers.reverse()) await Promise.resolve(close()).catch(() => {});
			throw error;
		}
	}

	async #start(): Promise<void> {
		this.#calls.onEvent(({ method, params }) => {
			if (method === "Runtime.bindingCalled")
				void this.#answer((params as unknown as { readonly payload: string }).payload);
			if (method === "Runtime.consoleAPICalled") printed(params as unknown as ConsoleCall);
		});
		await this.#calls.call("Runtime.enable", {});
		await this.#calls.call("Runtime.addBinding", { name: "__piCall" });
		// The page may read the clipboard, as a person's paste may: a test looks at what a Copy put there.
		await this.#browser.call("Browser.grantPermissions", {
			origin: `http://127.0.0.1:${this.#server.port}`,
			permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
			browserContextId: this.#browser.context,
		});
		// A file a server shows inline carries a policy no script runs under.
		await this.#browser.call("Page.setBypassCSP", { enabled: true });
	}

	/** Opens a new document with the file loaded, for one case; the file's tests. */
	async openCase({ url, own, html }: BundledFile): Promise<ListedTest> {
		this.#document.html = html;
		await this.#open();
		return this.#browser.evaluate<ListedTest>(`__piTests.loadFile(${JSON.stringify(url)}, ${JSON.stringify(own)})`);
	}

	async #open(): Promise<void> {
		await this.#browser.open(`http://127.0.0.1:${this.#server.port}${PREFIX}`);
		await this.#browser.wait("(globalThis.__piTests ?? globalThis.__piStartFailed) !== undefined");
		const failed = await this.#browser.evaluate<string | null>("globalThis.__piStartFailed ?? null");
		if (failed !== null) throw new Error(`the component tests' page didn't start:\n${failed}`);
		// The document is the tab's one entry: those before it left theirs, and Chromium keeps 50 at most.
		await this.#browser.call("Page.resetNavigationHistory");
	}

	/** Runs the case at `place` in its document (`openCase`). */
	async run(place: CasePlace): Promise<RunReport> {
		this.#cases += 1;
		const running = {
			running: true,
			answering: 0,
			over: false,
			lease: new ServerLease(this.#server, place.titles.at(-1)!),
		};
		this.#case = running;
		try {
			return await this.#browser.evaluate<RunReport>(`__piTests.runCase(${JSON.stringify(place)})`);
		} finally {
			running.running = false;
			running.lease.end();
		}
	}

	/** The failure of a case that passed so far, for what its code began since its report; the page sent none of it. */
	leftBehind(): Promise<CaseFailure | null> {
		return this.#browser.evaluate<CaseFailure | null>("__piTests.leftBehind()");
	}

	/** What the running case waits for, what its page reported and shows; `undefined` where the page doesn't answer. */
	async stuck(): Promise<Stuck | undefined> {
		let timer: NodeJS.Timeout | undefined;
		const late = new Promise<undefined>((resolve) => {
			timer = setTimeout(() => resolve(undefined), SAYS_MS);
		});
		try {
			return await Promise.race([this.#browser.evaluate<Stuck>("__piTests.stuck()"), late]);
		} finally {
			clearTimeout(timer);
		}
	}

	/**
	 * Ends a case that ran to its end and passed so far: its document goes, then what it left on the server and what its
	 * page's origin stores; where something stays, the stage is spent. Rejects, the case's failure, where one of its calls
	 * still goes on, or with what the server reported meanwhile.
	 */
	async endCase(): Promise<void> {
		// Keys and presses still going out would reach the next document of the tab.
		if ((this.#case?.answering ?? 0) > 0)
			throw new Error("the case ended with a call to its page or to the test process still going on: await it");
		const [held] = this.#input.held();
		if (held !== undefined) throw new Error(`the case ended with the ${held} key held: let it go ("{/${held}}")`);
		await this.empty();
		const others = await this.#browser.others();
		if (others.length > 0) this.spent ??= `its browser still has ${others.join(", ")}`;
		await this.#case?.lease.closeClients(context);
		this.spent ??= this.#alone ?? this.#case?.lease.spent;
		if (this.spent === undefined)
			try {
				await this.#baseline.takeBack(context);
				const left = await this.#baseline.left();
				if (left.length > 0) this.spent ??= `it still has ${left.join(", ")}`;
				await this.#setup.reset?.();
			} catch (error) {
				this.spent ??= `taking back what the case left failed: ${String(error)}`;
			}
		const { errors, pageErrors } = this.#server;
		if (errors.length + pageErrors.length > 0)
			throw new Error(
				`the server reported while the case ran:\n${[...errors.map((error) => inspect(error)), ...pageErrors].join("\n")}`,
			);
		// A tab it left could still write to the origin's storage: the whole browser context goes with it.
		if (this.#case !== undefined) this.#case.over = others.length === 0;
	}

	/** Closes the server and its browser page. */
	async close(): Promise<void> {
		await closed(this.#page).finally(() => this.#closeServer());
	}

	/**
	 * Closes the server for the next stage; its browser page, emptied, for that one, where the last case is over: any
	 * other may still send it keys and presses.
	 */
	async replaced(): Promise<StagePage | undefined> {
		if (this.#case?.over === false) {
			await this.close();
			return undefined;
		}
		try {
			await this.empty();
			return this.#page;
		} finally {
			await this.#closeServer();
		}
	}

	/**
	 * Leaves the document in the tab, and gives the tab back what it had before one: its size, its colours, no name, no key
	 * held, no mouse on it, an origin that stores nothing (a cookie is the host's, so of every test server).
	 */
	async empty(): Promise<void> {
		const origin = `http://127.0.0.1:${this.#server.port}`;
		await this.#input.letGo();
		await this.#browser.open(`${origin}${BLANK}`);
		await this.#browser.evaluate('window.name = ""');
		await this.#browser.call("Storage.clearDataForOrigin", { origin, storageTypes: STORED });
		await this.#show(DESKTOP);
		await this.#colorScheme("light");
		// Off the page: what the next one draws where a case left the mouse would be hovered.
		await this.#browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: -1, y: -1 });
	}

	async #closeServer(): Promise<void> {
		await this.#baseline
			.close()
			.finally(() => this.#server.close(context))
			.finally(() => this.#setup.close())
			.finally(() => rm(this.#admin, { recursive: true, force: true }));
	}

	/** Asked for, it is written: what the server took from it outlives the files. */
	#policyFolder(): string {
		this.spent ??= "its case has a device policy";
		return this.#admin;
	}

	async #colorScheme(scheme: "light" | "dark"): Promise<void> {
		if (scheme !== this.#scheme) await this.#browser.colorScheme(scheme);
		this.#scheme = scheme;
	}

	/** Answers the page's call `payload` (`node-bridge.ts`). */
	async #answer(payload: string): Promise<void> {
		const { id, kind, args } = JSON.parse(payload) as {
			readonly id: number;
			readonly kind: string;
			readonly args: never[];
		};
		const asking = this.#case;
		// Its case ended, and its document goes: nobody waits for an answer.
		if (asking?.running !== true) return;
		let answer: readonly [ok: boolean, value: unknown];
		asking.answering += 1;
		try {
			// As the case's: whatever the call goes on to do is that case's.
			answer = [
				true,
				await inCase({ lease: asking.lease, policyFolder: () => this.#policyFolder() }, () =>
					this.#answers[kind]!(...args),
				),
			];
		} catch (error) {
			answer = [false, { ...(error as object), message: (error as Error).message }];
		} finally {
			asking.answering -= 1;
		}
		// It ended meanwhile: the call that has this number now is another document's.
		if (!asking.running) return;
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
			await this.#colorScheme(colorScheme);
			return this.#server.host.root((ctx) => this.#world(as, ctx), context);
		},
		things: (method: keyof TestThings, ...args: unknown[]) =>
			(this.#things[method] as unknown as (...args: unknown[]) => Promise<unknown>)(...args, context),
		module: async (file: string, name: string, ...args: unknown[]) => {
			// Loaded anew for each case, as its page is: what it holds is that case's.
			const functions = (await import(`${pathToFileURL(file).href}?case=${this.#id}-${this.#cases}`)) as Readonly<
				Record<string, (...args: unknown[]) => Promise<unknown>>
			>;
			return functions[name]!(...args);
		},
		viewport: (viewport: Viewport) => this.#show(viewport),
		// Twice: what the first one's finalizers let go of too.
		garbage: async () => {
			for (let turn = 0; turn < 2; turn++) await this.#browser.call("HeapProfiler.collectGarbage");
		},
		mouse: (type: MouseEventType, at: Point, button: MouseButton | "none", count: number) =>
			this.#input.mouse(type, at, button, count),
		wheel: (at: Point, deltaX: number, deltaY: number) => this.#input.wheel(at, deltaX, deltaY),
		keys: (keys: string) => this.#input.keys(keys),
		text: (text: string) => this.#input.text(text),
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

/** What of an origin the browser stores for its pages: all but the files it loaded and their compiled code. */
const STORED = "cookies,file_systems,indexeddb,local_storage,websql,service_workers,cache_storage,shared_storage";

/** A console call as DevTools sends it. */
type ConsoleCall = {
	readonly type: string;
	readonly args: readonly { readonly value?: unknown; readonly description?: string; readonly type: string }[];
};

async function closed({ browser, calls }: StagePage): Promise<void> {
	calls.close();
	await browser.close();
}

/** Prints what a test wrote with `console.log` in the page; an error or a warning is the case's to report. */
function printed({ type, args }: ConsoleCall): void {
	if (type !== "log" && type !== "info" && type !== "debug") return;
	console.log(...args.map((arg) => ("value" in arg ? arg.value : (arg.description ?? arg.type))));
}

/** Serves `document` as it is at each request, and an empty one: opened anew, never brought back as it was left. */
function documentOf(document: { readonly html: string }) {
	const handler = async (request: { readonly path: string }) => {
		const bytes = new TextEncoder().encode(request.path === BLANK ? `<!doctype html>${NO_ICON}` : document.html);
		return {
			kind: "bytes" as const,
			mime: "text/html",
			size: bytes.length,
			inline: true as const,
			read: async (offset: number, length: number) => bytes.subarray(offset, offset + length),
			headers: { "Cache-Control": "no-store" },
		};
	};
	return defineFacet((host) =>
		contribute(host, "pi.test-in-page", (self) =>
			self.contribute(Http, { routes: { [`GET ${PREFIX}*`]: { public: true, handler } } }),
		),
	);
}

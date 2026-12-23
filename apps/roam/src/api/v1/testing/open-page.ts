// A page test's start (`/v1/testing`): a test server with the plugins under test and a browser signed in as one person.
// Each page test stands alone: its server holds only what it makes, its browser context stores nothing, however the test
// before ended (`kept-servers.ts`: a server of the same plugins serves the file's cases one after another). The page
// signs in as Pi Roam's page does, by a sign-in token in its `localStorage` (no cookie), so the token is a real sign-in
// of the sign-in plugin: the page's own check (`/_pi-roam/signed-in`) and its link accept it.

import { readFileSync } from "node:fs";
import type { Context } from "@earendil-works/chord/context";
import { type PiRoamPrincipal, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, type Viewport, withoutServiceWorker } from "./browser.ts";
import { isTestFile } from "./case-waits.ts";
import { leaseServer } from "./kept-servers.ts";
import type { TestServer } from "./test-server.ts";

/** A person a page is signed in as. */
export type PagePerson = Extract<PiRoamPrincipal, { readonly kind: "person" }>;

/** What a page test starts with. */
export type OpenPageOptions = {
	/** The plugins under test, as `testServer` takes them. */
	readonly plugins: readonly string[];
	/** Copies of built-in plugins loaded as Pi's own, as `testServer` takes them. */
	readonly shipped?: readonly string[];
	/** Built-in plugins left out, as `testServer` takes them: the chrome, for a test plugin with its own page root. */
	readonly leaveOut?: readonly string[];
	/**
	 * A copy of the built-in plugins to run on, as `testServer` takes it (a page plugin beside them); Pi Roam's own by
	 * default.
	 */
	readonly builtIn?: string;
	/**
	 * Whom the page is signed in as: a person, or what makes one on the started server before the page signs in
	 * (`owner`, or a function calling `person` to put them in where the test needs them).
	 */
	readonly as: PagePerson | ((server: TestServer, context: Context) => Promise<PagePerson>);
	readonly viewport: Viewport;
	/** The system's colour scheme the page sees; the browser's default (light) without it. */
	readonly colorScheme?: "light" | "dark";
	/** Why this test lets the page warn (`Browser.allowWarnings`): without it, each warning is one of its errors. */
	readonly allowWarnings?: string;
	/** Why the case needs the service worker. Without this or the file's `// roam-test: service worker (<why>)`, the page has none. */
	readonly serviceWorker?: string;
	/** How long a session's worker idles before it stops itself, as `testServer` takes it. */
	readonly idleMs?: number;
	/** Whether the server records its base files, as `testServer` takes it: a case about an edited one ("Restart needed"). */
	readonly bases?: "recorded" | "installed";
	/**
	 * Why the case has a server of its own, which no case used before or will use: it leaves state only the server's
	 * memory has, or it's about a server's start. Without it, its server and browser context may have served the case
	 * before it, proved clean (`kept-servers.ts`); one a case applies on, restarts or stops never serves another.
	 */
	readonly ownServer?: string;
};

/** A started page test: its server, its browser, a way to open one of the server's paths, and the close of both. */
export type OpenedPage = {
	readonly server: TestServer;
	readonly browser: Browser;
	/** Where the server serves the page: `http://127.0.0.1:<port>`. */
	readonly origin: string;
	/** Opens `path` (`/w/<pi>/<workspace>/settings`) of the server's page and waits for its document. */
	open(path: string): Promise<void>;
	/** Whom the page is signed in as. */
	readonly as: PagePerson;
	/** Closes the browser, then the server, also when the browser's close failed. */
	close(context: Context): Promise<void>;
};

/** One page test file per process, also when the mutation runner runs the file through node:test. */
let fileWorker: boolean | undefined;

/**
 * A test server with `plugins`, a browser signed in as `as`, one page at `viewport`. Its server and browser context may
 * have served a page test of this file before, everything that case made and changed gone (`kept-servers.ts`).
 */
export async function openPage(options: OpenPageOptions, context: Context): Promise<OpenedPage> {
	const entry = process.argv[1];
	fileWorker ??=
		isTestFile() &&
		entry !== undefined &&
		/^\/\/ roam-test: service worker \(.+\)$/m.test(readFileSync(entry, "utf8"));
	const serviceWorker = fileWorker || options.serviceWorker !== undefined;
	const lease = await leaseServer(
		{
			serviceWorker,
			plugins: options.plugins,
			shipped: options.shipped,
			leaveOut: options.leaveOut,
			builtIn: options.builtIn,
			...(options.bases === undefined ? {} : { bases: options.bases }),
			...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
			ownServer: options.ownServer,
		},
		context,
	);
	const { server } = lease;
	const origin = `http://127.0.0.1:${server.port}`;
	let browser = lease.page;
	try {
		const { person, name } = typeof options.as === "function" ? await options.as(server, context) : options.as;
		const issued = await server.host.root(
			async (ctx) =>
				(await ctx.get(SignIns, {})).issue(
					{
						person,
						name,
						provider: "test",
						subject: person,
						label: "browser test",
						kind: "browser",
					},
					ctx,
				),
			context,
		);
		// Storage is the origin's: one document of the origin keeps the token, then every page there signs in with it.
		const document = `${origin}/_pi-roam/signed-in`;
		await browser?.open(document);
		if (browser !== undefined && !(await browser.evaluate<boolean>(STORES_NOTHING))) {
			await browser.close();
			browser = undefined;
		}
		if (browser === undefined) {
			browser = await Browser.start();
			await browser.open(document);
		}
		if (!serviceWorker) await withoutServiceWorker(browser);
		await browser.size(options.viewport);
		if (options.colorScheme !== undefined) await browser.colorScheme(options.colorScheme);
		if (options.allowWarnings !== undefined) browser.allowWarnings(options.allowWarnings);
		await browser.evaluate(
			`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(issued.token)})`,
		);
		const opened = browser;
		let closing: Promise<void> | undefined;
		return {
			server,
			browser: opened,
			as: { kind: "person", person, name },
			origin,
			open: (path) => opened.open(`${origin}${path}`),
			close: (ctx) => {
				closing ??= lease.release(opened, ctx);
				return closing;
			},
		};
	} catch (error) {
		await lease.release(undefined, context).catch(() => {});
		await browser?.close().catch(() => {});
		throw error;
	}
}

/** Whether a kept browser context's origin stores nothing of the case before, as a new one's (`renewed` cleared it). */
const STORES_NOTHING = `(async () =>
	localStorage.length + sessionStorage.length === 0 &&
	document.cookie === "" &&
	(await indexedDB.databases()).length === 0 &&
	(await caches.keys()).length === 0 &&
	(await navigator.serviceWorker.getRegistrations()).length === 0
)()`;

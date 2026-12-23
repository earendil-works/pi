// A page test's start (`/v1/testing`): a test server with the plugins under test and a browser signed in as one person.
// Each page test stands alone: its own server and browser context, closed together however the test ends. The page
// signs in as Pi Roam's page does, by a sign-in token in its `localStorage` (no cookie), so the token is a real sign-in
// of the sign-in plugin: the page's own check (`/_pi-roam/signed-in`) and its link accept it.

import type { Context } from "@earendil-works/chord/context";
import { type PiRoamPrincipal, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, type Viewport } from "./browser.ts";
import { type TestServer, testServer } from "./test-server.ts";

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
	/** How long a session's worker idles before it stops itself, as `testServer` takes it. */
	readonly idleMs?: number;
	/**
	 * Whether the server records its base files, as `testServer` takes it: "installed" (not) by default here, since an
	 * owner's page has its server scan the server's and the worker's whole source graphs (about 10 CPU-seconds in the
	 * background of the case). "recorded" is for a case about an edited base file ("Restart needed").
	 */
	readonly bases?: "recorded" | "installed";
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

/** A test server with `plugins`, a browser signed in as `as`, one page at `viewport`. */
export async function openPage(options: OpenPageOptions, context: Context): Promise<OpenedPage> {
	const server = await testServer(
		{
			plugins: options.plugins,
			shipped: options.shipped,
			leaveOut: options.leaveOut,
			builtIn: options.builtIn,
			bases: options.bases ?? "installed",
			...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
		},
		context,
	);
	let browser: Browser | undefined;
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
		browser = await Browser.start();
		await browser.size(options.viewport);
		if (options.colorScheme !== undefined) await browser.colorScheme(options.colorScheme);
		if (options.allowWarnings !== undefined) browser.allowWarnings(options.allowWarnings);
		const origin = `http://127.0.0.1:${server.port}`;
		// Storage is the origin's: one document of the origin keeps the token, then every page there signs in with it.
		await browser.open(`${origin}/_pi-roam/signed-in`);
		await browser.evaluate(
			`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(issued.token)})`,
		);
		const opened = browser;
		return {
			server,
			browser: opened,
			as: { kind: "person", person, name },
			origin,
			open: (path) => opened.open(`${origin}${path}`),
			close: async (ctx) => {
				try {
					await opened.close();
				} finally {
					await server.close(ctx);
				}
			},
		};
	} catch (error) {
		await browser?.close().catch(() => {});
		await server.close(context);
		throw error;
	}
}

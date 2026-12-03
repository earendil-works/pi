// The host bridge's browser tests' Pi (`page.test.ts`, `framed.test.ts`): p4's real server on a copy of the built-in
// plugins the test edits and applies (the host bridge's own among them), and a browser signed in there as the
// machine's owner, as `openPage` signs a page in (`/v1/testing`): a sign-in of the sign-in plugin, its token in the
// origin's `localStorage`. `openPage` takes no copy of the built-in plugins, so the tests start the server themselves.

import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { SignIns } from "@earendil-works/p4/v1/server";
import { Browser, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";

/** A started Pi: its server, the edited copy of the built-in plugins, a browser signed in there, and their close. */
export type EditedPi = {
	readonly server: TestServer;
	/** The copy of the built-in plugins the server loads, which the test edits and applies. */
	readonly builtIn: string;
	readonly browser: Browser;
	/** Where the server serves the page: `http://127.0.0.1:<port>`. */
	readonly origin: string;
	/** Closes the browser, then the server, then removes the copy. */
	close(context: Context): Promise<void>;
};

/** The checkout's built-in plugins, which the test copies. */
const BUILT_IN = fileURLToPath(new URL("../../", import.meta.url));

/** Starts a Pi on a copy of the built-in plugins (their tests left out) and a browser signed in as its owner. */
export async function editedPi(context: Context): Promise<EditedPi> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "p4-host-bridge-")));
	const builtIn = join(root, "built-in");
	await cp(BUILT_IN, builtIn, { recursive: true, filter: (path) => basename(path) !== "test" });
	let server: TestServer | undefined;
	let browser: Browser | undefined;
	try {
		server = await testServer({ builtIn }, context);
		const started = server;
		const issued = await started.host.root(async (ctx) => {
			const owner = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);
			const person = { id: owner.person, name: owner.name };
			return (await ctx.get(SignIns, {})).issue(
				{ person, provider: "test", subject: owner.person, label: "browser test", kind: "browser" },
				ctx,
			);
		}, context);
		browser = await Browser.start();
		const origin = `http://127.0.0.1:${started.port}`;
		// Storage is the origin's: one document of the origin keeps the token, then every page there signs in with it.
		await browser.open(`${origin}/_p4/signed-in`);
		await browser.evaluate(
			`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(issued.token)})`,
		);
		const opened = browser;
		return {
			server: started,
			builtIn,
			browser: opened,
			origin,
			close: async (ctx) => {
				try {
					await opened.close();
				} finally {
					try {
						await started.close(ctx);
					} finally {
						await rm(root, { recursive: true, force: true });
					}
				}
			},
		};
	} catch (error) {
		await browser?.close().catch(() => {});
		await server?.close(context);
		await rm(root, { recursive: true, force: true });
		throw error;
	}
}

// A page test's kept server (`src/api/v1/testing/kept-servers.ts`) reaches the next case as a new one would: everything
// a case makes or changes there is gone (workspaces, sessions, things, persons, an owner among them, groups, roles, invites, marks,
// the default app, what Pi opens with, its name, its Session defaults, This device's files), and everything its page leaves in the browser context
// (storage, cookies, databases, caches, the service worker, permissions, history, what the page emulates). A server
// that can't be proved so is closed instead: a row nothing takes back (a preference), an owner's plugin, a file, a
// database, table or folder made since, an apply, a token given out, plugins of a case's own or keeping state, a case
// that asked for its own server, a case that failed. A browser context that showed another origin or opened a tab is not used again. And every test plugin whose
// server facet could keep a case's state in memory says whether it does. The browser cases are skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, it } from "node:test";
import {
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type ViewId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	type OpenPageOptions,
	openPage,
	owner,
	PHONE,
	type TestThings,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { homeFolder } from "./home-folder.ts";
import { opensWithOf, starterOpensWith } from "./starter-coding.ts";
import { pluginFile } from "./support.ts";
import { BY } from "./things/kind-server.ts";

let page: OpenedPage | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The owner's page on a Pi with every built-in, unless `options` say otherwise. */
async function opened(options: Partial<OpenPageOptions> = {}): Promise<OpenedPage> {
	page = await openPage({ plugins: [], as: owner, viewport: DESKTOP, ...options }, context);
	return page;
}

/** A plugin of the case's own: a folder with a manifest, outside the checkout. */
async function ownPlugin(): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "pi-roam-kept-servers-"));
	const facet = await pluginFile(folder, "own", "server.ts");
	await writeFile(
		facet,
		`import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n`,
	);
	return dirname(facet);
}

/** Waits until the owner's page is drawn. */
const drawn = (on: OpenedPage) => on.browser.wait(`document.querySelector("[data-account]") !== null`);

/** What the things layer has: Pi's line, everything in it, every person, the roles there. */
async function everything(store: TestThings, ctx: Context) {
	const { pi } = store;
	return {
		pi: await store.workspace(pi, ctx),
		children: await store.children(pi, ctx),
		things: await store.placesIn(pi, ctx),
		persons: await store.persons(ctx),
		roles: await store.rolesAt(pi, ctx),
		switches: await store.switchesIn(pi, ctx),
	};
}

/** Runs `fn` with Pi's Session defaults held as `on`'s person, an owner. */
async function withDefaults<T>(
	on: OpenedPage,
	fn: (defaults: Reference<typeof SessionDefaultsKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const { host } = on.server;
	const { pi, placesIn } = await thingsStore(host, context);
	const [thing] = (await placesIn(pi, context)).flatMap((place) => idOf(SessionDefaultsKind, place) ?? []);
	return host.root(
		async (ctx) => fn(await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing: thing! }), ctx),
		context,
		{ principal: on.as },
	);
}

describe("a page test's kept server", { skip: BROWSER_SKIP }, () => {
	it("has nothing of what the case before made or changed on the server", async () => {
		const first = await opened();
		const { port } = first.server;
		const before = await thingsStore(first.server.host, context);
		await starterOpensWith(before, before.pi, context);
		const was = await everything(before, context);
		await first.server.host.root(async (ctx) => {
			const { pi } = before;
			const made = { input: {}, by: BY };
			const folder = await homeFolder(first.server, "code");
			await writeFile(join(folder, "a.txt"), "text");
			const project = await before.makeWorkspace(
				{ ...made, kind: Project.name, workspace: pi, name: "p", input: { folder } },
				ctx,
			);
			const session = await before.makeWorkspace(
				{ ...made, kind: SessionWorkspace.name, workspace: project, name: "s" },
				ctx,
			);
			await before.make({ ...made, kind: DocumentKind.name, workspace: session, name: "Inside" }, ctx);
			const thing = await before.make({ ...made, kind: DocumentKind.name, workspace: pi, name: "Plan" }, ctx);
			const person = await before.createPerson({ name: "Leo", madeBy: BY }, ctx);
			const owner = await before.createPerson({ name: "Mia", madeBy: BY }, ctx);
			await before.setOwner({ person: owner, owner: true }, ctx);
			const group = await before.makeGroup({ name: "Friends", managedBy: { kind: "people" } }, ctx);
			for (const party of [
				{ kind: "person", person },
				{ kind: "group", group },
			] as const) {
				await before.setRole({ workspace: pi, party, role: "editor", source: BY, by: BY }, ctx);
				await before.setRole({ workspace: pi, thing, party, role: "viewer", source: BY, by: BY }, ctx);
			}
			const by = { kind: "person", person: first.as.person } as const;
			await before.createInvite({ workspace: pi, role: "viewer", by }, ctx);
			await before.renameWorkspace({ workspace: pi, name: "Renamed" }, ctx);
			await before.setOpensWith({ workspace: pi, opensWith: null }, ctx);
			await before.setPrivate({ workspace: pi, private: true }, ctx);
			await before.setDefaultApp({ app: "pi.home.app" as ViewId }, ctx);
			await before.renamePerson({ person: first.as.person, name: "Another" }, ctx);
			assert.notDeepEqual(await everything(before, ctx), was, "the case changed it");
			await withDefaults(first, (defaults, on) => withTicks(defaults, "edit")!.setFields({ shared: false }, on));
			// What forgetting the last SSH host's key leaves.
			await writeFile(join(first.server.dataDir, "ssh", "known_hosts"), "");
			await first.open(`/at/w/${session}?app=pi.coding.app`);
			await first.browser.wait(`document.querySelector("[data-composer]") !== null`);
		}, context);
		await first.close(context);

		const second = await opened();
		assert.equal(second.server.port, port, "the same server");
		const store = await thingsStore(second.server.host, context);
		assert.deepEqual(await everything(store, context), was);
		assert.equal((await opensWithOf(store, store.pi, context))?.kind, "app");
		assert.deepEqual(second.as, first.as, "the owner, by the name they had");
		assert.deepEqual(await second.server.workers(context), {}, "no session's worker");
		assert.deepEqual(await readdir(second.server.home), [], "an empty home");
		assert.deepEqual(
			await withDefaults(second, async (defaults) => withTicks(defaults, "read")!.defaults.value),
			FIRST_DEFAULTS,
		);
		await second.open("/");
		await drawn(second);
		assert.deepEqual(second.browser.errors, []);
		assert.deepEqual(second.server.errors, []);
	});

	it("keeps contexts with and without the service worker apart", async () => {
		const plain = await opened();
		assert.equal(await plain.browser.evaluate(`"serviceWorker" in navigator`), false, "no service worker by default");
		await plain.open("/");
		await drawn(plain);
		assert.equal(await plain.browser.evaluate(`"serviceWorker" in navigator`), false, "none on the page either");
		const hint = /roam-test: service worker.*serviceWorker:/;
		await assert.rejects(plain.browser.wait("navigator.serviceWorker.controller !== null"), hint);
		await assert.rejects(plain.browser.evaluate("navigator.serviceWorker.ready"), hint);
		assert.deepEqual(plain.browser.errors, []);
		await plain.close(context);

		const real = await opened({ serviceWorker: "a registration in a context of its own" });
		assert.notEqual(real.browser.context, plain.browser.context);
		await real.open("/");
		await real.browser.wait("navigator.serviceWorker.controller !== null");
		assert.deepEqual(real.browser.errors, []);
		await real.close(context);

		const again = await opened();
		assert.equal(again.browser.context, plain.browser.context, "the context without a worker");
		await again.open("/");
		await drawn(again);
		assert.equal(await again.browser.evaluate(`"serviceWorker" in navigator`), false, "still no service worker");
		assert.deepEqual(again.browser.errors, []);
	});

	it("has a browser context storing nothing, granting nothing, its page a new one", async () => {
		const first = await opened({ viewport: PHONE, colorScheme: "dark", serviceWorker: "leave a registration" });
		const { browser, origin, server } = first;
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: "window.leaked = true;" });
		await first.open("/");
		await drawn(first);
		await browser.wait("navigator.serviceWorker.controller !== null");
		await browser.evaluate(`(async () => {
			localStorage.setItem("leaked", "1");
			sessionStorage.setItem("leaked", "1");
			document.cookie = "leaked=1";
			document.cookie = "leaked-below=1; path=/_pi-roam";
			await new Promise((resolve, reject) => {
				const opening = indexedDB.open("leaked");
				opening.onsuccess = () => resolve(opening.result.close());
				opening.onerror = reject;
			});
			await caches.open("leaked");
		})()`);
		/** Every cookie of the context, whatever its path: the page's scripts see those of theirs alone. */
		const cookies = async (on: OpenedPage) => {
			const all = (await on.browser.call("Network.getAllCookies")) as {
				readonly cookies: readonly { readonly name: string }[];
			};
			return all.cookies.map(({ name }) => name).sort();
		};
		assert.deepEqual(await cookies(first), ["leaked", "leaked-below"]);
		const permission = `navigator.permissions.query({ name: "geolocation" }).then(({ state }) => state)`;
		const { context: browserContext } = browser;
		await browser.call("Browser.grantPermissions", {
			origin,
			permissions: ["geolocation"],
			browserContextId: browserContext,
		});
		assert.equal(await browser.evaluate(permission), "granted");
		await first.close(context);

		const second = await opened({ serviceWorker: "check that the registration is gone" });
		assert.equal(second.server.port, server.port, "the same server");
		assert.equal(second.browser.context, browserContext, "the same browser context");
		assert.deepEqual(await cookies(second), []);
		assert.deepEqual(
			await second.browser.evaluate(`(async () => ({
				local: Object.keys(localStorage).length,
				session: sessionStorage.length,
				cookie: document.cookie,
				databases: (await indexedDB.databases()).length,
				caches: await caches.keys(),
				workers: (await navigator.serviceWorker.getRegistrations()).length,
				permission: await ${permission},
				script: "leaked" in window,
				dark: matchMedia("(prefers-color-scheme: dark)").matches,
				touch: matchMedia("(pointer: coarse)").matches,
				width: innerWidth,
				entries: navigation.entries().length,
			}))()`),
			{
				// The new sign-in's token.
				local: 1,
				session: 0,
				cookie: "",
				databases: 0,
				caches: [],
				workers: 0,
				permission: "prompt",
				script: false,
				dark: false,
				touch: false,
				width: DESKTOP.width,
				entries: 1,
			},
		);
		assert.deepEqual([second.browser.console, second.browser.errors], [[], []], "a log of its own");
	});

	/** What a case does after which its server serves no other. */
	const SPENDING: Readonly<Record<string, (on: OpenedPage) => Promise<unknown>>> = {
		"writes a row nothing takes back, a preference": (on) =>
			on.server.host.root(
				async (ctx) => {
					const theme = await ctx.get(MyPreferences, { key: Theme.name });
					await theme.set({ version: Theme.version, value: "dark" }, ctx);
				},
				context,
				{ principal: on.as },
			),
		"writes an owner's plugin": async ({ server }) =>
			writeFile(await pluginFile(server.userRoot, "late", "server.ts"), "export default () => {};"),
		"makes a database beside the Pi's": ({ server }) => {
			const made = new DatabaseSync(join(server.dataDir, "server", "late.sqlite"));
			made.exec("CREATE TABLE late (a)");
			made.close();
			return Promise.resolve();
		},
		"makes a table in the Pi's store": ({ server }) => {
			const store = new DatabaseSync(join(server.dataDir, "server", "store.sqlite"));
			store.exec("CREATE TABLE late (a)");
			store.close();
			return Promise.resolve();
		},
		"leaves an SSH host's key": ({ server }) =>
			writeFile(join(server.dataDir, "ssh", "known_hosts"), "box ssh-ed25519 AAAA"),
		"makes a folder in the Pi's data": ({ server }) => mkdir(join(server.dataDir, "late")),
		"writes the Pi's config": ({ server }) => writeFile(join(server.dataDir, "pi.json"), "{}"),
		applies: ({ server }) => server.apply(context),
		"gives out a token": async ({ server, as }) => server.token(as),
		"stops it": ({ server }) => server.stop(context),
	};
	for (const [what, does] of Object.entries(SPENDING))
		it(`is closed once a case ${what}`, async () => {
			const first = await opened();
			await does(first);
			await first.close(context);
			const second = await opened();
			assert.notEqual(second.server.port, first.server.port);
			assert.equal(await listens(first.server.port), false);
		});

	it("refuses what the case before kept of it, by that case's name", async () => {
		const first = await opened();
		const { server } = first;
		const { host, port } = server;
		const things = await thingsStore(host, context);
		await first.close(context);
		// The case's own teardown may still read it.
		assert.deepEqual(server.errors, []);

		const second = await opened();
		assert.equal(second.server.port, port, "the same server");
		const ended = /the case "refuses what the case before kept of it, by that case's name" has ended/;
		assert.throws(() => server.errors, ended);
		await assert.rejects(async () => server.apply(context), ended);
		await assert.rejects(async () => host.root(async () => {}, context), ended);
		await assert.rejects(things.persons(context));
		assert.equal((await (await thingsStore(second.server.host, context)).persons(context)).length > 0, true);
	});

	it("serves no case with plugins of its own, plugins keeping state, or a reason for its own server", async () => {
		for (const options of [
			{ ownServer: "this case's" },
			{ plugins: ["test/plugins/place-source"] },
			{ plugins: [await ownPlugin()] },
		]) {
			const first = await opened(options);
			await first.close(context);
			assert.equal(await listens(first.server.port), false, JSON.stringify(options));
		}
	});

	it("gives a new browser context after a case showed another origin or opened a tab", async () => {
		const elsewhere = createServer((_request, response) => response.end("elsewhere"));
		await new Promise<void>((resolve) => elsewhere.listen(0, "127.0.0.1", resolve));
		try {
			const { port } = elsewhere.address() as AddressInfo;
			for (const does of [
				(on: OpenedPage) => on.browser.open(`http://127.0.0.1:${port}/`),
				(on: OpenedPage) =>
					on.browser.call("Runtime.evaluate", {
						expression: `void window.open("about:blank")`,
						userGesture: true,
					}),
			]) {
				const first = await opened();
				await does(first);
				await first.close(context);
				const second = await opened();
				assert.equal(second.server.port, first.server.port, "the same server");
				assert.notEqual(second.browser.context, first.browser.context);
				await second.close(context);
			}
		} finally {
			elsewhere.close();
		}
	});

	it("never serves another case once its case failed", async (t) => {
		const { stdout } = await new Promise<{ stdout: string }>((resolve) =>
			execFile(
				process.execPath,
				[
					"--conditions=source",
					"--disable-warning=ExperimentalWarning",
					"--test-force-exit",
					"--test",
					join(import.meta.dirname, "kept-servers", "failed-case.ts"),
				],
				// A run of its own: not a test file reporting to this file's runner.
				{ env: { ...process.env, NODE_TEST_CONTEXT: undefined }, signal: t.signal },
				(_error, stdout, stderr) => resolve({ stdout: stdout + stderr }),
			),
		);
		const ports = [...stdout.matchAll(/port (\d+)/g)].map(([, port]) => port);
		assert.equal(ports.length, 4, stdout);
		assert.deepEqual([ports[1], ports[2]], [ports[0], ports[0]], "the cases after one that passed get its server");
		assert.notEqual(ports[3], ports[2], "the case after one that failed does not");
	});
});

/** Whether a server listens on `port`. */
function listens(port: number): Promise<boolean> {
	return fetch(`http://127.0.0.1:${port}/_pi-roam/signed-in`).then(
		() => true,
		() => false,
	);
}

describe("a test plugin whose server facet keeps state in memory", () => {
	it("says so in it, or that it goes with its things", () => {
		// What holds a value past a call: a variable set again, a collection filled, a writable watchable.
		const keeps = /^\s*let \w+|= new (Map|Set)\b|= \w+\.writable[<(]/m;
		const says = /^\/\/ roam-test: keeps state (by thing )?\(.+\)$/m;
		const silent = globSync("plugins/*/server.ts", { cwd: import.meta.dirname }).filter((file) => {
			const source = readFileSync(join(import.meta.dirname, file), "utf8");
			return keeps.test(source) && !says.test(source);
		});
		assert.deepEqual(silent, []);
	});
});

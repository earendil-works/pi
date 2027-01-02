// The page's sign-out (`src/web/page.tsx`), its own decision isolated from Chord, React and the network: a tab whose
// token the server refuses forgets that token (`forgetSignIn`, which forgets it only while it is still the one kept, so
// a new token another tab kept meanwhile stays: Astra) and loads the page again, once, and no signed-out view is drawn
// in place (the page it loads is the signed-out one, whose host learns it from the plugins' signed-out scripts); the
// entry follows the head's read of the token (shown signed out when the head read none, loaded again when the token
// went since); a page started without a token deletes nothing; the token a page starts with is kept in this tab's
// session storage (what its Sign out ends), and a page started without one keeps none there; every render of its one
// root is inside Base UI's `CSPProvider` with `disableStyleElements` (the CSP blocks Base UI's inline style), around the
// Markdown engines' provider and the code colors' tokenizer. In a
// browser, at both widths, light and dark: a page opened without a token shows itself signed out, its scripts served
// signed out, nothing deleted from storage; a signed-in page whose sign-in is revoked loses its link, its token answers
// 401, and it forgets the token and loads again signed out; of two tabs, the old one's refused token is forgotten only
// while it is the one kept, and it loads again with the token the other tab kept. Those cases are skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (reload after the server refused a sign-in)

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import {
	BACKGROUND_CONTEXT as context,
	forgetSignIn,
	PAGE_SIGN_IN_STORAGE,
	SIGN_IN_STORAGE,
	type SignInId,
} from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, ids, type OpenedPage, openPage, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { transform } from "esbuild";
import { SIGNED_IN_PATH } from "../src/app.ts";

import { LOOKS, type Look } from "./page-tools.ts";

/** An element as the stubbed JSX runtime makes it. */
type Shown = {
	readonly type: unknown;
	readonly props: { readonly disableStyleElements?: boolean; readonly children?: Shown };
};

/**
 * The page's entry run in a sandbox with `stored` as the origin's storage and `tab` as the tab's, after a head that read
 * `head` (by default what `stored` keeps now); its retry check, the server's reply, the tokens it forgot, its roots and
 * its loads.
 */
async function page(
	stored: Map<string, string>,
	removed: string[] = [],
	tab = new Map<string, string>(),
	head: "signedIn" | "signedOut" = stored.has("stored") ? "signedIn" : "signedOut",
) {
	const source = await readFile(new URL("../src/web/page.tsx", import.meta.url), "utf8");
	const { code } = await transform(source, { loader: "tsx", format: "cjs", jsx: "automatic" });
	const reply = Promise.withResolvers<{ status: number }>();
	let retry: (() => Promise<boolean>) | undefined;
	let draw: ((host: object) => void) | undefined;
	// Each root the page made, with what it rendered inside the CSP provider, by element type (the stubs' names below).
	const roots: unknown[][] = [];
	/** How many times the page loaded again. */
	const loads = { again: 0 };
	/** The tokens the page forgot (`forgetSignIn`, the base's, tested on its own below). */
	const forgot: string[] = [];
	const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
	const modules: Record<string, unknown> = {
		// No apply here: the page's reload state never changes (its errors' keys start over at one).
		"@earendil-works/chord": { reloadState: () => ({ subscribe: () => {}, read: () => ({ applying: false }) }) },
		"@earendil-works/chord/web": {
			startPage: (options: { canRetry: () => Promise<boolean>; render: (host: object) => void }) => {
				retry = options.canRetry;
				draw = options.render;
			},
		},
		"@earendil-works/chord/react": { HostProvider: "HostProvider", useHost: () => ({}) },
		// No Chord host here whose scripts to follow; page-scripts.test.ts covers that.
		"../api/v1/web/page-scripts.ts": { followPageScripts: () => {} },
		"../api/v1/web/route.ts": { startPageHistory: () => {} },
		"@earendil-works/elanor-react": { CSPProvider: "CSPProvider" },
		"@earendil-works/elanor-markdown/react": { MarkdownEnginesProvider: "MarkdownEnginesProvider" },
		"./engines.ts": { pageEngines: () => ({ fetchGrammars: () => {} }) },
		"./prose-rules.ts": { unscopeProse: () => 0 },
		"../api/v1/web/code-colors.ts": { CodeTokenizerContext: "CodeTokenizerContext" },
		"./page-facet.ts": { pageFacet: () => ({}) },
		"./page-plugins.ts": { pagePluginReports: () => ({ failed: () => {}, started: () => {} }) },
		// The page's error collector sends nothing here; page-errors-collector.test.ts covers it.
		"./page-errors.ts": {
			PageErrorCollector: class {
				connect() {}
			},
			sendOnHost: () => () => {},
		},
		"../api/v1/shared/report-sink.ts": { setReportSink: () => {} },
		// No Chord host here to hold OffPlugins; quiet-reports.test.ts covers that subscription.
		"./quiet-reports.ts": {
			QuietReports: class {
				started() {}
			},
		},
		"./web-modules.ts": { WEB_MODULES: {} },
		"./signed-out.tsx": { SignedOut: "SignedOut" },
		"./too-old.tsx": { TooOld: "TooOld" },
		"./no-root.tsx": { NoRoot: "NoRoot" },
		"react/jsx-runtime": { jsx: element, jsxs: element },
		"react-dom/client": {
			createRoot: () => {
				const rendered: unknown[] = [];
				roots.push(rendered);
				return {
					render: (shown: Shown) => {
						const engines = shown.props.children;
						const code = engines?.props.children;
						rendered.push(
							shown.type !== "CSPProvider" || shown.props.disableStyleElements !== true
								? `not in the CSP provider: ${String(shown.type)}`
								: engines?.type !== "MarkdownEnginesProvider"
									? `not in the engines' provider: ${String(engines?.type)}`
									: code?.type !== "CodeTokenizerContext"
										? `not in the code colors' context: ${String(code?.type)}`
										: code.props.children?.type,
						);
					},
				};
			},
		},
		"../app.ts": {
			SIGN_IN_STORAGE: "stored",
			PAGE_SIGN_IN_STORAGE: "page",
			SIGNED_IN_PATH: "/signed-in",
			HEAD_SIGNED_OUT: "head-signed-out",
			forgetSignIn: (token: string) => void forgot.push(token),
		},
	};
	vm.runInNewContext(code, {
		require: (name: string) => modules[name] ?? {},
		document: {
			getElementById: () => ({}),
			documentElement: { hasAttribute: (name: string) => name === "head-signed-out" && head === "signedOut" },
		},
		// A browser with the Navigation API (the page's entry checks for it), and no service workers (the page
		// registers its own where they exist: nothing for its sign-out to read).
		window: { navigation: {}, addEventListener: () => {} },
		navigator: {},
		fetch: () => reply.promise,
		location: { reload: () => void loads.again++ },
		localStorage: {
			getItem: (key: string) => stored.get(key) ?? null,
			removeItem: (key: string) => {
				removed.push(key);
				stored.delete(key);
			},
		},
		sessionStorage: {
			setItem: (key: string, value: string) => void tab.set(key, value),
			removeItem: (key: string) => void tab.delete(key),
		},
	});
	return { retry, reply, draw, roots, loads, forgot };
}

it("a refused token loads the page again, once, without it (signed out, or with another tab's)", async () => {
	const { retry, reply, loads } = await page(new Map([["stored", "this-tab"]]));
	const asked = retry!();
	reply.resolve({ status: 401 });
	assert.equal(await asked, false, "no reconnect once refused");
	assert.equal(loads.again, 1, "loaded again once");
});

it("a refused page forgets the token it started with, whatever the origin keeps by then", async () => {
	const stored = new Map([["stored", "old-tab"]]);
	const { retry, reply, forgot } = await page(stored);
	const asked = retry!();
	stored.set("stored", "new-tab");
	reply.resolve({ status: 401 });
	await asked;
	assert.deepEqual(forgot, ["old-tab"], "its own token forgotten");
});

describe("forgetSignIn", () => {
	/** Runs `fn` with `stored` as the origin's storage (`localStorage`, which Node has not). */
	function withStorage(stored: Map<string, string>, fn: () => void): void {
		const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: (key: string) => stored.get(key) ?? null,
				removeItem: (key: string) => void stored.delete(key),
			},
		});
		try {
			fn();
		} finally {
			if (before === undefined) Reflect.deleteProperty(globalThis, "localStorage");
			else Object.defineProperty(globalThis, "localStorage", before);
		}
	}

	it("forgets a token the origin still keeps", () => {
		const stored = new Map([[SIGN_IN_STORAGE, "this-tab"]]);
		withStorage(stored, () => forgetSignIn("this-tab"));
		assert.equal(stored.has(SIGN_IN_STORAGE), false, "the refused token forgotten");
	});

	// Astra: a stale tab's refused token deleted the new token another tab kept meanwhile.
	it("leaves the token another tab kept meanwhile", () => {
		const stored = new Map([[SIGN_IN_STORAGE, "new-tab"]]);
		withStorage(stored, () => forgetSignIn("old-tab"));
		assert.equal(stored.get(SIGN_IN_STORAGE), "new-tab", "the other tab's token stays");
	});
});

it("a page started without a token deletes nothing", async () => {
	const removed: string[] = [];
	const { retry } = await page(new Map(), removed);
	assert.equal(retry, undefined, "nothing to connect with");
	assert.deepEqual(removed, [], "storage left as it was");
});

it("draws no signed-out view in place once its token is refused: the page it loads again is the signed-out one", async () => {
	const { retry, reply, draw, roots } = await page(new Map([["stored", "this-tab"]]));
	draw!({});
	const asked = retry!();
	reply.resolve({ status: 401 });
	assert.equal(await asked, false, "no reconnect once refused");
	assert.deepEqual(roots, [["HostProvider"]], "one root: the page, until it loads again");
});

it("draws a page started without a token signed out, in its one React root", async () => {
	const { roots } = await page(new Map());
	assert.deepEqual(roots, [["SignedOut"]]);
});

// Astra, base review round 2 (must): the head and the entry each read the token; another tab signing in or out between
// the two left a signed-out page without its signed-out scripts, or ran the plugins beside them.
it("follows the head's read: shown signed out when the head read no token, though another tab signed in since", async () => {
	const { roots, retry } = await page(new Map([["stored", "other-tab"]]), [], new Map(), "signedOut");
	assert.deepEqual(roots, [["SignedOut"]], "signed out, as the head read");
	assert.equal(retry, undefined, "nothing to connect with");
});

it("loads again when another tab forgot the token after the head read it: it starts nothing", async () => {
	const { roots, retry, loads } = await page(new Map(), [], new Map(), "signedIn");
	assert.equal(loads.again, 1, "loaded again, to start signed out with the scripts");
	assert.deepEqual(roots, [[]], "drew nothing in its root");
	assert.equal(retry, undefined, "nothing to connect with");
});

// Astra, ERNDL-1271 round 1, must 1: Sign out read the origin's storage at the click.
it("keeps the token it starts with in the tab's storage, and none when it starts without one", async () => {
	const tab = new Map([["page", "an earlier document's"]]);
	await page(new Map([["stored", "this-tab"]]), [], tab);
	assert.equal(tab.get("page"), "this-tab");
	await page(new Map(), [], tab);
	assert.equal(tab.has("page"), false);
});

const TOKEN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

const SIGNED_OUT = `document.querySelector(".pi-roam-signed-out") !== null`;

/**
 * A page signed in as Anna on the page probe (the chrome left out: the page's own sign-in is under test), at `look`;
 * `fn` runs, then a screenshot named `name`, and no error logged or reported; closed however it ends.
 */
async function signedIn(name: string, look: Look, fn: (page: OpenedPage) => Promise<void>): Promise<void> {
	const page = await openPage(
		{
			plugins: ["test/plugins/page-probe"],
			leaveOut: ["chrome"],
			as: { kind: "person", person: ids.person("anna"), name: "Anna" },
			viewport: look.viewport,
			colorScheme: look.colorScheme,
		},
		context,
	);
	try {
		await fn(page);
		const at = `${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}`;
		await page.browser.screenshot(join(SHOTS, `page-signed-out-${name}-${at}.png`));
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

/**
 * What a page runs before its own scripts to see its own sign-in checks (the page's `fetch` of `/_pi-roam/signed-in`,
 * which the browser's resource timing leaves out, and `Browser` follows no network events): each one's bearer token and
 * the status it was answered, kept in the tab's `sessionStorage` (`CHECKS`) across the page's loads.
 */
const SIGNED_IN_CHECKS = `const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
	const response = await realFetch(input, init);
	if (new URL(String(input), location.href).pathname === ${JSON.stringify(SIGNED_IN_PATH)}) {
		const token = new Headers(init?.headers).get("Authorization")?.replace(/^Bearer /, "");
		const checks = JSON.parse(sessionStorage.getItem("signedInChecks") ?? "[]");
		sessionStorage.setItem("signedInChecks", JSON.stringify([...checks, { token, status: response.status }]));
	}
	return response;
};`;

/** The checks `SIGNED_IN_CHECKS` recorded in this tab. */
const CHECKS = `JSON.parse(sessionStorage.getItem("signedInChecks") ?? "[]")`;

/** The token the tab's page started with (`PAGE_SIGN_IN_STORAGE`: what its link and its Sign out use). */
const PAGE_TOKEN = `sessionStorage.getItem(${JSON.stringify(PAGE_SIGN_IN_STORAGE)})`;

/** Anna's sign-ins' ids. */
async function signIns(page: OpenedPage): Promise<readonly SignInId[]> {
	return page.server.host.root(
		async (ctx) =>
			(
				await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person: ids.person("anna") }, 10, ctx)
			).items.map(({ signIn }) => signIn),
		context,
	);
}

/**
 * Revokes Anna's sign-in `signIn` as server code does (her own modal route on another device alike): its links close.
 */
function revoke(page: OpenedPage, signIn: SignInId): Promise<boolean> {
	return page.server.host.root(
		async (ctx) => (await ctx.get(SignIns, {})).revoke({ person: ids.person("anna"), signIn }, ctx),
		context,
	);
}

/** What `/_pi-roam/signed-in` answers for `token`. */
async function signedInStatus(page: OpenedPage, token: string): Promise<number> {
	const response = await fetch(`${page.origin}${SIGNED_IN_PATH}`, { headers: { Authorization: `Bearer ${token}` } });
	await response.body?.cancel();
	return response.status;
}

describe("the page signed out, in a browser", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		const at = `${look.viewport.phone ? "phone" : "desktop"}, ${look.colorScheme}`;

		it(`shows itself signed out without a token, its scripts loaded, deleting nothing from storage (${at})`, async () => {
			await signedIn("no-token", look, async (page) => {
				await page.browser.evaluate(
					`localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)}), localStorage.setItem("kept", "yes")`,
				);
				await page.open("/");
				await page.browser.wait(SIGNED_OUT);
				// The page's own script drew the view: its scripts and styles were served without a sign-in.
				const loaded = await page.browser.evaluate<number[]>(
					`performance.getEntriesByType("resource").filter((e) => e.initiatorType === "script" || e.initiatorType === "link").map((e) => e.responseStatus)`,
				);
				assert.ok(loaded.length > 0);
				assert.deepEqual(
					loaded.filter((status) => status !== 200),
					[],
				);
				assert.deepEqual(
					await page.browser.evaluate("Object.entries(localStorage)"),
					[["kept", "yes"]],
					"storage left as it was",
				);
			});
		});

		it(`forgets a revoked sign-in's token and loads again signed out: its link closed, the check answers 401 (${at})`, async () => {
			await signedIn("revoked", look, async (page) => {
				await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SIGNED_IN_CHECKS });
				await page.open("/");
				await page.browser.wait(`document.querySelector("[data-probe]") !== null`);
				const token = await page.browser.evaluate<string>(TOKEN);
				const [id] = await signIns(page);
				await page.browser.evaluate("window.beforeReload = true");
				assert.equal(await revoke(page, id!), true);
				await page.browser.wait(SIGNED_OUT);
				assert.equal(
					await page.browser.evaluate("window.beforeReload"),
					undefined,
					"loaded again, not drawn signed out in place",
				);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-probe]") === null`), true);
				assert.equal(await page.browser.evaluate(TOKEN), null, "the refused token forgotten");
				// The page's own check before its reconnect, with the token it signed in with: refused, once.
				assert.deepEqual(
					await page.browser.evaluate(CHECKS),
					[{ token, status: 401 }],
					"the page asked once, and was refused",
				);
			});
		});

		it(`two tabs: the old tab's refused token is forgotten only while it is the one kept; it loads again with the other tab's, which stays (${at})`, async () => {
			await signedIn("two-tabs", look, async (page) => {
				await page.open("/");
				await page.browser.wait(`document.querySelector("[data-probe]") !== null`);
				const [old] = await signIns(page);
				// The other tab signs in anew: its token is the origin's from now on.
				const other = await page.server.host.root(
					async (ctx) =>
						(await ctx.get(SignIns, {})).issue(
							{
								person: ids.person("anna"),
								name: "Anna",
								provider: "test",
								subject: "anna",
								label: "tab 2",
								kind: "browser",
							},
							ctx,
						),
					context,
				);
				await page.browser.evaluate(`(() => {
					localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(other.token)});
					const open = document.createElement("button");
					open.dataset.openTab = "";
					open.style.cssText = "position: fixed; inset: 0 auto auto 0; z-index: 9; width: 80px; height: 40px";
					// A named tab: the old tab's next document finds it again by its name.
					open.onclick = () => window.open("/", "other");
					document.body.append(open);
				})()`);
				// A real click: the browser lets a tab open on a person's gesture.
				await page.browser.click("[data-open-tab]");
				const otherTab = `window.open("", "other")`;
				await page.browser.wait(`(${otherTab}.document.querySelector("[data-probe]") ?? null) !== null`);
				await page.browser.evaluate(`(() => { ${otherTab}.untouched = true; window.beforeReload = true; })()`);
				assert.equal(await revoke(page, old!), true);
				// Refused, the old tab loads again, as Sign out does: with the token the other tab kept.
				await page.browser.wait(
					`window.beforeReload === undefined && document.querySelector("[data-probe]") !== null`,
				);
				assert.equal(await page.browser.evaluate(TOKEN), other.token, "the other tab's token stays");
				assert.equal(await page.browser.evaluate(PAGE_TOKEN), other.token, "the page runs on it");
				// The other tab kept its document and its signed-in view.
				assert.equal(
					await page.browser.evaluate(
						`${otherTab}.untouched === true && ${otherTab}.document.querySelector("[data-probe]") !== null && ${otherTab}.document.querySelector(".pi-roam-signed-out") === null`,
					),
					true,
				);
				assert.equal(await signedInStatus(page, other.token), 200);
				await page.browser.evaluate(`${otherTab}.close()`);
			});
		});
	}
});

// The page's sign-out (`src/web/page.tsx`), its own decision isolated from Chord, React and the network: a tab whose
// token the server refuses forgets that token only while it is still the one kept, so a new token another tab kept
// meanwhile stays (Astra); a page started without a token deletes nothing; the token a page starts with is kept in this
// tab's session storage (what its Sign out ends), and a page started without one keeps none there; every render of its
// one root is inside Base UI's `CSPProvider` with `disableStyleElements` (the CSP blocks Base UI's inline style). In a
// browser, at
// both widths, light and dark: a page opened without a token shows itself signed out, its scripts served signed out,
// nothing deleted from storage; a signed-in page whose sign-in is revoked loses its link, its token answers 401, and it
// forgets the token and shows itself signed out; of two tabs, the old one's refused token is forgotten only while it is
// the one kept, and the other tab stays signed in. Those cases are skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, type SignInId } from "@earendil-works/p4/v1";
import { SignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids, type OpenedPage, openPage, SHOTS } from "@earendil-works/p4/v1/testing";
import { transform } from "esbuild";
import { LOOKS, type Look } from "../plugins/things/test/page-world.ts";
import { SIGNED_IN_PATH } from "../src/app.ts";

/**
 * The page's entry run in a sandbox with `stored` as the origin's storage and `tab` as the tab's; its retry check and
 * the server's reply.
 */
async function page(stored: Map<string, string>, removed: string[] = [], tab = new Map<string, string>()) {
	const source = await readFile(new URL("../src/web/page.tsx", import.meta.url), "utf8");
	const { code } = await transform(source, { loader: "tsx", format: "cjs", jsx: "automatic" });
	const reply = Promise.withResolvers<{ status: number }>();
	let retry: (() => Promise<boolean>) | undefined;
	let draw: ((host: object) => void) | undefined;
	// Each root the page made, with what it rendered inside the CSP provider, by element type (the stubs' names below).
	const roots: unknown[][] = [];
	const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
	const modules: Record<string, unknown> = {
		"@earendil-works/chord/web": {
			startPage: (options: { canRetry: () => Promise<boolean>; render: (host: object) => void }) => {
				retry = options.canRetry;
				draw = options.render;
			},
		},
		"@earendil-works/p4/v1": { defineFacet: () => ({}) },
		"@earendil-works/p4/v1/web": { HostProvider: "HostProvider", startPageHistory: () => {} },
		"@base-ui/react/csp-provider": { CSPProvider: "CSPProvider" },
		"./signed-out.tsx": { SignedOut: "SignedOut" },
		"./too-old.tsx": { TooOld: "TooOld" },
		"react/jsx-runtime": { jsx: element, jsxs: element },
		"react-dom/client": {
			createRoot: () => {
				const rendered: unknown[] = [];
				roots.push(rendered);
				return {
					render: (shown: {
						type: unknown;
						props: { disableStyleElements?: boolean; children?: { type: unknown } };
					}) =>
						void rendered.push(
							shown.type === "CSPProvider" && shown.props.disableStyleElements === true
								? shown.props.children?.type
								: `not in the CSP provider: ${String(shown.type)}`,
						),
				};
			},
		},
		"../app.ts": { SIGN_IN_STORAGE: "stored", PAGE_SIGN_IN_STORAGE: "page", SIGNED_IN_PATH: "/signed-in" },
	};
	vm.runInNewContext(code, {
		require: (name: string) => modules[name] ?? {},
		document: { getElementById: () => ({}) },
		// A browser with the Navigation API (the page's entry checks for it).
		window: { navigation: {} },
		fetch: () => reply.promise,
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
	return { retry, reply, draw, roots };
}

it("a stale tab's refused token leaves the new token another tab kept meanwhile", async () => {
	const stored = new Map([["stored", "old-tab"]]);
	const { retry, reply } = await page(stored);
	const asked = retry!();
	stored.set("stored", "new-tab");
	reply.resolve({ status: 401 });
	assert.equal(await asked, false);
	assert.equal(stored.get("stored"), "new-tab");
});

it("a refused token still kept is forgotten", async () => {
	const stored = new Map([["stored", "old-tab"]]);
	const { retry, reply } = await page(stored);
	const asked = retry!();
	reply.resolve({ status: 401 });
	assert.equal(await asked, false);
	assert.equal(stored.has("stored"), false);
});

it("a page started without a token deletes nothing", async () => {
	const removed: string[] = [];
	const { retry } = await page(new Map(), removed);
	assert.equal(retry, undefined, "nothing to connect with");
	assert.deepEqual(removed, []);
});

it("draws the page and then its signed-out view in its one React root, once its token is refused", async () => {
	const { retry, reply, draw, roots } = await page(new Map([["stored", "this-tab"]]));
	draw!({});
	const asked = retry!();
	reply.resolve({ status: 401 });
	assert.equal(await asked, false, "no reconnect once refused");
	assert.deepEqual(roots, [["HostProvider", "SignedOut"]], "one root: the page, then its signed-out view");
});

it("draws a page started without a token signed out, in its one React root", async () => {
	const { roots } = await page(new Map());
	assert.deepEqual(roots, [["SignedOut"]]);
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

const SIGNED_OUT = `document.querySelector(".p4-signed-out") !== null`;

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
 * What a page runs before its own scripts to see its own sign-in checks (the page's `fetch` of `/_p4/signed-in`, which
 * the browser's resource timing leaves out, and `Browser` follows no network events): each one's bearer token and the
 * status it was answered, in `window.signedInChecks`.
 */
const SIGNED_IN_CHECKS = `window.signedInChecks = [];
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
	const response = await realFetch(input, init);
	if (new URL(String(input), location.href).pathname === ${JSON.stringify(SIGNED_IN_PATH)}) {
		const token = new Headers(init?.headers).get("Authorization")?.replace(/^Bearer /, "");
		window.signedInChecks.push({ token, status: response.status });
	}
	return response;
};`;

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

/** Revokes Anna's sign-in `signIn` as server code does (`/me` on another device alike): its links close. */
function revoke(page: OpenedPage, signIn: SignInId): Promise<boolean> {
	return page.server.host.root(
		async (ctx) => (await ctx.get(SignIns, {})).revoke({ person: ids.person("anna"), signIn }, ctx),
		context,
	);
}

/** What `/_p4/signed-in` answers for `token`. */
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

		it(`forgets a revoked sign-in's token and shows itself signed out: its link closed, the check answers 401 (${at})`, async () => {
			await signedIn("revoked", look, async (page) => {
				await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SIGNED_IN_CHECKS });
				await page.open("/");
				await page.browser.wait(`document.querySelector("[data-probe]") !== null`);
				const token = await page.browser.evaluate<string>(TOKEN);
				const [id] = await signIns(page);
				assert.equal(await revoke(page, id!), true);
				await page.browser.wait(SIGNED_OUT);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-probe]") === null`), true);
				assert.equal(await page.browser.evaluate(TOKEN), null, "the refused token forgotten");
				// The page's own check before its reconnect, with the token it signed in with: refused, once.
				assert.deepEqual(
					await page.browser.evaluate("window.signedInChecks"),
					[{ token, status: 401 }],
					"the page asked once, and was refused",
				);
			});
		});

		it(`two tabs: the old tab's refused token is forgotten only while it is the one kept; the other tab stays (${at})`, async () => {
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
					open.onclick = () => { window.tab = window.open("/", "_blank"); };
					document.body.append(open);
				})()`);
				// A real click: the browser lets a tab open on a person's gesture.
				await page.browser.click("[data-open-tab]");
				await page.browser.wait(`(window.tab?.document.querySelector("[data-probe]") ?? null) !== null`);
				assert.equal(await revoke(page, old!), true);
				await page.browser.wait(SIGNED_OUT);
				assert.equal(await page.browser.evaluate(TOKEN), other.token, "the other tab's token stays");
				// The other tab, on its own sign-in, is untouched.
				assert.equal(
					await page.browser.evaluate(
						`window.tab.document.querySelector("[data-probe]") !== null && window.tab.document.querySelector(".p4-signed-out") === null`,
					),
					true,
				);
				assert.equal(await signedInStatus(page, other.token), 200);
				await page.browser.evaluate("window.tab.close()");
			});
		});
	}
});

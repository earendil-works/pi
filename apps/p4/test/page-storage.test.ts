// The page's sign-out (`src/web/page.tsx`), its own decision isolated from Chord, React and the network: a tab whose
// token the server refuses forgets that token only while it is still the one kept, so a new token another tab kept
// meanwhile stays (Astra); a page started without a token deletes nothing; the token a page starts with is kept in this
// tab's session storage (what its Sign out ends), and a page started without one keeps none there.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import vm from "node:vm";
import { transform } from "esbuild";

/**
 * The page's entry run in a sandbox with `stored` as the origin's storage and `tab` as the tab's; its retry check and
 * the server's reply.
 */
async function page(stored: Map<string, string>, removed: string[] = [], tab = new Map<string, string>()) {
	const source = await readFile(new URL("../src/web/page.tsx", import.meta.url), "utf8");
	const { code } = await transform(source, { loader: "tsx", format: "cjs", jsx: "automatic" });
	const reply = Promise.withResolvers<{ status: number }>();
	let retry: (() => Promise<boolean>) | undefined;
	const modules: Record<string, unknown> = {
		"@earendil-works/chord/web": {
			startPage: ({ canRetry }: { canRetry: () => Promise<boolean> }) => {
				retry = canRetry;
			},
		},
		"@earendil-works/p4/v1": { defineFacet: () => ({}) },
		"react/jsx-runtime": { jsx: () => ({}), jsxs: () => ({}) },
		"react-dom/client": { createRoot: () => ({ render() {} }) },
		"../app.ts": { SIGN_IN_STORAGE: "stored", PAGE_SIGN_IN_STORAGE: "page", SIGNED_IN_PATH: "/signed-in" },
		"../api/v1/route.ts": { keyEntry: () => {} },
	};
	vm.runInNewContext(code, {
		require: (name: string) => modules[name] ?? {},
		document: { getElementById: () => ({}) },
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
	return { retry, reply };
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

// Astra, ERNDL-1271 round 1, must 1: Sign out read the origin's storage at the click.
it("keeps the token it starts with in the tab's storage, and none when it starts without one", async () => {
	const tab = new Map([["page", "an earlier document's"]]);
	await page(new Map([["stored", "this-tab"]]), [], tab);
	assert.equal(tab.get("page"), "this-tab");
	await page(new Map(), [], tab);
	assert.equal(tab.has("page"), false);
});

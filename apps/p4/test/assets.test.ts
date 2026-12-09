// The fonts and tokens the page links (`src/server.ts`, `pageAssets`): Elanor's font stylesheets, a font file one names
// and its license; Inter's stylesheet (every weight upright, `font-display: swap`, the latin subset among its subsets),
// each file it names and its license; the brand's tokens. Each answers 200 with its content type, to anyone (the page
// loads signed out and signs in after), and the page links them before its own stylesheets.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";

describe("the page's fonts and tokens", () => {
	let t: TestServer;
	before(async () => {
		t = await testServer({}, context);
	});
	after(() => t.close(context));

	/** `path` fetched without a sign-in. */
	const get = (path: string) => fetch(`http://127.0.0.1:${t.port}${path}`);

	it("serves a font's stylesheet, a font file it names and its license, to anyone", async () => {
		const css = await get("/fonts/elanor/mallos-serif.css");
		assert.equal(css.status, 200);
		assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
		const font = /url\('\.\/(files\/[^']+\.woff2)'\)/.exec(await css.text())?.[1];
		assert.ok(font !== undefined, "the stylesheet names a woff2 file");
		const file = await get(`/fonts/elanor/${font}`);
		assert.equal(file.status, 200);
		assert.equal(file.headers.get("content-type"), "font/woff2");
		assert.ok((await file.arrayBuffer()).byteLength > 1000);
		const license = await get("/fonts/elanor/licenses/mallos-serif.txt");
		assert.equal(license.status, 200);
		assert.equal(license.headers.get("content-type"), "text/plain; charset=utf-8");
		assert.match(await license.text(), /license/i);
	});

	it("serves Inter: its stylesheet, every file it names and its license, to anyone", async () => {
		const css = await get("/fonts/inter/index.css");
		assert.equal(css.status, 200);
		assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
		const sheet = await css.text();
		assert.match(sheet, /font-family: 'Inter Variable';/);
		assert.match(sheet, /font-display: swap;/);
		const files = [...sheet.matchAll(/url\(\.\/(files\/[^)]+\.woff2)\)/g)].map((match) => match[1]!);
		assert.ok(files.includes("files/inter-latin-wght-normal.woff2"), files.join(", "));
		for (const font of files) {
			const file = await get(`/fonts/inter/${font}`);
			assert.equal(file.status, 200, font);
			assert.equal(file.headers.get("content-type"), "font/woff2");
			assert.ok((await file.arrayBuffer()).byteLength > 1000, font);
		}
		const license = await get("/fonts/inter/LICENSE");
		assert.equal(license.status, 200);
		assert.equal(license.headers.get("content-type"), "text/plain; charset=utf-8");
		assert.match(await license.text(), /Open Font License/);
	});

	it("serves the brand's tokens", async () => {
		const tokens = await get("/tokens.css");
		assert.equal(tokens.status, 200);
		assert.equal(tokens.headers.get("content-type"), "text/css; charset=utf-8");
		assert.match(await tokens.text(), /--semantic-color-background-canvas:/);
	});

	it("links them in the page before its own stylesheets", async () => {
		const page = await get("/");
		assert.equal(page.status, 200);
		const html = await page.text();
		const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
		assert.deepEqual(links.slice(0, 4), [
			"/fonts/elanor/mallos-serif.css",
			"/fonts/elanor/commit-mono.css",
			"/fonts/inter/index.css",
			"/tokens.css",
		]);
		assert.ok(links.length > 4, "the page's own stylesheets follow");
		assert.ok(html.includes('<div id="root"></div>'));
	});
});

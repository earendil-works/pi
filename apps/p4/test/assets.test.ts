// The fonts and tokens the page links (`src/server.ts`, `pageAssets`): Elanor's Niphra stylesheets (Sans, Serif, Mono:
// every weight, `font-display: swap`), each file they name and their licenses, and none of the package's other fonts;
// the brand's tokens. Each answers 200 with its content type, to anyone (the page loads signed out and signs in after),
// and the page links them before its own stylesheets.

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

	for (const family of ["niphra-sans", "niphra-serif", "niphra-mono"]) {
		it(`serves ${family}: its stylesheet, every file it names and its license, to anyone`, async () => {
			const css = await get(`/fonts/elanor/${family}.css`);
			assert.equal(css.status, 200);
			assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
			const sheet = await css.text();
			assert.match(sheet, /font-display: swap;/);
			const files = [
				...new Set([...sheet.matchAll(/url\('\.\/(files\/[^']+\.woff2)'\)/g)].map((match) => match[1]!)),
			];
			assert.ok(files.length > 0, "the stylesheet names woff2 files");
			for (const font of files) {
				const file = await get(`/fonts/elanor/${font}`);
				assert.equal(file.status, 200, font);
				assert.equal(file.headers.get("content-type"), "font/woff2");
				assert.ok((await file.arrayBuffer()).byteLength > 1000, font);
			}
			const license = await get(`/fonts/elanor/licenses/${family}.txt`);
			assert.equal(license.status, 200);
			assert.equal(license.headers.get("content-type"), "text/plain; charset=utf-8");
			assert.match(await license.text(), /Open Font License/);
		});
	}

	// An address the base serves no file at answers the page itself, so "not served" is the page's HTML.
	it("serves none of the package's other fonts", async () => {
		for (const path of ["departure-mono.css", "files/DepartureMono-Regular.woff2", "licenses/departure-mono.txt"]) {
			const answer = await get(`/fonts/elanor/${path}`);
			assert.equal(answer.headers.get("content-type"), "text/html; charset=utf-8", path);
			await answer.body?.cancel();
		}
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
			"/fonts/elanor/niphra-sans.css",
			"/fonts/elanor/niphra-serif.css",
			"/fonts/elanor/niphra-mono.css",
			"/tokens.css",
		]);
		assert.ok(links.length > 4, "the page's own stylesheets follow");
		assert.ok(html.includes('<div id="root"></div>'));
	});
});

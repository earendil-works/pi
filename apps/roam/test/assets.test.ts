// The fonts and tokens the page links (`src/server.ts`, `pageAssets`): Elanor's Niphra stylesheets (Sans, Serif, Mono:
// every weight, `font-display: swap`), each file they name and their licenses, and none of the package's other fonts;
// the brand's tokens. Each answers 200 with its content type, to anyone (the page loads signed out and signs in after),
// at its own address and under the invite address (`INVITE_PATH`, for the link pages there), and the page links them
// before its own stylesheets.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, INVITE_PATH } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";

describe("the page's fonts and tokens", () => {
	let t: TestServer;
	before(async () => {
		t = await testServer({}, context);
	});
	after(() => t.close(context));

	/** The families, and the addresses they are served under. */
	const FAMILIES = ["niphra-sans", "niphra-serif", "niphra-mono"];
	const AT = ["/", INVITE_PATH];

	/** `path` fetched without a sign-in. */
	const get = (path: string) => fetch(`http://127.0.0.1:${t.port}${path}`);

	for (const [family, at] of FAMILIES.flatMap((family) => AT.map((at) => [family, at] as const))) {
		it(`serves ${family} at ${at}: its stylesheet, every file it names and its license, to anyone`, async () => {
			const css = await get(`${at}fonts/elanor/${family}.css`);
			assert.equal(css.status, 200);
			assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
			const sheet = await css.text();
			assert.match(sheet, /font-display: swap;/);
			const files = [
				...new Set([...sheet.matchAll(/url\('\.\/(files\/[^']+\.woff2)'\)/g)].map((match) => match[1]!)),
			];
			assert.ok(files.length > 0, "the stylesheet names woff2 files");
			for (const font of files) {
				const file = await get(`${at}fonts/elanor/${font}`);
				assert.equal(file.status, 200, font);
				assert.equal(file.headers.get("content-type"), "font/woff2");
				assert.ok((await file.arrayBuffer()).byteLength > 1000, font);
			}
			const license = await get(`${at}fonts/elanor/licenses/${family}.txt`);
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
		for (const at of AT) {
			const tokens = await get(`${at}tokens.css`);
			assert.equal(tokens.status, 200, at);
			assert.equal(tokens.headers.get("content-type"), "text/css; charset=utf-8");
			const css = await tokens.text();
			assert.match(css, /--semantic-color-background-canvas:/);
			assert.doesNotMatch(css, /oklch\(/, "its colours in hex (`rgb-tokens.test.ts`)");
		}
	});

	it("links them in the page before its own stylesheets", async () => {
		const page = await get("/");
		assert.equal(page.status, 200);
		const html = await page.text();
		const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
		const [, version] = /^\/tokens\.css\?v=([0-9a-f]{12})$/.exec(links[3] ?? "") ?? [];
		assert.ok(version !== undefined, `the tokens by what is in them (${links[3]})`);
		assert.equal((await get(links[3]!)).headers.get("content-type"), "text/css; charset=utf-8");
		assert.deepEqual(links.slice(0, 3), [
			"/fonts/elanor/niphra-sans.css",
			"/fonts/elanor/niphra-serif.css",
			"/fonts/elanor/niphra-mono.css",
		]);
		assert.ok(links.length > 4, "the page's own stylesheets follow");
		assert.ok(html.includes('<div id="root"></div>'));
	});
});

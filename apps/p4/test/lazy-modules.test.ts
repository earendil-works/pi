// Lazy modules in base page code (Chord's lazy page modules, `apps/p4/docs/page.md`): a page built as the web surface
// builds p4's page base, from a test entry whose literal `import()` of a local module is a chunk of its own, served
// under the page's CSP (scripts from `/_chord/web/` only): the page draws the module's result once clicked, fetching it
// then and once. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildBase, WEB_PREFIX } from "@earendil-works/chord/surfaces";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, Browser } from "@earendil-works/p4/v1/testing";

const ENTRY = join(import.meta.dirname, "lazy-page", "main.tsx");

describe("lazy modules in base page code", { skip: BROWSER_SKIP }, () => {
	it("draws a lazy module's result, its chunk fetched at the first use under the page's CSP", async () => {
		const base = await buildBase(ENTRY, "browser", WEB_PREFIX, {}, context);
		const chunks = [...base.files.keys()].filter((path) => path.startsWith(`${WEB_PREFIX}lazy/drawing.`));
		assert.equal(chunks.length, 1, [...base.files.keys()].join(", "));
		const server = createServer((request, response) => {
			const file = base.files.get(request.url ?? "");
			if (file !== undefined) {
				response.writeHead(200, { "Content-Type": file.mime });
				response.end(file.bytes);
				return;
			}
			const origin = `http://${request.headers.host}`;
			response.writeHead(200, {
				"Content-Type": "text/html; charset=utf-8",
				"Content-Security-Policy": `default-src 'none'; script-src ${origin}${WEB_PREFIX}`,
			});
			response.end(`<!doctype html><div id="root"></div><script type="module" src="${base.script}"></script>`);
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const browser = await Browser.start();
		try {
			await browser.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
			await browser.wait(`document.getElementById("load")?.textContent === "not loaded"`);
			const fetched = `performance.getEntriesByType("resource").filter((entry) => entry.name.includes("/lazy/drawing.")).length`;
			assert.equal(await browser.evaluate<number>(fetched), 0);
			await browser.click("#load");
			await browser.wait(`document.getElementById("load").textContent === "drawn by the lazy module"`);
			await browser.click("#load");
			assert.equal(await browser.evaluate<number>(fetched), 1);
			assert.deepEqual(browser.errors, []);
		} finally {
			await browser.close();
			await new Promise((resolve) => server.close(resolve));
		}
	});
});

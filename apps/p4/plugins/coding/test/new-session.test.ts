// The new-session sheet (ERNDL-1277 test 5): a session made from Coding's start, with a model provider reaching it,
// opens in the app and is listed in the rail right away, on the desktop's sidebar and in the phone's rail.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, testModelProvider } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "./world.ts";

describe("a session made from the sheet", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`opens and is listed in the rail (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const person = { kind: "person", person: w.page.as.person, name: w.page.as.name } as const;
				await testModelProvider(w.page.server, { workspace: w.coding, by: person }, context);
				const start = w.at([w.pi, w.coding]);
				await w.page.open(start);
				const opener = viewport.phone
					? "[data-coding-new-session='rail']"
					: "[data-coding-start] [data-coding-new-session]";
				await browser.wait(`document.querySelector(${JSON.stringify(opener)}) !== null`);
				await browser.click(opener);
				await browser.wait(`document.querySelector("[data-coding-make-session]:not([disabled])") !== null`);
				await browser.click("[data-coding-make-session]");
				await browser.wait(`document.querySelector("[data-coding-session]") !== null`);
				const made = await browser.evaluate<string>(
					`document.querySelector("[data-coding-session]").dataset.codingSession`,
				);
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
				}
				await browser.wait(`document.querySelector("[data-coding-session-row='${made}']") !== null`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

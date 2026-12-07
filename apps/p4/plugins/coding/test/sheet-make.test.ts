// A make from a sheet (`sheet-make.ts`, Astra's round-1 cases): a second Next while a project's make is out makes
// nothing more (one call, one project); a session's make that finishes after Back closed its sheet doesn't take the
// reader away (the session is made and listed, the address stays); Sign in inside the new-session sheet submits
// nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { gatedFrames, gateFrames, heldFrames, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { frames } from "../../transcript/test/page-tools.ts";
import { codingWorld } from "./world.ts";

/** The page's address now: its path and query. */
const HERE = "location.pathname + location.search";

describe("a make from a sheet", { skip: BROWSER_SKIP }, () => {
	it("makes one project for two Nexts while its make is out (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.coding]));
			const open = "[data-coding-start] [data-coding-new-project]";
			await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
			await browser.click(open);
			await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
			await browser.type("[data-coding-project-name]", "Duplicate");
			await browser.type("[data-coding-folder]", "/dup");
			await browser.wait(`document.querySelector("[data-coding-project-next]:not([disabled])") !== null`);
			await gateFrames(w.page, "");
			await browser.click("[data-coding-project-next]");
			await gatedFrames(w.page);
			// Make is held back while the make is out; a submit that gets through anyway (Enter in a field) is ignored.
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-project-next]").disabled`), true);
			await browser.evaluate(`document.querySelector("[data-coding-project-make]").requestSubmit()`);
			await frames(browser);
			const calls = (await heldFrames(w.page)).filter((frame) => frame.kind === "call");
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("[data-coding-project]") !== null`);
			const made = await w.store(async (store, ctx) =>
				(await store.workspaces.children.page({ parent: w.coding }, 20, ctx)).items.filter(
					(row) => row.name === "Duplicate",
				),
			);
			assert.deepEqual({ calls: calls.length, projects: made.length }, { calls: 1, projects: 1 });
		} finally {
			await w.close();
		}
	});

	it("holds Make back without a name, saying why (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding]));
			await browser.wait(`document.querySelector("[data-coding-start] [data-coding-new-project]") !== null`);
			await browser.click("[data-coding-start] [data-coding-new-project]");
			await browser.wait(`document.querySelector("[data-coding-folder]") !== null`);
			await browser.type("[data-coding-folder]", "/nameless");
			await frames(browser);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-project-next]").disabled`), true);
			assert.match(
				await browser.evaluate<string>(`document.querySelector("[data-coding-new-project-sheet]").textContent`),
				/A name is needed/,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("stays where Back took the reader when a session's make finishes after it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			const start = w.at([w.pi, w.coding, w.p3]);
			await w.page.open(start);
			const open = "[data-coding-project] [data-coding-new-session]";
			await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
			await browser.click(open);
			await browser.wait(`document.querySelector("[data-coding-make-session]:not([disabled])") !== null`);
			await gateFrames(w.page, "");
			await browser.click("[data-coding-make-session]");
			await gatedFrames(w.page);
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-new-session-sheet]") === null`);
			assert.equal(await browser.evaluate(HERE), start);
			await releaseFrames(w.page);
			await browser.wait(
				`[...document.querySelectorAll("[data-coding-session-row]")].some((e) => e.textContent.includes("New session"))`,
			);
			await frames(browser);
			assert.equal(await browser.evaluate(HERE), start);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("submits nothing from Sign in inside the new-session sheet (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding, w.p3]));
			const open = "[data-coding-project] [data-coding-new-session]";
			await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
			await browser.click(open);
			const signIn = "[data-coding-new-session-sheet] [data-sessions-sign-in]";
			await browser.wait(`document.querySelector(${JSON.stringify(signIn)}) !== null`);
			await browser.evaluate(
				`document.querySelector("[data-coding-new-session-sheet]").addEventListener("submit", () => (window.submitted = true))`,
			);
			await browser.click(signIn);
			await frames(browser);
			assert.equal(await browser.evaluate("window.submitted === true"), false);
		} finally {
			await w.close();
		}
	});
});

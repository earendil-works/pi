// The Files pane's tree on a desktop (`files-tree.tsx`, `folders.ts`, `uploads.ts`) in a browser on the real server: a
// folder's next page read at its More row; a file dropped on a folder's row lands in that folder, its card under the
// folder (which opens) until it landed; a failed upload says why and Retry sends it again. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, SHOTS } from "@earendil-works/p4/v1/testing";
import { address } from "../../coding/test/area-world.ts";
import { FILES_PAGE } from "../contract.ts";
import { drop, entries, filesWorld, holdCall, lists, noErrors, piece, showing } from "./files-world.ts";

describe("the Files pane's tree", { skip: BROWSER_SKIP }, () => {
	it("reads a folder's next page at its More row", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			const many = join(w.dir, "many");
			await mkdir(many);
			const names = Array.from({ length: FILES_PAGE + 1 }, (_, at) => `f${String(at).padStart(3, "0")}.txt`);
			for (const name of names) await writeFile(join(many, name), "");
			await page.open(address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await page.browser.click(`[data-files-entry="many"]`);
			await lists(w, names[FILES_PAGE - 1]!);
			assert.equal(await entries(w), FILES_PAGE, "the first page");
			await page.browser.click(`[data-files-more=${JSON.stringify(many)}]`);
			await lists(w, names[FILES_PAGE]!);
			assert.equal(await entries(w), FILES_PAGE + 1, "the next page appended");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("land a file dropped on a folder's row in that folder, its card under the folder until it landed", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await lists(w, "src");
			// The folder's menu: Upload here….
			await page.browser.click(`[data-files-folder-menu=${JSON.stringify(join(w.dir, "src"))}]`);
			await page.browser.wait(`document.querySelector("[data-files-upload-here]") !== null`);
			await page.browser.screenshot(join(SHOTS, "files-pane-menu-desktop.png"));
			await page.browser.escape();
			await page.browser.wait(`document.querySelector("[data-files-upload-here]") === null`);
			// The answer of the name's check held back: the card shows under the folder, which opened.
			await holdCall(w, "dropped.ts", 1);
			await drop(w, "dropped.ts", "dropped into src", '[data-files-entry="src"]');
			await page.browser.wait("window.heldCall !== undefined");
			await page.browser.wait(`document.querySelector('[data-files-upload-row="dropped.ts"]') !== null`);
			await lists(w, "app.ts");
			await page.browser.screenshot(join(SHOTS, "files-pane-upload-desktop.png"));
			await page.browser.evaluate("window.heldCall()");
			await lists(w, "dropped.ts");
			assert.equal(await readFile(join(w.dir, "src", "dropped.ts"), "utf8"), "dropped into src", "landed in src");
			await page.browser.wait(`document.querySelector("[data-files-upload-row]") === null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("say why an upload failed, and Retry sends it again", async () => {
		const w = await filesWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, piece(w, w.dir)));
			await showing(w, w.dir);
			await lists(w, "src");
			// The folder gone under its row: the name's check fails.
			await rm(join(w.dir, "src"), { recursive: true });
			await drop(w, "again.txt", "sent again", '[data-files-entry="src"]');
			await page.browser.wait(
				`document.querySelector('[data-files-upload-row="again.txt"]')?.dataset.filesUploadState === "failed"`,
			);
			await mkdir(join(w.dir, "src"));
			await page.browser.click(`[data-files-upload-row="again.txt"] [data-files-retry]`);
			await page.browser.wait(`document.querySelector('[data-files-upload-row="again.txt"]') === null`);
			assert.equal(await readFile(join(w.dir, "src", "again.txt"), "utf8"), "sent again", "Retry landed it");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

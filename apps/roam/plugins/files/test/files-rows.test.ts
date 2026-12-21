// The Files pane's rows on a phone (`files-rows.tsx`) in a browser on the real server: "Upload here…" first in the
// folder, its pick landing there, the touch targets when replacing and viewing a file. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { address } from "../../../test/coding-area.ts";
import { filesWorld, holdCall, lists, noErrors, pick, piece, showing } from "./files-world.ts";

describe("the Files pane's rows on a phone", { skip: BROWSER_SKIP }, () => {
	it("uploads with Upload here…, first in the folder", async () => {
		const w = await filesWorld(PHONE);
		const source = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-files-pick-")));
		try {
			const { page } = w;
			await writeFile(join(source, "phone.txt"), "from the phone");
			await page.open(address(w.path, piece(w, join(w.dir, "src"))));
			await showing(w, join(w.dir, "src"));
			await page.browser.screenshot(join(SHOTS, "files-pane-rows-phone.png"));
			await page.browser.click(`[data-files-upload-here=${JSON.stringify(join(w.dir, "src"))}]`);
			// The answer of the name's check held back: the upload's card shows first in the folder.
			await holdCall(w, "phone.txt", 1);
			await pick(w, [join(source, "phone.txt")]);
			await page.browser.wait("window.heldCall !== undefined");
			await page.browser.wait(`document.querySelector('[data-files-upload-row="phone.txt"]') !== null`);
			await page.browser.screenshot(join(SHOTS, "files-pane-upload-phone.png"));
			await page.browser.evaluate("window.heldCall()");
			await lists(w, "phone.txt");
			assert.equal(await readFile(join(w.dir, "src", "phone.txt"), "utf8"), "from the phone", "landed in src");
			noErrors(w);
		} finally {
			await w.close();
			await rm(source, { recursive: true, force: true });
		}
	});

	it("keeps Replace, Cancel and the viewer picker reachable on a phone", async () => {
		const w = await filesWorld({ ...PHONE, width: 320 }, "at", "dark");
		try {
			const { browser } = w.page;
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `Object.defineProperty(Navigator.prototype, "languages", { get: () => ["de"] })`,
			});
			await writeFile(join(w.dir, "notes.md"), "# Notes");
			await w.page.open(address(w.path, piece(w, w.dir)));
			await lists(w, "notes.md");
			await pick(w, [join(w.dir, "notes.md")]);
			await browser.settled("[data-files-replace]");
			await browser.screenshot(join(SHOTS, "files-replace-phone.png"));
			const target = async (label: string) => {
				const box = await browser.box(`button[aria-label="${label}"]`);
				assert.ok(box.width >= 48 && box.height >= 48, `${label}: ${box.width} × ${box.height}`);
				return box;
			};
			const card = await browser.box("[data-files-upload-row]");
			const replace = await target("notes.md ersetzen");
			const cancel = await target("Hochladen von notes.md abbrechen");
			assert.ok(replace.x + replace.width <= cancel.x && cancel.x + cancel.width <= card.x + card.width);
			await browser.click("[data-files-cancel]");
			await browser.wait(`document.querySelector("[data-files-upload-row]") === null`);
			await browser.click('[data-files-entry="notes.md"]');
			await browser.settled("[data-files-viewers]");
			await target("Anzeigen als: Gerendert");
			await browser.screenshot(join(SHOTS, "files-viewer-phone.png"));
			await browser.click("[data-files-viewers]");
			await browser.settled('[data-files-viewer="pi.files.markdown"][role="menuitemradio"][aria-checked="true"]');
			await browser.click('[data-files-viewer="pi.files.text"][role="menuitemradio"][aria-checked="false"]');
			await browser.wait(`document.querySelector("[data-files-viewers]")?.textContent === "Quelltext"`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

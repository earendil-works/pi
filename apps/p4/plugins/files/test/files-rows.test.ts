// The Files pane's rows on a phone (`files-rows.tsx`) in a browser on the real server: "Upload here…" first in the
// folder, its pick landing there. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { address } from "../../coding/test/area-world.ts";
import { filesWorld, holdCall, lists, noErrors, pick, piece, showing } from "./files-world.ts";

describe("the Files pane's rows on a phone", { skip: BROWSER_SKIP }, () => {
	it("uploads with Upload here…, first in the folder", async () => {
		const w = await filesWorld(PHONE);
		const source = await realpath(await mkdtemp(join(tmpdir(), "p4-files-pick-")));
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
});

// Held files across a plugin apply of the transcript plugin (`transcript/uploads.ts`, `files-at-send.tsx`), in a
// browser: a held or failed file from before says to attach it again, with no Retry; a send under way, its upload out
// or waiting for its part's report, comes back with those words, its upload aborted, never with an internal error.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { pasteFiles, plainFile, uploadsIn } from "../../../test/page-uploads.ts";
import { apply, BLOCK, chip, count, FIELD, LATER_PART, q, SEND, shot, startWorld } from "./start-attach-world.ts";

describe("held files across a plugin apply", { skip: BROWSER_SKIP }, () => {
	for (const failed of [false, true])
		it(`says to attach a ${failed ? "failed" : "held"} file again after a plugin reload, offering no Retry`, async () => {
			const dir = join(await mkdtemp(join(tmpdir(), "p4-start-reload-")), "transcript");
			await cp("plugins/transcript", dir, { recursive: true });
			const w = await startWorld(PHONE, { colorScheme: "dark", plugins: [dir], leaveOut: ["transcript"] });
			const { browser } = w.page;
			try {
				await uploadsIn(browser, "fail");
				await browser.type(FIELD, "reload me ");
				await pasteFiles(browser, FIELD, [plainFile("lost.txt", "sample")]);
				await browser.wait(`${count(chip("pending"))} === 1`);
				if (failed) {
					await browser.click(SEND);
					await browser.wait(`${count(chip("failed"))} === 1`);
				}
				await apply(w, dir);
				await browser.wait(`${q(FIELD)}?.textContent.includes("lost.txt") === true`);
				await browser.settled(FIELD);
				if (!failed) await browser.click(SEND);
				await browser.wait(`${q("[data-upload-unheld]")}?.textContent.includes("Attach it again") === true`);
				assert.equal(await browser.evaluate<boolean>(`${q("[data-upload-retry]")} === null`), true, "no Retry");
				await shot(w, `07-reload-${failed ? "failed" : "held"}`, "phone");
			} finally {
				await w.close();
				await rm(dirname(dir), { recursive: true, force: true });
			}
		});

	it("gives a send under way back with the reattach words when a plugin apply replaces the composer", async () => {
		const dir = join(await mkdtemp(join(tmpdir(), "p4-start-apply-")), "transcript");
		await cp("plugins/transcript", dir, { recursive: true });
		const w = await startWorld(DESKTOP, { plugins: [dir], leaveOut: ["transcript"] });
		const { browser } = w.page;
		try {
			await uploadsIn(browser, "hold");
			await browser.type(FIELD, "apply me ");
			await pasteFiles(browser, FIELD, [plainFile("lost.txt", "sample")]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 1");
			await apply(w, dir);
			await browser.wait(`${q(FIELD)}?.textContent.includes("apply me") === true`);
			await browser.wait(`${q("[data-upload-unheld]")}?.textContent.includes("Attach it again") === true`);
			await browser.wait("window.heldUploads[0].request.p4Aborted === true");
			assert.equal(await browser.evaluate<boolean>(`${q("[data-upload-retry]")} === null`), true, "no Retry");
			assert.equal(await browser.evaluate<boolean>(`${q("[data-upload-waiting]")} === null`), true, "no wait left");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await rm(dirname(dir), { recursive: true, force: true });
		}
	});

	it("gives a send waiting for its part's report back after a plugin apply, never with an internal error", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-start-apply-"));
		const dir = join(root, "transcript");
		await cp("plugins/transcript", dir, { recursive: true });
		// An attach part that says `loading` in a session until the page says otherwise.
		const part = join(root, "attach-later");
		await mkdir(part);
		await writeFile(join(part, "web.tsx"), LATER_PART);
		const w = await startWorld(DESKTOP, { plugins: [dir, part], leaveOut: ["transcript", "files"] });
		const { browser } = w.page;
		try {
			await browser.type(FIELD, "apply me ");
			await pasteFiles(browser, FIELD, [plainFile("lost.txt", "sample")]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await browser.click(SEND);
			await browser.wait("window.laterParts === 1");
			await apply(w, dir);
			await browser.wait(`${q(FIELD)}?.textContent.includes("apply me") === true`);
			await browser.wait(`${q("[data-upload-unheld]")}?.textContent.includes("Attach it again") === true`);
			assert.equal(await browser.evaluate<boolean>(`${q(BLOCK)}.textContent.includes("replaced")`), false);
			assert.equal(await browser.evaluate<boolean>(`${q(BLOCK)}.textContent.includes("aborted")`), false);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await rm(root, { recursive: true, force: true });
		}
	});
});

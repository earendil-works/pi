// Held files across a plugin apply of the transcript plugin (`transcript/uploads.ts`, `files-at-send.tsx`), in a
// browser: a held or failed file from before says at once, by its name, to attach it again, with no Retry; a send under
// way, its upload out, waiting for its part's report, or not yet asked for (the apply came between Send and the
// upload), comes back with those words, its upload aborted, never waiting on and never with an internal error; a
// closed notice hides only the files it named.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
				// Said at once, before any send: the file can never go.
				await browser.wait(
					`${q("[data-upload-unheld]")}?.textContent.includes("lost.txt was attached before an update") === true`,
				);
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
			await browser.wait(
				`${q("[data-upload-unheld]")}?.textContent.includes("lost.txt was attached before an update") === true`,
			);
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
			await browser.wait(
				`${q("[data-upload-unheld]")}?.textContent.includes("lost.txt was attached before an update") === true`,
			);
			assert.equal(await browser.evaluate<boolean>(`${q(BLOCK)}.textContent.includes("replaced")`), false);
			assert.equal(await browser.evaluate<boolean>(`${q(BLOCK)}.textContent.includes("aborted")`), false);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await rm(root, { recursive: true, force: true });
		}
	});

	it("says a later file again after its notice was closed for an earlier one", async () => {
		const dir = join(await mkdtemp(join(tmpdir(), "p4-start-apply-")), "transcript");
		await cp("plugins/transcript", dir, { recursive: true });
		const w = await startWorld(DESKTOP, { plugins: [dir], leaveOut: ["transcript"] });
		const { browser } = w.page;
		const notice = "[data-upload-unheld]";
		try {
			await uploadsIn(browser, "hold");
			await pasteFiles(browser, FIELD, [plainFile("old.txt", "old")]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await apply(w, dir);
			await browser.wait(`${q(notice)}?.textContent.includes("old.txt was attached before an update") === true`);
			await browser.settled(FIELD);
			await browser.click(`${notice} button[aria-label="Close"]`);
			await browser.wait(`${q(notice)} === null`);
			// The old chip taken out (Backspace selects it, a second removes it), a new file attached, another apply.
			await browser.settled(FIELD);
			for (let press = 0; press < 3; press++)
				for (const type of ["rawKeyDown", "keyUp"] as const)
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "Backspace",
						code: "Backspace",
						windowsVirtualKeyCode: 8,
					});
			await browser.wait(`${count(chip("pending"))} === 0`);
			await pasteFiles(browser, FIELD, [plainFile("new.txt", "new")]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await apply(w, dir);
			await browser.wait(`${q(notice)}?.textContent.includes("new.txt was attached before an update") === true`);
			assert.equal(
				await browser.evaluate<boolean>(`${q(notice)}.textContent.includes("old.txt")`),
				false,
				"the file the closed notice named stays unsaid",
			);
			assert.equal(await browser.evaluate<number>("window.uploadCount"), 0, "nothing uploaded");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await rm(dirname(dir), { recursive: true, force: true });
		}
	});

	it("gives a send back after a plugin apply that came between Send and its upload, never left waiting", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-start-apply-"));
		const dir = join(root, "transcript");
		await cp("plugins/transcript", dir, { recursive: true });
		// A copy of the coding plugin whose first send pauses right before it asks for the upload, until the page says.
		const coding = join(root, "coding");
		await cp("plugins/coding", coding, { recursive: true });
		const start = join(coding, "start-composer.tsx");
		const at = "const parts =\n\t\t\t\tfiles === undefined";
		const source = await readFile(start, "utf8");
		assert.ok(source.includes(at), "the pause's place in the copy");
		await writeFile(start, source.replace(at, `await new Promise((go) => { window.goUpload = go; });\n${at}`));
		const w = await startWorld(DESKTOP, { plugins: [dir, coding], leaveOut: ["transcript", "coding"] });
		const { browser } = w.page;
		try {
			await uploadsIn(browser, "hold");
			await browser.type(FIELD, "apply me ");
			await pasteFiles(browser, FIELD, [plainFile("lost.txt", "sample")]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await browser.click(SEND);
			await browser.wait("window.goUpload !== undefined");
			await apply(w, dir);
			await browser.wait(`${q(FIELD)} !== null`);
			await browser.evaluate("window.goUpload()");
			await browser.wait(`${q(FIELD)}?.textContent.includes("apply me") === true`);
			await browser.wait(
				`${q("[data-upload-unheld]")}?.textContent.includes("lost.txt was attached before an update") === true`,
			);
			await browser.wait(`${q("[data-upload-waiting]")} === null`);
			assert.equal(await browser.evaluate<number>("window.uploadCount"), 0, "nothing uploaded");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await rm(root, { recursive: true, force: true });
		}
	});
});

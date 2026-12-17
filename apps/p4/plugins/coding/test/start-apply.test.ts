// Held files across a plugin apply of the transcript plugin (`transcript/uploads.ts`, `files-at-send.tsx`), in a
// browser: a held or failed file from before says at once, by its name, to attach it again, with no Retry; a send under
// way, its upload out, waiting for its part's report, or not yet asked for (the apply came between Send and the
// upload), comes back with those words, its upload aborted, never waiting on and never with an internal error; a
// closed notice hides only the files it named. In a session, an upload whose chip was removed after the apply stays
// gone when the old code's try answers late (a progress, a failure), a send of words between or not, and its file is
// let go once that try lands.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { pasteFiles, plainFile, uploadsIn } from "../../../test/page-uploads.ts";
import { manifestOf } from "../../../test/support.ts";
import { apply, BLOCK, chip, count, FIELD, LATER_PART, q, SEND, shot, startWorld } from "./start-attach-world.ts";

describe("held files across a plugin apply", { skip: BROWSER_SKIP }, () => {
	for (const failed of [false, true])
		it(`says to attach a ${failed ? "failed" : "held"} file again after a plugin reload, offering no Retry`, async () => {
			const dir = join(await mkdtemp(join(tmpdir(), "p4-start-reload-")), "transcript");
			await cp("plugins/transcript", dir, { recursive: true });
			const w = await startWorld(PHONE, { colorScheme: "dark", shipped: [dir], leaveOut: ["transcript"] });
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
		const w = await startWorld(DESKTOP, { shipped: [dir], leaveOut: ["transcript"] });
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
		await writeFile(join(part, "plugin.json"), manifestOf("attach-later"));
		const w = await startWorld(DESKTOP, { plugins: [part], shipped: [dir], leaveOut: ["transcript", "files"] });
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
		const w = await startWorld(DESKTOP, { shipped: [dir], leaveOut: ["transcript"] });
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
		const start = join(coding, "first-sends.tsx");
		const at = "const parts =\n\t\t\t\tpayload.files === undefined";
		const source = await readFile(start, "utf8");
		assert.ok(source.includes(at), "the pause's place in the copy");
		await writeFile(start, source.replace(at, `await new Promise((go) => { window.goUpload = go; });\n${at}`));
		const w = await startWorld(DESKTOP, { shipped: [dir, coding], leaveOut: ["transcript", "coding"] });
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

describe("an upload in a session across a plugin apply", { skip: BROWSER_SKIP }, () => {
	const field = "[data-coding-session] [data-message]";
	const upload = `${field} [data-chip-kind="upload"]`;

	/**
	 * A session's composer with `old.txt` (watched in `window.watched`) uploading, its PUT held, the transcript plugin
	 * applied (the code before keeps its try, which the code after can't abort), then its chip removed.
	 */
	async function removedAfterApply(): Promise<{ readonly w: CodingWorld; readonly dir: string }> {
		const dir = join(await mkdtemp(join(tmpdir(), "p4-session-apply-")), "transcript");
		await cp("plugins/transcript", dir, { recursive: true });
		const w = await startWorld(DESKTOP, { shipped: [dir], leaveOut: ["transcript"] });
		const { browser } = w.page;
		await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
		await browser.wait(`${q("[data-coding-session] [data-composer-attach]")} !== null`);
		await browser.settled(field);
		await uploadsIn(browser, "hold");
		const file = plainFile("old.txt", "old");
		await pasteFiles(browser, field, [`(() => { const f = ${file}; window.watched = new WeakRef(f); return f; })()`]);
		await browser.wait("window.heldUploads.length === 1");
		await apply(w, dir);
		await browser.wait(`${count(upload)} === 1`);
		await browser.settled(field);
		for (let press = 0; press < 3; press++)
			for (const type of ["rawKeyDown", "keyUp"] as const)
				await browser.call("Input.dispatchKeyEvent", {
					type,
					key: "Backspace",
					code: "Backspace",
					windowsVirtualKeyCode: 8,
				});
		await browser.wait(`${count(upload)} === 0`);
		return { w, dir };
	}

	for (const sent of [false, true])
		it(`never brings back an upload removed after the apply when its old try answers late${sent ? ", after a send of words" : ""}`, async () => {
			const { w, dir } = await removedAfterApply();
			const { browser } = w.page;
			try {
				if (sent) {
					await browser.type(field, "Only words");
					await browser.click("[data-coding-session] [data-composer-send]");
					await browser.wait(
						`${q("[data-coding-session] [data-transcript-user]")}?.textContent.includes("Only words") === true`,
					);
					// A late progress before the failure.
					await browser.evaluate(
						`window.heldUploads[0].request.upload.onprogress(new ProgressEvent("progress", { loaded: 2 }))`,
					);
				}
				await browser.evaluate(`window.heldUploads[0].request.onerror(new ProgressEvent("error"))`);
				await browser.settled(field);
				assert.equal(
					await browser.evaluate<boolean>(`${q("[data-upload-unheld]")} === null`),
					true,
					"nothing said",
				);
				assert.equal(await browser.evaluate<number>(count(upload)), 0, "no chip back");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
				await rm(dirname(dir), { recursive: true, force: true });
			}
		});

	it("lets go of the file of an upload removed after the apply once its old try lands", async () => {
		const { w, dir } = await removedAfterApply();
		const { browser } = w.page;
		try {
			await browser.evaluate(
				`window.heldUploads[0].request.addEventListener("loadend", (event) => { window.finished = event.target.status; }); window.releaseUploads()`,
			);
			await browser.wait("window.finished === 200");
			await browser.type(field, "another draft");
			await browser.settled(field);
			for (let round = 0; round < 3; round++) await browser.call("HeapProfiler.collectGarbage");
			assert.equal(
				await browser.evaluate<boolean>("window.watched.deref() === undefined"),
				true,
				"its file collected",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await rm(dirname(dir), { recursive: true, force: true });
		}
	});
});

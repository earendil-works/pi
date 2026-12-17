// Files attached on the coding app's start screen before its first message (`start-composer.tsx` with the
// composer's held files, `transcript/uploads.ts`), in a browser at a phone's width and a desktop's: a pasted picture
// and a text file are pending chips, uploading nothing while the location changes (p3's folder to Home); the send makes
// the session at Home, says its wait while the files upload, lands them in the new session's uploads folder, and its
// first message carries them as their mentions, the picture reaching the model as an image block; a file dropped
// anywhere on the start block attaches. A failed upload gives the message and its chips back with Retry, which sends
// into the session the failed try made (one session); one failure answers at once, a sibling still under way aborted.
// Where changed during an upload moves nothing; a removed or sent `File` is collected. The send's attempt across the
// screen closing: `start-send.test.ts`; the kept session: `start-retry.test.ts`; plugin applies: `start-apply.test.ts`.
// Each state's look goes to `SHOTS` (`P4_SHOTS`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { commandRow, pickHome } from "../../../test/page-tools.ts";
import { dragFile, PNG, pasteFiles, plainFile, pngFile, uploadsIn } from "../../../test/page-uploads.ts";
import { eventually } from "../../../test/until.ts";
import {
	BLOCK,
	CHANGE_FOLDER,
	children,
	chip,
	count,
	FIELD,
	locationOf,
	madeSince,
	PICK_FOLDER,
	q,
	SEND,
	SENT,
	sentImage,
	shot,
	startedDraft,
	startWorld,
	uploaded,
} from "./start-attach-world.ts";

describe("files attached on the start screen", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`upload at the first send where its session works, and go with it as their mentions (${form})`, async () => {
			const w = await startWorld(viewport);
			try {
				const { browser } = w.page;
				await uploadsIn(browser, "hold");
				await browser.type(FIELD, "Look at ");
				await pasteFiles(browser, FIELD, [pngFile("screen.png"), plainFile("notes.txt", "0123456789")]);
				await browser.wait(`${count(chip("pending"))} === 2`);
				await browser.wait(
					`[...document.querySelectorAll(${JSON.stringify(chip("pending"))})].some((each) => each.textContent.includes("notes.txt") && each.querySelector("[data-upload-size]")?.textContent === "10 bytes")`,
				);
				await shot(w, "01-pending", form);
				// The location changes after the files are attached: p3's folder to Home.
				await pickHome(browser, PICK_FOLDER);
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${BLOCK} [data-sessions-location]`)})?.textContent.includes("p3") === false`,
				);
				await browser.settled(FIELD);
				assert.equal(await browser.evaluate<number>("window.uploadCount"), 0, "nothing uploaded before the send");
				const before = await children(w, w.p3);
				await browser.click(SEND);
				await browser.wait(`document.querySelector(${JSON.stringify(`${BLOCK} [data-upload-waiting]`)}) !== null`);
				await shot(w, "02-waiting", form);
				const session = await madeSince(w, before);
				assert.equal(
					(await locationOf(w, session))?.folder,
					await realpath(w.page.server.home),
					"made at Home, as chosen at the send",
				);
				await browser.evaluate("window.releaseUploads()");
				const sent = `[data-coding-session] [data-transcript-user] [data-mention-open="pi.files.file"]`;
				await browser.wait(`${count(sent)} === 2`);
				const { folder, names } = await uploaded(w, session);
				assert.equal(names.length, 2, "both files in the new session's uploads");
				const picture = names.find((name) => name.endsWith("-screen.png"));
				assert.ok(picture !== undefined);
				assert.equal((await readFile(join(folder, picture))).toString("base64"), PNG, "landed whole");
				assert.ok(await sentImage(w, session), "the model got the picture");
				await shot(w, "03-sent", form);
				assert.equal(await browser.evaluate<number>("window.uploadCount"), 2, "each file uploaded once");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`give the message back when one fails, and Retry sends into the session already made (${form})`, async () => {
			const w = await startWorld(viewport);
			try {
				const { browser } = w.page;
				await uploadsIn(browser, "fail");
				await browser.type(FIELD, "The log ");
				await pasteFiles(browser, FIELD, [plainFile("crash.log", "panic at 0x0")]);
				await browser.wait(`${count(chip("pending"))} === 1`);
				const before = await children(w, w.p3);
				await browser.click(SEND);
				await browser.wait(`${count(chip("failed"))} === 1`);
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${BLOCK} [data-upload-failed]`)})?.textContent.includes("crash.log didn't upload") === true`,
				);
				await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}).textContent.includes("The log")`);
				await shot(w, "04-failed", form);
				const session = await madeSince(w, before);
				await browser.evaluate(`window.uploadMode = "pass"`);
				await browser.click(`${BLOCK} [data-upload-retry]`);
				await browser.wait(
					`document.querySelector('[data-coding-session] [data-transcript-user] [data-mention-open="pi.files.file"]') !== null`,
				);
				assert.equal((await uploaded(w, session)).names.length, 1, "landed in the session the failed try made");
				assert.deepEqual(await children(w, w.p3), [...before, session], "no second session");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("takes a file dropped anywhere on the start block", async () => {
		const w = await startWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const scrim = "[data-attach-drop-scrim]";
			await dragFile(browser, `${BLOCK} h2`, "dragenter", true);
			await dragFile(browser, `${BLOCK} h2`, "dragover", true);
			await browser.wait(`document.querySelector(${JSON.stringify(`${scrim}[data-shown]`)}) !== null`);
			await shot(w, "05-drop", "desktop");
			await dragFile(browser, `${BLOCK} h2`, "drop", true);
			await browser.wait(`${count(chip("pending"))} === 1`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("gives the message back as soon as one upload failed, a sibling still under way aborted", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			await pasteFiles(browser, FIELD, [plainFile("slow.txt", "held back")]);
			await uploadsIn(browser, "hold");
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 2");
			await browser.evaluate(`window.heldUploads[0].request.onerror(new ProgressEvent("error"))`);
			await browser.wait(`${q("[data-upload-failed]")} !== null`);
			await browser.wait("window.heldUploads[1].request.p4Aborted === true");
			await browser.wait(`${count(chip("pending"))} === 1 && ${count(chip("failed"))} === 1`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("uploads into the session made where Where said at the send, whatever changes during the upload", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.pi);
			await uploadsIn(browser, "hold");
			await browser.click("[data-coding-where]");
			await browser.settled(commandRow("No project"));
			await browser.click(commandRow("No project"));
			// No project, a scratch folder: Where's trigger says "without a project", no pill of its own.
			await browser.wait(`${q(`[data-coding-where="${w.pi}"] [data-coding-start-scratch]`)} !== null`);
			await browser.settled(FIELD);
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 1");
			const session = await eventually(
				() => children(w, w.pi),
				(rows) => rows.length === before.length + 1,
			).then((rows) => rows.find((each) => !before.includes(each)) as SessionId);
			await browser.click("[data-coding-where]");
			await browser.settled(commandRow("p3"));
			await browser.click(commandRow("p3"));
			// p3 again: its own folder, "Change folder" beside it.
			await browser.wait(`${q(CHANGE_FOLDER)} !== null`);
			await browser.evaluate("window.releaseUploads()");
			await browser.wait(`${count(SENT)} === 1`);
			assert.equal((await uploaded(w, session)).names.length, 1);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("lets a removed or sent File be collected", async () => {
		const w = await startWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const file = `(() => { const f = ${plainFile("watch.txt", "x")}; window.watch = new WeakRef(f); return f; })()`;
			await pasteFiles(browser, FIELD, [file]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			for (let press = 0; press < 3; press++)
				for (const type of ["rawKeyDown", "keyUp"] as const)
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "Backspace",
						code: "Backspace",
						windowsVirtualKeyCode: 8,
					});
			await browser.wait(`${count(chip("pending"))} === 0`);
			await browser.call("HeapProfiler.collectGarbage");
			assert.equal(
				await browser.evaluate<boolean>("window.watch.deref() === undefined"),
				true,
				"removed: collected",
			);
			await pasteFiles(browser, FIELD, [file]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await browser.click(SEND);
			await browser.wait(`${count(SENT)} === 1`);
			await browser.call("HeapProfiler.collectGarbage");
			assert.equal(await browser.evaluate<boolean>("window.watch.deref() === undefined"), true, "sent: collected");
		} finally {
			await w.close();
		}
	});
});

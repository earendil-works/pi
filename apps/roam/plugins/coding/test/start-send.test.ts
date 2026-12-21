// The start screen's first send holding files, handed over to its session once made (`start-composer.tsx`, the
// transcript's `handed-sends.tsx`), in a browser: leaving while the session is made still uploads the files there and
// sends the message, nothing given back and nothing opened; once made, the session opens at once, the message shown in
// its transcript while its files upload, and sent once they landed; a failed upload puts the message back into the
// session's composer, its Retry that composer's; a message the session's composer sends while the first one's files
// upload goes after it. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { gatedFrames, gateFrames, releaseFrames } from "../../../test/page-tools.ts";
import { uploadsIn } from "../../../test/page-uploads.ts";
import { eventually } from "../../../test/until.ts";
import {
	children,
	chip,
	count,
	FIELD,
	inputArrived,
	madeSince,
	q,
	SEND,
	SENT,
	SHOWN,
	startedDraft,
	uploaded,
} from "./start-attach-world.ts";

/** The session shown, its composer's field, Send and the messages in its transcript. */
const SESSION = "[data-coding-session]";
const SESSION_FIELD = `${SESSION} [data-composer] [data-message]`;
const SESSION_SEND = `${SESSION} [data-composer] [data-composer-send]`;
const USER = `${SESSION} [data-transcript-user]`;
/** The message on its way (a handed send's row), not yet in the conversation. */
const HANDED = `${SESSION} [data-transcript-handed-row]`;

describe("a first send holding files, handed over to its session once made", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`sends the message when the screen closes while the session is made, its files uploaded there (${form})`, async () => {
			const w = await startedDraft(viewport);
			try {
				const { browser } = w.page;
				const before = await children(w, w.p3);
				await uploadsIn(browser, "hold");
				await gateFrames(w.page, "");
				await browser.click(SEND);
				await gatedFrames(w.page);
				await browser.forward();
				await browser.wait(`${q("[data-coding-place-settings]")} !== null`);
				const path = await browser.evaluate<string>("location.pathname + location.search");
				await releaseFrames(w.page);
				const session = await madeSince(w, before);
				// The file uploads into the session made while the screen is closed.
				await browser.wait("window.heldUploads.length === 1");
				await browser.evaluate("window.releaseUploads()");
				await eventually(
					() => uploaded(w, session),
					({ names }) => names.length === 1,
				);
				assert.ok(await inputArrived(w, session), "the message sent");
				assert.equal(
					await browser.evaluate<string>("location.pathname + location.search"),
					path,
					"the closed screen opens nothing",
				);
				// Back on the start screen: nothing given back, nothing said.
				await browser.back();
				await browser.wait(`${q(FIELD)} !== null && ${q(SHOWN)} !== null`);
				await browser.settled(FIELD);
				assert.equal(await browser.evaluate<number>(count(chip("pending"))), 0, "the message not given back");
				await w.page.open(w.at([w.pi, w.p3, session]));
				await browser.wait(`${count(SENT)} === 1`);
				assert.deepEqual(await children(w, w.p3), [...before, session], "one session");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`opens the session at once, the message on its way in it while its file uploads (${form})`, async () => {
			const w = await startedDraft(viewport);
			try {
				const { browser } = w.page;
				const before = await children(w, w.p3);
				await uploadsIn(browser, "hold");
				await browser.click(SEND);
				// Shown in the session before its file landed: the start screen gone, the message said to upload.
				await browser.wait(`${q(SESSION)}?.textContent.includes("Uploading files…") === true`);
				await browser.wait(`${q(SESSION)}.textContent.includes("send me")`);
				assert.equal(await browser.evaluate<boolean>(`${q(FIELD)} === null`), true, "the start screen gone");
				await browser.wait("window.heldUploads.length === 1");
				const session = await madeSince(w, before);
				await browser.evaluate("window.releaseUploads()");
				await browser.wait(`${count(SENT)} === 1`);
				await browser.wait(`${q(SESSION)}.textContent.includes("Uploading files…") === false`);
				assert.equal((await uploaded(w, session)).names.length, 1, "into the session made");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("puts the message back into the session's composer when its upload fails, its Retry and Send there", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "fail");
			await browser.click(SEND);
			const failed = `${SESSION_FIELD} [data-chip-kind="upload"][data-upload="failed"]`;
			await browser.wait(`${count(failed)} === 1`);
			await browser.wait(`${q(SESSION_FIELD)}.textContent.includes("send me")`);
			await browser.wait(
				`${q(`${SESSION} [data-upload-failed]`)}?.textContent.includes("keep.txt didn't upload") === true`,
			);
			const session = await madeSince(w, before);
			await browser.evaluate(`window.uploadMode = "pass"`);
			await browser.click(`${SESSION} [data-upload-retry]`);
			await browser.wait(`${count(`${SESSION_FIELD} [data-chip-kind="upload"]`)} === 0`);
			await browser.click(SESSION_SEND);
			await browser.wait(`${count(SENT)} === 1`);
			assert.equal((await uploaded(w, session)).names.length, 1, "landed in the session made");
			assert.deepEqual(await children(w, w.p3), [...before, session], "no second session");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("sends a message of the session's composer after the first one, whose file still uploads", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "hold");
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 1");
			const session = await madeSince(w, before);
			await browser.wait(`${q(SESSION_FIELD)} !== null`);
			await browser.settled(SESSION_FIELD);
			await browser.type(SESSION_FIELD, "and this too");
			await browser.click(SESSION_SEND);
			await browser.settled(SESSION_FIELD);
			// Only the first one shows, on its way: the second waits for it in the page.
			assert.equal(
				await browser.evaluate<number>(count(USER)),
				1,
				"nothing sent while the first one's file uploads",
			);
			assert.equal(await browser.evaluate<number>(count(HANDED)), 1, "the first one on its way");
			await browser.evaluate("window.releaseUploads()");
			await browser.wait(`${count(USER)} === 2 && ${count(HANDED)} === 0`);
			const said = await browser.evaluate<string[]>(
				`[...document.querySelectorAll(${JSON.stringify(USER)})].map((each) => each.textContent)`,
			);
			assert.match(said[0]!, /send me/, "the first one first");
			assert.match(said[1]!, /and this too/);
			assert.ok(await inputArrived(w, session));
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

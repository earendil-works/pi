// The start screen's first send holding files owns its attempt from the press (`start-composer.tsx`), in a browser:
// leaving while the session is made gives the message back (the session kept for the retry, the next send going there);
// leaving while the message is out lets its answer decide (never sent and given back, the closed screen opening
// nothing); a session removed while its files upload is replaced by a fresh one, also after a failed retry; a text send
// overtaking a file send leaves the file send to retry into its own session. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { gatedFrames, gateFrames, heldFrames, releaseFrames } from "../../../test/page-tools.ts";
import { uploadsIn } from "../../../test/page-uploads.ts";
import { eventually } from "../../../test/until.ts";
import {
	BLOCK,
	children,
	chip,
	count,
	FIELD,
	leaveAndReturn,
	madeSince,
	q,
	SEND,
	SENT,
	SHOWN,
	startedDraft,
	uploaded,
} from "./start-attach-world.ts";

describe("a first send holding files, owned from the press", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`gives the message back when the screen closes while the session is made, the session kept (${form})`, async () => {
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
				await releaseFrames(w.page);
				const session = await madeSince(w, before);
				await browser.back();
				await browser.wait(`${q(FIELD)} !== null && ${q(SHOWN)} !== null`);
				await browser.wait(`${count(chip("pending"))} === 1`);
				await browser.wait(`${q(FIELD)}.textContent.includes("send me")`);
				await browser.wait(`${q(BLOCK)}.textContent.includes("couldn't be sent")`);
				await browser.wait(`${q("[data-upload-waiting]")} === null`);
				assert.equal(await browser.evaluate<number>("window.uploadCount"), 0, "nothing uploaded");
				// The next send goes into the session kept, its location shown meanwhile.
				await browser.wait(`${q("[data-composer-state]")}?.textContent.includes("already started") === true`);
				await browser.evaluate(`window.uploadMode = "pass"`);
				await browser.settled(FIELD);
				await browser.click(SEND);
				await browser.wait(`${count(SENT)} === 1`);
				assert.deepEqual(await children(w, w.p3), [...before, session], "no second session");
				assert.equal((await uploaded(w, session)).names.length, 1);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`leaves a message already out to its answer when the screen closes: never sent and given back (${form})`, async () => {
			const w = await startedDraft(viewport);
			try {
				const { browser } = w.page;
				const before = await children(w, w.p3);
				await uploadsIn(browser, "hold");
				await browser.click(SEND);
				await browser.wait("window.heldUploads.length === 1");
				const session = await madeSince(w, before);
				await gateFrames(w.page, "");
				await browser.evaluate("window.releaseUploads()");
				// The submit is out: its call held back.
				await eventually(
					() => heldFrames(w.page),
					(frames) => frames.some((frame) => frame.kind === "call"),
				);
				const path = await browser.evaluate<string>("location.pathname + location.search");
				await leaveAndReturn(w);
				await releaseFrames(w.page);
				await eventually(
					() => uploaded(w, session),
					({ names }) => names.length === 1,
				);
				await browser.wait(`${q("[data-upload-waiting]")} === null`);
				await browser.settled(FIELD);
				assert.equal(await browser.evaluate<number>(count(chip("pending"))), 0, "the message not given back");
				assert.equal(
					await browser.evaluate<string>("location.pathname + location.search"),
					path,
					"the closed screen opens nothing",
				);
				await w.page.open(w.at([w.pi, w.p3, session]));
				await browser.wait(`${count(SENT)} === 1`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("makes a fresh session when the one its files upload to is removed, and again after a failed retry", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "hold");
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 1");
			const first = await madeSince(w, before);
			await w.store((store, ctx) => store.removeWorkspace({ workspace: first }, ctx));
			await browser.wait(`${q("[data-upload-waiting]")} === null && ${count(chip("pending"))} === 1`);
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 2");
			await browser.evaluate(`window.heldUploads[1].request.onerror(new ProgressEvent("error"))`);
			await browser.wait(`${count(chip("failed"))} === 1`);
			const retried = await madeSince(w, before);
			await browser.click("[data-upload-retry]");
			await browser.wait("window.heldUploads.length === 3");
			await w.store((store, ctx) => store.removeWorkspace({ workspace: retried }, ctx));
			const fresh = await eventually(
				() => children(w, w.p3),
				(rows) => rows.some((each) => !before.includes(each) && each !== retried),
			).then((rows) => rows.find((each) => !before.includes(each) && each !== retried) as SessionId);
			await browser.wait("window.heldUploads.length === 4");
			await browser.evaluate("window.releaseUploads()");
			await browser.wait(`${count(SENT)} === 1`);
			assert.deepEqual((await uploaded(w, fresh)).names.length, 1, "the file in the fresh session");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("leaves a file send overtaken by a text send to retry into its own session", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "hold");
			await browser.click(SEND);
			await browser.wait("window.heldUploads.length === 1");
			const session = await madeSince(w, before);
			await browser.type(FIELD, "overtakes");
			await browser.click(SEND);
			await browser.wait(
				`${q("[data-coding-session] [data-transcript-user]")}?.textContent.includes("overtakes") === true`,
			);
			await browser.back();
			await browser.wait(`${q(FIELD)} !== null && ${q(SHOWN)} !== null`);
			await browser.settled(FIELD);
			await browser.wait(`${count(chip("pending"))} === 1`);
			const after = await children(w, w.p3);
			await browser.evaluate("window.releaseUploads()");
			await browser.click(SEND);
			await browser.wait(`${count(SENT)} === 1`);
			assert.equal((await uploaded(w, session)).names.length, 1, "into the session its first try made");
			assert.deepEqual(await children(w, w.p3), after, "no other session");
		} finally {
			await w.close();
		}
	});
});

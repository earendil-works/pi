// The session a failed first message made, kept for the next send (`start-composer.tsx`: one session per start, and
// what the screen shows is where the files go), in a browser: its location shown read only with a state saying the
// next send goes there, files added since going there too; gone during the retry, the session made in its stead
// works where the screen showed (Home, not the picker's own p3); gone before the retry, the picker comes back and
// the promise goes. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { pickHome } from "../../../test/page-tools.ts";
import { pasteFiles, plainFile, uploadsIn } from "../../../test/page-uploads.ts";
import { eventually } from "../../../test/until.ts";
import {
	BLOCK,
	children,
	chip,
	count,
	FIELD,
	LOCATION,
	locationOf,
	madeSince,
	PICK_FOLDER,
	q,
	SEND,
	SENT,
	shot,
	startedDraft,
	uploaded,
} from "./start-attach-world.ts";

describe("a retry into the kept session", { skip: BROWSER_SKIP }, () => {
	it("shows the kept session's location read only after a failure: files added since go there too", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "fail");
			await browser.click(SEND);
			await browser.wait(`${count(chip("failed"))} === 1`);
			const session = await madeSince(w, before);
			await browser.wait(`${q("[data-composer-state]")}?.textContent.includes("already started") === true`);
			await browser.wait(`${q(`${BLOCK} [data-sessions-location-words]`)}?.textContent.includes("p3") === true`);
			assert.equal(await browser.evaluate<boolean>(`${q(LOCATION)} === null`), true, "read only: no picker");
			await shot(w, "06-kept-location", "desktop");
			await pasteFiles(browser, FIELD, [plainFile("added.txt", "added since")]);
			await browser.wait(`${count(chip("pending"))} === 1`);
			await browser.evaluate(`window.uploadMode = "pass"`);
			await browser.click("[data-upload-retry]");
			await browser.wait(`${count(SENT)} === 2`);
			assert.equal((await uploaded(w, session)).names.length, 2, "both files in the kept session");
			assert.deepEqual(await children(w, w.p3), [...before, session], "one session");
			assert.equal((await locationOf(w, session))?.folder, join(await realpath(w.page.server.home), "p3"));
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("makes the session in its stead where the screen shows when the kept one goes during the retry", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "fail");
			await pickHome(browser, PICK_FOLDER);
			await browser.wait(`${q(LOCATION)}?.textContent.includes("p3") === false`);
			await browser.settled(FIELD);
			await browser.click(SEND);
			await browser.wait(`${count(chip("failed"))} === 1`);
			const kept = await madeSince(w, before);
			// The picker's menu took its own history entry, Forward's with it: the screen is left by Pi's Settings link.
			await browser.click('[data-coding-pi-settings="off"]');
			await browser.wait(`${q("[data-coding-place-settings]")} !== null`);
			await browser.back();
			await browser.wait(`${q(FIELD)} !== null`);
			await browser.settled(FIELD);
			// The picker's own state is the project's folder again; the screen shows the kept session's Home.
			await browser.wait(`${q(`${BLOCK} [data-sessions-location-words]`)}?.textContent.includes("p3") === false`);
			await browser.evaluate(`window.uploadMode = "hold"`);
			await browser.click("[data-upload-retry]");
			await browser.wait("window.heldUploads.length === 1");
			await w.store((store, ctx) => store.removeWorkspace({ workspace: kept }, ctx));
			await browser.wait("window.heldUploads.length === 2");
			const fresh = await eventually(
				() => children(w, w.p3),
				(rows) => rows.some((each) => !before.includes(each) && each !== kept),
			).then((rows) => rows.find((each) => !before.includes(each) && each !== kept) as SessionId);
			assert.equal(
				(await locationOf(w, fresh))?.folder,
				await realpath(w.page.server.home),
				"made at Home, as the screen showed",
			);
			await browser.evaluate("window.releaseUploads()");
			await browser.wait(`${count(SENT)} === 1`);
			assert.equal((await uploaded(w, fresh)).names.length, 1);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("lets the kept session go when it is gone before the retry: the picker back, no promise of it", async () => {
		const w = await startedDraft(DESKTOP);
		try {
			const { browser } = w.page;
			const before = await children(w, w.p3);
			await uploadsIn(browser, "fail");
			await browser.click(SEND);
			await browser.wait(`${count(chip("failed"))} === 1`);
			const kept = await madeSince(w, before);
			await browser.wait(`${q("[data-composer-state]")} !== null`);
			await w.store((store, ctx) => store.removeWorkspace({ workspace: kept }, ctx));
			await browser.wait(`${q(PICK_FOLDER)} !== null && ${q("[data-composer-state]")} === null`);
			await browser.settled(FIELD);
			await browser.evaluate(`window.uploadMode = "pass"`);
			await browser.click("[data-upload-retry]");
			await browser.wait(`${count(SENT)} === 1`);
			const fresh = (await children(w, w.p3)).find((each) => !before.includes(each)) as SessionId;
			assert.notEqual(fresh, kept, "a fresh session");
			assert.equal((await uploaded(w, fresh)).names.length, 1);
		} finally {
			await w.close();
		}
	});
});

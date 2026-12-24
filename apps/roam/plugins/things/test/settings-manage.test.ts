// A workspace's Settings face's place-wide parts (`workspace-settings.tsx`; target §20) in a browser, on the real
// store: Delete behind its question, then the place above shows; Pi's This Pi for its owners alone, and no Move,
// Archive or Delete at Pi. Each object the face reads held once (counted from the frames the page sends): in a component
// test (`settings-manage.component.test.tsx`, ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE, inPi } from "./share-page.ts";

describe("a workspace's Settings: Delete and This Pi", { skip: BROWSER_SKIP }, () => {
	it("a workspace's Delete asks first, then the place above shows", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await inPi(w);
			await w.probe("settings");
			await press(w, "[data-things-delete-place]");
			await w.page.browser.settled("[data-things-delete-place-confirm]");
			await press(w, "[data-things-delete-place-confirm] [data-things-confirm-go]");
			await w.page.browser.wait(`!location.pathname.includes(${JSON.stringify(w.team)})`);
			const left = await w.store(async (store, ctx) => ((await store.workspace(w.team, ctx)) === undefined ? 0 : 1));
			assert.equal(left, 0, "deleted");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Pi's face: This Pi for its owners alone; no Move, Archive or Delete there", async () => {
		const owner = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			await owner.probe("settings", { w: owner.pi });
			for (const row of [
				"[data-things-all-people-open]",
				"[data-things-all-groups-open]",
				"[data-things-all-links-open]",
			])
				await owner.shows(`[data-things-this-pi] ${row}`);
			await owner.shows(`${FACE} [data-things-manage]`);
			assert.ok(await owner.gone("[data-things-start-app], [data-start-app]"), "Start app moved to Preferences");
			for (const absent of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
				assert.ok(await owner.gone(absent), absent);
			assert.deepEqual(owner.page.browser.errors, []);
		} finally {
			await owner.close();
		}
		const editor = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await inPi(editor);
			await editor.probe("settings", { w: editor.pi });
			await editor.shows(`${FACE} [data-things-manage]`);
			assert.ok(await editor.gone("[data-things-this-pi]"), "This Pi is its owners'");
		} finally {
			await editor.close();
		}
	});
});

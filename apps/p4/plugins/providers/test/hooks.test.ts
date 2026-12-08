// The page's model hooks (`contract.web.ts`) in a browser on the real server: `useNewSessionModels(workspace)` answers
// the rows of the model providers a new session's agents there get, once complete; two components asking share one
// hold per provider for the page (the page's frames counted); `useSessionModels` of a session that lets the person in
// on nothing answers `undefined` (denied). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE } from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";

const PICKER_PAGE = fileURLToPath(new URL("../../../test/plugins/providers-picker/", import.meta.url));

describe("the model hooks", { skip: BROWSER_SKIP }, () => {
	it("answer a workspace's rows once complete, one hold per provider for the page; a denied session's undefined", async () => {
		let pi = PI_WORKSPACE;
		const page = await openPage(
			{
				plugins: [PICKER_PAGE, TEST_MODEL_PROVIDER],
				// Super Admin and Home left out; the picker page named by `?app=` (the coding app, a global app first in plugin
				// order, is home's where no default is set).
				leaveOut: ["admin", "home"],
				viewport: DESKTOP,
				as: async (server, ctx) => {
					pi = await server.host.root(async (rctx) => (await rctx.get(Things, {})).pi({}, rctx), ctx);
					return person(server, { name: "Ann", in: [pi] }, ctx);
				},
			},
			context,
		);
		try {
			const thing = await testModelProvider(page.server, { workspace: pi, by: page.as }, context);
			await recordFrames(page);
			await page.open("/?app=p4-providers-picker.home");
			await page.browser.evaluate(
				`localStorage.setItem("providers-picker.hooks", ${JSON.stringify(JSON.stringify({ workspace: pi, session: "no-such-session" }))})`,
			);
			await page.browser.reload();
			const ROWS = JSON.stringify([["faux-1", "faux-thinking"]]);
			for (const id of ["one", "two"])
				await page.browser.wait(
					`document.querySelector('[data-rows="${id}"]')?.textContent === ${JSON.stringify(ROWS)}`,
				);
			assert.equal(await page.browser.text(`[data-rows="session"]`), "undefined");
			const holds = (await sentHolds(page)).filter(
				({ contract }) => contract === "pi.providers.model-provider-models",
			);
			assert.deepEqual(
				holds.map(({ params }) => JSON.parse(params).provider),
				[thing],
			);
		} finally {
			await page.close(context);
		}
	});
});

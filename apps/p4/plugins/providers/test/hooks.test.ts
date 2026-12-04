// The page's model hooks (`contract.web.ts`) in a browser on the real server: `useNewSessionModels(workspace)` answers
// the rows of the model providers a new session's agents there get, once complete; two components asking share one
// hold per provider for the page (the page's frames counted); `useSessionModels` of a session that lets the person in
// on nothing answers `undefined` (denied). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";

const PICKER_PAGE = fileURLToPath(new URL("../../../test/plugins/providers-picker/", import.meta.url));

describe("the model hooks", { skip: BROWSER_SKIP }, () => {
	it("answer a workspace's rows once complete, one hold per provider for the page; a denied session's undefined", async () => {
		let pi = "";
		const page = await openPage(
			{
				plugins: [PICKER_PAGE, TEST_MODEL_PROVIDER],
				// Super Admin and Home left out: home draws the picker page, the tests' one global app.
				leaveOut: ["admin", "home"],
				viewport: DESKTOP,
				as: (server, ctx) =>
					server.host.root(async (rctx) => {
						const store = await rctx.get(ThingsStore, {});
						pi = (await store.workspaces.children.page({ parent: "" }, 1, rctx)).items[0]!.workspace;
						const id = await store.createPerson(
							{ name: "Ann", madeBy: { kind: "plugin", plugin: "test" } },
							rctx,
						);
						await store.putParty(
							{
								workspace: pi,
								party: { kind: "person", person: id },
								source: { kind: "plugin", plugin: "test" },
							},
							rctx,
						);
						return { kind: "person", id, name: "Ann" };
					}, ctx),
			},
			context,
		);
		try {
			const thing = await testModelProvider(page.server, { workspace: pi, by: page.as }, context);
			await recordFrames(page);
			await page.open("/");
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
			const holds = (await sentHolds(page)).filter(({ contract }) => contract === "providers.model-provider-models");
			assert.deepEqual(
				holds.map(({ params }) => JSON.parse(params).provider),
				[thing],
			);
		} finally {
			await page.close(context);
		}
	});
});

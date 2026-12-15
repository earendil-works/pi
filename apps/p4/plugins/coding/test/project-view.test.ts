// The project kind's own view (`project-screen.tsx`, `ProjectView`), in a browser: a project inside a workspace,
// where no app draws it (Pi opening with nothing), shows its view by the order (the start composer, a new session's
// folder the project's, from its Defaults); in the coding app the same view is hosted under the app's header. Desktop.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, Place } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { homeFolder } from "../../../test/home-folder.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { Project } from "../contract.ts";

describe("the project's own view", { skip: BROWSER_SKIP }, () => {
	it("draws a project in a workspace by the view order, and hosted in the coding app (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner");
		try {
			const { browser } = w.page;
			const webFolder = await homeFolder(w.page.server, "srv/web");
			const [family, web] = await w.store(async (store, ctx) => {
				const plain = await store.makeWorkspace(
					{ kind: Place.name, workspace: w.pi, name: "Family", input: {}, by: BY },
					ctx,
				);
				const project = await store.makeWorkspace(
					{ kind: Project.name, workspace: plain, name: "Web", input: { folder: webFolder }, by: BY },
					ctx,
				);
				// The owner turned Pi's Opens with off: no app holds from above.
				await store.setOpensWith({ workspace: w.pi, opensWith: null }, ctx);
				return [plain, project];
			});
			await w.page.open(pathTo([w.pi, family, web]));
			await browser.wait(`document.querySelector('[data-coding-project="${web}"]') !== null`);
			assert.ok(
				await browser.evaluate<boolean>(`document.querySelector("[data-coding-hosted]") === null`),
				"no app",
			);
			// Its start composer: a new session there works in the project's folder; Where offers it and below.
			await browser.wait(
				`document.querySelector('[data-coding-project="${web}"] [data-sessions-location]')?.textContent.startsWith("web on ") === true`,
			);
			// In the coding app (named by the address): hosted under its header.
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector('[data-coding-hosted] [data-coding-project="${w.p3}"]') !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

// The current Pi's Start app row follows ownership live and lets an owner replace a missing app.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DefaultApp, type ViewId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import testHome from "../../../test/plugins/test-home/web.tsx";
import testTiles from "../../../test/plugins/test-tiles/web.tsx";
import { present, worldPage } from "../../../test/world-page.tsx";
import { CHROME, meOver, Root } from "./chrome-world.tsx";

const LAUNCHER = ids.view("roam-test-home.launcher");
const TILES = ids.view("roam-test-tiles.app");
const START = "[data-preferences] [data-start-app]";
const PICK = `[data-pick-option="${TILES}"]`;

/** The person's Preferences over home on a Pi with two apps, its default app `defaultApp`; an owner or a member. */
async function open(owner: boolean, defaultApp: ViewId): Promise<ComponentPage> {
	const { page } = await worldPage(
		{
			as: owner ? "owner" : "viewer",
			builtIns: CHROME,
			facets: [
				{ name: "roam-test-home", facet: testHome },
				{ name: "roam-test-tiles", facet: testTiles },
			],
		},
		async ({ things }) => {
			await things.setDefaultApp({ app: defaultApp });
			return { address: meOver("/", "preferences") };
		},
	);
	page.render(<Root />);
	return page;
}

describe("the current Pi's Start app in Preferences", () => {
	it("shows nothing for a member and closes the dropdown when ownership is removed", async () => {
		const page = await open(false, LAUNCHER);
		await page.screen.findByText("Appearance");
		await page.loaded();
		assert.ok(document.querySelector(START) === null);

		await page.things.setOwner({ person: page.person, owner: true });
		await page.user.click(await present(START));
		await present(PICK);
		await page.things.setOwner({ person: page.person, owner: false });
		await waitFor(() => assert.ok(document.querySelector(START) === null && document.querySelector(PICK) === null));
		await present("[data-preferences]");
	});

	it("shows a placeholder for a missing app and lets the owner pick a replacement", async () => {
		const page = await open(true, ids.view("roam-test.missing"));
		const choice = await present(START);
		await waitFor(() =>
			assert.equal(
				choice.textContent,
				"Start appThe app everyone lands on by defaultChoose an app",
				"the placeholder",
			),
		);
		await page.user.click(choice);
		await present(PICK);
		assert.deepEqual(
			[...document.querySelectorAll("[data-pick-option]")].map((option) => option.textContent),
			["Launcher", "Tiles"],
			"the placeholder no choice of its own",
		);
		await page.user.click(await present(PICK));
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.filter(({ contract }) => contract === DefaultApp.name),
				[{ contract: DefaultApp.name, params: {}, method: "setApp", args: [{ app: TILES }] }],
			),
		);
		// The server has it: the row draws what the Pi's default app is.
		await waitFor(() =>
			assert.equal(
				document.querySelector(START)?.textContent,
				"Start appThe app everyone lands on by defaultTiles",
				"the app picked",
			),
		);
	});
});

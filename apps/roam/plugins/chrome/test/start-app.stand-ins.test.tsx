// The current Pi's Start app row follows ownership live and lets an owner replace a missing app.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, DefaultApp, type PiPersonRow, type ViewId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInAnswers } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { meOver } from "../../../test/page-tools.ts";
import testHome from "../../../test/plugins/test-home/web.tsx";
import testTiles from "../../../test/plugins/test-tiles/web.tsx";
import { Root } from "./chrome-stand-ins.tsx";

const anna = ids.person("anna");
const LAUNCHER = ids.view("roam-test-home.launcher");
const TILES = ids.view("roam-test-tiles.app");
const START = "[data-preferences] [data-start-app]";
const PICK = `[data-pick-option="${TILES}"]`;

describe("the current Pi's Start app in Preferences", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	async function open(owner: boolean, defaultApp: ViewId, answers?: StandInAnswers) {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner },
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				defaultApp,
				builtIns: ["chrome", "things", "layout", "preferences"],
				facets: [
					{ name: "roam-test-home", facet: testHome },
					{ name: "roam-test-tiles", facet: testTiles },
				],
				address: meOver("/", "preferences"),
				answers,
			},
			context,
		);
		page.render(<Root />);
		return page;
	}

	it("shows nothing for a member and closes the dropdown when ownership is removed", async () => {
		const opened = await open(false, LAUNCHER);
		await opened.screen.findByText("Appearance");
		assert.ok(document.querySelector(START) === null);

		const annaRow: PiPersonRow = {
			person: anna,
			name: "Anna",
			owner: true,
			machineOwner: false,
			firstRole: null,
			roleCount: 0,
		};
		opened.behavior.setPiPeople([annaRow]);
		await opened.user.click(await present(START));
		await present(PICK);
		opened.behavior.setPiPeople([{ ...annaRow, owner: false }]);
		await waitFor(() => assert.ok(document.querySelector(START) === null && document.querySelector(PICK) === null));
		await present("[data-preferences]");
	});

	it("shows a placeholder for a missing app and lets the owner pick a replacement", async () => {
		const opened = await open(true, ids.view("roam-test.missing"), ({ method }) =>
			method === "setApp" ? null : undefined,
		);
		const choice = await present(START);
		await waitFor(() =>
			assert.equal(
				choice.textContent,
				"Start appThe app everyone lands on by defaultChoose an app",
				"the placeholder",
			),
		);
		await opened.user.click(choice);
		await present(PICK);
		assert.deepEqual(
			[...document.querySelectorAll("[data-pick-option]")].map((option) => option.textContent),
			["Launcher", "Tiles"],
			"the placeholder no choice of its own",
		);
		await opened.user.click(await present(PICK));
		await waitFor(() =>
			assert.deepEqual(
				opened.log.calls.filter(({ contract }) => contract === DefaultApp.name),
				[{ contract: DefaultApp.name, params: {}, method: "setApp", args: { app: TILES } }],
			),
		);
	});
});

/** Waits for the row, its option or the Preferences pane to draw. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, selector);
		return element;
	});
}

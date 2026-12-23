// What the config files fix on a seeded kind's thing (`file-policy-lines.tsx`, target §4 "Device policy: a seeded
// kind's values and locks", §18) in a page (`things-page.tsx`: the things probe; the prompt plugin's
// AGENTS.md files as the seeded kind, the files real ones), at both widths: the seed of a locked kind seen from Team has
// the 🔒 line worded by the lock's layer and no Hide switch, its row's sheet neither Hide nor a hide note; the seed with
// unlocked values from a file has the hint naming them, and its Hide switch.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { piFile } from "../../../test/things/config.node.ts";
import { absent, present, thingsPage } from "./things-page.tsx";

/** A `pi.json` that sets every one of the AGENTS.md files' values and locks them. */
const LOCKED = {
	kinds: {
		[AgentsFilesKind.name]: {
			value: { serverGlobal: true, machineGlobal: true, workingFolder: true },
			lock: true,
		},
	},
};

/** The probe `probe` at Team, whose Editor (Hide there) is in Pi too, on Pi's AGENTS.md files, this Pi's `pi.json` read. */
const opened = (probe: string, piJson: object, viewport: Viewport) =>
	thingsPage(
		{ viewport, builtIns: ["prompt", "mentions", "transcript", "preferences"] },
		async ({ pi, things, role }) => {
			await role(pi, "viewer");
			const files = (await things.placesIn(pi)).find(({ kind }) => kind === AgentsFilesKind.name)!.thing;
			await piFile("pi.json", piJson);
			return { probe, params: { t: files }, files };
		},
	);

describe("a seeded kind's thing the config files fix", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`has the lock's line by its layer and no Hide on its face from Team (${form})`, async () => {
			await opened("settings-thing", LOCKED, viewport);
			const line = await present("[data-things-policy-line]");
			assert.deepEqual([line.getAttribute("data-things-policy-line"), line.textContent], ["pi", "Set in pi.json"]);
			await present("[data-things-where-it-lives]");
			assert.ok(absent("[data-things-hide]"), "no Hide on a lock's seed");
			// The administrator's lock too: the stronger layer.
			await devicePolicy("pi.json", LOCKED);
			await waitFor(() =>
				assert.equal(document.querySelector("[data-things-policy-line]")?.textContent, "Set by device policy"),
			);
		});

		it(`offers no Hide in its row's sheet, nor a hide note (${form})`, async () => {
			const { page, go, files } = await opened("settings-thing", LOCKED, viewport);
			// The lock is in force once its face has the line.
			await present("[data-things-policy-line]");
			await go({ probe: "settings" });
			await page.user.click(await present(`[data-things-row-more="${files}"]`));
			const sheet = await present(`[data-things-thing-sheet="${files}"]`);
			assert.ok(sheet.querySelector("[data-things-row-hide]") === null, "no Hide here");
			assert.ok(!(sheet.textContent ?? "").includes("Disabled here"), "no hide note");
		});

		it(`names the unlocked values a file sets, its Hide switch kept (${form})`, async () => {
			const set = { [AgentsFilesKind.name]: { value: { serverGlobal: false, workingFolder: true } } };
			const { files } = await opened("settings-thing", { kinds: set }, viewport);
			await waitFor(() =>
				assert.equal(
					document.querySelector('[data-things-policy-defaults="pi"]')?.textContent,
					"Default from pi.json: serverGlobal and workingFolder",
				),
			);
			await present(`[data-things-hide="${files}"]`);
			assert.ok(absent("[data-things-policy-line]"), "no lock line");
		});
	}
});

// What the Plugins page (`plugins-page.tsx`) says a restart is needed for, in a page of its own on a real server under a
// supervisor, over a plugin root of the case's (`plugins-root-supervised.ts`): an install only a restart loads and a
// change of the device policy, each listed apart in What changed's sheet, which goes with its history entry once no
// reason is left; a problem in the device policy says the next start would refuse, and no Restart is offered, its confirm
// withdrawn; the last apply's sheet says which installs it left. An edited base file: `plugins-restart.test.ts`.
// roam-test: server plugins/chrome/test/plugins-root-supervised.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { back, gone, present } from "../../../test/world-page.tsx";
import { pluginsApp } from "./plugins-app.tsx";
import { applied, dependencyUpdated, nativeSource, nothingToApply, pairSource } from "./plugins-case.node.ts";

/** A device policy a restart would bring in: it denies a plugin. */
const DENIES = { plugins: { deny: ["acme.polls"] } };

/** One no start takes: a plugin both required and denied. */
const INVALID = { plugins: { required: ["pi.ssh"], deny: ["pi.ssh"] } };

const GO = "[data-chrome-plugins-restart-go]";
const NEEDED = "[data-chrome-plugins-restart-row]";
const CONFIRM = "[data-chrome-plugins-restart-confirm]";
const SHEET = "[data-chrome-plugins-restart-sheet]";

/** Opens What changed's sheet from its "Restart needed" row: what it says a restart loads. */
async function restartSheet(page: ComponentPage): Promise<string> {
	await page.loaded();
	await page.user.click(await present(NEEDED));
	return (await present(SHEET)).textContent ?? "";
}

describe("the owner's Plugins page", () => {
	it("needs a restart for an install only a restart loads, for the device policy, and for both, each listed apart", async () => {
		const native = await nativeSource();
		const page = await pluginsApp();
		await present("[data-chrome-plugins-list]");
		await devicePolicy("pi.json", DENIES);
		await present(GO);
		const device = /Device policy changed: deny \(.*pi\.json\)/;
		const first = await restartSheet(page);
		assert.match(first, device);
		assert.ok(!first.includes("ana.native"), first);
		await back();
		await gone(SHEET);
		await dependencyUpdated(native);
		await present(`[data-chrome-plugin="${native}"][data-chrome-plugin-state="needs_install"]`);
		const both = await restartSheet(page);
		assert.match(both, device);
		assert.ok(both.includes("ana.native"), both);
		// The policy back as it was: the open sheet says the install alone.
		await devicePolicy("pi.json", {});
		await waitFor(() => assert.doesNotMatch(document.querySelector(SHEET)?.textContent ?? "", device));
		assert.ok(document.querySelector(SHEET)?.textContent?.includes("ana.native"));
	});

	it("says a problem in the device policy makes the next start refuse, and offers no Restart", async () => {
		// A restart has something to load all along: it is the policy alone that takes Restart away.
		const native = await nativeSource();
		const page = await pluginsApp();
		await present("[data-chrome-plugins-list]");
		await dependencyUpdated(native);
		await present(GO);
		await devicePolicy("pi.json", INVALID);
		assert.match(
			(await present("[data-chrome-plugins-policy-problem]")).textContent ?? "",
			/pi\.ssh is both required and denied/,
		);
		assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, "Device policy has a problem");
		await page.loaded();
		assert.ok(document.querySelector(GO) === null, "no Restart");
		assert.ok(document.querySelector(NEEDED) !== null, "a restart is needed still");
	});

	// Astra, W1 review: the confirm stayed open, its Restart enabled, after the device policy turned invalid.
	it("withdraws Restart's confirm once the next start would refuse, and asks afresh once it is fixed", async () => {
		const native = await nativeSource();
		const page = await pluginsApp();
		await present("[data-chrome-plugins-list]");
		await dependencyUpdated(native);
		await present(GO);
		await page.loaded();
		const at = navigation.currentEntry!.index;
		await page.user.click(await present(GO));
		await present(CONFIRM);
		await waitFor(() => assert.equal(navigation.currentEntry!.index, at + 1));
		await devicePolicy("pi.json", INVALID);
		await gone(CONFIRM);
		await waitFor(() => assert.equal(navigation.currentEntry!.index, at, "its history entry with it"));
		assert.ok(document.querySelector(GO) === null, "no Restart");
		assert.ok(document.querySelector(NEEDED) !== null, "a restart is needed still");
		await devicePolicy("pi.json", {});
		await present(GO);
		await page.loaded();
		assert.ok(document.querySelector(CONFIRM) === null, "fixed, nothing asks by itself");
	});

	// Astra, W1 review: the sheet stayed open, empty, once its last reason went.
	it("closes What changed's sheet with its history entry once no reason is left", async () => {
		const page = await pluginsApp();
		await present("[data-chrome-plugins-list]");
		await page.loaded();
		// Nothing to apply: the restart's reason is the sheet's last.
		await nothingToApply();
		await devicePolicy("pi.json", DENIES);
		await present(NEEDED);
		const at = navigation.currentEntry!.index;
		await restartSheet(page);
		await devicePolicy("pi.json", {});
		await gone("[data-chrome-plugins-changes-sheet]");
		await waitFor(() => assert.equal(navigation.currentEntry!.index, at));
	});

	it("says in the last apply's sheet which installs it left: waiting for npm install, needing a restart of Pi", async () => {
		const native = await nativeSource();
		const pair = await pairSource();
		await dependencyUpdated(native);
		await dependencyUpdated(pair);
		await applied();
		const page = await pluginsApp();
		await page.user.click(await present("[data-chrome-plugins-last-apply]"));
		assert.deepEqual(
			[
				(await present("[data-chrome-plugins-installs-waiting]")).textContent,
				(await present("[data-chrome-plugins-installs-restart]")).textContent,
			],
			[`Waiting for npm install: ${pair}/one, ${pair}/two`, `Needs a restart of Pi: ${native}`],
		);
	});
});

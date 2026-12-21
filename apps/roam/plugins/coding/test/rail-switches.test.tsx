// The rail's things switch (`rail-switches.ts`) on page stand-ins: a stored page slot of the coding plugin, per person
// on this device, so a switch the person turned survives a remount (as a plugin reload remounts the rail: from page
// state, its record gone) and a page load (a new page on the old one's storage); the record it had among the layout's
// grids before is ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { anna, Known, openedAsAnna, remount, storageNow } from "../../../test/slot-pages.tsx";
import { useRailSwitches } from "../rail-switches.ts";

/** Anna's record of the switch, as the base names it. */
const RECORD = `pi.page-slot:${anna}:pi.coding.sidebar:`;

/** The switch as it shows, and a button turning it, once the page knows its person; `mount` marks which mount. */
function Switch({ mount }: { readonly mount: number }) {
	return (
		<Known>
			<Shown mount={mount} />
		</Known>
	);
}

/** The switch as it shows, and a button turning it. */
function Shown({ mount }: { readonly mount: number }) {
	const [switches, set] = useRailSwitches();
	return (
		<button data-mount={mount} data-things={switches.things} onClick={() => set({ things: "all" })} type="button">
			things
		</button>
	);
}

/** The switch as shown, once drawn. */
const shown = () => document.querySelector<HTMLElement>("[data-things]")?.dataset.things;

describe("the rail's things switch", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("survives a remount from page state and a page load from storage, per person on this device", async () => {
		page = await openedAsAnna();
		page.render(<Switch mount={1} />);
		await waitFor(() => assert.equal(shown(), "content"));
		await page.user.click(document.querySelector<HTMLElement>("[data-things]")!);
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value?.things, "all"));
		const kept = storageNow();
		// The record gone: what the remount shows comes from page state.
		localStorage.removeItem(RECORD);
		await remount(page, <Switch mount={2} />);
		assert.equal(shown(), "all", "a remount finds it");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await openedAsAnna(kept);
		page.render(<Switch mount={3} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='3']") !== null));
		assert.equal(shown(), "all", "a page load reads it back");
		assert.deepEqual(page.errors, []);
	});

	it("ignores the record the switch had among the layout's grids before", async () => {
		const old = JSON.stringify({ version: 1, lastUse: 1, value: { showThings: true } });
		page = await openedAsAnna({ [`pi.page-slot:${anna}:pi.layout.grids:pi.coding.sidebar`]: old });
		page.render(<Switch mount={1} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
		assert.equal(shown(), "content");
		assert.deepEqual(page.errors, []);
	});

	it("shows its first value over a record of the on or off switch it was (version 1)", async () => {
		const old = JSON.stringify({ version: 1, lastUse: 1, value: { showThings: true } });
		page = await openedAsAnna({ [RECORD]: old });
		page.render(<Switch mount={1} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
		assert.equal(shown(), "content");
		assert.deepEqual(page.errors, []);
	});
});

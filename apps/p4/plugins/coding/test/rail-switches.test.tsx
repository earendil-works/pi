// The rail's things switch (`rail-switches.ts`) on page stand-ins: a stored page slot of the coding plugin, per person
// on this device, so a switch the person turned survives a remount (as a plugin reload remounts the rail) and a page
// load (a new page on the old one's storage); the record it had among the layout's grids before is ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { useRailSwitches } from "../rail-switches.ts";

const anna = ids.person("anna");

/** A page as Anna, its storage seeded with `storage`. */
function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: anna, name: "Anna" },
			storage,
		},
		context,
	);
}

/** Everything in the page's storage. */
function storageNow(): Record<string, string> {
	const all: Record<string, string> = {};
	for (let index = 0; index < localStorage.length; index++) {
		const key = localStorage.key(index)!;
		all[key] = localStorage.getItem(key)!;
	}
	return all;
}

/** `children` once the page knows its person: their first render reads the stored value. */
function Known({ children }: { readonly children: ReactNode }) {
	return useMe() === undefined ? null : children;
}

/** The switch as it shows, and a button turning it. */
function Switch() {
	const [switches, set] = useRailSwitches();
	return (
		<button
			data-things={String(switches.showThings)}
			onClick={() => set({ showThings: !switches.showThings })}
			type="button"
		>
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

	it("survives a remount and a page load, per person on this device", async () => {
		page = await opened();
		page.render(
			<Known>
				<Switch />
			</Known>,
		);
		await waitFor(() => assert.equal(shown(), "false"));
		await page.user.click(document.querySelector<HTMLElement>("[data-things]")!);
		await waitFor(() => assert.equal(shown(), "true"));
		page.render(null);
		page.render(
			<Known>
				<Switch />
			</Known>,
		);
		assert.equal(shown(), "true", "a remount finds it");
		const kept = storageNow();
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await opened(kept);
		page.render(
			<Known>
				<Switch />
			</Known>,
		);
		await waitFor(() => assert.ok(shown() !== undefined));
		assert.equal(shown(), "true", "a page load reads it back");
		assert.deepEqual(page.errors, []);
	});

	it("ignores the record the switch had among the layout's grids before", async () => {
		const old = JSON.stringify({ version: 1, lastUse: 1, value: { showThings: true } });
		page = await opened({ [`pi.page-slot:${anna}:pi.layout.grids:pi.coding.sidebar`]: old });
		page.render(
			<Known>
				<Switch />
			</Known>,
		);
		await waitFor(() => assert.ok(shown() !== undefined));
		assert.equal(shown(), "false");
		assert.deepEqual(page.errors, []);
	});
});

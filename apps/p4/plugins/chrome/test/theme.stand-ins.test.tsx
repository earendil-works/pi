// The personal theme editor and the page's appearance (`theme.tsx`) on page stand-ins at a desktop's width: the picker
// starts at System (no scheme on the page), a pick saves it (`MyPreferences.set`, the theme kept for the next start) and
// the page takes it at once, System lets the device decide again; a page started again draws the saved one. In a
// browser (`theme.test.ts`): the phone's run with the computed colour scheme and a real reload (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPreference } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { Theme } from "../preferences.ts";
import { REMEMBERED_THEME } from "../remembered-theme.ts";
import { AppearanceHold, ThemePicker } from "../theme.tsx";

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

/** The trigger showing the theme. */
const TRIGGER = `[data-preference-choice="${Theme.name}"]`;

/** The page's scheme as the theme sets it (`undefined`: the device's). */
const scheme = () => document.documentElement.dataset.colorScheme;

/** The editor and the page's appearance, the person's saved theme `saved` (none: the default). */
async function opened(saved: readonly StandInPreference[] = []): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			preferences: saved,
			viewport: DESKTOP,
		},
		context,
	);
	page.render(
		<>
			<AppearanceHold />
			<ThemePicker />
		</>,
	);
	return page;
}

/**
 * Picks `value` from the editor's menu, once it is open (Base UI's select keeps its popup in the document while closed,
 * taking no pointer), and waits until it is closed again.
 */
async function pick(value: "system" | "light" | "dark"): Promise<void> {
	const trigger = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(TRIGGER);
		assert.ok(found !== null, "the editor there");
		return found;
	});
	await page!.user.click(trigger);
	const option = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(
			`[data-preference-popup="${Theme.name}"][data-open] [data-preference-option="${value}"]`,
		);
		assert.ok(found !== null, `${value} offered`);
		return found;
	});
	await page!.user.click(option);
	await waitFor(() =>
		assert.ok(
			document.querySelector(`[data-preference-popup="${Theme.name}"][data-open]`) === null,
			"the menu closed",
		),
	);
}

/** The theme picks the page sent, each its value. */
const saved = () =>
	page!.log.calls.flatMap(({ method, args }) =>
		method === "set" ? [(args as { readonly value: unknown }).value] : [],
	);

describe("the personal theme on stand-ins (desktop)", () => {
	it("defaults to System, saves overrides and returns to the device's theme", async () => {
		await opened();
		await waitFor(() => assert.equal(document.querySelector(TRIGGER)?.textContent, "System"));
		assert.equal(scheme(), undefined, "the device decides");
		await pick("dark");
		await waitFor(() => assert.equal(scheme(), "dark", "dark at once"));
		assert.equal(localStorage.getItem(REMEMBERED_THEME), "dark", "kept for the next start");
		await pick("light");
		await waitFor(() => assert.equal(scheme(), "light", "light at once"));
		await pick("system");
		await waitFor(() => assert.equal(scheme(), undefined, "the device decides again"));
		assert.deepEqual(saved(), ["dark", "light", "system"], "each pick saved");
	});

	it("draws the saved theme on a page started again", async () => {
		await opened([[Theme, "light"]]);
		await waitFor(() => assert.equal(document.querySelector(TRIGGER)?.textContent, "Light"));
		assert.equal(scheme(), "light");
	});
});

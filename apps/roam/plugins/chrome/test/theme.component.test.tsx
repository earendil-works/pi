// The personal theme's control and the page's appearance (`theme.tsx`) in a page of its own at a desktop's width: the
// control (the preferences' `PreferenceChoice`, a kit's `PickRow` titled by its row's label and line) starts at System
// (no scheme on the page), a pick from its list saves it (`MyPreferences.set`, the theme kept for the next start) and
// the page takes it at once, System lets the device decide again; a page started again draws the saved one. In a
// browser (`theme.test.ts`): the phone's run with the computed colour scheme and a real reload.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Theme } from "../preferences.ts";
import { REMEMBERED_THEME } from "../remembered-theme.ts";
import { AppearanceHold, ThemePicker } from "../theme.tsx";

/** The row showing the theme, its press opening the values. */
const TRIGGER = `[data-preference-choice="${Theme.name}"]`;

/** The page's scheme as the theme sets it (`undefined`: the device's). */
const scheme = () => document.documentElement.dataset.colorScheme;

/**
 * The control, given a row's label and line as the person's settings give them, in a list, and the page's appearance,
 * the person's saved theme `saved` (none: the default).
 */
async function opened(saved?: "light"): Promise<ComponentPage> {
	const page = await componentPage({ builtIns: ["things", "preferences"] });
	if (saved !== undefined) {
		const theme = await page.host.get(MyPreferences, { key: Theme.name }, context);
		await theme.set({ version: Theme.version, value: saved }, context);
	}
	page.render(
		<>
			<AppearanceHold />
			<ul>
				<ThemePicker description="Light, dark or as the device" label="Theme" />
			</ul>
		</>,
	);
	return page;
}

/** The option `value` of the open menu. */
const option = (value: string) => `[data-pick-option="${value}"]`;

/** Picks `value` from the control's list, once it is open, and waits until it is closed again. */
async function pick(page: ComponentPage, value: "system" | "light" | "dark"): Promise<void> {
	const trigger = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(TRIGGER);
		assert.ok(found !== null, "the control there");
		return found;
	});
	await page.user.click(trigger);
	const offered = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(option(value));
		assert.ok(found !== null, `${value} offered`);
		return found;
	});
	await page.user.click(offered);
	await waitFor(() => assert.ok(document.querySelector("[data-pick-option]") === null, "the menu closed"));
}

/** The theme picks the page sent, each its value. */
const saved = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) =>
		method === "set" ? args.map((set) => (set as { readonly value: unknown }).value) : [],
	);

describe("the personal theme (desktop)", () => {
	it("defaults to System, saves overrides and returns to the device's theme", async () => {
		const page = await opened();
		await waitFor(() =>
			assert.equal(document.querySelector(TRIGGER)?.textContent, "ThemeLight, dark or as the deviceSystem"),
		);
		assert.equal(scheme(), undefined, "the device decides");
		await pick(page, "dark");
		await waitFor(() => assert.equal(scheme(), "dark", "dark at once"));
		assert.equal(localStorage.getItem(REMEMBERED_THEME), "dark", "kept for the next start");
		await pick(page, "light");
		await waitFor(() => assert.equal(scheme(), "light", "light at once"));
		await pick(page, "system");
		await waitFor(() => assert.equal(scheme(), undefined, "the device decides again"));
		assert.deepEqual(saved(page), ["dark", "light", "system"], "each pick saved");
	});

	it("draws the saved theme on a page started again", async () => {
		await opened("light");
		await waitFor(() => assert.match(document.querySelector(TRIGGER)?.textContent ?? "", /Light$/));
		assert.equal(scheme(), "light");
	});
});

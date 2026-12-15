// The personal theme's control and the page's appearance (`theme.tsx`) on page stand-ins at a desktop's width: the
// control (the preferences' `PreferenceChoice`, Elanor's dropdown named by its row's label and line) starts at System
// (no scheme on the page), a pick from its list saves it (`MyPreferences.set`, the theme kept for the next start) and
// the page takes it at once, System lets the device decide again; a page started again draws the saved one. In a
// browser (`theme.test.ts`): the phone's run with the computed colour scheme and a real reload.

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

/**
 * The control, named by a row's label and line as the person's settings name it, and the page's appearance, the
 * person's saved theme `saved` (none: the default).
 */
async function opened(saved: readonly StandInPreference[] = []): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			builtIns: ["things", "preferences"],
			preferences: saved,
			viewport: DESKTOP,
		},
		context,
	);
	page.render(
		<>
			<AppearanceHold />
			<span id="theme-label">Theme</span>
			<span id="theme-line">Light, dark or as the device</span>
			<ThemePicker describedBy="theme-line" labelledBy="theme-label" />
		</>,
	);
	return page;
}

/**
 * The option `value` of the open list: Base UI's select keeps its popup in the document while closed, its positioner
 * then taking no pointer, so an option is there before it can be picked; a person waits for the list to open.
 */
const option = (value: string) => `[data-preference-options][data-open] [data-preference-option="${value}"]`;

/** Picks `value` from the control's list, once it is open, and waits until it is closed again. */
async function pick(value: "system" | "light" | "dark"): Promise<void> {
	const trigger = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(TRIGGER);
		assert.ok(found !== null, "the control there");
		return found;
	});
	await page!.user.click(trigger);
	const offered = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(option(value));
		assert.ok(found !== null, `${value} offered`);
		return found;
	});
	await page!.user.click(offered);
	await waitFor(() => assert.equal(trigger.getAttribute("aria-expanded"), "false", "the list closed"));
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
		assert.equal(document.querySelector(TRIGGER)?.getAttribute("aria-labelledby"), "theme-label", "named by its row");
		assert.equal(document.querySelector(TRIGGER)?.getAttribute("aria-describedby"), "theme-line", "its row's line");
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

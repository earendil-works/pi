// The sessions plugin's page side (`web.tsx`, `defaults-form.tsx`) in a browser on the real store, at the phone's and
// the desktop's widths, light and dark: Pi's session defaults in their Settings part, each row applied at once (a
// folder picked in the folder picker: Browse… and Use; people from above not seeing new sessions), a change writing only
// its own field (another editor's change to a field left alone stays), and two pages changing different fields at once
// both keeping theirs (a change carries only its field, merged in the store's commit). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type IdOf, SIGN_IN_STORAGE, until } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	SHOTS,
	within,
} from "@earendil-works/p4/v1/testing";
import { gatedFrames, gateFrames, LOOKS, releaseFrames, THINGS_PROBE } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
import { type SessionDefaultsId, SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults-store.ts";

/** The one thing of `kind` in `w`'s Pi, once made. */
async function one<K extends typeof SessionDefaultsKind | typeof ThisDevice>(w: PageWorld, Kind: K): Promise<IdOf<K>> {
	const ref = await w.page.server.host.get(OneThing, { kind: Kind.name }, context);
	return ids.thing(await until(ref.thing, (id) => id !== "", within(`the one ${Kind.name}`, context)), Kind);
}

/**
 * Waits until the defaults form is drawn whole: its model line past loading. The line's final text moves the controls
 * below it on a phone (24 px), and a click aimed before the move misses them.
 */
function formDrawn(browser: Browser): Promise<void> {
	return browser.wait(
		`(document.querySelector("[data-sessions-defaults] [data-providers-picker]")?.getAttribute("data-providers-picker") ?? "loading") !== "loading"`,
	);
}

/** The Folder row's picker. */
const FOLDER = "[data-sessions-defaults] [data-sessions-location]";

/** Picks This device's home in the Folder row's picker, once the home is known. */
async function pickHome(browser: Browser): Promise<void> {
	await browser.click(FOLDER);
	await browser.wait(`document.querySelector("[data-sessions-location-home]:not([disabled])") !== null`);
	await browser.click("[data-sessions-location-home]");
}

/** An expression for `Browser.wait`: the folder picker shows the listing of `path`, drawn. */
function listed(path: string): string {
	return `document.querySelector('[data-files-picker-at=${JSON.stringify(path)}] [data-files-rows]') !== null`;
}

/** Pi's defaults in `w`'s store now. */
async function piDefaults(w: PageWorld, sessionDefaults: SessionDefaultsId) {
	const store = await w.page.server.host.get(DefaultsStore, {}, context);
	return (await store.defaults.ofSessionDefaults.page({ sessionDefaults }, 1, context)).items[0];
}

describe("the sessions plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`Pi's session defaults in their Settings, each row applied at once (${look})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport, colorScheme });
			try {
				const { browser } = w.page;
				const { home } = w.page.server;
				await mkdir(join(home, "code"), { recursive: true });
				const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
				await w.probe("settings-thing", { w: w.pi, t: defaults });
				await formDrawn(browser);
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(FOLDER)}).textContent`),
					"~ · This device",
				);
				await browser.click(FOLDER);
				await browser.click("[data-sessions-location-browse]");
				await browser.wait(listed(home));
				await browser.click('[data-files-entry="code"]');
				await browser.wait(listed(join(home, "code")));
				await browser.click("[data-files-use]");
				await eventually(
					() => piDefaults(w, defaults),
					(value) => value?.location?.folder === join(home, "code"),
				);
				await browser.wait(
					`document.querySelector(${JSON.stringify(FOLDER)})?.textContent === "~/code · This device"`,
				);
				await browser.click("[data-sessions-shared]");
				const saved = await eventually(
					() => piDefaults(w, defaults),
					(value) => value?.shared === false,
				);
				await browser.screenshot(join(SHOTS, `sessions-defaults-${look.replace(", ", "-")}.png`));
				assert.deepEqual(saved, {
					model: null,
					location: { machine: device, folder: ids.folder(join(home, "code")) },
					shared: false,
					opensWith: null,
				});
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	// Astra, ERNDL-1250 non-core round: a save of the folder alone wrote back the shared switch as the form first read
	// it, reversing another editor's change.
	it("applies only the row changed: another editor's change to a field left alone stays", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", ...LOOKS[0]! });
		try {
			const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
			await w.probe("settings-thing", { w: w.pi, t: defaults });
			await formDrawn(w.page.browser);
			// Another editor, while the form is open and untouched.
			const store = await w.page.server.host.get(DefaultsStore, {}, context);
			const before = (await piDefaults(w, defaults))!;
			await store.set(
				{ sessionDefaults: defaults, defaults: { ...before, shared: false, opensWith: ids.view("test.updated") } },
				context,
			);
			await pickHome(w.page.browser);
			const saved = await eventually(
				() => piDefaults(w, defaults),
				(value) => value?.location !== null,
			);
			assert.deepEqual(saved?.location, { machine: device, folder: ids.folder(w.page.server.home) });
			assert.deepEqual([saved?.shared, saved?.opensWith], [false, "test.updated"]);
		} finally {
			await w.close();
		}
	});

	// Mario on whole-value setters: two people changing different fields of one Defaults at once both keep theirs.
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`keeps both of two pages' changes of different fields at once (${look})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport, colorScheme: "light" });
			const other = await Browser.start();
			try {
				const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
				const address = `/w/${w.pi}?${new URLSearchParams({ probe: "settings-thing", w: w.pi, t: defaults })}`;
				await w.recordFrames();
				await w.page.open(address);
				// The other page: the same person in another browser.
				const token = await w.page.browser.evaluate<string>(
					`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`,
				);
				await other.size(viewport);
				await other.open(`${w.page.origin}/_p4/signed-in`);
				await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
				await other.open(`${w.page.origin}${address}`);
				await Promise.all([formDrawn(w.page.browser), formDrawn(other)]);
				// This page turns Shared off; its change is held back after the page sent it.
				await gateFrames(w.page, "");
				await w.page.browser.click("[data-sessions-shared]");
				await gatedFrames(w.page);
				try {
					// Meanwhile the other page picks This device's home, and it is stored.
					await pickHome(other);
					await eventually(
						() => piDefaults(w, defaults),
						(value) => value?.location !== null,
					);
				} finally {
					await releaseFrames(w.page);
				}
				const saved = await eventually(
					() => piDefaults(w, defaults),
					(value) => value?.shared === false,
				);
				assert.deepEqual(
					saved,
					{
						model: null,
						location: { machine: device, folder: ids.folder(w.page.server.home) },
						shared: false,
						opensWith: null,
					},
					"both changes kept",
				);
				assert.deepEqual([w.page.browser.errors, w.page.server.errors], [[], []]);
			} finally {
				await other.close();
				await w.close();
			}
		});
	}
});

// The sessions plugin's page side (`web.tsx`, `defaults-form.tsx`) in a browser on the real store, at the phone's and
// the desktop's widths, light and dark: Pi's session defaults in their Settings part, the form saving what the person set (a
// folder on This device, people from above not seeing new sessions), and a save writing only what the person changed
// over the live value (an edit made while a save was under way kept once it is answered, by its edit's number: also one
// back to the value that save sent; a refused save's edits kept); two pages saving different fields at once both keep
// theirs (a save carries only its fields, merged in the store's commit). Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type IdOf, SIGN_IN_STORAGE, ThisDevice, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, Browser, DESKTOP, ids, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	LOOKS,
	type PageWorld,
	pageWorld,
	releaseFrames,
} from "../../things/test/page-world.ts";
import { type SessionDefaultsId, SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";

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

/** Pi's defaults in `w`'s store now. */
async function piDefaults(w: PageWorld, sessionDefaults: SessionDefaultsId) {
	const store = await w.page.server.host.get(DefaultsStore, {}, context);
	return (await store.defaults.ofSessionDefaults.page({ sessionDefaults }, 1, context)).items[0];
}

describe("the sessions plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`Pi's session defaults in their Settings, saved (${look})`, async () => {
			const w = await pageWorld({ as: "owner", viewport, colorScheme });
			try {
				const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
				await w.probe("settings-thing", { w: w.pi, t: defaults });
				await formDrawn(w.page.browser);
				await w.page.browser.click("[data-sessions-location]");
				await w.shows(`[data-sessions-location-item="${device}"]`);
				await w.page.browser.click(`[data-sessions-location-item="${device}"]`);
				await w.shows("[data-sessions-folder]");
				await w.page.browser.type("[data-sessions-folder]", "/srv/work");
				await w.page.browser.click("[data-sessions-shared]");
				await w.page.browser.screenshot(join(SHOTS, `sessions-defaults-${look.replace(", ", "-")}.png`));
				await w.page.browser.click("[data-sessions-defaults-done]");
				const saved = await eventually(
					() => piDefaults(w, defaults),
					(value) => value?.shared === false,
				);
				assert.deepEqual(saved, {
					model: null,
					location: { machine: device, folder: ids.folder("/srv/work") },
					shared: false,
					opensWith: null,
				});
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	// Astra, ERNDL-1250 non-core round: a save of the folder alone wrote back the shared switch as the form first read
	// it, reversing another editor's change.
	it("saves the person's changes over the live value: another editor's change to a field left alone stays", async () => {
		const w = await pageWorld({ as: "owner", ...LOOKS[0]! });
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
			await w.page.browser.click("[data-sessions-location]");
			await w.shows(`[data-sessions-location-item="${device}"]`);
			await w.page.browser.click(`[data-sessions-location-item="${device}"]`);
			await w.shows("[data-sessions-folder]");
			await w.page.browser.type("[data-sessions-folder]", "/changed");
			await w.page.browser.click("[data-sessions-defaults-done]");
			const saved = await eventually(
				() => piDefaults(w, defaults),
				(value) => value?.location?.folder === "/changed",
			);
			assert.deepEqual([saved?.shared, saved?.opensWith], [false, "test.updated"]);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1250 non-core recheck: the answer to a save under way cleared an edit typed meanwhile.
	it("keeps an edit made while a save was under way once that save is answered", async () => {
		const w = await pageWorld({ as: "owner", ...LOOKS[0]! });
		try {
			const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
			await w.recordFrames();
			await w.probe("settings-thing", { w: w.pi, t: defaults });
			await formDrawn(w.page.browser);
			const browser = w.page.browser;
			// The first save (shared off) held back after the page sent it, before the server sees it.
			await browser.click("[data-sessions-shared]");
			await gateFrames(w.page, "");
			await browser.click("[data-sessions-defaults-done]");
			await gatedFrames(w.page);
			try {
				// Meanwhile a folder on This device.
				await browser.click("[data-sessions-location]");
				await w.shows(`[data-sessions-location-item="${device}"]`);
				await browser.click(`[data-sessions-location-item="${device}"]`);
				await w.shows("[data-sessions-folder]");
				await browser.type("[data-sessions-folder]", "/next-draft");
			} finally {
				await releaseFrames(w.page);
			}
			const saved = (await eventually(
				() => piDefaults(w, defaults),
				(value) => value?.shared === false,
			))!;
			assert.equal(saved.location, null, "the first save carried no location");
			// Shared changed by another editor shows (the first save's edit cleared); the folder typed meanwhile stays.
			const store = await w.page.server.host.get(DefaultsStore, {}, context);
			await store.set({ sessionDefaults: defaults, defaults: { ...saved, shared: true } }, context);
			await browser.wait(`document.querySelector("[data-sessions-shared]").getAttribute("aria-checked") === "true"`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-sessions-folder]")?.value ?? null`),
				"/next-draft",
			);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1250 non-core recheck: with two saves under way, the first one's answer cleared a later edit back to
	// the value it had sent (compared by value), so Shared turned itself back on.
	it("keeps the latest edit through two saves' answers, also one back to the value the first save sent", async () => {
		const w = await pageWorld({ as: "owner", ...LOOKS[0]! });
		try {
			const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
			await w.recordFrames();
			await w.probe("settings-thing", { w: w.pi, t: defaults });
			await formDrawn(w.page.browser);
			const browser = w.page.browser;
			const checked = () =>
				browser.evaluate(`document.querySelector("[data-sessions-shared]").getAttribute("aria-checked")`);
			// Save 1 (shared off) held back, then save 2 (shared on), then off again, not saved.
			await browser.click("[data-sessions-shared]");
			await gateFrames(w.page, "");
			await browser.click("[data-sessions-defaults-done]");
			await gatedFrames(w.page);
			const first = (await heldFrames(w.page)).findIndex((frame) => frame.kind === "call") + 1;
			assert.ok(first > 0);
			await browser.click("[data-sessions-shared]");
			await browser.click("[data-sessions-defaults-done]");
			await eventually(
				() => heldFrames(w.page),
				(frames) => frames.filter((frame) => frame.kind === "call").length >= 2,
			);
			await browser.click("[data-sessions-shared]");
			assert.equal(await checked(), "false");
			await releaseFrames(w.page, first);
			await eventually(
				() => piDefaults(w, defaults),
				(value) => value?.shared === false,
			);
			await releaseFrames(w.page);
			const stored = (await eventually(
				() => piDefaults(w, defaults),
				(value) => value?.shared === true,
			))!;
			// A later change of another field, through the live value: the form has taken both answers by then.
			const store = await w.page.server.host.get(DefaultsStore, {}, context);
			await store.set(
				{
					sessionDefaults: defaults,
					defaults: { ...stored, location: { machine: device, folder: ids.folder("/after-saves") } },
				},
				context,
			);
			await browser.wait(`document.querySelector("[data-sessions-folder]")?.value === "/after-saves"`);
			assert.equal(await checked(), "false", "the latest edit (off) stays");
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1250 non-core recheck (a control): a refused save keeps its edits; a corrected retry writes them over
	// the live value as it is then.
	it("keeps a refused save's edits; a corrected retry writes them over the live value", async () => {
		const w = await pageWorld({ as: "owner", ...LOOKS[0]! });
		try {
			const [defaults, device] = [await one(w, SessionDefaultsKind), await one(w, ThisDevice)];
			await w.probe("settings-thing", { w: w.pi, t: defaults });
			await formDrawn(w.page.browser);
			const browser = w.page.browser;
			await browser.click("[data-sessions-location]");
			await w.shows(`[data-sessions-location-item="${device}"]`);
			await browser.click(`[data-sessions-location-item="${device}"]`);
			await w.shows("[data-sessions-folder]");
			// A folder past the wire's bound: refused.
			const tooLong = `/${"x".repeat(4096)}`;
			await browser.type("[data-sessions-folder]", tooLong);
			await browser.click("[data-sessions-defaults-done]");
			await w.shows("[role=alert]");
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-sessions-folder]").value.length`),
				tooLong.length,
			);
			const store = await w.page.server.host.get(DefaultsStore, {}, context);
			const row = (await piDefaults(w, defaults))!;
			assert.equal(row.location, null);
			await store.set({ sessionDefaults: defaults, defaults: { ...row, shared: false } }, context);
			await browser.wait(
				`document.querySelector("[data-sessions-shared]").getAttribute("aria-checked") === "false"`,
			);
			await browser.evaluate(`document.querySelector("[data-sessions-folder]").select()`);
			await browser.call("Input.insertText", { text: "/retry" });
			await browser.click("[data-sessions-defaults-done]");
			const retried = await eventually(
				() => piDefaults(w, defaults),
				(value) => value?.location?.folder === "/retry",
			);
			assert.equal(retried?.shared, false);
		} finally {
			await w.close();
		}
	});

	// Mario on whole-value setters: two people saving different fields of one Defaults at once both keep theirs.
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`keeps both of two pages' saves of different fields at once (${look})`, async () => {
			const w = await pageWorld({ as: "owner", viewport, colorScheme: "light" });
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
				// This page saves Shared off; its save is held back after the page sent it.
				await w.page.browser.click("[data-sessions-shared]");
				await gateFrames(w.page, "");
				await w.page.browser.click("[data-sessions-defaults-done]");
				await gatedFrames(w.page);
				try {
					// Meanwhile the other page saves a folder on This device, and it is stored.
					await other.click("[data-sessions-location]");
					await other.wait(`document.querySelector('[data-sessions-location-item="${device}"]') !== null`);
					await other.click(`[data-sessions-location-item="${device}"]`);
					await other.wait(`document.querySelector("[data-sessions-folder]") !== null`);
					await other.type("[data-sessions-folder]", "/other");
					await other.click("[data-sessions-defaults-done]");
					await eventually(
						() => piDefaults(w, defaults),
						(value) => value?.location?.folder === "/other",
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
						location: { machine: device, folder: ids.folder("/other") },
						shared: false,
						opensWith: null,
					},
					"both saves kept",
				);
				assert.deepEqual([w.page.browser.errors, w.page.server.errors], [[], []]);
			} finally {
				await other.close();
				await w.close();
			}
		});
	}
});

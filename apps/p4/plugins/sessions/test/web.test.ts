// The sessions plugin's page side (`web.tsx`, `defaults-form.tsx`) in a browser on the real store, at the phone's and
// the desktop's widths, light and dark: Pi's session defaults in their Settings part, the form saving a whole thing (a
// folder on This device, people from above not seeing new sessions), and a save writing only what the person changed
// over the live value. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ThisDevice, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";

/** The one thing of `kind` in `w`'s Pi, once made. */
async function one(w: PageWorld, kind: string): Promise<string> {
	const ref = await w.page.server.host.get(OneThing, { kind }, context);
	return until(ref.thing, (id) => id !== "", within(`the one ${kind}`, context));
}

/** Pi's defaults in `w`'s store now. */
async function piDefaults(w: PageWorld, thing: string) {
	const store = await w.page.server.host.get(DefaultsStore, {}, context);
	return (await store.defaults.of.page({ thing }, 1, context)).items[0];
}

describe("the sessions plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`Pi's session defaults in their Settings, saved whole (${look})`, async () => {
			const w = await pageWorld({ role: "owner", viewport, colorScheme });
			try {
				const [defaults, device] = [await one(w, SessionDefaultsKind.name), await one(w, ThisDevice.name)];
				await w.probe("settings-thing", { w: w.pi, t: defaults });
				await w.shows("[data-sessions-defaults]");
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
					location: { machine: device, folder: "/srv/work" },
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
		const w = await pageWorld({ role: "owner", ...LOOKS[0]! });
		try {
			const [defaults, device] = [await one(w, SessionDefaultsKind.name), await one(w, ThisDevice.name)];
			await w.probe("settings-thing", { w: w.pi, t: defaults });
			await w.shows("[data-sessions-defaults]");
			// Another editor, while the form is open and untouched.
			const store = await w.page.server.host.get(DefaultsStore, {}, context);
			const before = (await piDefaults(w, defaults))!;
			await store.set(
				{ thing: defaults, defaults: { ...before, shared: false, opensWith: "test.updated" } },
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
});

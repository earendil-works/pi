// The session defaults' make form (`DefaultsMake`, `defaults-form.tsx`) through the add sheet, in a browser, on the
// real store: it starts from the thing it overrides when given (Override here: the one in effect from above), else from
// the nearest defaults above (none in a quiet place: the kind's defaults), else from the empty ones (a thing it can't
// read from the start); what it read of the one it overrides stays once the place goes quiet under the open sheet, at
// both widths, and is what Make stores. Pi's defaults keep new sessions from people above (`shared` false) and Team's
// share them, so each start shows in the form's Shared switch and in what is made. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { within } from "../../../test/until.ts";
import { type SessionDefaults, SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";

const DEFAULTS = SessionDefaultsKind.name;
const KEPT: SessionDefaults = { model: null, location: null, shared: false, opensWith: null };
const SHARED: SessionDefaults = { ...KEPT, shared: true };

/** Pi's defaults, kept from people above. */
async function piKeeps(w: PageWorld): Promise<string> {
	const one = await w.page.server.host.get(OneThing, { kind: DEFAULTS }, context);
	const pi = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
	const store = await w.page.server.host.get(DefaultsStore, {}, context);
	await store.set({ sessionDefaults: ids.thing(pi, SessionDefaultsKind), defaults: KEPT }, context);
	return pi;
}

/** The form in the add sheet started on `params`, made at once: the defaults made, and their `shared`. */
async function made(
	w: PageWorld,
	params: Readonly<Record<string, string>>,
): Promise<{ readonly thing: string; readonly shared: boolean | undefined }> {
	await w.probe("add-start", { start: DEFAULTS, ...params });
	await w.shows("[data-things-add-thing] [data-things-make-go]:not([disabled])");
	const shown = await w.page.browser.evaluate<boolean>(
		`document.querySelector("[data-sessions-shared]").hasAttribute("data-checked")`,
	);
	await w.page.browser.click("[data-things-add-thing] [data-things-make-go]");
	await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
	const thing = await w.page.browser.text("[data-added]");
	const store = await w.page.server.host.get(DefaultsStore, {}, context);
	const stored = (
		await store.defaults.ofSessionDefaults.page(
			{ sessionDefaults: ids.thing(thing, SessionDefaultsKind) },
			1,
			context,
		)
	).items[0];
	assert.equal(stored?.shared, shown, "made as the form showed it");
	return { thing, shared: stored?.shared };
}

describe("the session defaults' make form", { skip: BROWSER_SKIP }, () => {
	it("starts from the nearest defaults above; with `overrides`, from that one", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const pi = await piKeeps(w);
			const team = await made(w, { w: w.team });
			assert.equal(team.shared, false, "Pi's, the nearest");
			// Team's own, sharing, is the nearest below it; Override here of Pi's still starts from Pi's.
			const store = await w.page.server.host.get(DefaultsStore, {}, context);
			await store.set({ sessionDefaults: ids.thing(team.thing, SessionDefaultsKind), defaults: SHARED }, context);
			const sub = await w.workspace("Sub", w.team);
			assert.equal((await made(w, { w: sub })).shared, true, "Team's, the nearest");
			const deeper = await w.workspace("Deeper", sub);
			assert.equal((await made(w, { w: deeper, overrides: pi })).shared, false, "Pi's, the one overridden");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`keeps what it read of the one it overrides once that can't be read any more (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { browser } = w.page;
				const pi = await piKeeps(w);
				// Override here at Team: Pi's keep new sessions from people above, so Shared starts off.
				await w.probe("add-start", { start: DEFAULTS, overrides: pi });
				await w.shows('[data-sessions-defaults-source="ready"]');
				await w.shows("[data-things-make-go]:not([disabled])");
				assert.ok(await w.gone("[data-sessions-shared][data-checked]"), "Pi's: not shared");
				// Team goes quiet: Pi's defaults are hidden there, so the person reads them no more.
				await w.store((store, ctx) => store.setDefaults({ workspace: w.team, showsThings: false }, ctx));
				await w.shows('[data-sessions-defaults-source="denied"]');
				// The form stays as it was read: Shared still off, and Make stores what it shows.
				assert.ok(await w.gone("[data-sessions-shared][data-checked]"), "kept: not shared");
				await browser.click("[data-things-add-thing] [data-things-make-go]");
				await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				const thing = ids.thing(await browser.text("[data-added]"), SessionDefaultsKind);
				const store = await w.page.server.host.get(DefaultsStore, {}, context);
				const [stored] = (await store.defaults.ofSessionDefaults.page({ sessionDefaults: thing }, 1, context))
					.items;
				assert.equal(stored?.shared, false, "made as the form showed it");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("in a quiet place starts from the kind's defaults; one it can't read from the empty ones", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			await piKeeps(w);
			const quiet = await w.workspace("Quiet", w.team);
			await w.store((store, ctx) => store.setDefaults({ workspace: quiet, showsThings: false }, ctx));
			// Pi's keep new sessions from people above; hidden here, they are never read: the kind's own share them.
			assert.equal((await made(w, { w: quiet })).shared, true, "the kind's defaults, not Pi's hidden ones");
			const other = await w.workspace("Other", w.team);
			assert.equal((await made(w, { w: other, overrides: "no-such-thing" })).shared, true, "the empty ones");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

// Applies here on the coding app's settings screens (ERNDL-1279; target §20, "Flat settings screens", rules 2, 3 and
// 5): Override here makes one here with every value from above and Use inherited unlinks it; with the defaults from
// above hidden none applies and Override here stays, making the empty ones; each control needs its tick (a member of
// p3); two pages racing Override here make one; a late Use inherited can't unlink what was made since.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionDefaultsKind, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, Browser, DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { gatedFrames, gateFrames, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import {
	attribute,
	DEFAULTS,
	defaultsHere,
	drawn,
	EMPTY,
	held,
	MAKE,
	settingsAt,
	shown,
	storedDefaults,
	upToMake,
} from "./settings-world.ts";
import { BY, codingWorld } from "./world.ts";

describe("Applies here", { skip: BROWSER_SKIP }, () => {
	it("Override here makes one here with every value from above; Use inherited unlinks it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="above"]`));
			const p3Defaults = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			const above = (await storedDefaults(w, ids.thing(p3Defaults, SessionDefaultsKind)))!;
			// The form starts from p3's values: one change (shared off), every other field from above.
			await upToMake(browser, w.deployFix, "[data-sessions-shared]");
			await browser.click(MAKE);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="here"]`));
			const own = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			assert.notEqual(own, p3Defaults);
			assert.deepEqual(await storedDefaults(w, ids.thing(own, SessionDefaultsKind)), { ...above, shared: false });
			// Here, the owner's Edit saves it in place.
			await browser.wait(shown(`${DEFAULTS} [data-sessions-defaults-done]`));
			await browser.wait(shown(`${DEFAULTS} [data-coding-use-inherited]`));
			await browser.click(`${DEFAULTS} [data-coding-use-inherited]`);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="above"]`));
			assert.equal(await attribute(browser, DEFAULTS, "data-coding-applies-thing"), p3Defaults);
			assert.deepEqual(await defaultsHere(w, w.deployFix), []);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("with nothing from above shown at Deploy fix none applies, Make one here starts from the kind's defaults; shown again (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="above"]`));
			const p3Defaults = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			// A quiet place: nothing from above shows (override things too), so none applies, and no other
			// defaults stand in for them; Anna may still make her own.
			await browser.wait(drawn(w.deployFix));
			await w.store((store, ctx) => store.setDefaults({ workspace: w.deployFix, showsThings: false }, ctx));
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="none"] [data-coding-none-applies]`));
			assert.equal(await attribute(browser, DEFAULTS, "data-coding-applies-thing"), null);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-sessions-defaults]`)), false);
			await upToMake(browser, w.deployFix, undefined, true);
			await browser.click(MAKE);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="here"] [data-sessions-defaults]`));
			const own = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			// A quiet place starts clean: p3's, hidden here, are never read; the kind's defaults are made.
			assert.deepEqual(await storedDefaults(w, ids.thing(own, SessionDefaultsKind)), {
				model: null,
				location: null,
				shared: true,
				opensWith: null,
			});
			// Use inherited: none again (p3's still hidden here); its switch shows p3's again (showing one is allowed).
			await browser.click(`${DEFAULTS} [data-coding-use-inherited]`);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="none"]`));
			await browser.click(`[data-coding-hide="${p3Defaults}"]`);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-thing="${p3Defaults}"]`));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("each control needs its tick: a Participant of p3 gets no Override here, Save, Use inherited or switch at Deploy fix (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			const leo = { kind: "person", person: w.page.as.person } as const;
			await w.store((store, ctx) =>
				store.setRole({ workspace: w.p3, party: leo, role: "participant", source: BY, by: BY }, ctx),
			);
			// p3's own Defaults: fixed (no Use inherited), and Leo has no Edit on them (no Save).
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(shown(`${held(w.p3)} ${DEFAULTS}[data-coding-applies-from="here"] [data-sessions-folder]`));
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-sessions-defaults-done]`)), false);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-coding-use-inherited]`)), false);
			// Deploy fix: no Make, Move or Hide there for Leo.
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${held(w.deployFix)} ${DEFAULTS} [data-sessions-folder]`));
			const p3Defaults = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			assert.equal(await browser.evaluate(shown("[data-coding-override]")), false);
			await browser.wait(shown(`[data-coding-hide="${p3Defaults}"][data-disabled]`));
			// Anna overrides at Deploy fix: Leo sees it set here, with no Save (no Edit) and no Use inherited (no Move).
			const own = await w.store((store, ctx) =>
				store.make(
					{
						kind: SessionDefaultsKind.name,
						workspace: w.deployFix,
						name: "Defaults",
						input: { defaults: { model: null, location: null, shared: true, opensWith: null } },
						by: BY,
					},
					ctx,
				),
			);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-thing="${own}"] [data-sessions-shared]`));
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-sessions-defaults-done]`)), false);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-coding-use-inherited]`)), false);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("two pages racing Override here make one (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		const other = await Browser.start();
		try {
			const { browser } = w.page;
			const token = await browser.evaluate<string>(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
			await other.size(DESKTOP);
			await other.open(`${w.page.origin}/_p4/signed-in`);
			await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
			const address = settingsAt([w.pi, w.coding, w.p3, w.deployFix]);
			await w.page.open(address);
			await other.open(`${w.page.origin}${address}`);
			await Promise.all([upToMake(browser, w.deployFix), upToMake(other, w.deployFix)]);
			await Promise.all([browser.click(MAKE), other.click(MAKE)]);
			for (const page of [browser, other]) await page.wait(shown(`${DEFAULTS}[data-coding-applies-from="here"]`));
			assert.equal((await defaultsHere(w, w.deployFix)).length, 1);
			// The page that lost is told why, its dialog still open (its refusal may come after the winner's commit shows).
			// One loop over both pages, ending with the case (a wait per page would poll on after the other page answered).
			const error = shown("[data-things-add-thing] [data-things-error]");
			const refused = await eventually(
				() => Promise.all([browser, other].map((page) => page.evaluate<boolean>(error))),
				(seen) => seen.some(Boolean),
			);
			assert.deepEqual(refused.toSorted(), [false, true]);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await other.close();
			await w.close();
		}
	});
	it("a late Use inherited can't unlink the thing made since, and says why (desktop; Astra's control)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const make = () =>
				w.store((store, ctx) =>
					store.make(
						{
							kind: SessionDefaultsKind.name,
							name: "Defaults",
							workspace: w.deployFix,
							input: { defaults: EMPTY },
							by: BY,
						},
						ctx,
					),
				);
			const first = await make();
			await recordFrames(w.page);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-thing="${first}"] [data-sessions-defaults]`));
			await gateFrames(w.page, "");
			try {
				await browser.click("[data-coding-use-inherited]");
				await gatedFrames(w.page);
				await w.store((store, ctx) => store.remove({ workspace: w.deployFix, thing: first }, ctx));
				const next = await make();
				await releaseFrames(w.page);
				await browser.wait(shown(`${DEFAULTS}[data-coding-applies-thing="${next}"] [role=alert]`));
			} finally {
				await releaseFrames(w.page);
			}
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

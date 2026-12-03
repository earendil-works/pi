// The coding app's flat settings screens (ERNDL-1279; target §20, "Flat settings screens"): the gear opens the level's
// screen in the app's piece and Back returns (phone and desktop), a hosted thing's gear its own Settings face; rule 1,
// the effective session defaults with where they come from, read-only from above; rules 2 and 3, Override here makes
// one here with every value from above and Use inherited unlinks it; rule 4, a Hide switch on the defaults from above
// hides them at the level only; rule 5, each control needs its tick (a member of p3 without them); two pages racing
// Override here make one; a Hide holder switches a bare row they can't open.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	NotesKind,
	SessionDefaultsKind,
	SIGN_IN_STORAGE,
	ThingsList,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, Browser, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { DefaultsStore } from "../../sessions/defaults.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { BY, type CodingWorld, codingWorld } from "./world.ts";

/** The settings screen's address of the workspace at the end of `ids`, in the coding app. */
const settingsAt = (ids: readonly string[]) => pathTo(ids, "/-/~settings?app=coding.app");

/** The session defaults' row on the shown screen. */
const DEFAULTS = `[data-coding-applies="${SessionDefaultsKind.name}"]`;

/** Whether the page shows `selector`. */
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** A screen's selector once everything its controls come from is in. */
const held = (level: string) => `[data-coding-settings="${level}"][data-coding-held]`;

/**
 * Whether the screen of `level` drew everything that moves its rows (its controls' data, the defaults' Settings part),
 * so a click lands where it aims.
 */
const drawn = (level: string) => shown(`${held(level)} ${DEFAULTS} [data-sessions-defaults]`);

/** The attribute `name` of the first element `selector` matches, on `browser`. */
function attribute(browser: Browser, selector: string, name: string): Promise<string | null> {
	return browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)})`,
	);
}

/** Thing `thing`'s stored session defaults, as the server. */
function storedDefaults(w: CodingWorld, thing: string) {
	return w.page.server.host.root(
		async (ctx) => (await (await ctx.get(DefaultsStore, {})).defaults.of.page({ thing }, 1, ctx)).items[0],
		context,
	);
}

/** The ids of the session defaults linked right at `workspace`, as the server. */
function defaultsHere(w: CodingWorld, workspace: string) {
	return w.page.server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace, of: SessionDefaultsKind.name, from: "here" });
		const listed = await things.list.watch(ctx);
		const ids = listed.value.rows.map((row) => row.id);
		await listed.stop();
		return ids;
	}, context);
}

/** Overrides the session defaults on the shown screen of `level` through the add dialog, up to its Make button. */
async function upToMake(browser: Browser, level: string, change?: string): Promise<void> {
	await browser.wait(drawn(level));
	await browser.wait(shown(`${DEFAULTS} [data-coding-override="${SessionDefaultsKind.name}"]`));
	await browser.click(`[data-coding-override="${SessionDefaultsKind.name}"]`);
	await browser.wait(
		shown(`[data-things-add-thing][data-things-held] [data-things-make="${SessionDefaultsKind.name}"]`),
	);
	await browser.click(`[data-things-make="${SessionDefaultsKind.name}"]`);
	await browser.wait(shown("[data-things-add-thing] [data-sessions-defaults-done]"));
	if (change !== undefined) await browser.click(`[data-things-add-thing] ${change}`);
	await browser.click("[data-things-add-thing] [data-sessions-defaults-done]");
	await browser.wait(shown("[data-things-make-go]"));
}

describe("the coding app's settings screens", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`the gear opens the level's screen in the app, the defaults from above read-only; Back returns (${form})`, async () => {
			const w = await codingWorld(viewport, viewport.phone ? "dark" : "light");
			try {
				const { browser } = w.page;
				const session = w.at([w.pi, w.coding, w.p3, w.deployFix]);
				await w.page.open(session);
				// The model chip's answer in first: on a phone it wraps the header and moves the gear.
				await browser.wait(shown(`[data-coding-session-header] [data-providers-picker="none"]`));
				await browser.click("[data-coding-session-header] [data-coding-settings-gear]");
				await browser.wait(shown(held(w.deployFix)));
				assert.equal(
					await browser.evaluate("location.pathname + location.search"),
					settingsAt([w.pi, w.coding, w.p3, w.deployFix]),
				);
				// Rule 1: p3's Defaults apply, named as p3's; rule 2: shown read-only here.
				await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="above"] [data-sessions-folder]`));
				assert.equal(await browser.text(`${DEFAULTS} [data-things-from]`), "from p3");
				assert.equal(
					await browser.evaluate(`document.querySelector('${DEFAULTS} [data-sessions-folder]').value`),
					"/home/anna/p3",
				);
				assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-sessions-defaults-done]`)), false);
				await browser.screenshot(join(SHOTS, `coding-settings-session-${form}.png`));
				await browser.back();
				await browser.wait(`location.pathname + location.search === ${JSON.stringify(session)}`);
				await browser.wait(shown("[data-coding-session-header]"));
				// Coding's screen from the start (a phone's start shows the rail; its gear is on the project's screen).
				await w.page.open(settingsAt([w.pi, w.coding]));
				await browser.wait(shown(`${held(w.coding)} ${DEFAULTS}[data-coding-applies-from="above"]`));
				await browser.screenshot(join(SHOTS, `coding-settings-coding-${form}.png`));
				await w.page.open(w.at([w.pi, w.coding, w.p3]));
				await browser.wait(shown("[data-coding-project] [data-coding-settings-gear]"));
				await browser.click("[data-coding-project] [data-coding-settings-gear]");
				await browser.wait(shown(`${held(w.p3)} ${DEFAULTS}[data-coding-applies-from="here"]`));
				await browser.screenshot(join(SHOTS, `coding-settings-project-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a hosted thing's gear opens its own Settings face; Back returns (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const note = await w.store((store, ctx) =>
				store.make({ kind: NotesKind.name, workspace: w.p3, name: "Plan", input: {}, by: BY }, ctx),
			);
			const hosted = pathTo([w.pi, w.coding, w.p3], `/t/${note}?app=coding.app`);
			await w.page.open(hosted);
			await browser.wait(shown(`[data-coding-hosted] [data-coding-thing-settings="${note}"]`));
			await browser.click(`[data-coding-thing-settings="${note}"]`);
			await browser.wait(
				`location.pathname + location.search === ${JSON.stringify(pathTo([w.pi, w.coding, w.p3], `/t/${note}/settings`))}`,
			);
			await browser.wait(shown(`[data-things-settings="thing"]`));
			await browser.back();
			await browser.wait(`location.pathname + location.search === ${JSON.stringify(hosted)}`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Override here makes one here with every value from above; Use inherited unlinks it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="above"]`));
			const p3Defaults = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			const above = (await storedDefaults(w, p3Defaults))!;
			// The form starts from p3's values: one change (shared off), every other field from above.
			await upToMake(browser, w.deployFix, "[data-sessions-shared]");
			await browser.click("[data-things-make-go]");
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="here"]`));
			const own = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			assert.notEqual(own, p3Defaults);
			assert.deepEqual(await storedDefaults(w, own), { ...above, shared: false });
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

	it("a Hide switch on p3's defaults at Deploy fix leaves none applying there, and shows them again (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-from="above"]`));
			const p3Defaults = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			// p3 links its own, so Pi's stop coming down there (decision 75): hidden here, none applies.
			await browser.wait(drawn(w.deployFix));
			await browser.wait(shown(`[data-coding-hide="${p3Defaults}"]:not([data-disabled])`));
			await browser.click(`[data-coding-hide="${p3Defaults}"]`);
			await browser.wait(`document.querySelector('${DEFAULTS}') === null`);
			await browser.wait(shown(`[data-coding-hide="${p3Defaults}"][data-unchecked]`));
			await browser.click(`[data-coding-hide="${p3Defaults}"]`);
			await browser.wait(shown(`${DEFAULTS}[data-coding-applies-thing="${p3Defaults}"]`));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("each control needs its tick: a member of p3 gets no Override here, Save, Use inherited or switch at Deploy fix (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			// p3's own Defaults: fixed (no Use inherited), and Leo has no Edit on them (no Save).
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(shown(`${held(w.p3)} ${DEFAULTS}[data-coding-applies-from="here"] [data-sessions-folder]`));
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-sessions-defaults-done]`)), false);
			assert.equal(await browser.evaluate(shown(`${DEFAULTS} [data-coding-use-inherited]`)), false);
			// Deploy fix: no Make, Link or Hide there for Leo.
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(shown(`${held(w.deployFix)} ${DEFAULTS} [data-sessions-folder]`));
			const p3Defaults = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			assert.equal(await browser.evaluate(shown("[data-coding-override]")), false);
			await browser.wait(shown(`[data-coding-hide="${p3Defaults}"][data-disabled]`));
			// Anna overrides at Deploy fix: Leo sees it set here, with no Save (no Edit) and no Use inherited (no Link).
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

	it("a Hide holder switches a bare row they can't open (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			// A note in Coding nobody is let in on: Leo holds Hide in p3, so p3's list shows it bare.
			const note = await w.store((store, ctx) =>
				store.make(
					{
						kind: NotesKind.name,
						workspace: w.coding,
						name: "Secret plan",
						input: {},
						by: BY,
						without: { everyone: "all" },
					},
					ctx,
				),
			);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(drawn(w.p3));
			await browser.wait(
				shown(`[data-coding-context="${note}"][data-coding-bare] [data-coding-hide]:not([data-disabled])`),
			);
			assert.equal(await attribute(browser, `[data-coding-hide="${note}"]`, "aria-checked"), "true");
			await browser.click(`[data-coding-hide="${note}"]`);
			await browser.wait(
				`document.querySelector('[data-coding-hide="${note}"]')?.getAttribute("aria-checked") === "false"`,
			);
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
			await Promise.all([browser.click("[data-things-make-go]"), other.click("[data-things-make-go]")]);
			for (const page of [browser, other]) await page.wait(shown(`${DEFAULTS}[data-coding-applies-from="here"]`));
			assert.equal((await defaultsHere(w, w.deployFix)).length, 1);
			// The page that lost is told why, its dialog still open.
			const refused = await Promise.all(
				[browser, other].map((page) =>
					page.evaluate<boolean>(shown("[data-things-add-thing] [data-things-error]")),
				),
			);
			assert.deepEqual(refused.toSorted(), [false, true]);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await other.close();
			await w.close();
		}
	});
});

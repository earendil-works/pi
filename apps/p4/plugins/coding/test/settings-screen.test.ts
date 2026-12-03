// The coding app's settings screen and its gears (ERNDL-1279; target §20, "Flat settings screens"; §21, the app's
// piece): every gear opens the level's screen in the app's piece and Back returns (phone and desktop: a session's,
// Coding's, a project's; the phone start's gear above the rail), the defaults from above read-only with where they
// come from; a hosted thing's gear opens its own Settings face; All settings opens the level's Settings face and Back
// returns through the screen; `~settings` on a thing's address falls back in place; a session's activity report
// re-sorts none of the screen's lists.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NotesKind, SessionWorkspace } from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { pathTo } from "../../things/test/test-app-page.ts";
import { DEFAULTS, drawn, held, settingsAt, shown } from "./settings-world.ts";
import { BY, codingWorld } from "./world.ts";

describe("the coding app's settings screen and its gears", { skip: BROWSER_SKIP }, () => {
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
				await browser.wait(`document.querySelector('${DEFAULTS} [data-things-from]')?.textContent === "from Pi"`);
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

	it("the phone start offers Coding's own settings above the rail; Back returns (phone; Astra M1)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi, w.coding]);
			await w.page.open(start);
			await browser.wait(shown("[data-coding-rail-main] [data-coding-new-session='rail']"));
			await browser.click("[data-coding-rail-main] [data-coding-settings-gear]");
			await browser.wait(shown(held(w.coding)));
			assert.equal(await browser.evaluate("location.pathname + location.search"), settingsAt([w.pi, w.coding]));
			await browser.back();
			await browser.wait(`location.pathname + location.search === ${JSON.stringify(start)}`);
			await browser.wait(shown("[data-coding-rail-main]"));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`All settings opens the level's Settings face; Back returns to the screen, then to the project (${form}; Opus S2)`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const ids = [w.pi, w.coding, w.p3];
				await w.page.open(w.at(ids));
				await browser.wait(shown("[data-coding-project] [data-coding-settings-gear]"));
				await browser.click("[data-coding-project] [data-coding-settings-gear]");
				await browser.wait(shown(`${held(w.p3)} [data-coding-all-settings]`));
				await browser.click("[data-coding-all-settings]");
				await browser.wait(shown('[data-things-settings="workspace"]'));
				assert.equal(await browser.evaluate("location.pathname + location.search"), pathTo(ids, "/settings"));
				await browser.back();
				await browser.wait(shown("[data-coding-all-settings]"));
				await browser.back();
				await browser.wait(shown("[data-coding-project]"));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("~settings on a thing's address falls back to the main area in place (desktop; Opus S3)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const note = await w.store((store, ctx) =>
				store.make({ kind: NotesKind.name, workspace: w.p3, name: "Plan", input: {}, by: BY }, ctx),
			);
			await w.page.open(pathTo([w.pi, w.coding, w.p3], `/t/${note}/-/~settings?app=coding.app`));
			await browser.wait(
				`location.pathname + location.search === ${JSON.stringify(pathTo([w.pi, w.coding, w.p3], `/t/${note}?app=coding.app`))}`,
			);
			await browser.wait(shown("[data-coding-hosted] [data-coding-hosted-view]"));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
	it("a session's activity report re-sorts none of the screen's lists (desktop; Astra's should)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const note = await w.store((store, ctx) =>
				store.make({ kind: NotesKind.name, name: "Above", workspace: w.coding, input: {}, by: BY }, ctx),
			);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`${shown(`[data-coding-context="${note}"]`)} && ${drawn(w.deployFix)}`);
			// Every sort of an array holding the note's row (the From above list), counted from here on.
			await browser.evaluate(
				`void (() => { window.sorts = 0; const sort = Array.prototype.sort; Array.prototype.sort = function (...args) { if (this.some((row) => row?.id === ${JSON.stringify(note)})) window.sorts++; return sort.apply(this, args); }; })()`,
			);
			await w.page.server.host.root(
				async (ctx) =>
					setRowFacts(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{
							row: w.deployFix,
							touchedAt: 123,
							attention: "failed",
							summary: { run: "failed", busy: 0, answeredAt: 0 },
						},
						ctx,
					),
				context,
			);
			await browser.wait(shown(`[data-coding-session-row="${w.deployFix}"] [data-session-mark="failed"]`));
			await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
			assert.equal(await browser.evaluate("window.sorts"), 0);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

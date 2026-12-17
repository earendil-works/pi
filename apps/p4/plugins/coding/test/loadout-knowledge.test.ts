// Session Settings keeps the prompt kinds' real forms, file controls and text in the Settings pane.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/p4/v1";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";

const SETTINGS_PANE = "/-/~side/pi.coding.loadout?app=pi.coding.app";
const BACK = "[data-loadout-back]";
const PANE = "[data-coding-loadout]";
const NEW = "[data-loadout-knowledge-new]";
const MAKE = '[data-loadout-knowledge-make] button[type="submit"]';
const EDITOR = "textarea[data-instructions-editor]";

describe("the prompt settings in a session's Settings pane", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`copies and edits inherited instructions locally, with the original at its source (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { as, browser, server } = w.page;
				const { thing } = await server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					const make = (workspace: typeof w.pi, name: string, text: string) =>
						makeThing(
							things,
							InstructionsKind,
							{ workspace, name, input: { text }, by: { kind: "person", person: as.person } },
							ctx,
						);
					await make(w.pi, "Global instructions", "Use plain language.");
					return make(w.p3, "Project instructions", "Be brief.");
				}, context);
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], SETTINGS_PANE));
				await browser.wait(
					`document.querySelector('[data-loadout-knowledge="instructions"]')?.textContent.includes('2 active')`,
				);
				const multilineRows = await browser.evaluate(`Array.from(
					document.querySelectorAll('[data-coding-loadout="overview"] ul > li > button'),
				).filter(row => [row.children[1], row.lastElementChild.firstElementChild].some(
					part => getComputedStyle(part).whiteSpace !== 'nowrap',
				)).map(row => row.innerText)`);
				assert.deepEqual(multilineRows, []);
				await browser.click('[data-loadout-knowledge="instructions"]');
				const inherited = `[data-loadout-knowledge-thing="${thing}"]`;
				await browser.click(`${inherited} [data-loadout-knowledge-open]`);
				await browser.wait(`document.querySelector('${PANE}')?.textContent.includes('Be brief.')`);
				assert.equal(await browser.evaluate(`document.querySelector('${EDITOR}') === null`), true);
				await browser.click("[data-loadout-knowledge-copy]");
				await browser.wait(`document.querySelector('textarea[data-instructions-make]')?.value === 'Be brief.'`);
				await browser.click(MAKE);
				await browser.wait(`document.querySelector('${EDITOR}')?.value === 'Be brief.'`);
				await browser.type(EDITOR, " Local.");
				await browser.click(BACK);
				await browser.wait(`document.querySelector('${inherited}')?.textContent.includes('Disabled here')`);
				await browser.click('[data-loadout-knowledge-source][aria-label="From here"] button');
				await browser.wait(`document.querySelector('${EDITOR}')?.value.includes('Local.') === true`);
				const original = await server.host.root(async (ctx) => {
					const ref = await ctx.get(InstructionsKind.contract, { workspace: w.p3, thing });
					const read = withTicks(ref, "read");
					assert.ok(read);
					return until(read.text, () => true, ctx);
				}, context);
				assert.equal(original, "Be brief.");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows the file kinds' real switches and restores the inherited setting after an override", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix], SETTINGS_PANE));
			await browser.wait(
				`document.querySelector('[data-loadout-knowledge="agents-files"]')?.textContent.includes('All locations')`,
			);
			for (const [kind, field] of [
				["agents-files", "workingFolder"],
				["skills", "project"],
				["templates", "project"],
			]) {
				await browser.click(`[data-loadout-knowledge="${kind}"]`);
				await browser.wait(`document.querySelector('[data-${kind}-switch="${field}"][data-disabled]') !== null`);
				await browser.click(BACK);
			}
			await browser.click('[data-loadout-knowledge="skills"]');
			await browser.click(NEW);
			const skill = '[data-skills-switch="project"]';
			await browser.click(skill);
			await browser.click(MAKE);
			await browser.wait(
				`document.querySelector('[data-coding-loadout="skills"] ${skill}[aria-checked="false"]:not([data-disabled])') !== null`,
			);
			await browser.click("[data-loadout-knowledge-inherited]");
			await browser.click("[data-things-confirm-go]");
			await browser.wait(`document.querySelector('${skill}[aria-checked="true"][data-disabled]') !== null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

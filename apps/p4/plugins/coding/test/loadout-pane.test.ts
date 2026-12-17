// The session's Settings pane reads inherited switches and applies a change to the session alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { codingWorld } from "../../../test/coding-world.ts";

const LOADOUT_MENU_ITEM = '[data-coding-add-item="pi.coding.loadout"]';
const TOOLS_ROW = "[data-loadout-coding-tools]";
const TOOLS_COUNT = `${TOOLS_ROW} > span:last-child > span:first-child`;
const BASH = '[data-loadout-tool="bash"]';
const WRITE = '[data-loadout-tool="write"]';
const SOURCE = "[data-loadout-source]";
const BACK = "[data-loadout-back]";
const INHERIT = "[data-loadout-use-inherited]";

describe("the session's Settings pane", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`shows the source and writes a tool override only at the session (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser, server, as } = w.page;
				const { thing } = await server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					return makeThing(
						things,
						CodingToolsKind,
						{
							workspace: w.p3,
							name: "Coding tools",
							input: { disabled: ["bash"] },
							by: { kind: "person", person: as.person },
						},
						ctx,
					);
				}, context);
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.click("[data-coding-add]");
				await browser.wait(`document.querySelector('${LOADOUT_MENU_ITEM}')?.textContent.trim() === 'Settings'`);
				await browser.settled(LOADOUT_MENU_ITEM);
				await browser.click(LOADOUT_MENU_ITEM);
				await browser.wait(`document.querySelector('${TOOLS_COUNT}')?.textContent === '3'`);
				assert.doesNotMatch(await browser.text(TOOLS_ROW), /From p3/);
				await browser.click(TOOLS_ROW);
				await browser.wait(`document.querySelector('${BASH}[aria-checked="false"]') !== null`);
				await browser.wait(`document.querySelector('${SOURCE}')?.textContent === 'From p3'`);
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-loadout-coding-detail]')?.textContent.includes('Disabled here')`,
					),
					false,
				);
				assert.equal(await browser.evaluate(`document.querySelector('${BACK}')?.textContent.trim()`), "Settings");
				assert.equal(
					await browser.evaluate(`document.querySelectorAll('[data-loadout-tool][aria-checked="true"]').length`),
					3,
				);
				await browser.click(`${WRITE}:not([disabled])`);
				await browser.wait(
					`document.querySelector('${WRITE}')?.parentElement.textContent.includes('Disabled here')`,
				);
				assert.equal(await browser.text(SOURCE), "From p3");
				assert.equal(
					await browser.evaluate(
						`document.querySelector('${BASH}')?.parentElement.textContent.includes('Disabled here')`,
					),
					false,
				);
				await browser.click(`${BASH}:not([disabled])`);
				await browser.wait(`document.querySelector('${BASH}[aria-checked="true"]') !== null`);
				const inheritedOff = await server.host.root(async (ctx) => {
					const inherited = await ctx.get(CodingToolsKind.contract, { workspace: w.p3, thing });
					const readable = withTicks(inherited, "read");
					assert.ok(readable);
					return until(readable.disabled, () => true, ctx);
				}, context);
				assert.deepEqual(inheritedOff, ["bash"]);
				await browser.click(BACK);
				await browser.wait(`document.querySelector('${TOOLS_COUNT}')?.textContent === '3'`);
				assert.doesNotMatch(await browser.text(TOOLS_ROW), /From p3/);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await w.close();
			}
		});
		it(`restores Global inheritance after the session's switches return to the same values (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser, server } = w.page;
				await w.page.open(w.at([w.pi, w.loose]));
				await browser.click("[data-coding-add]");
				await browser.settled(LOADOUT_MENU_ITEM);
				await browser.click(LOADOUT_MENU_ITEM);
				await browser.click(TOOLS_ROW);
				await browser.wait(`document.querySelector('${SOURCE}')?.textContent === 'From Global'`);
				assert.equal(await browser.evaluate(`document.querySelector('${INHERIT}') === null`), true);
				await browser.click(WRITE);
				await browser.wait(`document.querySelector('${WRITE}[aria-checked="false"]') !== null`);
				await browser.click(WRITE);
				await browser.wait(`document.querySelector('${WRITE}[aria-checked="true"]') !== null`);
				assert.equal(await browser.text(SOURCE), "From Global");

				await browser.click(INHERIT);
				await browser.click("[data-things-confirm-cancel]");
				await browser.wait(`document.querySelector('${INHERIT}:not([disabled])') !== null`);

				await browser.click(INHERIT);
				await browser.click("[data-things-confirm-go]");
				await browser.wait(`document.querySelector('${INHERIT}') === null`);
				assert.equal(await browser.text(SOURCE), "From Global");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

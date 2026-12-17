// Global Settings opens from the rail, and its existing controls remain reachable inside the split view.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, testModelProvider } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { BY } from "../../../test/things/kind-server.ts";

const OVERVIEW = "[data-global-overview]";
const DETAIL = "[data-global-detail]";
const BACK = `${DETAIL} [data-loadout-back]`;

describe("Global Settings in Coding", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`keeps workspace, sharing and Pi settings accessible (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { as, browser, server } = w.page;
				assert.ok(as.kind === "person");
				const provider = await testModelProvider(server, { by: as, workspace: w.pi }, context);
				const defaults = await w.store(async (store, ctx) =>
					(await store.placesIn(w.pi, ctx)).find((place) => place.kind === SessionDefaultsKind.name),
				);
				assert.ok(defaults !== undefined);
				const document = await w.store((store, ctx) =>
					store.make({ workspace: w.pi, kind: DocumentKind.name, name: "Global notes", input: {}, by: BY }, ctx),
				);
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
				}
				await browser.click('[data-coding-pi-settings="off"]');
				if (viewport.phone) {
					await browser.wait(
						`Array.from(document.querySelectorAll('[data-coding-drawer-kept]')).every(node => !node.checkVisibility() || node.getBoundingClientRect().right <= 0)`,
					);
				}
				const open = async (selector: string) => {
					await browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "nearest" })`,
					);
					await browser.settled(selector);
					await browser.click(selector);
				};
				const shown = (selector: string) =>
					browser.wait(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`);
				await shown(OVERVIEW);
				assert.equal(await browser.evaluate("location.pathname.endsWith('/~settings')"), true);
				await open('[data-global-kind="defaults"]');
				await shown(`${DETAIL} [data-sessions-defaults]`);
				assert.equal(
					await browser.evaluate(`(() => {
					const overview = document.querySelector("${OVERVIEW}");
					const detail = document.querySelector("${DETAIL}");
					return overview.checkVisibility() && overview.getBoundingClientRect().right <= detail.getBoundingClientRect().left;
				})()`),
					!viewport.phone,
				);
				await browser.back();
				await shown('[data-global-kind="defaults"]');
				for (const [row, content] of [
					["[data-loadout-coding-tools]", "[data-loadout-tool]"],
					["[data-loadout-providers]", `[data-loadout-provider="${provider}"]`],
					["[data-loadout-mcp]", "[data-loadout-mcp-files]"],
					["[data-global-machines]", "[data-global-machine]"],
				]) {
					await open(row!);
					await shown(`${DETAIL} ${content}`);
					await open(BACK);
					await shown(OVERVIEW);
				}
				const allThings = `${OVERVIEW} [data-global-all-things]`;
				const newThing = `${DETAIL} [data-things-new-here]`;
				const documentRow = `${DETAIL} [data-things-row="${document}"]`;
				assert.equal(
					await browser.evaluate(
						`document.querySelector('${allThings}').closest('li').nextElementSibling?.querySelector('[data-global-new]')?.closest('li').nextElementSibling === null`,
					),
					true,
				);
				await open(allThings);
				await shown(documentRow);
				assert.equal(await browser.evaluate("location.pathname.endsWith('/settings/things')"), true);
				assert.equal(await browser.evaluate(`document.querySelector('${BACK}').textContent.trim()`), "Settings");
				assert.equal(
					await browser.evaluate(
						`!document.querySelector('${DETAIL} [data-things-row="${defaults.thing}"], ${DETAIL} [data-things-row="${provider}"]')`,
					),
					true,
				);
				await open(documentRow);
				await shown(`${DETAIL} [data-things-thing-settings]`);
				await open(BACK);
				await open(newThing);
				await shown(`${DETAIL} [data-things-make-choices]`);
				assert.equal(await browser.evaluate(`document.querySelector('${BACK}').textContent.trim()`), "All things");
				await open(BACK);
				await shown(newThing);
				await open(BACK);
				await shown(allThings);
				assert.equal(await browser.evaluate("location.pathname.endsWith('/~settings')"), true);
				await open('[data-global-tab="shelf"]');
				await shown(`${OVERVIEW} [data-coding-shelf]`);
				await open(`${OVERVIEW} [data-shelf-item="${document}"]`);
				await browser.wait(`document.querySelector('${DETAIL}')?.textContent.includes('This document is empty.')`);
				await open(BACK);
				await open('[data-global-tab="share"]');
				await shown(`${OVERVIEW} [data-things-share-list]`);
				await open('[data-global-tab="this-pi"]');
				await shown(`${OVERVIEW} [data-global-manage]`);
				assert.equal(
					await browser.evaluate(`document.querySelector('${OVERVIEW} [data-things-account]') === null`),
					true,
				);
				for (const [row, content] of [
					['[data-global-kind="backup"]', "[data-global-detail='backup']"],
					['[data-global-kind="vault"]', "[data-global-detail='vault']"],
					['[data-global-kind="radius"]', "[data-global-detail='radius']"],
					["[data-things-all-people-open]", "[data-things-all-people]"],
					["[data-things-all-groups-open]", "[data-things-all-groups]"],
					["[data-things-all-links-open]", "[data-global-detail='invite-links']"],
					["[data-chrome-plugins-row]", "[data-chrome-plugins]"],
					["[data-chrome-policy-row]", "[data-global-detail='plugins']"],
				] as const) {
					await open(`${OVERVIEW} ${row}`);
					await shown(content);
					assert.equal(await browser.evaluate("location.pathname.includes('/~settings/this-pi/')"), true);
					await open(BACK);
					await shown(OVERVIEW);
				}
				await open(`${OVERVIEW} [data-global-manage]`);
				await shown(`${DETAIL} [data-things-opens-with]`);
				assert.equal(await browser.evaluate("document.querySelector('[data-global-all-things]') === null"), true);
				await open(BACK);
				await open("[data-account]");
				if (viewport.phone) await open('[data-me-section="profile"]');
				await shown("[data-me-profile]");
				if (viewport.phone) await open("[data-me-back]");
				await open('[data-me-section="preferences"]');
				await shown("[data-preferences]");
				assert.equal(await browser.evaluate("location.pathname.endsWith('/~settings/this-pi')"), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

// Shelf opens from the + menu and uses the session's content and permissions.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { KindName } from "@earendil-works/p4/v1";
import { WidgetKind } from "@earendil-works/p4/v1/html-widgets";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { RadiusModels } from "@earendil-works/p4/v1/radius";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { BY } from "../../../test/things/kind-server.ts";

const SHELF = "pi.coding.shelf";
const SETTINGS = '[data-coding-add-item="pi.coding.loadout"]';
const TERMINALS = '[data-coding-add-item="pi.terminals.pane"]';
const OPEN_SHELF = `[data-coding-add-item="${SHELF}"]`;
const ROW = "[data-shelf-item]";

for (const viewport of [DESKTOP, PHONE]) {
	it(
		`opens Shelf from + and lists visible content by source (${viewport.phone ? "phone" : "desktop"})`,
		{
			skip: BROWSER_SKIP,
		},
		async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const { document, widget, project } = await w.store(async (store, ctx) => {
					const make = (workspace: typeof w.pi, kind: KindName, name: string, input = {}) =>
						store.make({ workspace, kind, name, input, by: BY }, ctx);
					const document = await make(w.deployFix, DocumentKind.name, "Session notes");
					const widget = await make(w.deployFix, WidgetKind.name, "Status chart", { html: "<h1>Status</h1>" });
					const project = await make(w.p3, DocumentKind.name, "Project decisions");
					const hidden = await make(w.p3, DocumentKind.name, "Hidden notes");
					await make(w.loose, DocumentKind.name, "Notes from another session");
					await make(w.deployFix, InstructionsKind.name, "Local instructions", { text: "Write clearly." });
					await make(w.pi, RadiusModels.name, "Radius");
					await store.setSwitch(
						{ workspace: w.deployFix, item: { kind: "thing", thing: hidden }, shown: false },
						ctx,
					);
					return { document, widget, project };
				});
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector('[data-coding-session] [data-composer]') !== null`);
				await browser.click("[data-coding-add]");
				await browser.settled(OPEN_SHELF);
				assert.equal(
					await browser.evaluate(
						`document.querySelector('${TERMINALS}').nextElementSibling.matches('${OPEN_SHELF}') &&
						document.querySelector('${OPEN_SHELF}').nextElementSibling.matches('${SETTINGS}')`,
					),
					true,
				);
				if (viewport.phone) {
					await browser.evaluate(`document.querySelector('${OPEN_SHELF}').focus()`);
					await browser.enter();
				} else await browser.click(OPEN_SHELF);
				await browser.wait(`document.querySelector('[data-shelf-item="${widget}"]') !== null`);
				assert.deepEqual(
					await browser.evaluate(`Array.from(document.querySelectorAll('[data-shelf-source]'), section => [
					section.getAttribute('aria-label'),
					Array.from(section.querySelectorAll('${ROW}'), row => row.textContent),
				])`),
					[
						["From here", ["Session notesDocument", "Status chartWidget"]],
						["From p3", ["Project decisionsDocument"]],
					],
				);
				assert.ok(await browser.evaluate(`location.pathname.endsWith('/~side/${SHELF}')`));

				// The row actions use the existing thing sheet, and opening an inherited document stays in the session.
				await browser.click(`[data-shelf-more="${project}"]`);
				await browser.click(`[data-things-row-view="${project}"]`);
				await browser.wait(`location.pathname.endsWith('/~thing/${project}')`);
				await browser.wait(`[...document.querySelectorAll('[data-coding-view]')].some(view =>
				view.checkVisibility() && view.textContent.includes('This document is empty.')
			)`);

				const tab = viewport.phone ? "data-coding-chip" : "data-pane-tab";
				await browser.click(`[${tab}="side:${SHELF}"] [role="tab"]`);
				await browser.wait(`document.querySelector('[data-shelf-item="${document}"]')?.checkVisibility() === true`);
				await browser.click("[data-shelf-new]");
				const makeDocument = `[data-shelf-make="${DocumentKind.name}"]`;
				await browser.settled(makeDocument);
				assert.equal(
					await browser.evaluate(
						`document.querySelector('[data-shelf-make="${InstructionsKind.name}"]') === null`,
					),
					true,
				);
				await browser.click(makeDocument);
				await browser.wait(
					`document.querySelector('[data-shelf-source][aria-label="From here"]').querySelectorAll('${ROW}').length === 3`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		},
	);
}

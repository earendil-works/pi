// A phone browser shows the place before the heading on one line unless crowded and omits only the idle session icon.
// A narrow shell bar keeps the heading and idle icon and hides the place. A plugin replacing
// the bar's view and the title (`test/plugins/coding-phone-bar`, apps.md's example): on a phone at a session, no app
// items (`RailToggleItem` left out) and no account, the session's name over the machine and
// folder it works in; the rail still
// opens by its swipe.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { makeThing, setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";
import { gatedFrames, pathTo, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { changeBase } from "../../../test/plugins/framing-host/link-base.ts";
import { BY } from "../../../test/things/kind-server.ts";

const PLACE = "[data-title-bar-subtitle]";
const NAME = "[data-title-bar] h1";
const ACCOUNT = "[data-title-bar] [data-account]";
const IDLE = "[data-coding-title-mark='idle']";

describe("the screen title on a phone", { skip: BROWSER_SKIP }, () => {
	it("puts the place before the session in a browser only, giving the session priority as room runs out", async () => {
		// A project member has no Plugins chip competing for the title's room.
		const w = await codingWorld({ ...PHONE, width: 320 }, "light", "member", ["test/plugins/framing-host"]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("${IDLE}")`);
			assert.equal(await browser.evaluate(`document.querySelector("${IDLE}").checkVisibility()`), true);
			await browser.wait(`document.querySelector("${PLACE}")?.textContent === "p3"`);
			assert.equal(await browser.text(NAME), "Deploy fix");
			assert.equal(await browser.evaluate(`document.querySelector("${NAME}").checkVisibility()`), true);
			assert.equal(await browser.evaluate(`document.querySelector("${PLACE}").checkVisibility()`), false);
			const hosted = await browser.box(ACCOUNT);
			assert.equal(hosted.width, 48);
			assert.ok((await browser.box(`${ACCOUNT} svg`)).width > 0, "a host keeps the account icon");
			await browser.evaluate(changeBase(null));
			await browser.wait(`document.querySelector("${IDLE}")?.checkVisibility() === false`);
			const place = await browser.box(PLACE);
			const name = await browser.box(NAME);
			assert.ok(place.width > 0 && place.x + place.width < name.x, "place before the heading");
			assert.ok(Math.abs(place.y - name.y) < 2, "on one line");
			assert.equal(await browser.text(NAME), "Deploy fix");
			const account = await browser.box(ACCOUNT);
			assert.deepEqual([account.width, account.height], [hosted.width, hosted.height], "same target in both hosts");
			assert.equal(
				await browser.evaluate(`getComputedStyle(document.querySelector("${ACCOUNT} [data-person-initial]")).color ===
					getComputedStyle(document.querySelector("${NAME}")).color`),
				true,
				"the initial is neutral like the heading",
			);
			const project = "A very long project name that cannot fit";
			const session = "A very long session name that cannot fit";
			await w.store(async (store, ctx) => {
				await store.renameWorkspace({ workspace: w.p3, name: project }, ctx);
				await store.renameWorkspace({ workspace: w.deployFix, name: session }, ctx);
			});
			await browser.wait(`document.querySelector("${PLACE}")?.textContent === "${project}"`);
			await browser.wait(`document.querySelector("${NAME}")?.textContent === "${session}"`);
			const heading = await browser.box(NAME);
			assert.ok(heading.width > (await browser.box(PLACE)).width, "the session gets more room");
			assert.ok(heading.x + heading.width <= account.x, "the long heading stops before the profile");
			await browser.size({ ...PHONE, width: 280 });
			assert.equal(await browser.evaluate(`document.querySelector("${PLACE}").checkVisibility()`), false);
			assert.ok((await browser.box(NAME)).width > heading.width, "the session takes the place's room");
			for (const attention of ["working", "failed"] as const) {
				await w.page.server.host.root(async (ctx) => {
					const run = attention === "working" ? "busy" : "failed";
					await setRowFacts(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ row: w.deployFix, attention, summary: { run, busy: 0, answeredAt: 0, main: ROOT_MAIN } },
						ctx,
					);
				}, context);
				await browser.wait(
					`document.querySelector("[data-title-bar] [data-session-mark='${attention}']")?.checkVisibility()`,
				);
			}
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the title in place when an idle session's status arrives", async () => {
		const w = await codingWorld(PHONE, "light", "member");
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			// The page can locate the session and show its name before the mark reads the row facts.
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.gate.match = JSON.stringify({ workspace: "${w.deployFix}" })`,
			});
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await gatedFrames(w.page);
			await browser.wait(`document.querySelector("${NAME}")?.textContent === "Deploy fix"`);
			assert.equal(await browser.evaluate(`document.querySelector("${IDLE}") === null`), true);
			const loading = await browser.box(PLACE);
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("${IDLE}")`);
			assert.equal((await browser.box(PLACE)).x, loading.x, "no jump when the session is idle");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps a focused document's icon and place beside its name", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const plan = await w.page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				return makeThing(things, DocumentKind, { workspace: w.p3, name: "Plan", input: {}, by: BY }, ctx);
			}, context);
			await w.page.open(pathTo([w.pi, w.p3], `/t/${plan.thing}?app=pi.coding.app`));
			await browser.wait(`document.querySelector("${NAME}")?.textContent === "Plan"`);
			assert.equal(await browser.text(PLACE), "p3");
			const icon = await browser.box("[data-title-bar-title] svg");
			const place = await browser.box(PLACE);
			assert.ok(icon.width > 0 && icon.x + icon.width <= place.x);
			assert.ok(place.x + place.width < (await browser.box(NAME)).x);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("a plugin's title bar and screen title on a phone", { skip: BROWSER_SKIP }, () => {
	it("shows the session's name over its machine and folder, no ☰ and no account; the rail opens by its swipe", async () => {
		const w = await codingWorld(PHONE, "light", "owner", ["test/plugins/coding-phone-bar"]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-title-bar-title] [data-test-session-title]")?.textContent === "Deploy fix"`,
			);
			await browser.wait(
				`/^This device · .*p3$/.test(document.querySelector("[data-title-bar-title]")?.textContent?.replace("Deploy fix", "") ?? "")`,
			);
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-title-bar] :is([data-coding-rail-toggle], [data-coding-inbox-entry], [data-command-menu-button])") === null`,
				),
				true,
				"no app items",
			);
			assert.equal(await browser.evaluate(`document.querySelector("[data-account]") === null`), true);
			const area = await browser.box("[data-coding-area]");
			const y = area.y + area.height / 3;
			await browser.swipe(area.x + 80, y, area.x + area.width - 40, y);
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

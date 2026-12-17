// The session pane preserves session and plugin settings while keeping Pi-wide settings on Global.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { VaultSettingsKind } from "@earendil-works/p4/v1/secrets";
import { BROWSER_SKIP, PHONE, testModelProvider } from "@earendil-works/p4/v1/testing";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { codingWorld } from "../../../test/coding-world.ts";
import { BY } from "../../../test/things/kind-server.ts";

const SETTINGS_TAB = "[data-coding-loadout]";
const BACK = "[data-loadout-back]";

it(
	"keeps session things, creation, and management in the pane and Pi-wide settings in Global",
	{ skip: BROWSER_SKIP },
	async () => {
		const w = await codingWorld(PHONE);
		try {
			const { as, browser, server } = w.page;
			assert.ok(as.kind === "person");
			const provider = await testModelProvider(server, { by: as, workspace: w.pi }, context);
			const kind = DocumentKind.name;
			const doc = await w.store(async (store, ctx) =>
				store.make({ workspace: w.p3, name: "Inherited plan", kind, by: BY, input: {} }, ctx),
			);
			const row = `[data-things-row="${doc}"]`;
			const globalKinds = new Set<KindName>([BackupKind.name, VaultSettingsKind.name, RadiusAccount.name]);
			const things = await w.store((store, ctx) => store.placesIn(w.pi, ctx));
			const globalThings = things.filter((place) => globalKinds.has(place.kind)).map((place) => place.thing);
			const tools = things.find((place) => place.kind === CodingToolsKind.name);
			assert.equal(globalThings.length, globalKinds.size);
			assert.ok(tools !== undefined);
			const pathname = w.at([w.pi, w.p3, w.deployFix]).split("?")[0];
			const inCoding = (piece: string) => `${pathname}/-/${piece}?app=pi.coding.app`;
			const listed = () =>
				browser.evaluate<string[]>(
					`Array.from(document.querySelectorAll('[data-things-list] [data-things-row]'), row => row.dataset.thingsRow)`,
				);

			await w.page.open(inCoding("~settings"));
			await browser.wait(`document.querySelector('${row}') !== null`);
			const old = await listed();
			const omitted = [...globalThings, tools.thing, provider];
			assert.deepEqual(
				omitted.filter((id) => !old.includes(id)),
				[],
			);
			await w.page.open(inCoding("~side/pi.coding.loadout"));
			const allThings = "[data-session-settings-things]";
			await browser.wait(`document.querySelector('${allThings}') !== null`);
			await browser.evaluate(`document.querySelector('${allThings}').scrollIntoView({ block: "nearest" })`);
			await browser.settled(allThings);
			await browser.click(allThings);
			await browser.wait(`document.querySelector('${row}') !== null`);
			assert.equal(await browser.text(BACK), "Settings");
			assert.equal(
				(await listed()).some((id) => omitted.some((omittedId) => omittedId === id)),
				false,
			);
			await browser.click(BACK);
			await browser.wait(`document.querySelector('${allThings}') !== null`);
			assert.equal(await browser.evaluate("location.pathname.endsWith('/~side/pi.coding.loadout')"), true);

			await w.page.open(inCoding(`~side/pi.coding.loadout/things/thing/${globalThings[0]}`));
			await browser.wait(`document.querySelector('${SETTINGS_TAB} [data-things-not-available]') !== null`);
			await browser.click(BACK);

			await browser.click(row);
			await browser.wait(
				`document.querySelector('${SETTINGS_TAB}[data-coding-loadout="thing"] [data-things-thing-settings="above"]') !== null`,
			);
			assert.equal(await browser.text(BACK), "All things");
			await browser.click(`[data-things-hide="${doc}"]`);
			await browser.wait(`document.querySelector('[data-things-hide="${doc}"][aria-checked="true"]') !== null`);
			await browser.click(BACK);
			await browser.wait("document.querySelector('[data-things-hidden-open]') !== null");
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[data-things-hidden-open]').closest('li').nextElementSibling?.querySelector('[data-things-new-here]')?.closest('li').nextElementSibling === null`,
				),
				true,
			);
			await browser.click("[data-things-hidden-open]");
			await browser.click(`[data-things-show="${doc}"]`);
			await browser.click(BACK);
			await browser.wait(`document.querySelector('${row}') !== null`);

			await browser.click("[data-things-new-here]");
			await browser.click(`[data-things-make="${kind}"]`);
			await browser.wait(`document.querySelector('${SETTINGS_TAB} [data-things-make-step]') !== null`);
			assert.equal(await browser.text("[data-things-add-back]"), "New here");
			assert.equal(await browser.evaluate("document.querySelector('[data-sheet-close]') === null"), true);
			await browser.click("[data-things-make-go]");
			await browser.wait(`document.querySelector('${SETTINGS_TAB} [data-things-thing-settings="here"]') !== null`);

			await w.page.open(inCoding("~side/pi.coding.loadout"));
			const share = "[data-session-settings-share]";
			await browser.wait(`(() => {
				const row = document.querySelector('${share}');
				if (row === null || document.querySelector('[data-loadout-mcp]') === null) return false;
				row.scrollIntoView({ block: "nearest" });
				return true;
			})()`);
			await browser.settled(share);
			await browser.click(share);
			await browser.wait("document.querySelector('[data-things-share]') !== null");
			await browser.click(BACK);
			const inherit = "[data-things-shows-things]";
			assert.equal(await browser.evaluate(`document.querySelector('${inherit}') === null`), true);
			await browser.click("[data-session-settings-manage]");
			await browser.wait("document.querySelector('[data-things-manage]') !== null");
			assert.equal(await browser.evaluate(`document.querySelector('${allThings}') === null`), true);
			await browser.click(`${inherit}[aria-checked="true"]`);
			await browser.wait(`document.querySelector('${inherit}[aria-checked="false"]') !== null`);
			await browser.click(`${inherit}[aria-checked="false"]`);
			await browser.wait(`document.querySelector('${inherit}[aria-checked="true"]') !== null`);

			const globalPath = w.at([w.pi]).split("?")[0];
			await w.page.open(`${globalPath}/-/~settings/this-pi?app=pi.coding.app`);
			await browser.wait(`["backup", "vault", "radius"].every((kind) =>
				document.querySelector('[data-global-kind="' + kind + '"]') !== null)`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	},
);

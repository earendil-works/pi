// The session defaults shown read-only on the coding app's settings screens (ERNDL-1279; target §20 rule 2; §18's
// ModelPicker): a form turned read-only (Use inherited of a thing linked here and above, Edit revoked) drops the unsaved
// edit and shows the stored value; the chosen model still shows when its last provider is hidden; the picker's sheet
// lost while open gives its history entry back.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SessionDefaultsKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, testModelProvider } from "@earendil-works/p4/v1/testing";
import { DefaultsStore } from "../../sessions/defaults.ts";
import { anna, attribute, DEFAULTS, drawn, EMPTY, settingsAt, shown, storedDefaults } from "./settings-world.ts";
import { BY, codingWorld } from "./world.ts";

describe("the read-only defaults", { skip: BROWSER_SKIP }, () => {
	it("Use inherited of a thing linked here and above drops the unsaved edit: the stored value shows (desktop; Astra M3a)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			// Coding's own Defaults, linked in Loose ends too: Use inherited there leaves the same thing, from Coding.
			const thing = await w.store(async (store, ctx) => {
				const id = await store.make(
					{
						kind: SessionDefaultsKind.name,
						workspace: w.coding,
						name: "Defaults",
						input: { defaults: EMPTY },
						by: BY,
					},
					ctx,
				);
				await store.link({ workspace: w.loose, thing: id }, ctx);
				return id;
			});
			await w.page.open(settingsAt([w.pi, w.coding, w.loose]));
			const shared = `${DEFAULTS} [data-sessions-shared]`;
			await browser.wait(shown(`${shared}:not([data-disabled])[data-checked]`));
			await browser.click(shared);
			await browser.wait(shown(`${shared}[data-unchecked]`));
			await browser.click(`${DEFAULTS} [data-coding-use-inherited]`);
			await browser.wait(
				shown(
					`${DEFAULTS}[data-coding-applies-from="above"][data-coding-applies-thing="${thing}"] [data-sessions-shared][data-disabled]`,
				),
			);
			assert.equal((await storedDefaults(w, thing))?.shared, true);
			assert.equal(await attribute(browser, shared, "aria-checked"), "true");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Edit revoked while editing: the read-only form shows the stored value (desktop; Astra M3b)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			const shared = `${DEFAULTS} [data-sessions-shared]`;
			await browser.wait(shown(`${shared}[data-disabled][data-checked]`));
			const thing = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			const edit = (gives: boolean) =>
				w.store((store, ctx) =>
					store.setTicks(
						{
							source: BY,
							ticks: [
								{
									workspace: w.p3,
									thing,
									party: { kind: "person", person: w.page.as.id },
									tick: "edit",
									gives,
								},
							],
						},
						ctx,
					),
				);
			await edit(true);
			await browser.wait(shown(`${shared}:not([data-disabled])`));
			await browser.click(shared);
			await browser.wait(shown(`${shared}[data-unchecked]`));
			await edit(false);
			await browser.wait(shown(`${shared}[data-disabled]`));
			assert.equal(await attribute(browser, shared, "aria-checked"), "true");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the defaults still show their chosen model when its last provider is hidden (desktop; Astra M4)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: anna(w) }, context);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(drawn(w.deployFix));
			const thing = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
			const model = { provider, model: "faux-1", thinking: "off" } as const;
			await w.page.server.host.root(
				async (ctx) => (await ctx.get(DefaultsStore, {})).set({ thing, defaults: { ...EMPTY, model } }, ctx),
				context,
			);
			await browser.wait(
				`document.querySelector('${DEFAULTS} [data-providers-picker]')?.textContent.includes("faux-1")`,
			);
			await browser.click(`[data-coding-hide="${provider}"]`);
			await browser.wait(shown(`[data-coding-hide="${provider}"][data-unchecked]`));
			await browser.wait(
				`document.querySelector('${DEFAULTS} [data-providers-picker]')?.textContent.includes("Not available here")`,
			);
			assert.match(await browser.text(`${DEFAULTS} [data-providers-picker]`), /faux-1/);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const chosen of [false, true]) {
		const choice = chosen ? "a model chosen" : "no model chosen";
		it(`the picker's sheet lost while open gives its history entry back (phone, ${choice}; Astra M5)`, async () => {
			const w = await codingWorld(PHONE);
			try {
				const { browser } = w.page;
				const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: anna(w) }, context);
				await w.page.open(w.at([w.pi, w.coding, w.p3]));
				await browser.wait(shown("[data-coding-project] [data-coding-settings-gear]"));
				await browser.click("[data-coding-project] [data-coding-settings-gear]");
				await browser.wait(drawn(w.p3));
				if (chosen) {
					// A choice made: losing its provider leaves it shown, read-only, with nothing to pick from.
					const thing = (await attribute(browser, DEFAULTS, "data-coding-applies-thing"))!;
					const model = { provider, model: "faux-1", thinking: "off" } as const;
					await w.page.server.host.root(
						async (ctx) => (await ctx.get(DefaultsStore, {})).set({ thing, defaults: { ...EMPTY, model } }, ctx),
						context,
					);
					await browser.wait(
						`document.querySelector('${DEFAULTS} [data-providers-picker="chip"]')?.textContent.includes("faux-1")`,
					);
				}
				await browser.wait(shown(`${DEFAULTS} [data-providers-picker="chip"]`));
				await browser.click(`${DEFAULTS} [data-providers-picker="chip"]`);
				await browser.wait(`history.state?.p4sheet && document.querySelector("[data-providers-search]")`);
				await w.store((store, ctx) =>
					store.setSwitch({ workspace: w.p3, item: { kind: "thing", thing: provider }, shown: false }, ctx),
				);
				await browser.wait(`!document.querySelector("[data-providers-search]")`);
				await browser.wait("!history.state?.p4sheet");
				await browser.back();
				await browser.wait(shown("[data-coding-project]"));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

// Session Settings edits the main conversation and keeps a provider's detail and disable control in the same pane.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { SessionModels } from "@earendil-works/p4/v1/providers";
import { ConversationChoice } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, ROOT_CONVERSATION, testModelProvider } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";

const SETTINGS_TAB = '[data-coding-add-item="pi.coding.loadout"]';
const MODEL = "[data-loadout-model]";
const MODEL_DETAIL = "[data-loadout-model-detail]";
const PROVIDERS = "[data-loadout-providers]";
const PROVIDER_COUNT = `${PROVIDERS} > span:last-child > span:first-child`;
const BACK = "[data-loadout-back]";

it("keeps model and provider changes in the session", { skip: BROWSER_SKIP }, async () => {
	const w = await codingWorld(DESKTOP);
	try {
		const { as, browser, server } = w.page;
		assert.ok(as.kind === "person");
		const provider = await testModelProvider(server, { by: as, workspace: w.pi }, context);
		const providerRow = `[data-loadout-provider="${provider}"]`;
		const providerSwitch = `${providerRow} [data-loadout-provider-switch]`;
		await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
		await browser.click("[data-coding-add]");
		await browser.click(SETTINGS_TAB);
		await browser.wait(`document.querySelector('${PROVIDER_COUNT}')?.textContent === '1'`);
		await browser.click(MODEL);
		await browser.click(`${MODEL_DETAIL} [data-providers-model-trigger]`);
		await browser.click('[data-providers-models] [data-providers-model="faux-thinking"]');
		await browser.click(`${MODEL_DETAIL} [data-providers-thinking]`);
		await browser.click('[data-providers-levels] [data-providers-level="high"]');
		const changed = await server.host.root(async (ctx) => {
			const choice = await ctx.get(ConversationChoice, { session: w.deployFix, conversation: ROOT_CONVERSATION });
			return until(choice.model, (model) => model?.thinking === "high", ctx);
		}, context);
		assert.deepEqual(changed, { provider, model: ids.model("faux-thinking"), thinking: "high" });

		await browser.click(BACK);
		assert.match(await browser.text(MODEL), /faux-thinking · high/);
		await testModelProvider(server, { by: as, workspace: w.deployFix, name: "Other provider" }, context);
		await browser.wait(`document.querySelector('${PROVIDER_COUNT}')?.textContent === '2'`);
		await browser.click(PROVIDERS);
		await browser.click(`${providerRow} [data-loadout-provider-open]`);
		assert.equal(await browser.text(BACK), "Model providers");
		await browser.click('[data-providers-section="models"]');
		await browser.wait(`document.querySelector('[data-providers-model="faux-thinking"]') !== null`);
		assert.equal(await browser.text(BACK), "Faux");
		assert.equal(await browser.evaluate(`document.querySelector('[data-sheet-frame]') === null`), true);
		await browser.click(BACK);
		await browser.click(BACK);
		await browser.click(providerSwitch);
		await browser.wait(`document.querySelector('${providerSwitch}[aria-checked="false"]') !== null`);
		assert.match(await browser.text(providerRow), /Disabled here/);
		await browser.click(BACK);
		await browser.wait(`document.querySelector('${PROVIDER_COUNT}')?.textContent === '1'`);

		const otherProviders = await server.host.root(async (ctx) => {
			const models = await ctx.get(SessionModels, { workspace: w.loose, agents: "own" });
			return until(models.providers, (providers) => providers.includes(provider), ctx);
		}, context);
		assert.ok(otherProviders.includes(provider));
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await w.close();
	}
});
